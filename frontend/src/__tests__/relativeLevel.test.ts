import { beforeEach, expect, it, vi } from 'vitest';
import * as S from '../core/store';
import { resetAll } from '../core/params';
import { processTraces } from '../dsp/traces';
import { getY, markerX, plotRect } from '../render/plot';
import { renderAll, renderGrid, renderTraceLine } from '../render/spectrum';
import { setRenderer } from '../render/redraw';
import { getAbsoluteDisplayRef, getDisplayRef, getDisplayTop, setDisplayBounds } from '../ui/displayRef';
import { displayOffset, displayUnit } from '../ui/displayState';
import { initLimits, refreshLimitUnits } from '../ui/limits';
import { markerToRefLevel } from '../ui/panels/markers';
import { commitLevelOffset } from '../ui/panels/refAmp';
import { clearLevelView, zoomEnabled } from '../ui/spectrumViewport';
import { resetAxisPreview } from '../ui/axisDrag';
import { ctxCalls, resetCtxCalls } from './setup';

beforeEach(() => {
  resetAll();
  resetAxisPreview();
  clearLevelView();
  setRenderer(null);
  S.setRtaMode(false);
  S.setSdrMode(false);
  S.setViewMode('std');
  S.setLevelUnit('dBm');
  S.setActiveTraceIdx(0);
  S.setActiveMkrId(1);
  S.setDbPerDiv(10);
  for (const trace of S.traces) {
    Object.assign(trace, { mode: 'OFF', isNormalized: false, reference: null, raw: null, powers: null });
  }
  for (const marker of S.markers) {
    Object.assign(marker, { enabled: false, mode: 'OFF', traceId: null, freq: null });
  }
});

it('aligns relative and absolute traces, their markers and the top line with external compensation', () => {
  document.body.innerHTML = '<output id="info-ref"></output><table><tbody id="marker-tbody"></tbody></table>';
  const n = 101;
  S.setFreqArray(Float64Array.from({ length: n }, (_, i) => 100e6 + i * 1e5));
  const [relative, absolute] = S.traces;
  Object.assign(relative, { mode: 'CLEAR_WRITE', isNormalized: true, reference: new Float32Array(n).fill(-50), powers: new Float32Array(n).fill(3) });
  Object.assign(absolute, { mode: 'CLEAR_WRITE', powers: new Float32Array(n).fill(-40) });
  Object.assign(S.markers[0], { enabled: true, mode: 'NORMAL', idx: 36, traceId: 1 });
  Object.assign(S.markers[1], { enabled: true, mode: 'NORMAL', idx: 72, traceId: 2 });
  displayUnit.set('dB');
  commitLevelOffset(20);
  markerToRefLevel();
  const rect = plotRect();
  expect(getDisplayRef()).toBe(3);
  expect(document.getElementById('info-ref')?.textContent).toBe('3.0 dB');
  renderGrid();
  expect(S.canvas.dataset.yLabels?.split(',')[0]).toBe('3');
  resetCtxCalls();
  renderTraceLine(relative);
  expect(ctxCalls[0].y).toBe(rect.y);
  resetCtxCalls();
  renderTraceLine(absolute);
  const absoluteY = rect.y + (3 - (-40 + 20)) / 100 * rect.h;
  expect(ctxCalls[0].y).toBeCloseTo(absoluteY);
  resetCtxCalls();
  renderAll();
  const markerRight = markerX(S.markers[1], n) + 5;
  const diamond = ctxCalls.find(c => c.op === 'lineTo' && Math.abs(c.x - markerRight) < 1e-6);
  expect(diamond?.y).toBeCloseTo(absoluteY - 15);
});

it('keeps relative zoom bounds, samples and automatic headroom in calibrated dB', () => {
  const trace = S.traces[0];
  Object.assign(trace, { mode: 'CLEAR_WRITE', isNormalized: true, _settling: false, _normRefUserLocked: false, reference: new Float32Array(3).fill(-50) });
  displayUnit.set('dB');
  commitLevelOffset(20);
  processTraces(Float32Array.of(-50, -47, -50));
  expect(getDisplayTop()).toBe(10);
  zoomEnabled.set(true);
  setDisplayBounds(10, -30);
  expect(getY(10)).toBe(plotRect().y);
  expect(getY(-30)).toBe(plotRect().y + plotRect().h);
  const abs = getAbsoluteDisplayRef();
  commitLevelOffset(35);
  expect(getDisplayTop()).toBe(10);
  expect(getAbsoluteDisplayRef()).toBe(abs + 15);
  renderGrid();
  expect(S.canvas.dataset.yLabels?.split(',')[0]).toBe('10');
});

it('refreshes the existing limit controls and repaints once when external compensation changes', () => {
  document.body.innerHTML = '<div id="limit-rows"></div>';
  localStorage.setItem('websa-limits', JSON.stringify({ points: [{freqHz: 1e6, level: -40}, {freqHz: 2e6, level: -60}] }));
  initLimits();
  const first = document.querySelector<HTMLInputElement>('.limit-level')!;
  const freq = document.querySelector<HTMLInputElement>('.limit-freq')!;
  freq.focus();
  freq.value = '1.125';
  const paint = vi.fn();
  setRenderer(paint);
  commitLevelOffset(20);
  expect(paint).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.limit-level')).toBe(first);
  expect(document.activeElement).toBe(freq);
  expect(freq.value).toBe('1.125');
  expect(first.value).toBe('-20.0');
  S.setLevelUnit('dBuV');
  refreshLimitUnits();
  expect(first.value).toBe('87.0');
  expect(first.nextElementSibling?.textContent).toBe('dBuV');
  expect(displayOffset.get()).toBe(20);
});
