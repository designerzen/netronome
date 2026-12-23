import Timer from "./timer"

import AudioClock from './audio-clock'
import { DEFAULT_TIMER_TYPE, TIMER_TYPE_AUDIO_CONTEXT, isWorkletTimerType, type TimerType } from './timer-types'
import type { AudioTimerOptions } from './timer-interfaces'

const DEFAULT_AUDIO_TIMER_OPTIONS: AudioTimerOptions = {

	// keep this at 24 to match MIDI1.0 spec
	// where there are 24 ticks per quarternote
	divisions: 24
}

export default class AudioTimer extends Timer {
	
	declare audioContext: AudioContext
	readonly clock: AudioClock

	/**
	 * Audio transport time in seconds.
	 */
	get now(): number { 
		return this.audioTimeSeconds
	}

	get audioTimeSeconds(): number {
		return this.audioContext.currentTime
	}

	get performanceTimeMs(): number {
		return this.clock.performanceTimeMs
	}

	/**
	 * Convert a DOMHighResTimeStamp (milliseconds) to AudioContext seconds.
	 */
	performanceToAudioTimeSeconds(performanceTimeMs: number): number {
		return this.clock.performanceToAudioTimeSeconds(performanceTimeMs)
	}

	/**
	 * Convert AudioContext seconds to a DOMHighResTimeStamp (milliseconds).
	 */
	audioToPerformanceTimeMs(audioTimeSeconds: number): number {
		return this.clock.audioToPerformanceTimeMs(audioTimeSeconds)
	}

	/**
	 * Time Scale factor
	 */
	get clockUnitsToSecondsScale(): number {
		return 1
	}
	
	/**
	 * The audio clock lost this time, so count it as elapsed.
	 */
	onClockCorrected(seconds: number): void {
		this.startTime -= seconds
	}

	/**
	 * Create an AudioTimer with an AudioContext
	 * @param audioContext The AudioContext to use for accurate timing
	 * @param timerType Omit or pass true for the elastic worklet, false for the AudioContext worker, or specify an engine.
	 */
	constructor(audioContext: AudioContext, timerType: TimerType | boolean = true){
		const resolvedTimerType = typeof timerType === 'boolean'
			? (timerType ? DEFAULT_TIMER_TYPE : TIMER_TYPE_AUDIO_CONTEXT)
			: timerType
		const timerOptions: AudioTimerOptions = {
			audioContext,
			...DEFAULT_AUDIO_TIMER_OPTIONS,
			// Use the string type constant - Timer base class handles async initialization
			type: resolvedTimerType
		}

		super( timerOptions, isWorkletTimerType(resolvedTimerType) )
		const resolvedAudioContext = this.audioContext
		if (!resolvedAudioContext)
		{
			throw Error('No AudioContext specified')
		}
		this.clock = new AudioClock(resolvedAudioContext)
	}

	/**
	 * Start this timer
	 * @param {Function} callback 
	 * @param {Object} options 
	 */
	async startTimer( callback?: ((event: any) => void), options: Record<string, unknown> = {} ){
		
		// on Safari macOS/iOS, the audioContext is suspended if it's not created
		// in the event handler of a user action: we attempt to resume it.
		if (this.audioContext && this.audioContext.state === 'suspended') 
		{
			await this.audioContext.resume()
		}
		return await super.startTimer(callback, options)
	}
}
