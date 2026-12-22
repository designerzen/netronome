import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { PulseGrid } from '../../src/pulse-grid.js'
import { installTimingDriver } from '../../src/workers/timing-driver'

function processor(name: string, sampleRate: number) {
    const ticks: { intervals: number; scheduledContextTimeSeconds: number }[] = []
    let Processor: any
    const context = vm.createContext({ PulseGrid, sampleRate, currentTime: 0, currentFrame: 0,
        AudioWorkletProcessor: class { port = { postMessage: (data: any) => { if (data.ticks) ticks.push(...data.ticks) } } },
        registerProcessor: (_: string, ctor: any) => { Processor = ctor } })
    for (const file of ['timing-base.js', name + '.audioworklet-processor.js']) {
        vm.runInContext(readFileSync(new URL('../../src/worklets/' + file, import.meta.url), 'utf8'), context)
    }
    const node = new Processor()
    return { ticks, send: (command: string, interval = 20) => node.port.onmessage({ data: { command, interval } }),
        advance(frame: number) { context.currentFrame = frame; context.currentTime = frame / sampleRate; node.process([], []) } }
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
    it('batches multiple deadlines per render at 960 PPQ', () => {
        const { send, advance, ticks } = processor(name, 48000)
        send('start', 200 / 960)
        for (let frame = 0; frame <= 48000; frame += 128) advance(frame)
        expect(ticks).toHaveLength(4801)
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
})
