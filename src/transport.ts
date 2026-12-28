import { DEFAULT_PPQ, isPPQ } from './ppq'

export interface TransportOptions {
    context?: AudioContext
    bpm?: number
    ppq?: number
    timeSignature?: readonly [number, number]
    swing?: number
    lookaheadMs?: number
}
export interface TransportEvent {
    /** Absolute AudioContext seconds. Pass directly to AudioScheduledSourceNode.start(). */
    audioTime: number
    /** Zero-based bar and beat. Beat can be fractional. */
    bar: number
    beat: number
    position: number
    bpm: number
    ppq: number
}
/** Notes skipped because the page stalled for longer than the lookahead. */
export interface TransportDrop {
    /** Scheduled callbacks that never ran, across all subscriptions. */
    notes: number
    /** Skipped span in quarter notes, from inclusive to exclusive. */
    from: number
    to: number
}
export type NoteValue = '1n' | '2n' | '4n' | '8n' | '16n' | '32n' | '64n'
type Edit = Partial<Pick<TransportEvent, 'bpm' | 'ppq'>> & { swing?: number }
type When = { at?: 'next-bar' | 'next-tick' }

function check(edit: Edit) {
    if (edit.bpm !== undefined && !(edit.bpm >= 10 && edit.bpm <= 300)) throw new RangeError('BPM must be 10–300')
    if (edit.ppq !== undefined && !isPPQ(edit.ppq)) throw new RangeError('Invalid PPQ')
    if (edit.swing !== undefined && !(edit.swing >= 0 && edit.swing <= 1)) throw new RangeError('Swing must be 0–1')
}

/** Schedules ahead on the audio clock. Already dispatched events are immutable. */
export class Transport {
    readonly context: AudioContext
    readonly lookaheadMs: number
    private readonly ownsContext: boolean
    private readonly beatLength: number
    private readonly barLength: number
    private settings: Required<Edit>
    private pending?: { position: number; edit: Edit }
    private listeners: { length: number; callback: (event: TransportEvent) => void; active: boolean }[] = []
    private observers = new Set<(event: TransportEvent) => void>()
    private dropObservers = new Set<(drop: TransportDrop) => void>()
    private notifications: TransportEvent[] = []
    private timer?: ReturnType<typeof setInterval>
    private position = 0
    private time = 0
    private generation = 0

    constructor(options: TransportOptions = {}) {
        const [beats, unit] = options.timeSignature ?? [4, 4]
        if (!Number.isInteger(beats) || beats < 1 || ![1, 2, 4, 8, 16, 32].includes(unit)) throw new RangeError('Invalid time signature')
        this.beatLength = 4 / unit
        this.barLength = beats * this.beatLength
        this.lookaheadMs = options.lookaheadMs ?? 100
        if (!(this.lookaheadMs >= 10 && this.lookaheadMs <= 2000)) throw new RangeError('Lookahead must be 10–2000 ms')
        this.settings = { bpm: options.bpm ?? 120, ppq: options.ppq ?? DEFAULT_PPQ, swing: options.swing ?? 0 }
        check(this.settings)
        this.checkGrid(this.settings.ppq)
        this.ownsContext = !options.context
        this.context = options.context ?? new AudioContext()
    }

    private checkGrid(ppq: number) {
        if (![this.beatLength, ...Array.from(this.listeners, l => l.length)].every(length => Number.isInteger(length * ppq)))
            throw new RangeError('Choose a PPQ that represents all scheduled note values and beats')
    }

    schedule(note: NoteValue, callback: (event: TransportEvent) => void): () => void {
        const length = 4 / Number.parseInt(note, 10)
        if (!/^(1|2|4|8|16|32|64)n$/.test(note) || !Number.isInteger(length * this.settings.ppq)
            || !Number.isInteger(length * (this.pending?.edit.ppq ?? this.settings.ppq))) throw new RangeError('Unsupported note for this PPQ')
        // Keep the current pulse's list stable without copying it on every tick.
        const listener = { length, callback, active: true }
        this.listeners = [...this.listeners, listener]
        return () => {
            if (!listener.active) return
            listener.active = false
            this.listeners = this.listeners.filter(item => item !== listener)
        }
    }

    /** Best-effort UI updates at playback time, separate from scheduling callbacks. */
    onBeat(callback: (event: TransportEvent) => void): () => void {
        this.observers.add(callback)
        return () => { this.observers.delete(callback) }
    }

    /**
     * Called once after a stall that skipped notes. Late notes are never played.
     * Raise lookaheadMs if this fires.
     */
    onDropped(callback: (drop: TransportDrop) => void): () => void {
        this.dropObservers.add(callback)
        return () => { this.dropObservers.delete(callback) }
    }

