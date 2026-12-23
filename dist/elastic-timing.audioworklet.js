import { n as pulse_grid_default, t as timing_base_default } from "./timing-base.js";
import { c as CMD_STOP, i as _classPrivateFieldInitSpec, l as CMD_TERMINATE, n as _classPrivateFieldGet2, s as CMD_START, t as _classPrivateFieldSet2, u as CMD_UPDATE } from "./classPrivateFieldSet2.js";
// src/worklets/elastic-timing.audioworklet.ts
var processorURL = null;
var getProcessorURL = async () => {
	if (processorURL) return processorURL;
	const processorCode = await import("./elastic-timing.audioworklet-processor.js").then((m) => m.default);
	const blob = new Blob([
		pulse_grid_default,
		"\n",
		timing_base_default,
		"\n",
		processorCode
	], { type: "application/javascript" });
	processorURL = URL.createObjectURL(blob);
	return processorURL;
};
/**
* Create and initialize the elastic timing worklet
* @param {AudioContext} context 
* @returns A new ElasticTimingAudioWorkletNode instance
*/
var createElasticTimingWorklet = async (context) => {
	try {
		const url = await getProcessorURL();
		await context.audioWorklet.addModule(url);
	} catch (error) {
		throw new Error(`Failed to load ElasticTiming AudioWorklet processor: ${error instanceof Error ? error.message : String(error)}`);
	}
	return new ElasticTimingAudioWorkletNode(context);
};
var noMetrics = () => ({
	underruns: 0,
	lostTimeMs: 0,
	renderJitterMs: 0
});
var _interval = /* @__PURE__ */ new WeakMap();
var _metrics = /* @__PURE__ */ new WeakMap();
var _onStateChange = /* @__PURE__ */ new WeakMap();
/**
* Gateway to the elastic timing AudioWorkletProcessor
*/
var ElasticTimingAudioWorkletNode = class extends AudioWorkletNode {
	constructor(audioContext) {
		super(audioContext, "elastic-timing-processor");
		_classPrivateFieldInitSpec(this, _interval, 10);
		_classPrivateFieldInitSpec(this, _metrics, noMetrics());
		_classPrivateFieldInitSpec(this, _onStateChange, () => {
			if (this.context.state === "running") this.port.postMessage({ command: "reset-health" });
		});
		this.port.onmessage = this.onMessageReceived.bind(this);
		audioContext.addEventListener("statechange", _classPrivateFieldGet2(_onStateChange, this));
	}
	/**
	* Pass message to Processor Worklet
	*/
	postMessage(data) {
		if (data.interval !== void 0) _classPrivateFieldSet2(_interval, this, data.interval);
		if (data.command === "start") _classPrivateFieldSet2(_metrics, this, noMetrics());
		this.port.postMessage(data);
	}
	start(interval = _classPrivateFieldGet2(_interval, this)) {
		this.postMessage({
			command: CMD_START,
			interval
		});
	}
	stop() {
		this.postMessage({ command: CMD_STOP });
	}
	update(interval) {
		this.postMessage({
			command: CMD_UPDATE,
			interval
		});
	}
	/**
	* Render health since the timer last started. Updates once a second.
	*/
	getMetrics() {
		return { ..._classPrivateFieldGet2(_metrics, this) };
	}
	/**
	* Release the processor. The node cannot be used again.
	*/
	terminate() {
		this.context.removeEventListener("statechange", _classPrivateFieldGet2(_onStateChange, this));
		this.port.onmessage = null;
		this.port.postMessage({ command: CMD_TERMINATE });
		this.disconnect();
	}
	onMessageReceived(event) {
		const { event: name, underruns = 0, lostTimeMs = 0, renderJitterMs = 0 } = event.data;
		if (name === "metrics") {
			_classPrivateFieldSet2(_metrics, this, {
				underruns,
				lostTimeMs,
				renderJitterMs
			});
			this.onmetrics?.(this.getMetrics());
		}
		this.onmessage?.(event);
	}
};
export { createElasticTimingWorklet };

//# sourceMappingURL=elastic-timing.audioworklet.js.map