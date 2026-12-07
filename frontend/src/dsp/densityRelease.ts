/** A fixed-coordinate release floor for a numeric raster; never accumulates new hits. */
const RELEASE_FLOOR = 1e-4;

export class DensityRelease {
	values = new Float32Array(0);
	private lastMs = NaN;
	private first = 0;
	private end = 0;

	/** Apply once per input revision. Times are milliseconds; half-life is seconds. */
	apply(raw: Float32Array, timeMs: number, halflifeSec: number, reset = false,
		first = 0, end = raw.length): Float32Array {
		if (this.values.length !== raw.length) {
			this.values = new Float32Array(raw.length);
			reset = true;
		}
		if (reset || !Number.isFinite(this.lastMs) || !(halflifeSec > 0)) {
			this.values.fill(0);
			if (end > first) this.values.set(raw.subarray(first, end), first);
			this.first = first;
			this.end = end;
		} else {
			const scanFirst = this.end > this.first ? Math.min(first, this.first) : first;
			const scanEnd = this.end > this.first ? Math.max(end, this.end) : end;
			const dt = Math.min(2, Math.max(0, (timeMs - this.lastMs) / 1000));
			const decay = Math.pow(2, -dt / halflifeSec);
			let nextFirst = scanEnd, nextEnd = scanFirst;
			for (let i = scanFirst; i < scanEnd; i++) {
				const decayed = this.values[i] * decay;
				const v = Math.max(raw[i], decayed > RELEASE_FLOOR ? decayed : 0);
				this.values[i] = v;
				if (v > 0) {
					if (i < nextFirst) nextFirst = i;
					nextEnd = i + 1;
				}
			}
			this.first = nextFirst < nextEnd ? nextFirst : 0;
			this.end = nextFirst < nextEnd ? nextEnd : 0;
		}
		this.lastMs = timeMs;
		return this.values;
	}

	occupiedRange(): { first: number; end: number } {
		return { first: this.first, end: this.end };
	}

	clear(): void {
		if (this.values.length) this.values = new Float32Array(0);
		this.lastMs = NaN;
		this.first = this.end = 0;
	}
}
