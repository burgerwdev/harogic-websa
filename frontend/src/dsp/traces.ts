// Trace processing: explicit gap fill, normalization and accumulation.
import * as S from '../core/store';
import { currentRBW, currentVBW } from '../ui/swpState';
import { refLevel } from '../ui/refState';
import { clearDisplayBounds, setRelativeDisplayRef, getDisplayTop, hasDisplayBounds, rawToDisplayRef, setDisplayRef } from '../ui/displayRef';
import { accumulateTrace, applyMode } from './accumulator';
import { updateNormalizeStatusUI } from './normalizeStatus';
import { updateTrackingMarkers } from './markerTracking';
import { displayUnit } from '../ui/displayState';

export function gapFill(raw: Float32Array): Float32Array {
  if (!S.currentGapFill) return raw;
  let hasGap = false;
  for (let i = 0; i < raw.length; i++) {
    if (!isFinite(raw[i])) { hasGap = true; break; }
  }
  if (!hasGap) return raw;
  const out = new Float32Array(raw);
  let i = 0;
  while (i < out.length) {
    if (isFinite(out[i])) { i++; continue; }
    let j = i;
    while (j < out.length && !isFinite(out[j])) j++;
    const hasLeft = i > 0;
    const hasRight = j < out.length;
    const lv = hasLeft ? out[i - 1] : (hasRight ? out[j] : -120);
    const rv = hasRight ? out[j] : lv;
    const span = j - i + 1;
    for (let k = i; k < j; k++) {
      const frac = hasLeft && hasRight ? (k - i + 1) / span : 0;
      out[k] = lv + (rv - lv) * frac;
    }
    i = j + 1;
  }
  return out;
}


const NORM_SETTLE_IDLE_MS = 2000;
const NORM_SETTLE_MAX_MS = 5000;

export function resetTraceAccum(t: S.TraceState) {
  t._smoothCache = null;
  t.swpBandwidth = undefined;
  t.raw = null; t.powers = null; t.avgSum = null; t.avgBinCounts = null; t.avgCount = 0; t.done = false;
  t._noiseFloorT = undefined; t._floorAt = undefined;
}

export function clearTraceNormalization(t: S.TraceState) {
  t._normBuf = null;
  t.reference = null;
  t.referenceRaw = null;
  t.absorbedBins = undefined;
  t.isNormalized = false;
  t._settling = false;
  t._normRefUserLocked = false;
  t._lastAbsorb = undefined;
  t._settleStart = undefined;
  t._noiseFloorT = undefined;
  t._floorAt = undefined;
}

export function restoreAbsoluteTraceScale() {
  if (displayUnit.get() === 'dB') clearDisplayBounds();
  displayUnit.set('dBm');
  setDisplayRef('mode', rawToDisplayRef(refLevel.get()));
}

export function invalidateAllTraces() {
  S.setSwpPower(null);
  S.traces.forEach(t => {
    resetTraceAccum(t);
    clearTraceNormalization(t);
  });
  restoreAbsoluteTraceScale();
  updateNormalizeStatusUI();
}

/**
 * Apply a trace mode without discarding data:
 * - OFF hides the trace but keeps its samples, so re-enabling resumes it.
 * - MAX/MIN/CLEAR_WRITE continue from the samples already displayed.
 * - AVERAGE seeds the accumulator with the current trace (count = 1).
 * Use resetTraceAccum() for the explicit Clear action.
 */
export function applyTraceMode(t: S.TraceState, mode: string) {
  applyMode(t, mode);
}

export function normalizedTraceTop(trace: S.TraceState): number {
  if (trace._settling || !trace.powers) return 0;
  let peak = -Infinity;
  for (const level of trace.powers) {
    if (Number.isFinite(level) && level > peak) peak = level;
  }
  if (!(peak > 0)) return 0;
  const step = Math.max(1, S.dbPerDiv);
  return Math.min(200, Math.ceil(peak / step) * step);
}

export function processTraces(rawPowers: Float32Array) {
  S.setSwpPower(rawPowers);
  const data0 = gapFill(rawPowers);
  let normCleared = false;
  const now = performance.now();
  const rbw = currentRBW.confirmedValue() ?? currentRBW.get();
  const vbw = currentVBW.confirmedValue() ?? currentVBW.get();
  S.traces.forEach(t => {
    if (t.mode === 'OFF') return;
    if ((t.raw && t.raw.length !== data0.length) || (t.reference && t.reference.length !== data0.length)) {
      if (t.isNormalized) normCleared = true;
      clearTraceNormalization(t);
      resetTraceAccum(t);
    }
    if (t.mode === 'VIEW' && t.powers && t.powers.length === data0.length) return;
    if (!t.raw) {
      t.avgSum = null; t.avgBinCounts = null; t.avgCount = 0; t.done = false;
      t.raw = new Float32Array(data0);
    } else {
      t.raw.set(data0);
    }

    let data = t.raw;
    if (t.reference && t.isNormalized && t.reference.length === t.raw.length) {
      if (t._settling) {
        const lastAbsorb = t._lastAbsorb ?? now;
        const settleStart = t._settleStart ?? lastAbsorb;
        if (now - lastAbsorb >= NORM_SETTLE_IDLE_MS || now - settleStart >= NORM_SETTLE_MAX_MS) {
          t._settling = false;
          t._noiseFloorT = undefined;
          t._floorAt = undefined;
        }
      }
      let noiseFloor = t._noiseFloorT || 0;
      if (t._settling) {
        // Update the settling noise-floor estimate at most twice per second.
        if (t._noiseFloorT == null || now - (t._floorAt || 0) >= 500) {
          const tmp = Float32Array.from(t.raw).sort();
          noiseFloor = tmp[Math.floor(t.raw.length * 0.15)];
          t._noiseFloorT = noiseFloor;
          t._floorAt = now;
        }
      }
      if (!t._normBuf || t._normBuf.length !== t.raw.length) {
        t._normBuf = new Float32Array(t.raw.length);
      }
      data = t._normBuf;
      let absorbed = false;
      for (let i = 0; i < t.raw.length; i++) {
        const diff = t.raw[i] - t.reference[i];
        if (t._settling && diff > S.ABSORB_THRESH && t.raw[i] > noiseFloor + 10) {
          t.reference[i] = t.raw[i];
          t.absorbedBins ??= new Uint8Array(t.raw.length);
          t.absorbedBins[i] = 1;
          data[i] = 0;
          absorbed = true;
        } else {
          data[i] = diff;
        }
      }
      if (absorbed) t._lastAbsorb = now;
      if (t._settling) {
        for (let i = 0; i < data.length; i++) {
          if (data[i] > S.NORM_POS_CAP) data[i] = S.NORM_POS_CAP;
        }
      }
    }

    if (accumulateTrace(t, data) && (t.swpBandwidth?.rbw !== rbw || t.swpBandwidth.vbw !== vbw)) {
      t.swpBandwidth = { rbw, vbw };
    }
  });
  const active = S.traces[S.activeTraceIdx];
  if (normCleared && !(active && active.isNormalized && active.reference)) {
    restoreAbsoluteTraceScale();
  } else if (!S.rtaMode && active?.isNormalized && !active._normRefUserLocked && !hasDisplayBounds()) {
    const top = normalizedTraceTop(active);
    if (top > getDisplayTop()) setRelativeDisplayRef(top);
  }
  updateTrackingMarkers();
  updateNormalizeStatusUI();
}
