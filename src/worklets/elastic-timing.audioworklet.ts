import gridCode from '../pulse-grid.js?raw'
import baseCode from './timing-base.js?raw'
import { loadModule } from './load-module'
import { CMD_START, CMD_STOP, CMD_TERMINATE, CMD_UPDATE } from '../timer-event-types'
import type { RenderMetrics } from '../timer-interfaces'

/**
 * The standard timing worklet plus render health. It compares the audio clock with
 * wall time to detect underruns, so it needs neither SharedArrayBuffer nor a helper worker.
 */

type ElasticTimingMessage = Partial<RenderMetrics> & {
	command?: string
	event?: string
	interval?: number
	time?: number
}

// Lazy-loaded cached blob URL
let processorURL: string | null = null

const getProcessorURL = async (): Promise<string> => {
	const processorCode = await import('./elastic-timing.audioworklet-processor.js?raw').then(m => m.default)
	// Timers created together all reach this line, and must share one URL.
	processorURL ??= URL.createObjectURL(
		new Blob([gridCode, "\n", baseCode, "\n", processorCode], { type: 'application/javascript' }))
	return processorURL
}

/**
 * Create and initialize the elastic timing worklet
 * @param {AudioContext} context 
 * @returns A new ElasticTimingAudioWorkletNode instance
 */
export const createElasticTimingWorklet = async (context: AudioContext): Promise<ElasticTimingAudioWorkletNode> => {
	try {
		const url = await getProcessorURL()
		await loadModule(context, url)
	} catch (error) {
		throw new Error(`Failed to load ElasticTiming AudioWorklet processor: ${error instanceof Error ? error.message : String(error)}`)
	}

	return new ElasticTimingAudioWorkletNode(context)
}

const noMetrics = (): RenderMetrics => ({ underruns: 0, lostTimeMs: 0, renderJitterMs: 0 })

/**
 * Gateway to the elastic timing AudioWorkletProcessor
 */
export default class ElasticTimingAudioWorkletNode extends AudioWorkletNode {

	#interval: number = 10
	#metrics: RenderMetrics = noMetrics()

	onmessage?: (event: MessageEvent<ElasticTimingMessage>) => void
	onmetrics?: (metrics: RenderMetrics) => void

	constructor(audioContext: AudioContext) {
		super(audioContext, "elastic-timing-processor")
		this.port.onmessage = this.onMessageReceived.bind(this)
		audioContext.addEventListener('statechange', this.#onStateChange)
	}

	// Time spent suspended is not an underrun. Reset on the way in too, so the
	// first renders after resuming are not compared with those before.
	#onStateChange = (): void => {
		this.port.postMessage({ command: 'reset-health' })
	}

	/**
	 * Pass message to Processor Worklet
	 */
	postMessage(data: ElasticTimingMessage): void {
		if (data.interval !== undefined) {
			this.#interval = data.interval
		}
		if (data.command === CMD_START) {
			this.#metrics = noMetrics()
		}
		this.port.postMessage(data)
	}

	start(interval: number = this.#interval): void {
		this.postMessage({ command: CMD_START, interval })
	}

	stop(): void {
		this.postMessage({ command: CMD_STOP })
	}

	update(interval: number): void {
		this.postMessage({ command: CMD_UPDATE, interval })
	}

	/**
	 * Render health since the timer last started. Updates once a second.
	 */
	getMetrics(): RenderMetrics {
		return { ...this.#metrics }
	}

	/**
	 * Release the processor. The node cannot be used again.
	 */
	terminate(): void {
		this.context.removeEventListener('statechange', this.#onStateChange)
		this.port.onmessage = null
		this.port.postMessage({ command: CMD_TERMINATE })
		this.disconnect()
	}

	private onMessageReceived(event: MessageEvent<ElasticTimingMessage>): void {
		const { event: name, underruns = 0, lostTimeMs = 0, renderJitterMs = 0 } = event.data
		if (name === 'metrics') {
			this.#metrics = { underruns, lostTimeMs, renderJitterMs }
			this.onmetrics?.(this.getMetrics())
		}
		this.onmessage?.(event)
	}
}
