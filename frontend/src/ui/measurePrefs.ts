/**
 * Client-owned measurement/UI preferences. The backend never reports them, so they are
 * authoritative and do not expire with the intent TTL. Writers use set().
 */
import { createParam } from '../core/params';
import { displayUnit } from './displayState';

/** Harmonic table data source: live / peak-hold / average / frozen. */
export const harmValMode = createParam<string>('harm.valMode', {
	fallback: 'RT', scope: 'meas', authoritative: true,
});
/** Peak list table visible. */
export const peakListVisible = createParam<boolean>('peak.listOn', {
	fallback: false, scope: 'meas', authoritative: true,
});
function thresholdSettings(name: string, fallback: number) {
  return {
    value: createParam<number>(name, {
      fallback, scope: 'meas', authoritative: true, equals: (a, b) => Math.abs(a - b) < 0.05,
    }),
    manual: createParam<boolean>(name + 'UserSet', { fallback: false, scope: 'meas', authoritative: true }),
  };
}

const absoluteThreshold = thresholdSettings('peak.thr', -80);
const relativeThreshold = thresholdSettings('peak.relativeThr', -50);
export const { value: peakThr, manual: peakThrUserSet } = absoluteThreshold;

export function peakThresholdSettings(unit = displayUnit.get()) {
  return unit === 'dB' ? relativeThreshold : absoluteThreshold;
}
/** Normalisation reference window chosen by the user (0 = automatic). */
export const normRefWinUser = createParam<number>('norm.refWinUser', {
	fallback: 0, scope: 'meas', authoritative: true, parse: Number, serialize: String,
});
/** Index into the valley list, used by the peak/valley navigation. */
export const valleySeqPos = createParam<number>('marker.valleySeqPos', {
	fallback: 0, scope: 'meas', authoritative: true, parse: Number, serialize: String,
});
