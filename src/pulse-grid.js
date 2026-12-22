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

    positionAt(now) {
        return this.position + (now - this.anchor) / (this.period * this.ppq)
    }

    update(now, options) {
        this.position = this.positionAt(now)
        this.anchor = now
        if (options.ppq && options.ppq !== this.ppq) {
            this.ppq = options.ppq
            this.index = Math.floor(this.position * this.ppq + 1e-8) + 1
        }
        this.period = options.interval / 1000
        this.swing = options.swing ?? this.swing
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
