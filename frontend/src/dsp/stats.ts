// Allocation-light approximate percentile for real-time display paths.
const HIST_MIN = -220;
const HIST_MAX = 80;
const HIST_BINS = 512;
const HIST_INV_SPAN = HIST_BINS / (HIST_MAX - HIST_MIN);
const HIST_BIN_STEP = (HIST_MAX - HIST_MIN) / HIST_BINS;
const histogram = new Uint32Array(HIST_BINS);

function fillHistogram(values: ArrayLike<number>): number {
  histogram.fill(0);
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (!isFinite(value)) continue;
    let bin = Math.floor((value - HIST_MIN) * HIST_INV_SPAN);
    if (bin < 0) bin = 0;
    else if (bin >= HIST_BINS) bin = HIST_BINS - 1;
    histogram[bin]++;
    count++;
  }
  return count;
}

function quantileFromHistogram(count: number, quantile: number): number {
  if (!count) return HIST_MIN;
  const target = Math.max(0, Math.min(count - 1, Math.floor(count * quantile)));
  let cumulative = 0;
  for (let bin = 0; bin < HIST_BINS; bin++) {
    cumulative += histogram[bin];
    if (cumulative > target) return HIST_MIN + (bin + 0.5) * HIST_BIN_STEP;
  }
  return HIST_MAX;
}

export function percentileApprox(values: ArrayLike<number>, quantile: number): number {
  const count = fillHistogram(values);
  return quantileFromHistogram(count, quantile);
}

/**
 * The device can emit a saturated frame immediately after reconfiguration.
 */
export function plausibleSpectrum(spec: ArrayLike<number>): boolean {
  if (spec.length < 8) return false;
  const count = fillHistogram(spec);
  if (!count) return false;
  const floor = quantileFromHistogram(count, 0.3);
  const bulk = quantileFromHistogram(count, 0.9);
  return isFinite(floor) && floor <= -20 && isFinite(bulk) && bulk <= -15;
}
