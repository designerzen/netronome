import { PulseGrid } from '../pulse-grid.js'
import { CMD_START, CMD_STOP, CMD_UPDATE, EVENT_STARTING, EVENT_STOPPING, EVENT_TICK } from '../timer-event-types'

/** One clock and message protocol, with selectable browser wake-up strategies. */
export function installTimingDriver(strategy: 'interval' | 'timeout' | 'rolling' | 'audio-context') {
    let grid: PulseGrid | undefined
    let start = 0
    let handle: number | undefined
    let interval = 250
    let quantumMs = 0
    const now = () => performance.now() / 1000
    function emit(time: number) {
        if (!grid) return
        const batch = grid.drain(time, Math.max(0.05, grid.period * 4))
        if (batch?.length) self.postMessage({ event: EVENT_TICK, time: time - start,
            ticks: batch.map(({ intervals, scheduled }) => ({ intervals, expected: scheduled - start })) })
    }
    function arm() {
        if (!grid) return
        const delay = Math.max(0, (grid.next - now()) * 1000)
        if (strategy === 'rolling' || strategy === 'timeout') {
            handle = self.setTimeout(() => { emit(now()); arm() }, strategy === 'rolling' ? 0 : delay)
        } else {
            // The first wait may be fractional after an edit.
            handle = self.setTimeout(() => {
                if (!grid) return
                emit(now())
                // The audio-context fallback polls at the nominal render cadence.
                const wakeMs = quantumMs || grid.period * 1000
                handle = self.setInterval(() => emit(now()), Math.max(1, wakeMs))
            }, Math.ceil(delay))
        }
    }
    self.onmessage = ({ data }) => {
        const time = now()
        if (data.command === CMD_STOP) {
            self.clearTimeout(handle)
            self.postMessage({ event: EVENT_STOPPING, time: time - start, intervals: grid?.count ?? 0 })
            grid = undefined
        } else if (data.command === CMD_START && !grid) {
            quantumMs = strategy === 'audio-context' && data.sampleRate ? 128000 / data.sampleRate : 0
            interval = data.interval || 250
            // Page and worker clocks have different origins, so startAt arrives as Unix milliseconds.
            start = PulseGrid.startTime(time, { startEvery: data.startEvery,
                startAt: data.startAt === undefined ? undefined : (data.startAt - performance.timeOrigin) / 1000 })
            grid = new PulseGrid(start, { ...data, interval })
            self.postMessage({ event: EVENT_STARTING, time: 0, delay: start - time })
            emit(time)
            arm()
        } else if (grid && data.command === CMD_UPDATE) {
            self.clearTimeout(handle)
            emit(time)
            interval = data.interval || interval
            grid.update(time, { ...data, interval })
            arm()
        }
    }
}
