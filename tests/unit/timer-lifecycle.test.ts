import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Timer from '../../src/timer'
import { TIMER_TYPE_AUDIO_WORKLET, TIMER_TYPE_SET_INTERVAL } from '../../src/timer-types'
import { getTimer, setTimeBetween, startTimer } from '../../src/timer-global'

class FakeWorker {
    static all: FakeWorker[] = []
    messages: any[] = []
    terminated = false
    onmessage: ((event: { data: any }) => void) | null = null
    constructor(readonly url: string) { FakeWorker.all.push(this) }
    postMessage(data: any) { this.messages.push(data) }
    terminate() { this.terminated = true }
    get start() { return this.messages.find(message => message.command === 'start') }
}

beforeEach(() => {
    FakeWorker.all = []
    vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('engine selection', () => {
    it('falls back to one worker without an audio context', async () => {
        const timer = new Timer({ bpm: 120 })
        await Promise.all([timer.start(), timer.start()])
        expect(FakeWorker.all).toHaveLength(1)
        expect(FakeWorker.all[0].url).toContain('settimeout')
        expect(timer.options.type).toBe('set-timeout')
        expect(timer.metrics).toBeNull()
    })
    it('explains why a requested worklet cannot run', async () => {
        await expect(new Timer({ type: TIMER_TYPE_AUDIO_WORKLET }).start()).rejects.toThrow('needs an AudioContext')
    })
    it('leaves an externally clocked timer without an engine', async () => {
        const timer = new Timer()
        timer.bypass(true)
        await timer.start()
        expect(FakeWorker.all).toHaveLength(0)
        expect(timer.isRunning).toBe(true)
    })
    it('keeps an externally clocked timer running when the engine confirms an earlier stop late', async () => {
        const callback = vi.fn()
        const timer = new Timer({ bpm: 120, type: TIMER_TYPE_SET_INTERVAL })
        await timer.start(callback)
        await timer.stop()
        timer.bypass(true)
        await timer.start()
        FakeWorker.all[0].onmessage?.({ data: { event: 'stopping' } })
        timer.externalTrigger()
        expect(timer.isRunning).toBe(true)
        expect(callback).toHaveBeenCalledOnce()
    })
})

describe('shared grid', () => {
    const start = async (options: object) => {
        const timer = new Timer({ bpm: 120, type: TIMER_TYPE_SET_INTERVAL, ...options })
        await timer.start()
        return { timer, message: FakeWorker.all.at(-1)!.start }
    }
    it('starts at once unless asked to synchronise', async () => {
        const { timer, message } = await start({})
        expect(message.startAt).toBeUndefined()
        expect(timer.getSynchronizationOffset()).toBe(0)
    })
    it.each([['next-tick', 1000 / 48], ['next-beat', 500], ['next-bar', 1500]] as const)('joins at the %s', async (join, every) => {
        const { timer, message } = await start({ sync: { mode: 'local-grid', join, beatsPerBar: 3 } })
        const phase = message.startAt % every
        expect(Math.min(phase, every - phase)).toBeLessThan(0.01)
        expect(message.startEvery * 1000).toBeCloseTo(every)
        expect(timer.getSynchronizationOffset()).toBeLessThanOrEqual(every)
    })
    it('keeps each timer on its own epoch, including one in the future', async () => {
        vi.useFakeTimers({ now: 1_700_000_000_000 })
        const first = start({ sync: { mode: 'system-epoch-grid', referenceEpochMs: 1_700_000_000_123, join: 'next-beat' } })
        const second = start({ sync: { mode: 'system-epoch-grid', referenceEpochMs: 50, join: 'next-beat' } })
        expect((await first).timer.getSynchronizationOffset()).toBeCloseTo(123)
        expect((await second).timer.getSynchronizationOffset()).toBeCloseTo(50)
    })
    it('discards the wait when stopped before the first beat', async () => {
        const { timer } = await start({ synch: true })
        let now = 1000
        timer.getNow = () => now
        const worker = FakeWorker.all.at(-1)!
        worker.onmessage!({ data: { event: 'starting', time: 0, delay: 1.5 } })
        expect(timer.isRunning).toBe(true)
        expect(timer.startTime).toBe(2500)
        now = 1200
        await timer.stop()
        await timer.start()
        now = 5000
        worker.onmessage!({ data: { event: 'starting', time: 0, delay: 0 } })
        expect(timer.startTime).toBe(5000)
    })
})

describe('accurate mode', () => {
    const run = async (accurate?: boolean) => {
        const timer = new Timer({ bpm: 120, divisions: 4, type: TIMER_TYPE_SET_INTERVAL, accurate })
        const seen: number[][] = []
        await timer.start(event => seen.push([event.bar, event.divisionsElapsed]))
        const worker = FakeWorker.all.at(-1)!
        worker.onmessage!({ data: { event: 'starting', time: 0 } })
        // The engine skips intervals 2 to 8 in a stall.
        for (const intervals of [0, 1, 9]) worker.onmessage!({ data: { event: 'tick', intervals, time: intervals / 8 } })
        return { message: worker.start, last: seen.at(-1) }
    }
    it('is off by default', async () => {
        const { message, last } = await run()
        expect(message.accurate).toBe(false)
        expect(last).toEqual([0, 3])
    })
    it('keeps the bar count through skipped ticks', async () => {
        const { message, last } = await run(true)
        expect(message.accurate).toBe(true)
        expect(last).toEqual([2, 2])
    })
})

describe('destroy', () => {
    it('terminates the engine once and refuses to restart', async () => {
        const timer = new Timer({ type: TIMER_TYPE_SET_INTERVAL })
        await timer.start(() => {})
        await Promise.all([timer.destroy(), timer.destroy()])
        expect(FakeWorker.all[0].terminated).toBe(true)
        expect(timer.isRunning).toBe(false)
        expect(timer.callback).toBeUndefined()
        await expect(timer.start()).rejects.toThrow('destroyed')
    })
    it('wins over a start that is still loading', async () => {
        const timer = new Timer()
        const starting = timer.start()
        await timer.destroy()
        await expect(starting).rejects.toThrow('destroyed')
        expect(FakeWorker.all.every(worker => worker.terminated)).toBe(true)
    })
})

it('uses milliseconds between callbacks for the shared timer', () => {
    startTimer(() => {}, 1000)
    expect(getTimer()!.period).toBeCloseTo(1000)
    setTimeBetween(40)
    expect(getTimer()!.period).toBeCloseTo(40)
})
