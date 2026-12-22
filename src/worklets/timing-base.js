// PulseGrid and this class are prepended to both processor modules.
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
                this.startTime = currentTime
                this.interval = data.interval ?? 250
                this.accurate = data.accurateTiming
                this.grid = new PulseGrid(currentTime, { ...data, interval: this.interval })
                this.port.postMessage({ event: 'starting', time: 0, intervals: 0 })
                this.emitTicks()
                break
            case 'stop':
                this.port.postMessage({ event: 'stopping', time: currentTime - this.startTime,
                    intervals: this.grid?.count ?? 0 })
                this.grid = undefined
                break
            case 'adjust-drift':
            case 'update':
                if (!this.grid) break
                this.emitTicks()
                this.interval = data.interval ?? this.interval
                if (data.command === 'adjust-drift') this.drift = data.drift
                const correction = this.accurate ? (this.drift ?? 0) * 100 : 0
                this.grid.update(currentTime, { ...data, interval: Math.max(0.01, this.interval - correction) })
                break
        }
    }

    emitTicks(frames = 128) {
        const batch = this.grid?.drain(currentTime, Math.max(2 * frames / sampleRate, this.grid.period * 4))
        if (!batch?.length) return
        this.port.postMessage({ event: 'tick', time: currentTime - this.startTime,
            contextTimeSeconds: currentTime, audioFrame: currentFrame, sampleRate,
            ticks: batch.map(({ intervals, scheduled }) => ({ intervals,
                scheduledContextTimeSeconds: scheduled, expected: scheduled - this.startTime })) })
        return true
    }

    process(inputs, outputs) {
        for (let i = 0; i < Math.min(inputs.length, outputs.length); i++) {
            for (let ch = 0; ch < Math.min(inputs[i].length, outputs[i].length); ch++) {
                outputs[i][ch].set(inputs[i][ch])
            }
        }
        this.emitTicks(outputs[0]?.[0]?.length)
        return true
    }
}
