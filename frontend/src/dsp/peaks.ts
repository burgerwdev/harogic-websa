// DSP peak/valley engine: three-stage peak finding + valley-dip merging + frequency-direction traversal
import * as S from '../core/store';
import type { ExtremaItem } from '../core/store';
import { smoothForDisplay } from './smooth';
import { percentileApprox } from './stats';

/** dk is the fitted offset in bins, clamped to [-0.5, 0.5]. */
export function parabolaFit(p: ArrayLike<number>, k: number): { dk: number; y: number } {
  const y0 = p[k - 1], y1 = p[k], y2 = p[k + 1];
  if (!isFinite(y0) || !isFinite(y1) || !isFinite(y2)) return { dk: 0, y: y1 };
  const denom = y0 - 2 * y1 + y2;
  if (Math.abs(denom) < 1e-9) return { dk: 0, y: y1 };
  const rawDk = -0.5 * (y2 - y0) / denom;
  if (!isFinite(rawDk)) return { dk: 0, y: y1 };
  const dk = Math.max(-0.5, Math.min(0.5, rawDk));
  const y = y1 + 0.5 * dk * (y2 - y0) + 0.5 * dk * dk * denom;
  return { dk, y: isFinite(y) ? y : y1 };
}

export function fittedFrequency(fa: ArrayLike<number>, idx: number, dk: number): number {
  return fa[idx] + dk * adjacentBinHz(fa, idx, dk);
}

// P3: Excursion — retrace both sides by ≥dL dB
export function hasExcursion(p: ArrayLike<number>, k: number, dL: number, isPeak: boolean): boolean {
  const v = p[k];
  const maxStep = Math.max(100, Math.min(2000, Math.floor(p.length * 0.1)));
  let l = false, r = false;
  for (let i = k - 1; i >= 0; i--) {
    if (isPeak ? (v - p[i] >= dL) : (p[i] - v >= dL)) { l = true; break; }
    if (k - i > maxStep) break;
  }
  for (let i = k + 1; i < p.length; i++) {
    if (isPeak ? (v - p[i] >= dL) : (p[i] - v >= dL)) { r = true; break; }
    if (i - k > maxStep) break;
  }
  return l && r;
}

export function getTraceDisplay(t: S.TraceState): Float32Array | null {
  const w = smoothBins.get();
  if (w > 1 && t.powers) {
    const mode = t.mode === 'VIEW' ? (t.prevMode || 'CLEAR_WRITE') : t.mode;
    const rev = t.rev ?? -1;
    const cached = t._smoothCache;
    if (cached && cached.src === t.powers && cached.rev === rev && cached.mode === mode && cached.w === w) {
      return cached.out;
    }
    const out = smoothForDisplay(t.powers, mode);
    t._smoothCache = { src: t.powers, rev, mode, w, out };
    return out;
  }
  return t.powers;
}

export function getPowersForTrace(traceIdx: number): Float32Array | null {
  const t = S.traces[traceIdx];
  if (!t || t.mode === 'OFF') return null;
  if (S.rtaMode) return S.rtaDisplays[traceIdx] ?? null;
  return getTraceDisplay(t);
}

export function getDisplayPowers(): Float32Array | null {
  // Marker, cursor and peak-list readouts belong to the selected processed trace.
  // Raw live frames and other traces have different Hold/Average/View histories.
  return getPowersForTrace(S.activeTraceIdx);
}

export function markerTraceIdx(marker: S.MarkerState | null | undefined): number {
  return marker?.traceId != null ? marker.traceId - 1 : S.activeTraceIdx;
}

export function isMarkerRelativeDb(marker: S.MarkerState | null | undefined): boolean {
  if (S.rtaMode) return false;
  const t = S.traces[markerTraceIdx(marker)];
  return !!(t && t.isNormalized && t.reference);
}

export function getMarkerPowers(marker: S.MarkerState | null | undefined): Float32Array | null {
  return getPowersForTrace(markerTraceIdx(marker));
}

export function peakThresholdForTrace(powers: Float32Array, traceIdx: number): number {
  const target = S.traces[traceIdx];
  const targetNormalized = !S.rtaMode && !!(target?.isNormalized && target.reference);
  const settings = peakThresholdSettings(targetNormalized ? 'dB' : 'dBm');
  if (traceIdx !== S.activeTraceIdx && !settings.manual.get()) {
    const robust = percentileApprox(powers, 0.995);
    if (Number.isFinite(robust) && robust > -200) return Math.round(robust - 50);
    return targetNormalized ? -50 : -120;
  }
  return settings.value.get();
}

