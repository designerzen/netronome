// PulseGrid and this file are prepended to both processor modules.
const DROPOUT_MS = 5

// The gap between wall time and the audio clock, in milliseconds. A dropout stops the
// audio clock, so the gap steps up and stays up. Rendering happens in bursts, which is
// why only the smallest gap in each second is compared.
class ClockGap {
    constructor() {
        this.open()
    }

    open() {
        this.low = Infinity
        this.high = -Infinity
        this.end = currentTime + 1
    }

    /** Returns the extremes once a second. */
    sample() {
        const gap = Date.now() - currentTime * 1000
        this.low = Math.min(this.low, gap)
        this.high = Math.max(this.high, gap)
        if (currentTime < this.end) return
        const { low, high } = this
        this.open()
        return { low, high }
    }
}

// Accurate timers on one context share this, so they are corrected by the same amount
// in the same render. The two processor modules share a global scope.
const wall = globalThis.netronomeWall ??= { offset: 0, time: -Infinity }

function resetWall() {
    wall.gap = new ClockGap()
    wall.reference = undefined
}

/** Seconds that accurate grids have moved forward so far to follow wall time. */
function followWall() {
    if (wall.time === currentTime) return wall.offset
    // Nothing was measuring, so there is no reference to compare with.
    if (currentTime - wall.time > 0.1) resetWall()
    wall.time = currentTime
    const window = wall.gap.sample()
    if (window) {
        wall.reference ??= window.low
        const error = window.low - wall.reference
        // Make up a dropout at once. Ease out the rest, which is clock drift and noise.
        const shift = Math.abs(error) > DROPOUT_MS ? error : error / 10
        wall.reference += shift
        wall.offset += shift / 1000
    }
    return wall.offset
}

class TimingProcessor extends AudioWorkletProcessor {
    constructor() {
        super()
        this.port.onmessage = ({ data }) => this.command(data)
        this.port.postMessage({ event: 'ready' })
    }

    command(data) {
        switch (data.command) {
            case 'start':
                if (this.grid) break
                this.startTime = PulseGrid.startTime(currentTime, data)
                this.interval = data.interval ?? 250
                this.grid = new PulseGrid(this.startTime, { ...data, interval: this.interval })
                this.followed = data.accurate ? followWall() : undefined
                this.port.postMessage({ event: 'starting', time: 0, intervals: 0,
                    delay: this.startTime - currentTime, offset: this.followed })
                this.emitTicks()
                break
            case 'stop':
                this.port.postMessage({ event: 'stopping', time: currentTime - this.startTime,
                    intervals: this.grid?.count ?? 0 })
                this.grid = undefined
                break
            case 'update':
                if (!this.grid) break
                this.emitTicks()
                this.interval = data.interval ?? this.interval
                this.grid.update(currentTime, { ...data, interval: this.interval })
                break
            // Wall time also runs ahead while the context is suspended.
            case 'reset-health':
                resetWall()
                break
            case 'terminate':
                this.grid = undefined
                this.terminated = true
                this.port.close()
                break
        }
    }

    correct() {
        const offset = followWall()
        const shift = offset - this.followed
        if (!shift) return
        this.followed = offset
        this.grid.shift(shift)
        this.startTime -= shift
        this.port.postMessage({ event: 'corrected', shift, offset })
    }

    emitTicks(frames = 128) {
        const batch = this.grid?.drain(currentTime, Math.max(2 * frames / sampleRate, this.grid.period * 4))
        if (!batch?.length) return
        this.port.postMessage({ event: 'tick', time: currentTime - this.startTime,
            contextTimeSeconds: currentTime, audioFrame: currentFrame, sampleRate,
            ticks: batch.map(({ intervals, scheduled }) => ({ intervals,
                scheduledContextTimeSeconds: scheduled, expected: scheduled - this.startTime })) })
    }

    process(inputs, outputs) {
        for (let i = 0; i < Math.min(inputs.length, outputs.length); i++) {
            for (let ch = 0; ch < Math.min(inputs[i].length, outputs[i].length); ch++) {
                outputs[i][ch].set(inputs[i][ch])
            }
        }
        if (this.grid && this.followed !== undefined) this.correct()
        this.emitTicks(outputs[0]?.[0]?.length)
        // Returning true keeps a disconnected node rendering until the context closes.
        return !this.terminated
    }
}
