import Timer from "./timer";
import AudioClock from './audio-clock';
import { type TimerType } from './timer-types';
export default class AudioTimer extends Timer {
    audioContext: AudioContext;
    readonly clock: AudioClock;
    /**
     * Audio transport time in seconds.
     */
    get now(): number;
    get audioTimeSeconds(): number;
    get performanceTimeMs(): number;
    /**
     * Convert a DOMHighResTimeStamp (milliseconds) to AudioContext seconds.
     */
    performanceToAudioTimeSeconds(performanceTimeMs: number): number;
    /**
     * Convert AudioContext seconds to a DOMHighResTimeStamp (milliseconds).
     */
    audioToPerformanceTimeMs(audioTimeSeconds: number): number;
    /**
     * Time Scale factor
     */
    get clockUnitsToSecondsScale(): number;
    /**
     * The audio clock lost this time, so count it as elapsed.
     */
    onClockCorrected(seconds: number): void;
    /**
     * Create an AudioTimer with an AudioContext
     * @param audioContext The AudioContext to use for accurate timing
     * @param timerType Omit or pass true for the elastic worklet, false for the AudioContext worker, or specify an engine.
     */
    constructor(audioContext: AudioContext, timerType?: TimerType | boolean);
    /**
     * Start this timer
     * @param {Function} callback
     * @param {Object} options
     */
    startTimer(callback?: ((event: any) => void), options?: Record<string, unknown>): Promise<{
        time: number;
        interval: number;
        worker: import("./timer-interfaces").TimingHandler;
    }>;
}
//# sourceMappingURL=timer-audio.d.ts.map