export function findExtremesOrdered(_dir: string, isPeak: boolean, traceIdx = S.activeTraceIdx): ExtremaItem[] {
  const t = S.traces[traceIdx];
  const disp = getPowersForTrace(traceIdx);
  if (!disp) return [];
  const smoothed = !S.rtaMode && smoothBins.get() > 1;
  const raw = (S.rtaMode ? S.rtaDisplays[traceIdx] : t?.powers) ?? disp;
  const thr = peakThresholdForTrace(disp, traceIdx);
  const isNorm = !S.rtaMode && !!(t && t.reference && t.isNormalized);
  const EXCURSION = 6;
  const DEPTH = 3;
  const fa = S.freqArray || new Float64Array(disp.length);
  const res: ExtremaItem[] = [];
  for (let i = 1; i < disp.length - 1; i++) {
    const v = disp[i], l = disp[i - 1], r = disp[i + 1];
    if (!isFinite(v) || !isFinite(l) || !isFinite(r)) continue;
    if (isPeak) {
      if (v > thr && v >= l && v >= r && hasExcursion(disp, i, EXCURSION, true)) {
        const fit = parabolaFit(disp, i);
        res.push({ i, v, f: fittedFrequency(fa, i, fit.dk), a: fit.y });
      }
    } else {
      const isV = isNorm ? (v < -1.0 && v <= l && v <= r)
        : (v <= l && v <= r && Math.max(l - v, r - v) >= DEPTH);
      if (isV && hasExcursion(disp, i, EXCURSION, false)) {
        if (smoothed) {
          const half = (smoothBins.get() - 1) >> 1;
          const N = Math.max(2, half);
          let bi = i, bv = raw[i];
          for (let j = Math.max(0, i - N); j <= Math.min(raw.length - 1, i + N); j++) {
            if (isFinite(raw[j]) && raw[j] < bv) { bv = raw[j]; bi = j; }
          }
          const fit = parabolaFit(raw, bi);
          res.push({ i: bi, v: bv, sv: v, f: fittedFrequency(fa, bi, fit.dk), a: fit.y });
        } else {
          const fit = parabolaFit(disp, i);
          res.push({ i, v, sv: v, f: fittedFrequency(fa, i, fit.dk), a: fit.y });
        }
      }
    }
  }
  res.sort((a, b) => a.i - b.i);
  const out: ExtremaItem[] = [];
  const dedupWin = isPeak ? 3 : 25;
  for (const pk of res) {
    let merged = false;
    for (let j = 0; j < out.length; j++) {
      if (Math.abs(pk.i - out[j].i) < dedupWin) {
        if (isPeak) {
          if (pk.v > out[j].v) out[j] = pk;
        } else {
          const lo = Math.max(0, Math.min(pk.i, out[j].i) - dedupWin);
          const hi = Math.min(disp.length - 1, Math.max(pk.i, out[j].i) + dedupWin);
          let bi = out[j].i, bv = disp[out[j].i];
          for (let k = lo; k <= hi; k++) {
            if (isFinite(disp[k]) && disp[k] < bv) { bv = disp[k]; bi = k; }
          }
          const fit = parabolaFit(disp, bi);
          out[j] = { i: bi, v: bv, sv: bv, f: fittedFrequency(fa, bi, fit.dk), a: fit.y };
        }
        merged = true;
        break;
      }
    }
    if (!merged) out.push(pk);
  }
  return out;
}

export function nextExtreme(dir: string, isPeak: boolean) {
  const m = S.markers.find(x => x.id === S.activeMkrId);
  if (!m) return;
  const traceIdx = m.traceId != null ? m.traceId - 1 : S.activeTraceIdx;
  const list = findExtremesOrdered(dir, isPeak, traceIdx);
  if (!list.length) return;
  let pos = -1, bd = 1e9;
  for (let j = 0; j < list.length; j++) {
    const d = Math.abs(list[j].i - m.idx);
    if (d <= 3 && d < bd) { bd = d; pos = j; }
  }
  const minJump = isPeak ? 3 : 25;
  if (pos < 0) {
    if (dir === 'right') {
      const nxt = list.find(x => x.i > m.idx && Math.abs(x.i - m.idx) >= minJump)
        || list.find(x => x.i > m.idx) || list[0];
      setMarkerIdx(nxt.i, nxt.f);
    } else {
      const lefts = list.filter(x => x.i < m.idx);
      const far = lefts.filter(x => Math.abs(x.i - m.idx) >= minJump);
      const nxt = far.length ? far[far.length - 1]
        : (lefts.length ? lefts[lefts.length - 1] : list[list.length - 1]);
      setMarkerIdx(nxt.i, nxt.f);
    }
    return;
  }
  const nxt = dir === 'right' ? list[(pos + 1) % list.length]
    : list[(pos - 1 + list.length) % list.length];
  setMarkerIdx(nxt.i, nxt.f);
}

export function setMarkerIdx(idx: number, freqHz?: number) {
  const m = S.markers.find(x => x.id === S.activeMkrId);
  if (!m) return;
  m.enabled = true;
  if (m.mode === 'OFF') m.mode = 'NORMAL';
  m.tracking = false;
  const fa = S.freqArray;
  const maxI = fa ? fa.length - 1 : 1000;
  m.idx = Math.max(0, Math.min(maxI, Math.round(idx)));
  m.freq = (freqHz != null && isFinite(freqHz) && freqHz > 0) ? freqHz : markerFreqHz(m.idx);
  requestRender();
}

import { adjacentBinHz, markerFreqHz } from '../core/markerCommon';
import { requestRender } from '../render/redraw';
import { smoothBins } from '../ui/displayState';
import { peakThresholdSettings } from '../ui/measurePrefs';
