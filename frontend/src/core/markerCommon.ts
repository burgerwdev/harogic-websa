// Marker common: index/frequency/relocation (decoupled from render to avoid circular deps)
import * as S from './store';
import { centerHz } from '../ui/freqState';

export function clampBin(idx: number, len: number): number {
  if (len <= 0) return 0;
  return Math.max(0, Math.min(len - 1, Math.round(idx)));
}

export function markerFreqHz(idx: number): number {
  const fa = S.freqArray;
  if (fa && fa.length > 1) return fa[clampBin(idx, fa.length)];
  return centerHz.get();
}

/** Bin width on the side of the sample containing the interpolated frequency. */
export function adjacentBinHz(fa: ArrayLike<number>, idx: number, direction: number): number {
  if (fa.length < 2) return 0;
  const left = Math.max(0, Math.min(fa.length - 2, direction < 0 ? idx - 1 : idx));
  return fa[left + 1] - fa[left];
}

export function markerBinOffset(m: S.MarkerState, idx: number): number {
  const fa = S.freqArray;
  if (m.freq == null || !Number.isFinite(m.freq) || !fa || idx < 0 || idx >= fa.length
      || m.freq < fa[0] || m.freq > fa[fa.length - 1]) return 0;
  const delta = m.freq - fa[idx];
  const step = adjacentBinHz(fa, idx, delta);
  return step > 0 && Math.abs(delta) <= 0.6 * step ? delta / step : 0;
}

export function markerDisplayFreqHz(m: S.MarkerState, idx = m.idx): number {
  const fa = S.freqArray;
  if (!fa || fa.length < 2) return m.freq != null && Number.isFinite(m.freq) && m.freq > 0 ? m.freq : markerFreqHz(idx);
  const bin = clampBin(idx, fa.length);
  return m.freq != null && markerBinOffset(m, bin) !== 0 ? m.freq : fa[bin];
}

/** Frequencies must be in ascending order. */
export function nearestFreqBin(fa: ArrayLike<number>, freqHz: number): number {
  const n = fa.length;
  if (n <= 1) return 0;
  if (freqHz <= fa[0]) return 0;
  if (freqHz >= fa[n - 1]) return n - 1;
  let lo = 0, hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (fa[mid] < freqHz) lo = mid;
    else hi = mid;
  }
  return Math.abs(fa[hi] - freqHz) < Math.abs(freqHz - fa[lo]) ? hi : lo;
}

// After the frequency axis updates, map each enabled marker to the nearest point of the new axis by its recorded frequency
export function retrackMarkers() {
  const fa = S.freqArray;
  if (!fa || !fa.length) return;
  S.markers.forEach(m => {
    if (m.enabled && m.freq != null && Number.isFinite(m.freq)) {
      m.idx = nearestFreqBin(fa, m.freq);
    } else if (m.idx >= fa.length || m.idx < 0) {
      m.idx = clampBin(m.idx, fa.length);
    }
  });
}
