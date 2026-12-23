import type { RenderMetrics } from '../timer-interfaces';
/**
 * The standard timing worklet plus render health. It compares the audio clock with
 * wall time to detect underruns, so it needs neither SharedArrayBuffer nor a helper worker.
 */
type ElasticTimingMessage = Partial<RenderMetrics> & {
    command?: string;
    event?: string;
    interval?: number;
    time?: number;
};
/**
 * Create and initialize the elastic timing worklet
 * @param {AudioContext} context
 * @returns A new ElasticTimingAudioWorkletNode instance
 */
export declare const createElasticTimingWorklet: (context: AudioContext) => Promise<ElasticTimingAudioWorkletNode>;
/**
 * Gateway to the elastic timing AudioWorkletProcessor
 */
export default class ElasticTimingAudioWorkletNode extends AudioWorkletNode {
    #private;
    onmessage?: (event: MessageEvent<ElasticTimingMessage>) => void;
    onmetrics?: (metrics: RenderMetrics) => void;
    constructor(audioContext: AudioContext);
    /**
     * Pass message to Processor Worklet
     */
    postMessage(data: ElasticTimingMessage): void;
    start(interval?: number): void;
    stop(): void;
    update(interval: number): void;
    /**
     * Render health since the timer last started. Updates once a second.
     */
    getMetrics(): RenderMetrics;
    /**
     * Release the processor. The node cannot be used again.
     */
    terminate(): void;
    private onMessageReceived;
}
export {};
//# sourceMappingURL=elastic-timing.audioworklet.d.ts.map