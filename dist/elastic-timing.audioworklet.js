import { t as loadModule } from "./load-module.js";
import { c as CMD_STOP, i as _classPrivateFieldInitSpec, l as CMD_TERMINATE, n as _classPrivateFieldGet2, s as CMD_START, t as _classPrivateFieldSet2, u as CMD_UPDATE } from "./classPrivateFieldSet2.js";
// src/worklets/elastic-timing.audioworklet.ts
var processorURL = null;
var getProcessorURL = async () => {
	const processorCode = await import("./elastic-timing.audioworklet-processor.js").then((m) => m.default);
	processorURL ?? (processorURL = URL.createObjectURL(new Blob([
		"// Self-contained for both module workers and Blob worklets.\n// Times are seconds, position is in quarter notes.\nexport class PulseGrid {\n    constructor(now, options) {\n        this.anchor = now\n        this.position = this.index = this.count = 0\n        this.ppq = options.ppq ?? 24\n        this.swing = options.swing ?? 0\n        this.period = options.interval / 1000\n    }\n\n    /** When to begin. A join point that has already passed moves on to the next one. */\n    static startTime(now, { startAt, startEvery }) {\n        if (!Number.isFinite(startAt)) return now\n        if (startAt >= now || !(startEvery > 0)) return Math.max(now, startAt)\n        return startAt + Math.ceil((now - startAt) / startEvery) * startEvery\n    }\n\n    positionAt(now) {\n        return this.position + (now - this.anchor) / (this.period * this.ppq)\n    }\n\n    update(now, options) {\n        // Before the first beat there is no phase to keep. Hold the start time.\n        if (now < this.anchor) now = this.anchor\n        this.position = this.positionAt(now)\n        this.anchor = now\n        if (options.ppq && options.ppq !== this.ppq) {\n            this.ppq = options.ppq\n            if (this.count) this.index = Math.floor(this.position * this.ppq + 1e-8) + 1\n        }\n        this.period = options.interval / 1000\n        this.swing = options.swing ?? this.swing\n    }\n\n    /** Bring every later tick forward, as if the grid had begun this much sooner. */\n    shift(seconds) {\n        this.anchor -= seconds\n    }\n\n    get next() {\n        return this.anchor + (this.index + (this.index % 2 ? this.swing : 0)\n            - this.position * this.ppq) * this.period\n    }\n\n    drain(now, maxAge) {\n        if (!(this.period > 0) || this.next > now + 1e-9) return\n        // Resume at the live grid after a stall. Retain the gap in sequence numbers.\n        if (this.next < now - maxAge) {\n            const skipped = Math.max(0, Math.floor(this.positionAt(now) * this.ppq) - this.index)\n            this.index += skipped\n            this.count += skipped\n        }\n        const ticks = []\n        while (this.next <= now + 1e-9 && ticks.length < 512) {\n            ticks.push({ intervals: this.count++, scheduled: this.next })\n            this.index++\n        }\n        return ticks\n    }\n}\n",
		"\n",
		"// PulseGrid and this file are prepended to both processor modules.\nconst DROPOUT_MS = 5\n\n// The gap between wall time and the audio clock, in milliseconds. A dropout stops the\n// audio clock, so the gap steps up and stays up. Rendering happens in bursts, which is\n// why only the smallest gap in each second is compared.\nclass ClockGap {\n    constructor() {\n        this.open()\n    }\n\n    open() {\n        this.low = Infinity\n        this.high = -Infinity\n        this.end = currentTime + 1\n    }\n\n    /** Returns the extremes once a second. */\n    sample() {\n        const gap = Date.now() - currentTime * 1000\n        this.low = Math.min(this.low, gap)\n        this.high = Math.max(this.high, gap)\n        if (currentTime < this.end) return\n        const { low, high } = this\n        this.open()\n        return { low, high }\n    }\n}\n\n// Accurate timers on one context share this, so they are corrected by the same amount\n// in the same render. The two processor modules share a global scope.\nconst wall = globalThis.netronomeWall ??= { offset: 0, time: -Infinity }\n\nfunction resetWall() {\n    wall.gap = new ClockGap()\n    wall.reference = undefined\n}\n\n/** Seconds that accurate grids have moved forward so far to follow wall time. */\nfunction followWall() {\n    if (wall.time === currentTime) return wall.offset\n    // Nothing was measuring, so there is no reference to compare with.\n    if (currentTime - wall.time > 0.1) resetWall()\n    wall.time = currentTime\n    const window = wall.gap.sample()\n    if (window) {\n        wall.reference ??= window.low\n        const error = window.low - wall.reference\n        // Make up a dropout at once. Ease out the rest, which is clock drift and noise.\n        const shift = Math.abs(error) > DROPOUT_MS ? error : error / 10\n        wall.reference += shift\n        wall.offset += shift / 1000\n    }\n    return wall.offset\n}\n\nclass TimingProcessor extends AudioWorkletProcessor {\n    constructor() {\n        super()\n        this.port.onmessage = ({ data }) => this.command(data)\n        this.port.postMessage({ event: 'ready' })\n    }\n\n    command(data) {\n        switch (data.command) {\n            case 'start':\n                if (this.grid) break\n                this.startTime = PulseGrid.startTime(currentTime, data)\n                this.interval = data.interval ?? 250\n                this.grid = new PulseGrid(this.startTime, { ...data, interval: this.interval })\n                this.followed = data.accurate ? followWall() : undefined\n                this.port.postMessage({ event: 'starting', time: 0, intervals: 0,\n                    delay: this.startTime - currentTime, offset: this.followed })\n                this.emitTicks()\n                break\n            case 'stop':\n                this.port.postMessage({ event: 'stopping', time: currentTime - this.startTime,\n                    intervals: this.grid?.count ?? 0 })\n                this.grid = undefined\n                break\n            case 'update':\n                if (!this.grid) break\n                this.emitTicks()\n                this.interval = data.interval ?? this.interval\n                this.grid.update(currentTime, { ...data, interval: this.interval })\n                break\n            // Wall time also runs ahead while the context is suspended.\n            case 'reset-health':\n                resetWall()\n                break\n            case 'terminate':\n                this.grid = undefined\n                this.terminated = true\n                this.port.close()\n                break\n        }\n    }\n\n    correct() {\n        const offset = followWall()\n        const shift = offset - this.followed\n        if (!shift) return\n        this.followed = offset\n        this.grid.shift(shift)\n        this.startTime -= shift\n        this.port.postMessage({ event: 'corrected', shift, offset })\n    }\n\n    emitTicks(frames = 128) {\n        const batch = this.grid?.drain(currentTime, Math.max(2 * frames / sampleRate, this.grid.period * 4))\n        if (!batch?.length) return\n        this.port.postMessage({ event: 'tick', time: currentTime - this.startTime,\n            contextTimeSeconds: currentTime, audioFrame: currentFrame, sampleRate,\n            ticks: batch.map(({ intervals, scheduled }) => ({ intervals,\n                scheduledContextTimeSeconds: scheduled, expected: scheduled - this.startTime })) })\n    }\n\n    process(inputs, outputs) {\n        for (let i = 0; i < Math.min(inputs.length, outputs.length); i++) {\n            for (let ch = 0; ch < Math.min(inputs[i].length, outputs[i].length); ch++) {\n                outputs[i][ch].set(inputs[i][ch])\n            }\n        }\n        if (this.grid && this.followed !== undefined) this.correct()\n        this.emitTicks(outputs[0]?.[0]?.length)\n        // Returning true keeps a disconnected node rendering until the context closes.\n        return !this.terminated\n    }\n}\n",
		"\n",
		processorCode
	], { type: "application/javascript" })));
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
		await loadModule(context, url);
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
			this.port.postMessage({ command: "reset-health" });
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