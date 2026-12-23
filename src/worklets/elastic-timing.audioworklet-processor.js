// Adds render health to the shared processor. An underrun stops the audio clock
// while wall time carries on, so the smallest gap between them steps up and stays up.
// Rendering happens in bursts, which is why only the minimum per window is compared.
const WINDOW_SECONDS = 1
const UNDERRUN_MS = 5

class ElasticTimingAudioWorkletProcessor extends TimingProcessor {
    command(data) {
        if (data.command === 'start' && !this.grid) {
            this.underruns = this.lostTimeMs = 0
            this.resetHealth()
        }
        // Wall time also runs ahead while the context is suspended.
        if (data.command === 'reset-health') this.resetHealth()
        super.command(data)
    }

    resetHealth() {
        this.baseline = undefined
        this.openWindow()
    }

    openWindow() {
        this.low = Infinity
        this.high = -Infinity
        this.windowEnd = currentTime + WINDOW_SECONDS
    }

    measure() {
        const gap = Date.now() - currentTime * 1000
        this.low = Math.min(this.low, gap)
        this.high = Math.max(this.high, gap)
        if (currentTime < this.windowEnd) return
        const lost = this.low - (this.baseline ?? this.low)
        if (lost > UNDERRUN_MS) {
            this.underruns++
            this.lostTimeMs += lost
        }
        // Follow the slow drift between the two clocks.
        this.baseline = this.low
        this.port.postMessage({ event: 'metrics', underruns: this.underruns,
            lostTimeMs: this.lostTimeMs, renderJitterMs: this.high - this.low })
        this.openWindow()
    }

    process(inputs, outputs) {
        if (this.grid) this.measure()
        return super.process(inputs, outputs)
    }
}
registerProcessor('elastic-timing-processor', ElasticTimingAudioWorkletProcessor)
