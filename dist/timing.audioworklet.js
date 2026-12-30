import { n as timing_base_default, r as pulse_grid_default, t as loadModule } from "./load-module.js";
import { c as CMD_STOP, h as EVENT_TICK, i as _classPrivateFieldInitSpec, l as CMD_TERMINATE, n as _classPrivateFieldGet2, s as CMD_START, t as _classPrivateFieldSet2 } from "./classPrivateFieldSet2.js";
// src/worklets/timing.audioworklet-processor.js?raw
var timing_audioworklet_processor_default = "registerProcessor('timing-processor', TimingProcessor)\r\n";
// src/worklets/timing.audioworklet.ts
var processorURL = null;
var getProcessorURL = () => {
	if (!processorURL) {
		const blob = new Blob([
			pulse_grid_default,
			"\n",
			timing_base_default,
			"\n",
			timing_audioworklet_processor_default
		], { type: "application/javascript" });
		processorURL = URL.createObjectURL(blob);
	}
	return processorURL;
};
/**
* Wrap the above in a single call
* @param {AudioContext} context 
* @returns A new TimingAudioWorkletNode instance
*/
var createTimingWorklet = async (context) => {
	try {
		const url = getProcessorURL();
		await loadModule(context, url);
	} catch (error) {
		throw new Error(`Failed to load AudioWorklet processor: ${error instanceof Error ? error.message : String(error)}`);
	}
	return new TimingAudioWorkletNode(context);
};
var _interval = /* @__PURE__ */ new WeakMap();
var _onStateChange = /* @__PURE__ */ new WeakMap();
/**
* Gateway to the metronome AudioWorkletProcessor
* If you add this node to your audio pipeline it 
* should disptch events at the correct times
*/
var TimingAudioWorkletNode = class extends AudioWorkletNode {
	static get parameterDescriptors() {
		return [{
			name: "rate",
			defaultValue: 440,
			minValue: 27.5,
			maxValue: 4186.009
		}];
	}
	constructor(audioContext) {
		super(audioContext, "timing-processor");
		_classPrivateFieldInitSpec(this, _interval, 10);
		_classPrivateFieldInitSpec(this, _onStateChange, () => {
			this.port.postMessage({ command: "reset-health" });
		});
		this.port.onmessage = this.onMessageReceived.bind(this);
		audioContext.addEventListener("statechange", _classPrivateFieldGet2(_onStateChange, this));
	}
	/**
	* Pass message to Processor Worklet
	* @param {Object} data 
	* @returns 
	*/
	postMessage(data) {
		if (data.interval !== void 0) _classPrivateFieldSet2(_interval, this, data.interval);
		return this.port.postMessage(data);
	}
	start(interval) {
		if (interval !== void 0) _classPrivateFieldSet2(_interval, this, interval);
		this.postMessage({
			command: CMD_START,
			interval: _classPrivateFieldGet2(_interval, this)
		});
	}
	stop() {
		this.postMessage({ command: CMD_STOP });
	}
	/**
	* PUBLIC: To match other Worker style APIs
	*/
	terminate() {
		this.context.removeEventListener("statechange", _classPrivateFieldGet2(_onStateChange, this));
		this.port.onmessage = null;
		this.port.postMessage({ command: CMD_TERMINATE });
		this.disconnect();
	}
	onMessageReceived(event) {
		switch (event.data.event) {
			case EVENT_TICK:
		}
		if (this.onmessage) this.onmessage(event);
	}
};
export { createTimingWorklet };

//# sourceMappingURL=timing.audioworklet.js.map