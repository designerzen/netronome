class ElasticTimingAudioWorkletProcessor extends TimingProcessor {
	// High-resolution clock members
	#hrBuffer = null
	#int32View = null
	#float64View = null
	#lastSeenRequestCounter = 0
	#prevStartCounter = 0
	#prevEndCounter = 0
	#prevStartTs = 0
	#prevEndTs = 0

	// Performance metrics
	#perfBuffer = new Float32Array(256)
	#perfWriteIndex = 0
	#underrunCount = 0
	#maxRenderTime = 0
	#metricsInterval = 0
	#metricsNextReport = 0


	setHRBuffer(buffer) {
		this.#hrBuffer = buffer
		this.#int32View = new Int32Array(buffer)
		this.#float64View = new Float64Array(buffer)
		this.#lastSeenRequestCounter = this.#int32View[0]
	}

	/**
	 * Request timestamps from high-resolution worker
	 * Increments request counter to signal worker
	 */
	#signalHRWorker() {
		if (!this.#int32View) return
		Atomics.add(this.#int32View, 0, 1)
	}

	/**
	 * Get high-resolution start timestamp from previous render
	 * Returns elapsed time of the previous render or 0 if invalid
	 */
	#getHRTimestamp() {
		if (!this.#int32View) return 0

		// Read current response counters
		const startCounter = Atomics.load(this.#int32View, 1)
		const endCounter = Atomics.load(this.#int32View, 2)
		const startTs = this.#float64View[2]
		const endTs = this.#float64View[3]

		// Validate that we have matching start/end pair from same render
		let elapsed = 0
		if (this.#prevStartCounter > 0 && this.#prevEndCounter === this.#prevStartCounter + 1) {
			elapsed = this.#prevEndTs - this.#prevStartTs
			if (elapsed > this.#maxRenderTime) {
				this.#maxRenderTime = elapsed
			}
		} else if (this.#prevStartCounter > 0) {
			// Mismatched counters indicate underrun
			this.#underrunCount++
		}

		// Store current for next frame
		this.#prevStartCounter = startCounter
		this.#prevEndCounter = endCounter
		this.#prevStartTs = startTs
		this.#prevEndTs = endTs

		return elapsed
	}

	/**
	 * Update performance metrics and detect underruns
	 * @param {number} elapsed - Render time in seconds
	 */
	#recordMetrics(elapsed) {
		const elapsedMs = elapsed * 1000
		this.#perfBuffer[this.#perfWriteIndex] = elapsedMs
		this.#perfWriteIndex = (this.#perfWriteIndex + 1) % this.#perfBuffer.length

		// Report metrics periodically (every ~1 second at 48kHz)
		if (this.accurate && this.#metricsInterval > 0) {
			if (currentTime >= this.#metricsNextReport) {
				this.#reportMetrics()
				this.#metricsNextReport = currentTime + this.#metricsInterval
			}
		}
	}

	/**
	 * Calculate and report performance metrics
	 */
	#reportMetrics() {
		const avgElapsed = this.#perfBuffer.reduce((a, b) => a + b, 0) / this.#perfBuffer.length
		const cpuLoad = (avgElapsed / (128000 / sampleRate)) * 100

		this.port.postMessage({
			event: 'metrics',
			avgRenderTime: avgElapsed,
			maxRenderTime: this.#maxRenderTime,
			cpuLoad: Math.min(cpuLoad, 100),
			underruns: this.#underrunCount
		})
	}


    command(data) {
        if (data.command === 'set-hr-buffer') {
            this.setHRBuffer(data.buffer)
            return
        }
        if (data.command === 'start') {
            this.#metricsInterval = (data.metricsInterval ?? 0) / 1000
            this.#metricsNextReport = currentTime + this.#metricsInterval
        }
        super.command(data)
        if (data.command === 'stop' && this.#hrBuffer) this.#reportMetrics()
    }

    emitTicks(frames) {
        if (super.emitTicks(frames) && this.#hrBuffer) this.#signalHRWorker()
    }

    process(inputs, outputs) {
        if (this.#hrBuffer && this.grid) {
            const elapsed = this.#getHRTimestamp()
            this.#recordMetrics(elapsed)
            if (elapsed > this.grid.period) this.port.postMessage({ event: 'underrun',
                renderTime: elapsed, targetGap: this.grid.period, intervals: this.grid.count })
        }
        return super.process(inputs, outputs)
    }
}
registerProcessor('elastic-timing-processor', ElasticTimingAudioWorkletProcessor)
