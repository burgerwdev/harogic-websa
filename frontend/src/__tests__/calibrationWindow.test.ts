import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetAll } from '../core/params';
import * as S from '../core/store';
import { normalizeActiveTrace, setNormalizeReferenceWindow } from '../dsp/normalize';
import { invalidateAllTraces, processTraces } from '../dsp/traces';
import { setTraceMode } from '../ui/traceOps';

const samples = 101;
const trace = S.traces[0];

beforeEach(() => {
  vi.useFakeTimers();
  resetAll();
  S.setRtaMode(false);
  S.setActiveTraceIdx(0);
  S.setFreqArray(Float64Array.from({ length: samples }, (_, i) => 100e6 + i * 100e3));
  invalidateAllTraces();
  trace.mode = 'CLEAR_WRITE';
  setNormalizeReferenceWindow(3);
});

afterEach(() => vi.useRealTimers());

it.each([1, 41])('keeps all bins at 0 dB after the settling calibration absorbs %i signal bins', width => {
  const signal = new Float32Array(samples).fill(-50);
  processTraces(signal);
  normalizeActiveTrace();
  signal.fill(-25, 30, 30 + width);
  processTraces(signal);
  vi.advanceTimersByTime(2500);
  processTraces(signal);
  const zero = new Float32Array(samples);
  expect(trace.powers).toEqual(zero);
  for (const window of [5, 3]) {
    setNormalizeReferenceWindow(window);
    processTraces(signal);
    expect(trace.powers).toEqual(zero);
  }
});

it('applies the selected smoothing window once to a weak calibration signal', () => {
  const signal = new Float32Array(samples).fill(-50);
  signal[50] = -41;
  processTraces(signal);
  normalizeActiveTrace();
  vi.advanceTimersByTime(2500);
  processTraces(signal);
  const threePointLevels = Float32Array.of(0, 0, -3, 6, -3, 0, 0);
  expect(trace.powers?.slice(47, 54)).toEqual(threePointLevels);

  setNormalizeReferenceWindow(5);
  processTraces(signal);
  expect(trace.powers?.[50]).toBeCloseTo(7.2, 3);
  for (const window of [3, 3]) {
    setNormalizeReferenceWindow(window);
    processTraces(signal);
    expect(trace.powers?.slice(47, 54)).toEqual(threePointLevels);
  }
});

it.each(['log', 'power'] as const)('recalibrates a frozen %s average using only its captured samples', domain => {
  const signal = new Float32Array(samples).fill(-60);
  signal[50] = -51;
  processTraces(signal);
  normalizeActiveTrace();
  vi.advanceTimersByTime(2500);
  trace.avgDomain = domain;
  trace.avgTarget = 0;
  setTraceMode('AVERAGE');
  processTraces(signal);
  signal[50] = -48;
  processTraces(signal);
  const average = (levels: number[]) => domain === 'log'
    ? levels.reduce((sum, value) => sum + value, 0) / levels.length
    : 10 * Math.log10(levels.reduce((sum, value) => sum + 10 ** (value / 10), 0) / levels.length);
  setTraceMode('VIEW');
  const live = new Float32Array(samples).fill(-120);
  processTraces(live);
  setNormalizeReferenceWindow(5);
  expect(trace.powers?.[50]).toBeCloseTo(average([7.2, 10.2]), 3);
  processTraces(live);
  expect(trace.raw?.[50]).toBe(-48);
  setTraceMode('AVERAGE');
  processTraces(live);
  expect(trace.powers?.[50]).toBeCloseTo(average([7.2, 10.2, -61.8]), 3);
});

it('enables and clears calibration on the same frozen sweep', () => {
  const capture = new Float32Array(samples).fill(-60);
  processTraces(capture);
  setTraceMode('VIEW');
  const live = new Float32Array(samples).fill(-120);
  processTraces(live);
  normalizeActiveTrace();
  expect(trace.powers?.[50]).toBe(0);
  processTraces(live);
  normalizeActiveTrace();
  expect(trace.powers?.[50]).toBe(-60);
  expect(trace.raw?.[50]).toBe(-60);
});
