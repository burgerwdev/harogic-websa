// Shared trace accumulation used by both SWP and RTA.
//
// A single implementation keeps mode semantics identical in both acquisition paths:
//   CLEAR_WRITE / MAX_HOLD / MIN_HOLD / AVERAGE (finite N or ∞) / VIEW / OFF
// OFF is handled by the caller (data is retained); Clear uses resetTraceAccum().
import type { TraceState } from '../core/store';

const MIN_POWER_MW = 1e-20;
const DBM_TO_MW = (dbm: number) => Math.pow(10, dbm * 0.1);
const MW_TO_DBM = (mw: number) => 10 * Math.log10(mw > MIN_POWER_MW ? mw : MIN_POWER_MW);

/** Peak-preserving resample for retained hold history. */
export function resampleTrace(src: Float32Array, newLen: number, isMaxHold: boolean): Float32Array {
  const out = new Float32Array(newLen);
  const oldLen = src.length;
  if (oldLen < 2 || newLen < 2) return new Float32Array(src.slice(0, newLen));
  for (let i = 0; i < newLen; i++) {
    const start = i * (oldLen - 1) / (newLen - 1);
    const end = (i + 1) * (oldLen - 1) / (newLen - 1);
    const j0 = Math.floor(start);
    const j1 = Math.min(oldLen - 1, Math.max(j0, Math.ceil(end)));
    let v = NaN;
    for (let j = j0; j <= j1; j++) {
      const s = src[j];
      if (!Number.isFinite(s)) continue;
      if (!Number.isFinite(v)) v = s;
      else v = isMaxHold ? Math.max(v, s) : Math.min(v, s);
    }
    out[i] = v;
  }
  return out;
}

/** Selectable average counts. 0 means continuous (unbounded) averaging. */
export const AVG_COUNTS = [2, 4, 8, 16, 32, 64, 128, 256, 0] as const;
export const AVG_DEFAULT = 16;

function seedCumulative(powers: Float32Array, powerDomain: boolean): { sum: Float32Array; counts: Uint32Array } {
  const sum = new Float32Array(powers.length);
  const counts = new Uint32Array(powers.length);
  for (let i = 0; i < powers.length; i++) {
    const v = powers[i];
    if (!Number.isFinite(v)) continue;
    sum[i] = powerDomain ? DBM_TO_MW(v) : v;
    counts[i] = 1;
  }
  return { sum, counts };
}

export function applyMode(t: TraceState, mode: string): void {
  const prev = t.mode;
  t.mode = mode;
  if (mode !== 'VIEW' && mode !== t.prevMode) t.prevMode = mode;
  t.done = false;
  if (mode === 'VIEW') return;
  if (mode === 'AVERAGE') {
    const resuming = prev === 'VIEW' && t.avgCount > 0 && t.powers && t.powers.length > 0;
    if (resuming) return;
    if (t.powers && t.powers.length) {
      const target = t.avgTarget || 0;
      if (target === 0) {
        const seeded = seedCumulative(t.powers, t.avgDomain === 'power');
        t.avgSum = seeded.sum;
        t.avgBinCounts = seeded.counts;
      } else {
        t.avgSum = t.powers;
        t.avgBinCounts = null;
      }
      t.avgCount = 1;
    } else {
      t.avgSum = null;
      t.avgBinCounts = null;
      t.avgCount = 0;
    }
  } else {
    t.avgSum = null;
    t.avgBinCounts = null;
    t.avgCount = 0;
  }
}

/** Return a supported average depth (falls back to the default). */
export function normalizeAvgCount(count: number): number {
  return AVG_COUNTS.includes(count as (typeof AVG_COUNTS)[number]) ? count : AVG_DEFAULT;
}

/** Set the average target and restart averaging (changing N restarts the average). */
export function setAverageCount(t: TraceState, count: number): void {
  t.avgTarget = normalizeAvgCount(count);
  t.avgSum = null;
  t.avgBinCounts = null;
  t.avgCount = 0;
  t.done = false;
}

function bumpRev(t: TraceState): void {
  t.rev = (t.rev ?? 0) + 1;
}

/**
 * Accumulate one frame into the trace. `data` is the frame after normalization.
 * Returns true when the trace changed.
 */
