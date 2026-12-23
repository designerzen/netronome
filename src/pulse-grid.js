// Self-contained for both module workers and Blob worklets.
// Times are seconds, position is in quarter notes.
export class PulseGrid {
    constructor(now, options) {
        this.anchor = now
        this.position = this.index = this.count = 0
        this.ppq = options.ppq ?? 24
        this.swing = options.swing ?? 0
        this.period = options.interval / 1000
    }

    /** When to begin. A join point that has already passed moves on to the next one. */
    static startTime(now, { startAt, startEvery }) {
        if (!Number.isFinite(startAt)) return now
        if (startAt >= now || !(startEvery > 0)) return Math.max(now, startAt)
        return startAt + Math.ceil((now - startAt) / startEvery) * startEvery
    }

    positionAt(now) {
        return this.position + (now - this.anchor) / (this.period * this.ppq)
    }

    update(now, options) {
        // Before the first beat there is no phase to keep. Hold the start time.
        if (now < this.anchor) now = this.anchor
        this.position = this.positionAt(now)
        this.anchor = now
        if (options.ppq && options.ppq !== this.ppq) {
            this.ppq = options.ppq
            if (this.count) this.index = Math.floor(this.position * this.ppq + 1e-8) + 1
        }
        this.period = options.interval / 1000
        this.swing = options.swing ?? this.swing
    }

    /** Bring every later tick forward, as if the grid had begun this much sooner. */
    shift(seconds) {
        this.anchor -= seconds
    }

    get next() {
        return this.anchor + (this.index + (this.index % 2 ? this.swing : 0)
            - this.position * this.ppq) * this.period
    }

    drain(now, maxAge) {
        if (!(this.period > 0) || this.next > now + 1e-9) return
        // Resume at the live grid after a stall. Retain the gap in sequence numbers.
        if (this.next < now - maxAge) {
            const skipped = Math.max(0, Math.floor(this.positionAt(now) * this.ppq) - this.index)
            this.index += skipped
            this.count += skipped
        }
        const ticks = []
        while (this.next <= now + 1e-9 && ticks.length < 512) {
            ticks.push({ intervals: this.count++, scheduled: this.next })
            this.index++
        }
        return ticks
    }
}
