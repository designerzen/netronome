import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { PulseGrid } from '../../src/pulse-grid.js'
import { installTimingDriver } from '../../src/workers/timing-driver'

function processor(name: string, sampleRate: number, shared?: ReturnType<typeof processor>) {
    const ticks: { intervals: number; scheduledContextTimeSeconds: number }[] = []
    const messages: any[] = []
    let Processor: any
    const clock = shared?.clock ?? { wall: 0 }
    const context = vm.createContext({ PulseGrid, sampleRate, currentTime: 0, currentFrame: 0, Date: { now: () => clock.wall },
        AudioWorkletProcessor: class { port = { close() {}, postMessage: (data: any) => {
            messages.push(data)
            if (data.ticks) ticks.push(...data.ticks)
        } } },
        registerProcessor: (_: string, ctor: any) => { Processor = ctor } })
    // Modules on one AudioContext share a global scope.
    if (shared) context.netronomeWall = shared.context.netronomeWall
    for (const file of ['timing-base.js', name + '.audioworklet-processor.js']) {
        vm.runInContext(readFileSync(new URL('../../src/worklets/' + file, import.meta.url), 'utf8'), context)
    }
    const node = new Processor()
    return { ticks, messages, clock, context,
        send: (command: string, interval = 20, more = {}) => node.port.onmessage({ data: { command, interval, ...more } }),
        advance(frame: number): boolean {
            context.currentFrame = frame
            context.currentTime = frame / sampleRate
            return node.process([], [])
        } }
}

describe.each(['timing', 'elastic-timing'])('%s processor', name => {
    it.each([44100, 48000, 96000])('keeps a minute of pulses on the grid at %i Hz', sampleRate => {
        const { send, advance, ticks } = processor(name, sampleRate)
        send('start', 500 / 24)
        for (let frame = 0; frame < 60 * sampleRate; frame += 128) advance(frame)
        expect(ticks).toHaveLength(2880)
        expect(ticks.at(-1)?.scheduledContextTimeSeconds).toBeCloseTo(2879 / 48, 9)
    })
    it('does not re-trigger on update or restart after stop', () => {
        const { send, advance, ticks } = processor(name, 48000)
        send('start')
        advance(1024)
        advance(1536)
        send('update', 40)
        expect(ticks.map(t => t.intervals)).toEqual([0, 1])
        advance(2304)
        expect(ticks.at(-1)?.scheduledContextTimeSeconds).toBeCloseTo(0.048)
        send('stop')
        send('update')
        advance(4800)
        expect(ticks).toHaveLength(3)
    })
    it('waits for a join point, moves on when it is late and keeps it through edits', () => {
        const { send, advance, ticks, messages } = processor(name, 48000)
        advance(4800)
        send('start', 20, { startAt: 0.05, startEvery: 0.5 })
        expect(messages.at(-1)).toMatchObject({ event: 'starting', delay: expect.closeTo(0.45, 9) })
        advance(9600)
        send('update', 10, { ppq: 96, swing: 0 })
        for (let frame = 9600; frame <= 28800; frame += 128) advance(frame)
        expect(ticks[0]).toMatchObject({ intervals: 0, scheduledContextTimeSeconds: expect.closeTo(0.55, 9) })
        expect(ticks[1].scheduledContextTimeSeconds).toBeCloseTo(0.56, 9)
    })
    it('stops rendering once terminated', () => {
        const { send, advance, ticks } = processor(name, 48000)
        send('start')
        expect(advance(128)).toBe(true)
        send('terminate')
        expect(advance(4800)).toBe(false)
        expect(ticks).toHaveLength(1)
    })
    it('batches multiple deadlines per render at 960 PPQ', () => {
        const { send, advance, ticks } = processor(name, 48000)
        send('start', 200 / 960)
        for (let frame = 0; frame <= 48000; frame += 128) advance(frame)
        expect(ticks).toHaveLength(4801)
    })
})

it('counts underruns without mistaking bursts, drift or suspension for them', () => {
    const { send, advance, messages, clock } = processor('elastic-timing', 48000)
    let frame = 0
    let extra = 0
    const run = (seconds: number) => {
        for (const end = frame + seconds * 48000; frame < end; frame += 128) {
            // Eight quanta render together, on a clock that drifts by 100 ppm.
            clock.wall = Math.floor(frame / 1024) * 1024 / 48 * 1.0001 + extra
            advance(frame)
        }
    }
    const last = () => messages.filter(m => m.event === 'metrics').at(-1)
    send('start')
    run(5)
    expect(last()).toMatchObject({ underruns: 0, lostTimeMs: 0 })
    expect(last().renderJitterMs).toBeGreaterThan(10)
    extra += 700
    send('reset-health')
    run(3)
    expect(last().underruns).toBe(0)
    extra += 40
    run(3)
    expect(last().underruns).toBe(1)
    expect(last().lostTimeMs).toBeCloseTo(40, 0)
    extra += 25
    run(3)
    expect(last().underruns).toBe(2)
    expect(last().lostTimeMs).toBeCloseTo(65, 0)
})