export function accumulateTrace(t: TraceState, data: Float32Array): boolean {
  if (t.mode === 'OFF') return false;

  if (t.mode === 'VIEW') {
    if (!t.powers || t.powers.length !== data.length) {
      t.powers = new Float32Array(data);
      bumpRev(t);
      return true;
    }
    return false;
  }

  const powerDomain = t.avgDomain === 'power';

  if (!t.powers || t.powers.length !== data.length) {
    if (t.powers && (t.mode === 'MAX_HOLD' || t.mode === 'MIN_HOLD')
      && t.powers.length > 1 && data.length > 1) {
      t.powers = resampleTrace(t.powers, data.length, t.mode === 'MAX_HOLD');
    } else {
      t.avgSum = null;
      t.avgBinCounts = null;
      t.avgCount = 0;
      t.done = false;
      t.powers = new Float32Array(data);
      if (t.mode === 'AVERAGE') {
        const target = t.avgTarget || 0;
        if (target === 0) {
          const seeded = seedCumulative(data, powerDomain);
          t.avgSum = seeded.sum;
          t.avgBinCounts = seeded.counts;
        } else {
          t.avgSum = t.powers;
        }
        t.avgCount = 1;
      }
    }
    bumpRev(t);
    return true;
  }

  if (t.mode === 'CLEAR_WRITE') {
    t.powers.set(data);
    bumpRev(t);
    return true;
  }
  if (t.mode === 'MAX_HOLD') {
    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      if (!Number.isFinite(d)) continue;
      if (!Number.isFinite(t.powers[i]) || d > t.powers[i]) t.powers[i] = d;
    }
    bumpRev(t);
    return true;
  }
  if (t.mode === 'MIN_HOLD') {
    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      if (!Number.isFinite(d)) continue;
      if (!Number.isFinite(t.powers[i]) || d < t.powers[i]) t.powers[i] = d;
    }
    bumpRev(t);
    return true;
  }
  if (t.mode === 'AVERAGE') {
    // Finite N: exponential moving average with alpha = 2/(N+1). It never stops, so the
    // trace keeps refreshing; N sets the smoothing depth. 0 (infinity) = cumulative mean
    // since the last reset.
    const target = t.avgTarget || 0;
    if (target > 0) {
      if (!t.avgCount) {
        t.powers.set(data);
        t.avgSum = t.powers;
        t.avgCount = 1;
        bumpRev(t);
        return true;
      }
      const alpha = 2 / (target + 1);
      if (powerDomain) {
        for (let i = 0; i < data.length; i++) {
          const d = data[i];
          if (!Number.isFinite(d)) continue;
          const prev = t.powers[i];
          if (!Number.isFinite(prev)) { t.powers[i] = d; continue; }
          const pPrev = DBM_TO_MW(prev);
          t.powers[i] = MW_TO_DBM(pPrev + (DBM_TO_MW(d) - pPrev) * alpha);
        }
      } else {
        for (let i = 0; i < data.length; i++) {
          const d = data[i];
          if (!Number.isFinite(d)) continue;
          const prev = t.powers[i];
          t.powers[i] = Number.isFinite(prev) ? prev + (d - prev) * alpha : d;
        }
      }
      t.avgSum = t.powers;
      t.avgCount++;
      bumpRev(t);
      return true;
    }
    if (!t.avgSum || t.avgSum === t.powers || t.avgSum.length !== data.length
        || !t.avgBinCounts || t.avgBinCounts.length !== data.length || !t.avgCount) {
      const seeded = seedCumulative(data, powerDomain);
      t.avgSum = seeded.sum;
      t.avgBinCounts = seeded.counts;
      t.powers.set(data);
      t.avgCount = 1;
      bumpRev(t);
      return true;
    }
    t.avgCount++;
    const sum = t.avgSum;
    const counts = t.avgBinCounts;
    if (powerDomain) {
      for (let i = 0; i < data.length; i++) {
        const d = data[i];
        if (!Number.isFinite(d)) continue;
        const c = ++counts[i];
        sum[i] += DBM_TO_MW(d);
        t.powers[i] = MW_TO_DBM(sum[i] / c);
      }
    } else {
      for (let i = 0; i < data.length; i++) {
        const d = data[i];
        if (!Number.isFinite(d)) continue;
        const c = ++counts[i];
        sum[i] += d;
        t.powers[i] = sum[i] / c;
      }
    }
    bumpRev(t);
    return true;
  }
  return false;
}
