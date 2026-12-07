// Normalization: reference build / direct-pass calibration / display-layer transform
import * as S from '../core/store';
import { normRefWinUser } from '../ui/measurePrefs';
import { currentRBW } from '../ui/swpState';
import { setRelativeDisplayRef } from '../ui/displayRef';
import { clearTraceNormalization, resetTraceAccum, restoreAbsoluteTraceScale } from './traces';
import { updateInfoBar } from '../render/infobar';
import { requestRender } from '../render/redraw';

export function normRefWindow(): number {
  if (normRefWinUser.get() > 0) return normRefWinUser.get();
  if (!S.freqArray || S.freqArray!.length < 2) return 5;
  const binHz = S.freqArray![1] - S.freqArray![0];
  const spanHz = S.freqArray![S.freqArray!.length - 1] - S.freqArray![0];
  let w = Math.round(S.NORM_REF_RBW_FACTOR * currentRBW.get() / binHz);
  const maxByHz = Math.max(3, Math.floor(Math.min(0.02 * spanHz, 5e6) / binHz));
  w = Math.max(3, Math.min(w, maxByHz, 9));
  return w || 5;
}

export function smoothRefWindow(ref: Float32Array, win: number): Float32Array {
  const n = ref.length;
  const half = (win - 1) >> 1;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = Math.max(0, i - half), e = Math.min(n - 1, i + half);
    let sum = 0;
    for (let j = s; j <= e; j++) sum += ref[j];
    out[i] = sum / (e - s + 1);
  }
  return out;
}

function classifySource(powers: Float32Array) {
  const n = powers.length;
  const sorted = Array.from(powers).sort((a, b) => a - b);
  const noiseFloor = sorted[Math.floor(n * 0.3)];
  const thresh = noiseFloor + 20;
  const isSrc = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (powers[i] > thresh) isSrc[i] = 1;
  let srcCount = 0;
  for (let i = 0; i < n; i++) srcCount += isSrc[i];
  return { isSrc, noiseFloor, thresh, srcRatio: n ? srcCount / n : 0 };
}

function interpolateSources(powers: Float32Array, isSrc: Uint8Array): Float32Array {
  const n = powers.length;
  const ref = new Float32Array(n);
  const K = 8;
  for (let i = 0; i < n; i++) {
    if (isSrc[i]) { ref[i] = powers[i]; continue; }
    const vals: number[] = [];
    let r = 0;
    while (vals.length < K && r < n) {
      r++;
      if (i - r >= 0 && isSrc[i - r]) vals.push(powers[i - r]);
      if (i + r < n && isSrc[i + r]) vals.push(powers[i + r]);
    }
    if (vals.length) {
      vals.sort((a, b) => a - b);
      ref[i] = vals[vals.length >> 1];
    } else {
      ref[i] = powers[i];
    }
  }
  return ref;
}

function cleanReference(ref: Float32Array, win = 5): Float32Array {
  const n = ref.length;
  const out = new Float32Array(ref);
  for (let i = 0; i < n; i++) {
    const s = Math.max(0, i - win), e = Math.min(n - 1, i + win);
    const vals: number[] = [];
    for (let j = s; j <= e; j++) if (j !== i) vals.push(ref[j]);
    vals.sort((a, b) => a - b);
    const med = vals[vals.length >> 1];
    if (ref[i] < med - 10) out[i] = med;
  }
  return out;
}

export function buildReferenceTable(powers: Float32Array): Float32Array {
  const { isSrc, srcRatio } = classifySource(powers);
  const base = srcRatio < 0.05 ? powers : interpolateSources(powers, isSrc);
  return cleanReference(smoothRefWindow(base, Math.max(3, Math.min(9, normRefWindow()))));
}

function applyReference(trace: S.TraceState, reference: Float32Array | null): void {
  const previous = trace.reference;
  trace.reference = reference;
  const { powers, avgSum, avgBinCounts } = trace;
  if (trace.mode !== 'VIEW' || !powers) {
    resetTraceAccum(trace);
    return;
  }
  // The frozen aggregate and its sums must use the same reference when averaging resumes.
  for (let i = 0; i < powers.length; i++) {
    const shift = (previous?.[i] ?? 0) - (reference?.[i] ?? 0);
    powers[i] += shift;
    if (avgSum && avgSum !== powers && avgBinCounts?.[i]) {
      if (trace.avgDomain === 'power') avgSum[i] *= 10 ** (shift / 10);
      else avgSum[i] += shift * avgBinCounts[i];
    }
  }
  trace.rev = (trace.rev ?? 0) + 1;
}

export function setNormalizeReferenceWindow(value: number): void {
  normRefWinUser.set(value);
  const trace = S.traces[S.activeTraceIdx];
  if (trace.isNormalized && trace.reference) {
    const previous = trace.reference;
    trace.referenceRaw ??= previous;
    const reference = buildReferenceTable(trace.referenceRaw);
    if (trace.absorbedBins) {
      for (let i = 0; i < reference.length; i++) {
        if (trace.absorbedBins[i]) reference[i] = previous[i];
      }
    }
    applyReference(trace, reference);
  }
  requestRender();
}


export function normalizeActiveTrace() {
  if (S.rtaMode) return;
  const t = S.traces[S.activeTraceIdx];
  if (!t) return;
  if (t.reference && t.isNormalized) { resetActiveTraceNormalize(); return; }
  if (t.mode === 'OFF' || !t.powers) return;
  t.referenceRaw = new Float32Array(t.powers);
  applyReference(t, buildReferenceTable(t.referenceRaw));
  t.absorbedBins = undefined;
  t.isNormalized = true;
  const now = performance.now();
  t._settling = true;
  t._normRefUserLocked = false;
  t._lastAbsorb = now;
  t._settleStart = now;
  t._noiseFloorT = undefined;
  t._floorAt = undefined;
  displayUnit.set('dB');
  setRelativeDisplayRef(0);
  updateNormalizeStatusUI();
  updateInfoBar();
  requestRender();
}

export function resetActiveTraceNormalize() {
  if (S.rtaMode) return;
  const t = S.traces[S.activeTraceIdx];
  applyReference(t, null);
  clearTraceNormalization(t);
  restoreAbsoluteTraceScale();
  updateNormalizeStatusUI();
  updateInfoBar();
  requestRender();
}

import { updateNormalizeStatusUI } from './normalizeStatus';
import { displayUnit } from '../ui/displayState';

export { updateNormalizeStatusUI };
