// The audio clock runs ahead of playback by leadSeconds. Each render drains
// the previous block, even when many swung pulses share the same deadline.
class NetworkTimingProcessor extends AudioWorkletProcessor {
    states = []
    revision = -1
    leadSeconds = 0.1
    previousTime = -Infinity
    correction = 0

    constructor() {
        super()
        this.port.onmessage = ({ data }) => {
            if (data.type === 'clear') {
                this.states = []
                this.revision = -1
                this.previousTime = -Infinity
            } else if (data.type === 'timeline') {
                const before = this.states.find(s => s.revision === this.revision)
                const after = data.states.find(s => s.revision === this.revision)
                // Follow clock corrections gradually during playback. Apply the
                // same shift to a queued change so both sides share one boundary.
                const delta = before && after ? before.audioTime + this.correction - after.audioTime : 0
                this.correction = Math.abs(delta) <= 0.25 ? delta : 0
                this.states = data.states
                this.leadSeconds = data.leadSeconds ?? 0.1
            }
        }
    }

    process(_inputs, outputs) {
        const frames = outputs?.[0]?.[0]?.length ?? 128
        const earliest = currentTime - 2 * frames / sampleRate
        const resumed = this.previousTime < earliest - 1e-8 && this.previousTime !== -Infinity
        this.previousTime = currentTime
        const step = frames / sampleRate * .02
        this.correction -= Math.max(-step, Math.min(step, this.correction))
        for (let i = 0; i < this.states.length; i++) {
            const state = this.states[i]
            const anchor = state.audioTime + this.correction
            const end = (this.states[i + 1]?.audioTime ?? Infinity) + this.correction
            if (anchor > currentTime) break
            if (end <= earliest || state.revision < this.revision) continue
            const gap = 60 / (state.bpm * state.divisions)
            const origin = state.position * state.divisions
            const changed = this.revision !== state.revision
            if (changed || resumed) {
                // Seek directly on late join or resume, without replaying missed beats.
                const from = Math.max(anchor, resumed ? currentTime : earliest)
                this.next = Math.max(0, Math.ceil(origin + (from - anchor) / gap - 1e-7) - 1)
                if (changed) {
                    this.revision = state.revision
                    this.port.postMessage({ state, scheduledContextTimeSeconds: anchor + this.leadSeconds })
                }
            }
            if (!state.playing) continue
            // A clock estimate may jump forward while retaining the same revision.
            this.next = Math.max(this.next, Math.floor(origin + (earliest - anchor) / gap) - 1)
            const cutoff = Math.max(anchor, resumed ? currentTime : earliest) - 1e-8
            let ticks
            while (Number.isSafeInteger(this.next)) {
                const scheduled = anchor + (this.next - origin + (this.next % 2 ? state.swing : 0)) * gap
                if (scheduled > currentTime + 1e-8 || scheduled >= end - 1e-8) break
                const tick = this.next++
                if (scheduled < cutoff) continue
                ticks ??= []
                ticks.push({ tick, scheduledContextTimeSeconds: scheduled + this.leadSeconds })
            }
            if (ticks) this.port.postMessage({ state, ticks, contextTimeSeconds: currentTime, audioFrame: currentFrame, sampleRate })
        }
        return true
    }
}
registerProcessor('netronome-network-timing', NetworkTimingProcessor)
