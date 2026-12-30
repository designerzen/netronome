import { t as loadModule } from "./load-module.js";
import { c as CMD_STOP, i as _classPrivateFieldInitSpec, l as CMD_TERMINATE, n as _classPrivateFieldGet2, s as CMD_START, t as _classPrivateFieldSet2, u as CMD_UPDATE } from "./classPrivateFieldSet2.js";
// src/worklets/elastic-timing.audioworklet.ts
var processorURL = null;
var getProcessorURL = async () => {
	const processorCode = await import("./elastic-timing.audioworklet-processor.js").then((m) => m.default);
	processorURL ?? (processorURL = URL.createObjectURL(new Blob([
		"// Self-contained for both module workers and Blob worklets.\r\n// Times are seconds, position is in quarter notes.\r\nexport class PulseGrid {\r\n    constructor(now, options) {\r\n        this.anchor = now\r\n        this.position = this.index = this.count = 0\r\n        this.ppq = options.ppq ?? 24\r\n        this.swing = options.swing ?? 0\r\n        this.period = options.interval / 1000\r\n    }\r\n\r\n    /** When to begin. A join point that has already passed moves on to the next one. */\r\n    static startTime(now, { startAt, startEvery }) {\r\n        if (!Number.isFinite(startAt)) return now\r\n        if (startAt >= now || !(startEvery > 0)) return Math.max(now, startAt)\r\n        return startAt + Math.ceil((now - startAt) / startEvery) * startEvery\r\n    }\r\n\r\n    positionAt(now) {\r\n        return this.position + (now - this.anchor) / (this.period * this.ppq)\r\n    }\r\n\r\n    update(now, options) {\r\n        // Before the first beat there is no phase to keep. Hold the start time.\r\n        if (now < this.anchor) now = this.anchor\r\n        this.position = this.positionAt(now)\r\n        this.anchor = now\r\n        if (options.ppq && options.ppq !== this.ppq) {\r\n            this.ppq = options.ppq\r\n            if (this.count) this.index = Math.floor(this.position * this.ppq + 1e-8) + 1\r\n        }\r\n        this.period = options.interval / 1000\r\n        this.swing = options.swing ?? this.swing\r\n    }\r\n\r\n    /** Bring every later tick forward, as if the grid had begun this much sooner. */\r\n    shift(seconds) {\r\n        this.anchor -= seconds\r\n    }\r\n\r\n    get next() {\r\n        return this.anchor + (this.index + (this.index % 2 ? this.swing : 0)\r\n            - this.position * this.ppq) * this.period\r\n    }\r\n\r\n    drain(now, maxAge) {\r\n        if (!(this.period > 0) || this.next > now + 1e-9) return\r\n        // Resume at the live grid after a stall. Retain the gap in sequence numbers.\r\n        if (this.next < now - maxAge) {\r\n            const skipped = Math.max(0, Math.floor(this.positionAt(now) * this.ppq) - this.index)\r\n            this.index += skipped\r\n            this.count += skipped\r\n        }\r\n        const ticks = []\r\n        while (this.next <= now + 1e-9 && ticks.length < 512) {\r\n            ticks.push({ intervals: this.count++, scheduled: this.next })\r\n            this.index++\r\n        }\r\n        return ticks\r\n    }\r\n}\r\n",
		"\n",
		"// PulseGrid and this file are prepended to both processor modules.\r\nconst DROPOUT_MS = 5\r\n\r\n// The gap between wall time and the audio clock, in milliseconds. A dropout stops the\r\n// audio clock, so the gap steps up and stays up. Rendering happens in bursts, which is\r\n// why only the smallest gap in each second is compared.\r\nclass ClockGap {\r\n    constructor() {\r\n        this.open()\r\n    }\r\n\r\n    open() {\r\n        this.low = Infinity\r\n        this.high = -Infinity\r\n        this.end = currentTime + 1\r\n    }\r\n\r\n    /** Returns the extremes once a second. */\r\n    sample() {\r\n        const gap = Date.now() - currentTime * 1000\r\n        this.low = Math.min(this.low, gap)\r\n        this.high = Math.max(this.high, gap)\r\n        if (currentTime < this.end) return\r\n        const { low, high } = this\r\n        this.open()\r\n        return { low, high }\r\n    }\r\n}\r\n\r\n// Accurate timers on one context share this, so they are corrected by the same amount\r\n// in the same render. The two processor modules share a global scope.\r\nconst wall = globalThis.netronomeWall ??= { offset: 0, time: -Infinity }\r\n\r\nfunction resetWall() {\r\n    wall.gap = new ClockGap()\r\n    wall.reference = undefined\r\n}\r\n\r\n/** Seconds that accurate grids have moved forward so far to follow wall time. */\r\nfunction followWall() {\r\n    if (wall.time === currentTime) return wall.offset\r\n    // Nothing was measuring, so there is no reference to compare with.\r\n    if (currentTime - wall.time > 0.1) resetWall()\r\n    wall.time = currentTime\r\n    const window = wall.gap.sample()\r\n    if (window) {\r\n        wall.reference ??= window.low\r\n        const error = window.low - wall.reference\r\n        // Make up a dropout at once. Ease out the rest, which is clock drift and noise.\r\n        const shift = Math.abs(error) > DROPOUT_MS ? error : error / 10\r\n        wall.reference += shift\r\n        wall.offset += shift / 1000\r\n    }\r\n    return wall.offset\r\n}\r\n\r\nclass TimingProcessor extends AudioWorkletProcessor {\r\n    constructor() {\r\n        super()\r\n        this.port.onmessage = ({ data }) => this.command(data)\r\n        this.port.postMessage({ event: 'ready' })\r\n    }\r\n\r\n    command(data) {\r\n        switch (data.command) {\r\n            case 'start':\r\n                if (this.grid) break\r\n                this.startTime = PulseGrid.startTime(currentTime, data)\r\n                this.interval = data.interval ?? 250\r\n                this.grid = new PulseGrid(this.startTime, { ...data, interval: this.interval })\r\n                this.followed = data.accurate ? followWall() : undefined\r\n                this.port.postMessage({ event: 'starting', time: 0, intervals: 0,\r\n                    delay: this.startTime - currentTime, offset: this.followed })\r\n                this.emitTicks()\r\n                break\r\n            case 'stop':\r\n                this.port.postMessage({ event: 'stopping', time: currentTime - this.startTime,\r\n                    intervals: this.grid?.count ?? 0 })\r\n                this.grid = undefined\r\n                break\r\n            case 'update':\r\n                if (!this.grid) break\r\n                this.emitTicks()\r\n                this.interval = data.interval ?? this.interval\r\n                this.grid.update(currentTime, { ...data, interval: this.interval })\r\n                break\r\n            // Wall time also runs ahead while the context is suspended.\r\n            case 'reset-health':\r\n                resetWall()\r\n                break\r\n            case 'terminate':\r\n                this.grid = undefined\r\n                this.terminated = true\r\n                this.port.close()\r\n                break\r\n        }\r\n    }\r\n\r\n    correct() {\r\n        const offset = followWall()\r\n        const shift = offset - this.followed\r\n        if (!shift) return\r\n        this.followed = offset\r\n        this.grid.shift(shift)\r\n        this.startTime -= shift\r\n        this.port.postMessage({ event: 'corrected', shift, offset })\r\n    }\r\n\r\n    emitTicks(frames = 128) {\r\n        const batch = this.grid?.drain(currentTime, Math.max(2 * frames / sampleRate, this.grid.period * 4))\r\n        if (!batch?.length) return\r\n        this.port.postMessage({ event: 'tick', time: currentTime - this.startTime,\r\n            contextTimeSeconds: currentTime, audioFrame: currentFrame, sampleRate,\r\n            ticks: batch.map(({ intervals, scheduled }) => ({ intervals,\r\n                scheduledContextTimeSeconds: scheduled, expected: scheduled - this.startTime })) })\r\n    }\r\n\r\n    process(inputs, outputs) {\r\n        for (let i = 0; i < Math.min(inputs.length, outputs.length); i++) {\r\n            for (let ch = 0; ch < Math.min(inputs[i].length, outputs[i].length); ch++) {\r\n                outputs[i][ch].set(inputs[i][ch])\r\n            }\r\n        }\r\n        if (this.grid && this.followed !== undefined) this.correct()\r\n        this.emitTicks(outputs[0]?.[0]?.length)\r\n        // Returning true keeps a disconnected node rendering until the context closes.\r\n        return !this.terminated\r\n    }\r\n}\r\n",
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