    setTempo(bpm: number, when?: When) { this.edit({ bpm }, when) }
    setSwing(swing: number, when?: When) { this.edit({ swing }, when) }
    setPPQ(ppq: number) { this.edit({ ppq }, { at: 'next-bar' }) }

    private edit(edit: Edit, { at = 'next-tick' }: When = {}) {
        check(edit)
        if (edit.ppq !== undefined) this.checkGrid(edit.ppq)
        if (this.timer !== undefined && at === 'next-bar') {
            const position = Math.max(1, Math.ceil(this.position / this.barLength - 1e-8)) * this.barLength
            this.pending = { position, edit: { ...this.pending?.edit, ...edit } }
        } else {
            Object.assign(this.settings, edit)
        }
    }

    async start() {
        if (this.timer !== undefined) return
        const generation = ++this.generation
        if (this.context.state === 'suspended') await this.context.resume()
        if (generation !== this.generation) return
        if (this.context.state === 'closed') throw new Error('Audio context is closed')
        this.position = 0
        this.time = this.context.currentTime + this.lookaheadMs / 1000
        this.timer = setInterval(() => this.pump(), Math.min(25, this.lookaheadMs / 3))
        this.pump()
    }

    private pump() {
        const generation = this.generation
        const now = this.context.currentTime
        const end = now + this.lookaheadMs / 1000
        let from: number | undefined
        while (this.timer !== undefined && this.time <= end + 1e-9) {
            if (this.pending && this.position >= this.pending.position - 1e-8) {
                Object.assign(this.settings, this.pending.edit)
                this.pending = undefined
            }
            const { ppq, bpm, swing } = this.settings
            const gap = 60 / bpm / ppq
            const tick = Math.round(this.position * ppq)
            // A whole quarter always consumes exactly 60 / bpm, including swing.
            // Skip whole quarters on recovery without crossing a pending bar edit.
            const quarters = Math.min(Math.floor((now - this.time) * bpm / 60) - 1,
                this.pending ? Math.floor(this.pending.position - this.position) : Infinity)
            if (quarters > 0) {
                from ??= this.position
                this.position += quarters
                this.time += quarters * 60 / bpm
                continue
            }
            const position = tick / ppq
            const bar = Math.floor(position / this.barLength + 1e-8)
            const beat = (position - bar * this.barLength) / this.beatLength
            const audioTime = this.time
            // Stretch the first eighth and shorten the second by the same amount.
            // Interpolate the pulse crossing the midpoint for odd PPQ.
            const phase = tick % ppq
            const delay = (i: number) => Math.min(i, ppq - i) * swing
            this.position = (tick + 1) / ppq
            this.time += gap * (1 + delay(phase + 1) - delay(phase))
            if (audioTime < now - 1e-9) {
                from ??= position
                continue
            }
            const listeners = this.listeners
            // Account for the skipped span before any on-time callback can unsubscribe.
            if (from !== undefined) {
                this.reportDrop(from, position)
                if (generation !== this.generation) return
                from = undefined
            }
            const event = { audioTime, bar, beat, position, bpm, ppq }
            if (this.observers.size && tick % (this.beatLength * ppq) === 0) this.notifications.push(event)
            for (const { length, callback, active } of listeners) {
                if (!active || tick % (length * ppq) !== 0) continue
                callback(event)
                if (generation !== this.generation) return
            }
        }
        if (from !== undefined) {
            this.reportDrop(from, this.position)
            if (generation !== this.generation) return
        }
        // Coalesce stale visual notifications after a stall.
        let latest: TransportEvent | undefined
        while (this.notifications.length && this.notifications[0].audioTime <= now + 1e-9)
            latest = this.notifications.shift()
        if (latest) for (const callback of [...this.observers]) {
            if (this.observers.has(callback)) callback(latest)
            if (generation !== this.generation) return
        }
    }

    private reportDrop(from: number, to: number) {
        let notes = 0
        for (const { length } of this.listeners)
            notes += Math.ceil(to / length - 1e-8) - Math.ceil(from / length - 1e-8)
        const generation = this.generation
        if (notes) for (const callback of [...this.dropObservers]) {
            if (this.dropObservers.has(callback)) callback({ notes, from, to })
            if (generation !== this.generation) return
        }
    }

    stop() {
        this.generation++
        this.notifications.length = 0
        clearInterval(this.timer)
        this.timer = undefined
        this.pending = undefined
    }

    async destroy() {
        this.stop()
        this.listeners = []
        this.observers.clear()
        this.dropObservers.clear()
        if (this.ownsContext && this.context.state !== 'closed') await this.context.close()
    }
}