describe('accurate mode', () => {
    // Rendering in bursts, on an audio clock that loses time and runs at its own speed.
    const session = (...nodes: ReturnType<typeof processor>[]) => {
        const state = { frame: 0, lost: 0, speed: 1 }
        return Object.assign(state, { run(seconds: number) {
            for (const end = state.frame + seconds * 48000; state.frame < end; state.frame += 128) {
                nodes[0].clock.wall = Math.floor(state.frame / 1024) * 1024 / 48 * state.speed + state.lost
                nodes.forEach(node => node.advance(state.frame))
            }
        } })
    }
    /** How far the latest tick is from where real time puts it, in milliseconds. */
    const error = ({ ticks, clock }: ReturnType<typeof processor>, period: number, origin = 0) =>
        ticks.at(-1)!.intervals * period - (clock.wall - origin)

    /** The largest correction so far, in seconds. Noise under a millisecond is normal. */
    const corrected = (node: ReturnType<typeof processor>) =>
        Math.max(0, ...node.messages.filter(m => m.event === 'corrected').map(m => Math.abs(m.offset)))

    it.each(['timing', 'elastic-timing'])('makes up a dropout on the %s engine', name => {
        const node = processor(name, 48000)
        const plain = processor(name, 48000, node)
        const run = session(node, plain)
        node.send('start', 20, { accurate: true })
        plain.send('start', 20)
        run.run(5)
        expect(corrected(node)).toBeLessThan(.001)
        run.lost = 400
        run.run(2.1)
        expect(Math.abs(error(node, 20))).toBeLessThan(25)
        expect(error(plain, 20)).toBeLessThan(-370)
        // The ticks missed are skipped, and elapsed time includes them.
        expect(new Set(node.ticks.map(t => t.intervals)).size).toBe(node.ticks.length)
        const { expected, intervals } = node.ticks.at(-1) as any
        expect(expected).toBeCloseTo(intervals * .02, 6)
        expect(plain.messages.some(m => m.event === 'corrected')).toBe(false)
    })
    it('eases out clock drift without a jump', () => {
        const node = processor('timing', 48000)
        const run = session(node)
        run.speed = 1.0002
        node.send('start', 20, { accurate: true })
        run.run(300)
        // Uncorrected, five minutes at 200 ppm is 60 ms.
        expect(Math.abs(error(node, 20))).toBeLessThan(25)
        const times = node.ticks.map(t => t.scheduledContextTimeSeconds)
        const gaps = times.slice(1).map((time, i) => time - times[i])
        expect(node.ticks.at(-1)!.intervals).toBe(node.ticks.length - 1)
        expect(Math.min(...gaps)).toBeGreaterThan(.0194)
    })
    it('does not take a suspension or an idle spell for a dropout', () => {
        const node = processor('timing', 48000)
        const run = session(node)
        node.send('start', 20, { accurate: true })
        run.run(3)
        run.lost += 700
        node.send('reset-health')
        run.run(3)
        node.send('stop')
        run.lost += 300
        run.run(1)
        node.send('start', 20, { accurate: true })
        run.run(3)
        expect(corrected(node)).toBeLessThan(.001)
    })
    it('moves timers on one context together', () => {
        const first = processor('timing', 48000)
        const second = processor('elastic-timing', 48000, first)
        const run = session(first, second)
        first.send('start', 20, { accurate: true })
        run.run(.5)
        second.send('start', 20, { accurate: true, startAt: 0, startEvery: .02 })
        run.run(3)
        run.lost = 130
        run.run(3)
        const totals = [first, second].map(n => n.messages.filter(m => m.event === 'corrected').at(-1).offset)
        expect(totals[0]).toBeCloseTo(.13, 2)
        expect(totals[1]).toBe(totals[0])
        expect(second.ticks.at(-1)!.scheduledContextTimeSeconds)
            .toBeCloseTo(first.ticks.at(-1)!.scheduledContextTimeSeconds, 9)
    })
})

it('preserves fractional beat position through PPQ and swing changes', () => {
    const grid = new PulseGrid(0, { interval: 500 / 24, ppq: 24 })
    grid.drain(0.25, 1)
    grid.update(0.251, { ppq: 96, interval: 500 / 96, swing: 1 })
    expect(grid.next).toBeCloseTo(50 / 192)
    expect(grid.drain(50 / 192, 1)).toHaveLength(2)
})

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
it.each(['timeout', 'rolling', 'interval', 'audio-context'] as const)('checks the %s driver through edits and stop', strategy => {
    vi.useFakeTimers()
    const ids: number[] = []
    vi.stubGlobal('self', { setTimeout, setInterval, clearTimeout, postMessage: (data: any) => {
        if (data.ticks) ids.push(...data.ticks.map((tick: any) => tick.intervals))
    } })
    installTimingDriver(strategy)
    const send = (command: string, interval = 20) => self.onmessage!({ data: { command, interval } } as MessageEvent)
    send('start')
    vi.advanceTimersByTime(35)
    send('update', 40)
    expect(ids).toEqual([0, 1])
    vi.advanceTimersByTime(16)
    expect(ids).toEqual([0, 1, 2])
    send('stop')
    send('update')
    vi.advanceTimersByTime(500)
    expect(ids).toEqual([0, 1, 2])
    self.onmessage!({ data: { command: 'start', interval: 20, startEvery: 1,
        startAt: performance.timeOrigin + performance.now() + 300 } } as MessageEvent)
    vi.advanceTimersByTime(290)
    expect(ids).toHaveLength(3)
    vi.advanceTimersByTime(20)
    expect(ids).toEqual([0, 1, 2, 0])
    send('stop')
})
