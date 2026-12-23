export interface TransportOptions {
    context?: AudioContext;
    bpm?: number;
    ppq?: number;
    timeSignature?: readonly [number, number];
    swing?: number;
    lookaheadMs?: number;
}
export interface TransportEvent {
    /** Absolute AudioContext seconds. Pass directly to AudioScheduledSourceNode.start(). */
    audioTime: number;
    /** Zero-based bar and beat. Beat can be fractional. */
    bar: number;
    beat: number;
    position: number;
    bpm: number;
    ppq: number;
}
/** Notes skipped because the page stalled for longer than the lookahead. */
export interface TransportDrop {
    /** Scheduled callbacks that never ran, across all subscriptions. */
    notes: number;
    /** Skipped span in quarter notes, from inclusive to exclusive. */
    from: number;
    to: number;
}
export type NoteValue = '1n' | '2n' | '4n' | '8n' | '16n' | '32n' | '64n';
type When = {
    at?: 'next-bar' | 'next-tick';
};
/** Schedules ahead on the audio clock. Already dispatched events are immutable. */
export declare class Transport {
    readonly context: AudioContext;
    readonly lookaheadMs: number;
    private readonly ownsContext;
    private readonly beatLength;
    private readonly barLength;
    private settings;
    private pending?;
    private listeners;
    private observers;
    private dropObservers;
    private notifications;
    private timer?;
    private position;
    private time;
    private generation;
    constructor(options?: TransportOptions);
    private checkGrid;
    schedule(note: NoteValue, callback: (event: TransportEvent) => void): () => void;
    /** Best-effort UI updates at playback time, separate from scheduling callbacks. */
    onBeat(callback: (event: TransportEvent) => void): () => void;
    /**
     * Called once after a stall that skipped notes. Late notes are never played.
     * Raise lookaheadMs if this fires.
     */
    onDropped(callback: (drop: TransportDrop) => void): () => void;
    setTempo(bpm: number, when?: When): void;
    setSwing(swing: number, when?: When): void;
    setPPQ(ppq: number): void;
    private edit;
    start(): Promise<void>;
    private pump;
    private reportDrop;
    stop(): void;
    destroy(): Promise<void>;
}
export {};
//# sourceMappingURL=transport.d.ts.map