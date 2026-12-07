import * as S from '../core/store';
import { centerHz } from '../ui/freqState';
import { fittedFrequency, parabolaFit, getDisplayPowers, getMarkerPowers, getPowersForTrace, markerTraceIdx, peakThresholdForTrace } from './peaks';

interface RankedPeak { idx: number; amp: number; freq: number; }

export function rankedSignalPeaksFor(powers: Float32Array | null, traceIdx = S.activeTraceIdx): RankedPeak[] {
  if (!powers || powers.length < 3) return [];
  const threshold = peakThresholdForTrace(powers, traceIdx);
  const peaks: RankedPeak[] = [];
  for (let i = 1; i < powers.length - 1; i++) {
    const value = powers[i];
    const left = powers[i - 1], right = powers[i + 1];
    if (!isFinite(value) || !isFinite(left) || !isFinite(right) || value <= threshold) continue;
    if (value >= left && value > right) {
      peaks.push({
        idx: i,
        amp: value,
        freq: S.freqArray?.[i] ?? centerHz.get(),
      });
    }
  }
  return peaks.sort((a, b) => b.amp - a.amp);
}

export function rankedSignalPeaks(): RankedPeak[] {
  return rankedSignalPeaksFor(getDisplayPowers());
}

function assign(
  marker: S.MarkerState,
  peaks: RankedPeak[],
  occupied: number[],
): boolean {
  const peak = peaks.find(candidate =>
    !occupied.some(index => Math.abs(index - candidate.idx) <= 5));
  if (!peak) return false;
  const powers = getMarkerPowers(marker);
  const freq = S.freqArray;
  marker.idx = peak.idx;
  marker.freq = powers && freq && freq.length === powers.length
    ? fittedFrequency(freq, peak.idx, parabolaFit(powers, peak.idx).dk) : peak.freq;
  occupied.push(peak.idx);
  return true;
}

export function assignMarkerToBestPeak(marker: S.MarkerState, occupiedOverride?: number[]): boolean {
  const myTrace = markerTraceIdx(marker);
  const occupied = occupiedOverride ?? S.markers
    .filter(other => other.id !== marker.id && other.enabled && other.mode !== 'OFF'
      && other.freq != null && markerTraceIdx(other) === myTrace)
    .map(other => other.idx);
  return assign(marker, rankedSignalPeaksFor(getMarkerPowers(marker), myTrace), occupied);
}

export function updateTrackingMarkers(): boolean {
  const tracked = S.markers
    .filter(marker => marker.tracking && marker.enabled && marker.mode !== 'OFF')
    .sort((a, b) => a.id - b.id);
  if (!tracked.length) return false;
  const peaksByTrace = new Map<number, RankedPeak[]>();
  const peaksFor = (ti: number) => {
    let list = peaksByTrace.get(ti);
    if (!list) {
      list = rankedSignalPeaksFor(getPowersForTrace(ti), ti);
      peaksByTrace.set(ti, list);
    }
    return list;
  };
  const occupiedByTrace = new Map<number, number[]>();
  const occupiedFor = (ti: number) => {
    let list = occupiedByTrace.get(ti);
    if (!list) { list = []; occupiedByTrace.set(ti, list); }
    return list;
  };
  for (const marker of S.markers) {
    if (!marker.tracking && marker.enabled && marker.mode !== 'OFF') {
      occupiedFor(markerTraceIdx(marker)).push(marker.idx);
    }
  }
  let changed = false;
  for (const marker of tracked) {
    const ti = markerTraceIdx(marker);
    const peaks = peaksFor(ti);
    if (!peaks.length) continue;
    const previous = marker.idx;
    const previousFreq = marker.freq;
    if (assign(marker, peaks, occupiedFor(ti)) && (marker.idx !== previous || marker.freq !== previousFreq)) changed = true;
  }
  return changed;
}

export function toggleMarkerTracking(marker: S.MarkerState): void {
  marker.tracking = !marker.tracking;
  if (marker.tracking) {
    marker.enabled = true;
    if (marker.mode === 'OFF') marker.mode = 'NORMAL';
    updateTrackingMarkers();
  }
}
