import { describe, it, expect, vi, afterEach } from 'vitest'
import { Transport, type TransportEvent } from '../../src/transport'

describe('audio scheduling', () => {
    afterEach(() => vi.useRealTimers())
    it('uses audio seconds, coalesces next-bar edits and unsubscribes', async () => {
        vi.useFakeTimers()
        const context = { currentTime: 0, state: 'running' } as AudioContext
        const transport = new Transport({ context, timeSignature: [3, 4], ppq: 96 })
        const events: TransportEvent[] = []
        const remove = transport.schedule('8n', e => events.push(e))
        await transport.start()
        transport.setTempo(60, { at: 'next-bar' })
        transport.setPPQ(48)
        for (let i = 1; i <= 81; i++) {
            Object.assign(context, { currentTime: i / 40 })
            vi.advanceTimersByTime(25)
        }
        expect(events).toHaveLength(8)
        expect(events[6]).toMatchObject({ bar: 1, beat: 0, bpm: 60, ppq: 48 })
        expect(events[6].audioTime).toBeCloseTo(1.6)
        expect(events[7].audioTime).toBeCloseTo(2.1)
        remove()
        Object.assign(context, { currentTime: 5 })
        vi.advanceTimersByTime(25)
        expect(events).toHaveLength(8)
        await transport.destroy()
        expect(vi.getTimerCount()).toBe(0)
    })
    it('schedules swung eighths ahead while notifying the UI only at playback', async () => {
        vi.useFakeTimers()
        const context = { currentTime: 0, state: 'running' } as AudioContext
        const transport = new Transport({ context, ppq: 96, swing: .4 })
        const scheduled: number[] = []
        const beat = vi.fn()
        transport.onBeat(beat)
        transport.schedule('8n', e => scheduled.push(e.audioTime))
        await transport.start()
        expect(scheduled).toEqual([.1])
        expect(beat).not.toHaveBeenCalled()
        for (let i = 1; i <= 20; i++) {
            Object.assign(context, { currentTime: i / 40 })
            vi.advanceTimersByTime(25)
        }
        expect(beat).toHaveBeenCalledTimes(1)
        expect(scheduled[1]).toBeCloseTo(.45)
        expect(scheduled[2]).toBeCloseTo(.6)
        await transport.destroy()
    })
    it('reports each skipped note once after a stall', async () => {
        vi.useFakeTimers()
        const context = { currentTime: 0, state: 'running' } as AudioContext
        const transport = new Transport({ context, ppq: 96 })
        const played: number[] = []
        const dropped = vi.fn()
        transport.schedule('8n', e => played.push(e.position))
        transport.schedule('4n', () => {})
        const unsubscribe = transport.onDropped(dropped)
        await transport.start()
        expect(played).toEqual([0])
        // Playback began at 0.1 s, so position 3.8 is due at 2 s.
        Object.assign(context, { currentTime: 2 })
        vi.advanceTimersByTime(25)
        expect(played).toEqual([0, 4])
        expect(dropped).toHaveBeenCalledTimes(1)
        // Seven eighths and three quarters, ending at the first tick that is still on time.
        expect(dropped.mock.calls[0][0]).toMatchObject({ notes: 10, to: expect.closeTo(3.8, 1) })
        vi.advanceTimersByTime(25)
        expect(dropped).toHaveBeenCalledTimes(1)
        unsubscribe()
        Object.assign(context, { currentTime: 6 })
        vi.advanceTimersByTime(25)
        expect(dropped).toHaveBeenCalledTimes(1)
        await transport.destroy()
    })
    it('rejects invalid grids', () => {
        expect(() => new Transport({ bpm: 0 })).toThrow()
        expect(() => new Transport({ ppq: 1, timeSignature: [6, 8] })).toThrow()
    })
})
