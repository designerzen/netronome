// Adds render health to the shared processor.
class ElasticTimingAudioWorkletProcessor extends TimingProcessor {
    command(data) {
        if (data.command === 'start' && !this.grid) {
            this.underruns = this.lostTimeMs = 0
            this.resetHealth()
        }
        if (data.command === 'reset-health') this.resetHealth()
        super.command(data)
    }

    resetHealth() {
        this.baseline = undefined
        this.gap = new ClockGap()
    }

    measure() {
        const window = this.gap.sample()
        if (!window) return
        const lost = window.low - (this.baseline ?? window.low)
        if (lost > DROPOUT_MS) {
            this.underruns++
            this.lostTimeMs += lost
        }
        // Follow the slow drift between the two clocks.
        this.baseline = window.low
        this.port.postMessage({ event: 'metrics', underruns: this.underruns,
            lostTimeMs: this.lostTimeMs, renderJitterMs: window.high - window.low })
    }

    process(inputs, outputs) {
        if (this.grid) this.measure()
        return super.process(inputs, outputs)
    }
}
registerProcessor('elastic-timing-processor', ElasticTimingAudioWorkletProcessor)
