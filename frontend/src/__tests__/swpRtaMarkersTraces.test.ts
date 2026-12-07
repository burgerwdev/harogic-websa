import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as S from '../core/store';
import { resetAll } from '../core/params';
import { accumulateTrace, applyMode, setAverageCount } from '../dsp/accumulator';
import { gapFill, processTraces, resetTraceAccum } from '../dsp/traces';
import { normalizeActiveTrace, resetActiveTraceNormalize } from '../dsp/normalize';
import { findExtremesOrdered, getMarkerPowers, parabolaFit, setMarkerIdx } from '../dsp/peaks';
import { activeMarkerPeak, activeMarkerNextPeakRight, markerToCenter, selectMarker, toggleMarkersAll, markerToRefLevel } from '../ui/panels/markers';
import { initMarkerTable, updateMarkerTable } from '../render/markerTable';
import { parseHexColorToAbgr } from '../render/waterfall';
import { DensityRelease } from '../dsp/densityRelease';
import { zoomEnabled, clearLevelView, sampleStepHz, samplesInView, setCapture } from '../ui/spectrumViewport';
import { displayUnit, smoothBins } from '../ui/displayState';
import { setDisplayBounds, getDisplayTop, hasDisplayBounds } from '../ui/displayRef';
import { getX, getY, plotRect } from '../render/plot';
import { updateTrackingMarkers } from '../dsp/markerTracking';
import { bindCanvas } from '../ui/controls';
import { initTrigger } from '../ui/trigger';
import { syncTriggerMode, trigLevel } from '../ui/triggerState';
import { clearRtaTrace, exportActiveTraceCsv, exportPeakListCsv, switchTraceTab } from '../ui/traceOps';
import { graphMode } from '../ui/graphMode';
import { spanHz } from '../ui/freqState';
import { waterfallOn } from '../ui/waterfallState';
import { renderStatus, setInteractionRenderer, setRenderer } from '../render/redraw';
import { setWS } from '../core/wsSend';
import { peakListVisible, peakThresholdSettings, peakThr, peakThrUserSet } from '../ui/measurePrefs';
import { markerDisplayFreqHz } from '../core/markerCommon';
import { peakThrManual, updatePeakTable } from '../render/peaklist';
import { renderAll } from '../render/spectrum';
import { ctxCalls, resetCtxCalls } from './setup';
import { fmtReadoutLevel } from '../core/level';
import { connectWS } from '../core/ws';

const FREQ = Float64Array.from({ length: 101 }, (_, i) => 100e6 + i * 1e5);

async function captureCsv(exportCsv: () => void): Promise<string | undefined> {
  let blob: Blob | undefined;
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = (value: Blob) => { blob = value; return 'blob:test'; };
  URL.revokeObjectURL = () => {};
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    exportCsv();
    return await blob?.text();
  } finally {
    click.mockRestore();
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
}

beforeEach(() => {
  resetAll();
  setRenderer(null);
  S.setSwpHold(false);
  clearLevelView();
  S.setPeakMarks(null);
  document.body.innerHTML =
    '<button id="btn-markers-all"></button>' +
    '<button id="btn-marker-tracking"></button>' +
    '<button id="btn-normalize"></button>' +
    '<table><tbody id="marker-tbody"></tbody></table>';
  S.setFreqArray(FREQ);
  S.setActiveTraceIdx(0);
  S.setRtaMode(false);
  S.setSdrMode(false);
  S.setViewMode('std');
  S.setCurrentGapFill(true);
  displayUnit.set('dBm');
  smoothBins.set(1);
  peakThr.set(-80);
  peakThrUserSet.set(true);
  S.traces.forEach((t, i) => {
    resetTraceAccum(t);
    t.mode = i === 0 ? 'CLEAR_WRITE' : 'OFF';
    t.reference = null;
    t.referenceRaw = null;
    t.isNormalized = false;
    t._settling = false;
    t._normRefUserLocked = false;
    t.avgTarget = 16;
    t.avgTargetRta = 16;
    t.avgDomain = 'log';
  });
  S.markers.forEach((m, i) => {
    m.enabled = false;
    m.mode = 'OFF';
    m.idx = 0;
    m.refId = i === 0 ? 2 : 1;
    m.traceId = null;
    m.freq = null;
    m.tracking = false;
  });
  S.setActiveMkrId(1);
});

describe('Markers & peak search regression fixes', () => {
  it('selectMarker preserves manually placed position of an already-enabled marker', () => {
    const p = new Float32Array(FREQ.length).fill(-100);
    p[50] = -10;
    S.traces[0].powers = p;
    selectMarker(1);
    expect(S.markers[0].idx).toBe(50);

    setMarkerIdx(20);
    expect(S.markers[0].idx).toBe(20);

    selectMarker(1);
    expect(S.markers[0].idx).toBe(20);
  });

  it('toggleMarkersAll does not block M1 on bin 2 due to unplaced M2..M4 at idx=0', () => {
    const p = new Float32Array(FREQ.length).fill(-100);
    p[2] = -5;
    p[30] = -20;
    p[60] = -30;
    p[90] = -40;
    S.traces[0].powers = p;
    toggleMarkersAll();
    expect(S.markers.map(m => m.idx)).toEqual([2, 30, 60, 90]);
  });

  it('manual marker move disables tracking', () => {
    const p = new Float32Array(FREQ.length).fill(-100);
    p[40] = -10;
    S.traces[0].powers = p;
    S.markers[0].enabled = true;
    S.markers[0].mode = 'NORMAL';
    S.markers[0].tracking = true;
    setMarkerIdx(15);
    expect(S.markers[0].idx).toBe(15);
    expect(S.markers[0].tracking).toBe(false);
  });

  it('DELTA marker disallows self-ref, ignores OFF refs, preserves sign, and supports cross-trace traceId', () => {
    const t1 = new Float32Array(FREQ.length).fill(-80);
    const t2 = new Float32Array(FREQ.length).fill(-60);
    t1[20] = -30;
    t2[50] = -20;
    S.traces[0].mode = 'CLEAR_WRITE';
    S.traces[0].powers = t1;
    S.traces[1].mode = 'CLEAR_WRITE';
    S.traces[1].powers = t2;

    S.markers[0].enabled = true;
    S.markers[0].mode = 'NORMAL';
    S.markers[0].idx = 20;
    S.markers[0].traceId = 1;

    S.markers[1].enabled = true;
    S.markers[1].mode = 'DELTA';
    S.markers[1].idx = 50;
    S.markers[1].refId = 1;
    S.markers[1].traceId = 2;

    expect(getMarkerPowers(S.markers[0])).toBe(t1);
    expect(getMarkerPowers(S.markers[1])).toBe(t2);

    initMarkerTable();
    updateMarkerTable(t1);
    const rows = document.querySelectorAll('#marker-tbody tr');
    const m1Refs = [...rows[0].children[4].querySelectorAll('option')].map(o => o.value);
    expect(m1Refs).not.toContain('1');
    expect(rows[1].children[2].textContent).toContain('Δ+');
    expect(rows[1].children[3].textContent).toContain('Δ+10.00 dB');

    S.markers[0].enabled = false;
    updateMarkerTable(t1);
    expect(rows[1].children[2].textContent).toMatch(/^-\s*\//);
    expect(rows[1].children[3].textContent).toMatch(/^-\s*\//);
  });

  it('parabolaFit clamps dk to [-0.5, 0.5] and fmtReadoutLevel handles NaN in dB mode', () => {
    const edge = new Float32Array([-10, -10.0001, -40]);
    const fit = parabolaFit(edge, 1);
    expect(Math.abs(fit.dk)).toBeLessThanOrEqual(0.5);
    expect(Number.isFinite(fit.y)).toBe(true);

    displayUnit.set('dB');
    expect(fmtReadoutLevel(NaN)).toBe('-');
  });

  it('findExtremesOrdered refines smoothed valleys onto raw trace', () => {
    const p = new Float32Array(FREQ.length).fill(-20);
    p[50] = -40;
    p[49] = -28;
    p[51] = -28;
    S.traces[0].powers = p;
    smoothBins.set(5);
    const valleys = findExtremesOrdered('right', false);
    expect(valleys.length).toBeGreaterThan(0);
    expect(valleys[0].i).toBe(50);
  });
});

describe('Trace accumulation, gapFill, normalization & rendering fixes', () => {
  it('restarts finite-N average without dropping the first incoming frame and supports power domain', () => {
    const t = S.traces[0];
    t.mode = 'AVERAGE';
    t.avgTarget = 4;
    t.avgDomain = 'log';
    accumulateTrace(t, new Float32Array([-20, -20]));
    setAverageCount(t, 8);
    accumulateTrace(t, new Float32Array([-50, -50]));
    expect(t.powers![0]).toBeCloseTo(-50, 4);
    expect(t.avgCount).toBe(1);

    resetTraceAccum(t);
    t.mode = 'AVERAGE';
    t.avgTarget = 0;
    t.avgDomain = 'power';
    accumulateTrace(t, new Float32Array([0, 0]));
    accumulateTrace(t, new Float32Array([-10, -10]));
    expect(t.powers![0]).toBeCloseTo(10 * Math.log10(0.55), 3);
  });

  it('prevents NaN poisoning in AVERAGE/MAX_HOLD and preserves cumulative count across VIEW freeze', () => {
    const t = S.traces[0];
    t.mode = 'AVERAGE';
    t.avgTarget = 0;
    accumulateTrace(t, new Float32Array([-40, -40]));
    accumulateTrace(t, new Float32Array([NaN, -50]));
    expect(Number.isFinite(t.powers![0])).toBe(true);
    expect(t.powers![1]).toBeCloseTo(-45, 4);

    applyMode(t, 'VIEW');
    applyMode(t, 'AVERAGE');
    expect(t.avgCount).toBe(2);
    accumulateTrace(t, new Float32Array([-40, -60]));
    expect(t.avgCount).toBe(3);
    expect(t.powers![1]).toBeCloseTo(-50, 4);
  });

  it('keeps exact per-bin cumulative average across NaN gaps in both Log and Power domains', () => {
    const t = S.traces[0];
    resetTraceAccum(t);
    t.mode = 'AVERAGE';
    t.avgTarget = 0;
    t.avgDomain = 'log';
    accumulateTrace(t, new Float32Array([-60, -80]));
    accumulateTrace(t, new Float32Array([NaN, -80]));
    accumulateTrace(t, new Float32Array([-60, -80]));
    expect(t.powers![0]).toBeCloseTo(-60, 4);
    expect(t.powers![1]).toBeCloseTo(-80, 4);

    resetTraceAccum(t);
    t.mode = 'AVERAGE';
    t.avgTarget = 0;
    t.avgDomain = 'power';
    accumulateTrace(t, new Float32Array([-60, -80]));
    accumulateTrace(t, new Float32Array([NaN, -80]));
    accumulateTrace(t, new Float32Array([-60, -80]));
    expect(t.powers![0]).toBeCloseTo(-60, 4);
    expect(t.powers![1]).toBeCloseTo(-80, 4);
  });

  it('gapFill linearly interpolates 1-bin gaps and clamps edges cleanly', () => {
    const filled = gapFill(new Float32Array([NaN, -20, NaN, -40, NaN]));
    expect(filled[0]).toBeCloseTo(-20, 4);
    expect(filled[2]).toBeCloseTo(-30, 4);
    expect(filled[4]).toBeCloseTo(-40, 4);
  });

  it('normalization _settling terminates and stops clipping positive gain', () => {
    let now = 1000;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      S.traces[0].powers = new Float32Array(FREQ.length).fill(-50);
      normalizeActiveTrace();
      expect(S.traces[0]._settling).toBe(true);
      processTraces(new Float32Array(FREQ.length).fill(-50));
      now += 2500;
      processTraces(new Float32Array(FREQ.length).fill(-45));
      expect(S.traces[0]._settling).toBe(false);
      expect(S.traces[0].powers![0]).toBeCloseTo(5, 3);
      expect(getDisplayTop()).toBeGreaterThanOrEqual(5);
      expect(getY(5)).toBeGreaterThanOrEqual(plotRect().y);
      processTraces(new Float32Array(FREQ.length).fill(-25));
      expect(getDisplayTop()).toBe(30);

      S.traces[1].mode = 'CLEAR_WRITE';
      S.traces[1].powers = new Float32Array(FREQ.length).fill(-60);
      S.traces[1].isNormalized = false;
      S.traces[1].reference = null;
      switchTraceTab(1);
      expect(displayUnit.get()).toBe('dBm');
      switchTraceTab(0);
      expect(displayUnit.get()).toBe('dB');
      expect(getDisplayTop()).toBe(30);

      const frame = new Float32Array(FREQ.length).fill(-50);
      frame[10] = -47;
      frame[20] = -35;
      processTraces(frame);
      S.markers[0].enabled = true;
      S.markers[0].mode = 'NORMAL';
      S.markers[0].idx = 10;
      S.markers[0].traceId = null;
      S.setActiveMkrId(1);
      markerToRefLevel();
      expect(getDisplayTop()).toBeCloseTo(3, 1);
      processTraces(frame);
      expect(getDisplayTop()).toBeCloseTo(3, 1);
    } finally {
      spy.mockRestore();
    }
  });

  it('restores each relative top on tab entry and honors the reference on the selected tab', () => {
    for (const [index, gain] of [25, 3].entries()) {
      Object.assign(S.traces[index], { mode: 'CLEAR_WRITE', isNormalized: true,
        reference: new Float32Array(FREQ.length).fill(-50), powers: new Float32Array(FREQ.length).fill(gain) });
    }
    switchTraceTab(0);
    expect(getDisplayTop()).toBe(30);
    switchTraceTab(1);
    expect(getDisplayTop()).toBe(10);
    Object.assign(S.markers[0], { enabled: true, mode: 'NORMAL' });
    zoomEnabled.set(true);
    setDisplayBounds(-20, -90);
    markerToRefLevel();
    expect(getDisplayTop()).toBe(3);
    expect(hasDisplayBounds()).toBe(false);
    switchTraceTab(1);
    expect(getDisplayTop()).toBe(3);
    switchTraceTab(0);
    expect(getDisplayTop()).toBe(30);
    switchTraceTab(1);
    expect(S.traces[1]._normRefUserLocked).toBe(false);
    expect(getDisplayTop()).toBe(10);
  });

  it('discards calibration if the first sweep after normalization has a new length', () => {
    S.traces[0].powers = new Float32Array(FREQ.length).fill(-70);
    normalizeActiveTrace();
    expect(displayUnit.get()).toBe('dB');
    processTraces(Float32Array.of(-70, -30, -70));
    expect(S.traces[0].reference).toBeNull();
    expect(displayUnit.get()).toBe('dBm');
    expect(S.traces[0].powers?.[1]).toBe(-30);
  });

  it('can toggle normalization off before the next sweep during Hold', () => {
    S.traces[1].mode = 'CLEAR_WRITE';
    processTraces(new Float32Array(FREQ.length).fill(-50));
    normalizeActiveTrace();
    switchTraceTab(1);
    S.setSwpHold(true);
    normalizeActiveTrace();
    expect(S.traces[1].powers).toBeNull();
    normalizeActiveTrace();
    expect(displayUnit.get()).toBe('dBm');
    expect(S.traces[1].isNormalized).toBe(false);
    expect(S.traces[0].isNormalized).toBe(true);
  });

  it('uses each marker bound trace unit for readouts and Mkr->Ref without leaking dB to hardware SET_REF', () => {
    const sent: any[] = [];
    const fakeWs = { readyState: 1, send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as WebSocket;
    setWS(fakeWs);
    try {
      S.setActiveTraceIdx(0);
      displayUnit.set('dBm');
      S.traces[0].mode = 'CLEAR_WRITE';
      S.traces[0].powers = new Float32Array(FREQ.length).fill(-50);
      S.traces[1].mode = 'CLEAR_WRITE';
      S.traces[1].powers = new Float32Array(FREQ.length).fill(3);
      S.traces[1].reference = new Float32Array(FREQ.length).fill(-50);
      S.traces[1].isNormalized = true;

      S.markers[0].enabled = true;
      S.markers[0].mode = 'NORMAL';
      S.markers[0].idx = 10;
      S.markers[0].traceId = 2;
      S.setActiveMkrId(1);

      initMarkerTable();
      updateMarkerTable(S.traces[0].powers);
      const row0 = document.querySelector('#marker-tbody tr')!;
      expect(row0.children[3].textContent).toBe('3.00 dB');

      markerToRefLevel();
      expect(sent.filter(c => c.cmd === 'SET_REF')).toHaveLength(0);

      S.traces[0].reference = new Float32Array(FREQ.length).fill(-50);
      S.traces[0].isNormalized = true;
      S.traces[1].reference = null;
      S.traces[1].isNormalized = false;
      S.traces[1].powers = new Float32Array(FREQ.length).fill(-40);
      displayUnit.set('dB');

      updateMarkerTable(S.traces[0].powers);
      expect(row0.children[3].textContent).toBe('-40.00 dBm');

      markerToRefLevel();
      const refCmds = sent.filter(c => c.cmd === 'SET_REF');
      expect(refCmds).toHaveLength(1);
      expect(refCmds[0].ref).toBe(-40);

      S.markers[1].enabled = true;
      S.markers[1].mode = 'DELTA';
      S.markers[1].refId = 1;
      S.markers[1].idx = 20;
      S.markers[1].traceId = 1;
      updateMarkerTable(S.traces[0].powers);
      const row1 = document.querySelectorAll('#marker-tbody tr')[1]!;
      expect(row1.children[3].textContent).toContain('Δ- /');
    } finally {
      setWS(null);
    }
  });

  it('tracks markers on different traces independently without pushing them off shared peaks', () => {
    const p1 = new Float32Array(FREQ.length).fill(-90);
    const p2 = new Float32Array(FREQ.length).fill(-90);
    p1[20] = -20; p1[45] = -35;
    p2[20] = -18; p2[45] = -40;
    S.traces[0].mode = 'CLEAR_WRITE'; S.traces[0].powers = p1;
    S.traces[1].mode = 'CLEAR_WRITE'; S.traces[1].powers = p2;
    peakThr.set(-80); peakThrUserSet.set(true);

    S.markers[0].enabled = true; S.markers[0].mode = 'NORMAL'; S.markers[0].tracking = true; S.markers[0].traceId = 1;
    S.markers[1].enabled = true; S.markers[1].mode = 'NORMAL'; S.markers[1].tracking = true; S.markers[1].traceId = 2;
    updateTrackingMarkers();
    expect(S.markers[0].idx).toBe(20);
    expect(S.markers[1].idx).toBe(20);
  });

  it('tracks an absolute bound trace even when active trace is normalized with a dB peak threshold', () => {
    S.setActiveTraceIdx(0);
    S.traces[0].mode = 'CLEAR_WRITE';
    S.traces[0].powers = new Float32Array(FREQ.length).fill(-5);
    S.traces[0].reference = new Float32Array(FREQ.length).fill(-50);
    S.traces[0].isNormalized = true;
    displayUnit.set('dB');
    peakThr.set(-42);
    peakThrUserSet.set(false);

    const p2 = new Float32Array(FREQ.length).fill(-115);
    p2[30] = -65;
    S.traces[1].mode = 'CLEAR_WRITE';
    S.traces[1].powers = p2;
    S.traces[1].isNormalized = false;
    S.traces[1].reference = null;

    S.markers[0].enabled = true;
    S.markers[0].mode = 'NORMAL';
    S.markers[0].tracking = true;
    S.markers[0].idx = 5;
    S.markers[0].traceId = 2;

    updateTrackingMarkers();
    expect(S.markers[0].idx).toBe(30);

    const p2TwoPeaks = new Float32Array(FREQ.length).fill(-115);
    p2TwoPeaks[14] = -65;
    p2TwoPeaks[43] = -72;
    S.traces[1].powers = p2TwoPeaks;
    S.markers[0].tracking = false;
    S.markers[0].idx = 14;
    S.setActiveMkrId(1);
    activeMarkerNextPeakRight();
    expect(S.markers[0].idx).toBe(43);
  });

  it('keeps manual thresholds in their own unit across tab switches', () => {
    S.traces[1].mode = S.traces[2].mode = 'CLEAR_WRITE';
    const powers = new Float32Array(FREQ.length).fill(-110);
    powers[14] = -65; powers[43] = -72;
    processTraces(powers);
    normalizeActiveTrace();
    document.body.insertAdjacentHTML('beforeend', '<input id="input-peakthr" value="-5"><span id="peak-threshold-unit"></span>');
    peakThrManual();
    switchTraceTab(1);
    Object.assign(S.markers[0], { enabled: true, mode: 'NORMAL', idx: 14, traceId: 3 });
    activeMarkerNextPeakRight();
    expect(S.markers[0].idx).toBe(43);
    S.markers[0].tracking = true;
    updateTrackingMarkers();
    expect(S.markers[0].idx).toBe(14);
    renderAll();
    const input = document.querySelector<HTMLInputElement>('#input-peakthr')!;
    expect(input.value).toBe('-80');
    input.value = '-67';
    peakThrManual();
    switchTraceTab(0);
    renderAll();
    expect(input.value).toBe('-5');
    expect(document.getElementById('peak-threshold-unit')!.textContent).toBe('dB');
    expect(peakThresholdSettings('dBm').value.get()).toBe(-67);
  });

  it('keeps RTA trigger-from-marker consistent between Active and explicit T1 and skips OFF traces', () => {
    const sent: any[] = [];
    const fakeWs = { readyState: 1, send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as WebSocket;
    setWS(fakeWs);
    try {
      document.body.innerHTML +=
        '<div id="trigger-panel"><button id="btn-trg-from-mkr"></button><input id="input-trg-level" value="-50"></div>';
      S.setDeviceConnected(true);
      S.setRtaMode(true);
      syncTriggerMode('rta');
      initTrigger();

      S.setActiveTraceIdx(0);
      S.traces[0].mode = 'MAX_HOLD';
      S.traces[1].mode = 'OFF';
      S.setRtaData({
        ver: 1, freq: FREQ, spec: new Float32Array(FREQ.length).fill(-90),
        wfRow: new Uint16Array(224), maxDensity: 4095, startHz: FREQ[0], stopHz: FREQ[FREQ.length - 1],
      });
      S.setRtaDisplays([new Float32Array(FREQ.length).fill(-30), null, null, null]);

      S.markers[0].enabled = true;
      S.markers[0].mode = 'NORMAL';
      S.markers[0].idx = 10;
      S.setActiveMkrId(1);

      S.markers[0].traceId = null;
      (document.getElementById('btn-trg-from-mkr') as HTMLButtonElement).click();
      const activeLevel = sent.filter(c => c.cmd === 'SET_TRIGGER').at(-1)?.level;

      S.markers[0].traceId = 1;
      (document.getElementById('btn-trg-from-mkr') as HTMLButtonElement).click();
      const explicitT1Level = sent.filter(c => c.cmd === 'SET_TRIGGER').at(-1)?.level;
      expect(activeLevel).toBe(-90);
      expect(explicitT1Level).toBe(activeLevel);

      S.traces[0].mode = 'VIEW';
      const fromMarker = document.getElementById('btn-trg-from-mkr')!;
      for (const traceId of [null, 1]) {
        S.markers[0].traceId = traceId;
        fromMarker.click();
        expect(sent.filter(c => c.cmd === 'SET_TRIGGER').at(-1)?.level).toBe(-30);
      }
      clearRtaTrace();
      const countBeforeClear = sent.length;
      fromMarker.click();
      expect(sent).toHaveLength(countBeforeClear);

      const countBeforeOff = sent.filter(c => c.cmd === 'SET_TRIGGER').length;
      S.markers[0].traceId = 2;
      (document.getElementById('btn-trg-from-mkr') as HTMLButtonElement).click();
      expect(sent.filter(c => c.cmd === 'SET_TRIGGER')).toHaveLength(countBeforeOff);
    } finally {
      S.setRtaMode(false);
      setWS(null);
    }
  });

  it('restores dBm immediately when disabling normalization on active T2 while T1 stays normalized, and labels dB Peak List CSV', async () => {
    S.traces[0].mode = 'CLEAR_WRITE'; S.traces[0].powers = new Float32Array(FREQ.length).fill(-60);
    S.traces[1].mode = 'CLEAR_WRITE'; S.traces[1].powers = new Float32Array(FREQ.length).fill(-60);
    S.setActiveTraceIdx(0); normalizeActiveTrace();
    S.setActiveTraceIdx(1); normalizeActiveTrace();
    expect(displayUnit.get()).toBe('dB');

    peakListVisible.set(true);
    S.traces[1].powers = new Float32Array(FREQ.length).fill(-5);
    S.traces[1].powers[10] = 5;
    const normCsv = await captureCsv(exportPeakListCsv);
    expect(normCsv).toContain('threshold_db=');
    expect(normCsv).toContain('n,bin,freq_hz,level_db,delta_from_strongest_db');

    resetActiveTraceNormalize();
    expect(S.traces[0].isNormalized).toBe(true);
    expect(S.traces[1].isNormalized).toBe(false);
    expect(displayUnit.get()).toBe('dBm');
    S.traces[1].powers = new Float32Array(FREQ.length).fill(-60);
    const traceCsv = await captureCsv(exportActiveTraceCsv);
    expect(traceCsv).toContain('display_unit=dBm');
    expect(traceCsv).toContain('normalized=false');
  });

  it('exports current peaks while the waterfall hides the peak table', async () => {
    document.body.insertAdjacentHTML('beforeend', '<table id="peak-table"><tbody id="peak-tbody"></tbody></table>');
    peakListVisible.set(true);
    const powers = new Float32Array(FREQ.length).fill(-100);
    powers[8] = -37;
    S.traces[0].powers = powers;
    updatePeakTable(powers);
    expect(S.peakMarks![0].amp).toBe(-37);
    waterfallOn.set(true);
    const relative = new Float32Array(FREQ.length).fill(0);
    relative[8] = 19;
    Object.assign(S.traces[1], { mode: 'VIEW', powers: relative, reference: powers, isNormalized: true });
    switchTraceTab(1);
    const csv = await captureCsv(exportPeakListCsv);
    expect(csv).toContain('display_unit=dB');
    expect(csv).toContain('1,8,100800000.000,19.000,0.000');
    S.traces[1].mode = 'OFF';
    expect(await captureCsv(exportPeakListCsv)).toBeUndefined();
  });

  it('propagates sub-bin interpolated peak frequency to Marker table and Mkr->Center', () => {
    const sent: any[] = [];
    const fakeWs = { readyState: 1, send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as WebSocket;
    setWS(fakeWs);
    try {
      const fa = Float64Array.from({ length: 101 }, (_, i) => 99.8e6 + i * 10e3);
      S.setFreqArray(fa);
      graphMode.confirm('std');
      spanHz.confirm(1e6);
      const p = new Float32Array(101).fill(-100);
      p[19] = -36; p[20] = -30; p[21] = -33; // The quadratic peak is 1.667 kHz above bin 20.
      S.traces[0].mode = 'CLEAR_WRITE';
      S.traces[0].powers = p;
      peakThr.set(-80); peakThrUserSet.set(true);

      S.markers[0].enabled = true;
      S.markers[0].mode = 'NORMAL';
      S.markers[0].idx = 2;
      S.setActiveMkrId(1);

      activeMarkerNextPeakRight();
      expect(S.markers[0].idx).toBe(20);
      expect(S.markers[0].freq!).toBeGreaterThan(100_001_500);

      const fitted = S.markers[0].freq;
      activeMarkerPeak();
      expect(S.markers[0].freq).toBe(fitted);
      S.markers[0].tracking = true;
      updateTrackingMarkers();
      expect(S.markers[0].freq).toBe(fitted);

      initMarkerTable();
      updateMarkerTable(p);
      const row0 = document.querySelector('#marker-tbody tr')!;
      expect(row0.children[2].textContent).toBe('100.0017 MHz');

      markerToCenter();
      const freqCmd = sent.filter(c => c.cmd === 'SET_FREQ').at(-1);
      expect(freqCmd?.center).toBeCloseTo(S.markers[0].freq!, 1);
      expect(freqCmd?.center).not.toBe(100_000_000);
    } finally {
      setWS(null);
      graphMode.reset();
    }
  });

  it('draws Delta endpoints at distinct fitted frequencies inside the same bin', () => {
    const freq = Float64Array.of(100e6, 101e6, 102e6);
    S.setFreqArray(freq);
    setCapture({ lo: freq[0], hi: freq[2] });
    S.traces[0].powers = Float32Array.of(-100, -30, -60);
    S.traces[1].mode = 'VIEW';
    S.traces[1].powers = Float32Array.of(-60, -30, -100);
    for (const [i, mode] of ['NORMAL', 'DELTA'].entries()) {
      S.setActiveMkrId(i + 1);
      Object.assign(S.markers[i], { enabled: true, mode, traceId: i + 1 });
      activeMarkerPeak();
    }
    const rect = plotRect();
    const rowY = rect.y + 14;
    const left = getX(0.8, 3), right = getX(1.2, 3);
    const deltaLineDrawn = () => {
      resetCtxCalls();
      renderAll();
      return ctxCalls.some((p, i) => p.op === 'moveTo' && p.y === rowY && Math.abs(p.x - left) < 1e-6
        && ctxCalls[i + 1]?.op === 'lineTo' && ctxCalls[i + 1].y === rowY && Math.abs(ctxCalls[i + 1].x - right) < 1e-6);
    };
    expect(deltaLineDrawn()).toBe(true);
    S.traces[0].mode = 'OFF';
    expect(deltaLineDrawn()).toBe(false);
  });

  it('rejects stale frequencies beyond 0.6 of the local bin, including sub-hertz grids', () => {
    const freq = Float64Array.of(1e6, 1e6 + 2, 1e6 + 2.25, 1e6 + 2.5);
    S.setFreqArray(freq);
    const marker = S.markers[0];
    Object.assign(marker, { idx: 1, freq: freq[1] + 0.25 });
    expect(markerDisplayFreqHz(marker)).toBe(freq[1]);
    marker.freq = freq[1] + 0.12;
    expect(markerDisplayFreqHz(marker)).toBe(marker.freq);
    Object.assign(marker, { idx: 3, freq: freq[3] + 0.75 });
    expect(markerDisplayFreqHz(marker)).toBe(freq[3]);
  });

  it('sets trigger threshold from the marker bound trace raw dBm rather than the active trace', () => {
    const sent: any[] = [];
    const fakeWs = { readyState: 1, send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as WebSocket;
    setWS(fakeWs);
    try {
      document.body.innerHTML +=
        '<div id="trigger-panel"><button id="btn-trg-from-mkr"></button><input id="input-trg-level" value="-50"></div>';
      S.setDeviceConnected(true);
      syncTriggerMode('std');
      initTrigger();

      S.setActiveTraceIdx(0);
      S.traces[0].mode = 'CLEAR_WRITE';
      S.traces[0].raw = new Float32Array(FREQ.length).fill(-90);
      S.traces[1].mode = 'VIEW';
      S.traces[1].raw = new Float32Array(FREQ.length).fill(-30);

      S.markers[0].enabled = true;
      S.markers[0].mode = 'NORMAL';
      S.markers[0].idx = 15;
      S.markers[0].traceId = 2;
      S.setActiveMkrId(1);

      (document.getElementById('btn-trg-from-mkr') as HTMLButtonElement).click();
      expect(trigLevel.get()).toBe(-30);
      const trgCmds = sent.filter(c => c.cmd === 'SET_TRIGGER');
      expect(trgCmds[trgCmds.length - 1]?.level).toBe(-30);
    } finally {
      setWS(null);
    }
  });

  it('exports exact RTA acquisition center_hz and span_hz in both Trace CSV and Peak List CSV headers', async () => {
    const startHz = 974_609_375;
    const stopHz = 1_025_390_625;
    const width = 3328;
    const step = (stopHz - startHz) / width;
    const rtaFreq = Float64Array.from({ length: width }, (_, i) => startHz + i * step);
    const rtaSpec = new Float32Array(width).fill(-85);
    rtaSpec[100] = -25;
    S.setRtaMode(true);
    S.setRtaData({ ver: 1, freq: rtaFreq, spec: rtaSpec, wfRow: new Uint16Array(224), maxDensity: 4095, startHz, stopHz });
    S.setRtaDisplays([rtaSpec, null, null, null]);
    S.setFreqArray(rtaFreq);
    S.traces[0].mode = 'CLEAR_WRITE';
    peakListVisible.set(true);

    const blobs: Blob[] = [];
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = ((b: Blob) => { blobs.push(b); return 'blob:test'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      exportActiveTraceCsv();
      exportPeakListCsv();
      expect(blobs).toHaveLength(2);
      const traceCsv = await blobs[0].text();
      const peakCsv = await blobs[1].text();
      expect(traceCsv).toContain('center_hz=1000000000');
      expect(traceCsv).toContain('span_hz=50781250');
      expect(traceCsv).toContain(`${rtaFreq[width - 1].toFixed(3)},-85.000`);
      expect(peakCsv).toContain('center_hz=1000000000');
      expect(peakCsv).toContain('span_hz=50781250');
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
      clickSpy.mockRestore();
      S.setRtaMode(false);
    }
  });

  it('parses 3-digit hex waterfall backgrounds without red tint and shrinks DensityRelease bounds', () => {
    expect(parseHexColorToAbgr('#fff') >>> 0).toBe(0xffffffff);
    expect(parseHexColorToAbgr('#000') >>> 0).toBe(0xff000000);
    expect(parseHexColorToAbgr('#123456') >>> 0).toBe(0xff563412);

    const rel = new DensityRelease();
    const raw = new Float32Array(100);
    raw[50] = 1.0;
    rel.apply(raw, 0, 0.1, true, 50, 51);
    expect(rel.occupiedRange()).toEqual({ first: 50, end: 51 });
    raw[50] = 0;
    rel.apply(raw, 2000, 0.1, false, 0, 0);
    expect(rel.occupiedRange()).toEqual({ first: 0, end: 0 });
  });

  it('caches sampleStepHz and binary-searches samplesInView accurately', () => {
    expect(sampleStepHz(FREQ)).toBeCloseTo(1e5, 6);
    expect(sampleStepHz(FREQ)).toBeCloseTo(1e5, 6);
    expect(samplesInView(FREQ, { lo: 100e6, hi: 101e6 })).toBe(11);
    expect(samplesInView(FREQ, { lo: 100.25e6, hi: 100.75e6 })).toBe(5);
  });

  it('keeps SWP trace alive across RTA <-> SWP switches even when actual STATUS updates or FREQ precedes STATUS', async () => {
    class FakeSocket {
      static OPEN = 1;
      static CONNECTING = 0;
      readyState = FakeSocket.OPEN;
      binaryType = 'arraybuffer';
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      sent: string[] = [];
      send(data: string) { this.sent.push(data); }
      close() { this.readyState = 3; this.onclose?.(); }
    }
    let sock!: FakeSocket;
    const origWS = globalThis.WebSocket;
    (globalThis as any).WebSocket = class extends FakeSocket {
      constructor() { super(); sock = this; }
    };
    const makeFreqBuf = (ver: number, freqs: number[]) => {
      const buf = new ArrayBuffer(16 + freqs.length * 8);
      const dv = new DataView(buf);
      const u8 = new Uint8Array(buf);
      u8.set([0x46, 0x52, 0x45, 0x51], 0); // FREQ
      dv.setUint32(4, ver, true);
      dv.setUint32(8, freqs.length, true);
      dv.setFloat32(12, 5.0, true);
      freqs.forEach((f, i) => dv.setFloat64(16 + i * 8, f, true));
      return buf;
    };
    const makePowrBuf = (ver: number, vals: number[]) => {
      const buf = new ArrayBuffer(16 + vals.length * 4);
      const dv = new DataView(buf);
      const u8 = new Uint8Array(buf);
      u8.set([0x50, 0x4f, 0x57, 0x52], 0); // POWR
      dv.setUint32(4, ver, true);
      dv.setUint32(8, vals.length, true);
      dv.setFloat32(12, 5.0, true);
      vals.forEach((p, i) => dv.setFloat32(16 + i * 4, p, true));
      return buf;
    };
    const sendStatus = (mode: string, overrides: Record<string, unknown> = {}) => {
      sock.onmessage?.({
        data: JSON.stringify({
          cmd: 'STATUS', connected: true, mode, config_version: 10,
          center: 100e6, span: 20e6, ref: 0, points: 1001, rbw: 10000, rbw_mode: 'auto',
          vbw: 10000, vbw_mode: 'auto', window: 'flattop', detector: 'auto',
          req: {
            swp: {
              center: 100e6, span: 20e6, ref: 0, points: 1001, rbw: 10000, rbw_mode: 'auto',
              vbw: 10000, vbw_mode: 'auto', window: 'flattop', detector: 'auto',
            },
            rta: { center: 100e6, span: 20e6, ref: 0 },
          },
          actual: {},
          ...overrides,
        }),
      } as MessageEvent);
    };

    try {
      connectWS();
      sock.onopen?.();
      sendStatus('rta', { config_version: 1 });
      expect(S.rtaMode).toBe(true);
      sendStatus('std', { config_version: 2 });
      expect(S.rtaMode).toBe(false);

      const freqs = [90e6, 100e6, 110e6];
      sock.onmessage?.({ data: makeFreqBuf(5, freqs) } as MessageEvent);
      sock.onmessage?.({ data: makePowrBuf(5, [-80, -30, -85]) } as MessageEvent);
      expect(S.freqVersion).toBe(5);
      expect(S.traces[0].powers?.[1]).toBeCloseTo(-30, 3);

      sendStatus('std', { config_version: 2, points: 1003, rbw: 7500, actual: { points: 1003, rbw: 7500 } });
      expect(S.freqVersion).toBe(5);
      sock.onmessage?.({ data: makePowrBuf(5, [-78, -28, -82]) } as MessageEvent);
      expect(S.traces[0].powers?.[1]).toBeCloseTo(-28, 3);

      sendStatus('rta', { config_version: 3 });
      expect(S.rtaMode).toBe(true);
      expect(S.freqVersion).toBe(-1);
      sock.onmessage?.({ data: makeFreqBuf(7, freqs) } as MessageEvent);
      sendStatus('std', { config_version: 4 });
      expect(S.rtaMode).toBe(false);
      expect(S.freqVersion).toBe(7);
      sock.onmessage?.({ data: makePowrBuf(7, [-75, -22, -79]) } as MessageEvent);
      expect(S.traces[0].powers?.[1]).toBeCloseTo(-22, 3);

      S.traces[0].mode = 'MAX_HOLD';
      sock.onmessage?.({ data: makePowrBuf(7, [-80, -20, -80]) } as MessageEvent);
      expect(S.traces[0].powers?.[1]).toBeCloseTo(-20, 3);
      S.setSwpHold(true);
      sendStatus('std', {
        config_version: 5, center: 200e6, span: 10e6, rbw: 20000,
        req: {
          swp: {
            center: 200e6, span: 10e6, ref: 0, points: 1001, rbw: 20000, rbw_mode: 'auto',
            vbw: 10000, vbw_mode: 'auto', window: 'flattop', detector: 'auto',
          },
          rta: { center: 100e6, span: 20e6, ref: 0 },
        },
      });
      sock.onmessage?.({ data: makeFreqBuf(8, [195e6, 200e6, 205e6]) } as MessageEvent);
      sock.onmessage?.({ data: makeFreqBuf(7, freqs) } as MessageEvent);
      sock.onmessage?.({ data: makePowrBuf(8, [-99, -99, -99]) } as MessageEvent);
      expect(S.swpHold).toBe(true);
      expect(S.freqArray?.[1]).toBe(100e6);
      expect(S.traces[0].powers?.[1]).toBeCloseTo(-20, 3);
      const frozen = await captureCsv(exportActiveTraceCsv);
      expect(frozen).toContain('center_hz=100000000');
      expect(frozen).toContain('rbw_hz=10000');
      expect(frozen).toContain('100000000.000,-20.000');
      S.setSwpHold(false);
      sock.onmessage?.({ data: makePowrBuf(7, [-1, -1, -1]) } as MessageEvent);
      sock.onmessage?.({ data: makePowrBuf(8, [-1, -1]) } as MessageEvent);
      expect(S.freqArray?.[1]).toBe(100e6);
      expect(S.traces[0].powers?.[1]).toBe(-20);
      sock.onmessage?.({ data: makePowrBuf(8, [-90, -90, -90]) } as MessageEvent);
      sock.onmessage?.({ data: makePowrBuf(8, [-90, -90, -90]) } as MessageEvent);
      expect(S.traces[0].powers?.[1]).toBeCloseTo(-90, 3);

      expect(S.freqArray?.[1]).toBe(200e6);
      expect(await captureCsv(exportActiveTraceCsv)).toContain('rbw_hz=20000');

      waterfallOn.set(true);
      S.resetWaterfall();
      for (let r = 0; r < 4; r++) {
        S.pushWaterfallRow(new Uint16Array([10, 20, 30]));
      }
      expect(S.waterfallRows.length).toBe(4);
      S.setSwpHold(true);
      sock.onmessage?.({ data: makeFreqBuf(9, [295e6, 300e6, 305e6]) } as MessageEvent);
      S.setSwpHold(false);
      sendStatus('std', {
        config_version: 6, center: 300e6, span: 10e6,
        req: {
          swp: {
            center: 300e6, span: 10e6, ref: 0, points: 1001, rbw: 10000, rbw_mode: 'auto',
            vbw: 10000, vbw_mode: 'auto', window: 'flattop', detector: 'auto',
          },
          rta: { center: 100e6, span: 20e6, ref: 0 },
        },
      });
      expect(S.waterfallRows.length).toBe(0);
      sock.onmessage?.({ data: makePowrBuf(9, [-88, -88, -88]) } as MessageEvent);
      expect(S.waterfallRows.length).toBeLessThanOrEqual(1);
      waterfallOn.set(false);
      S.traces[0].mode = 'CLEAR_WRITE';

      S.setSwpHold(true);
      sock.onmessage?.({ data: makeFreqBuf(41, freqs) } as MessageEvent);
      sendStatus('rta');
      sendStatus('std');
      sock.onmessage?.({ data: makePowrBuf(41, [-1, -1, -1]) } as MessageEvent);
      expect(S.traces[0].powers).toBeNull();

      S.traces[0].reference = new Float32Array([0, 0, 0]);
      S.traces[0].isNormalized = true;
      displayUnit.set('dB');
      S.setSwpHold(true);
      sock.onmessage?.({ data: makeFreqBuf(42, freqs) } as MessageEvent);
      sock.close();
      expect(S.traces[0].isNormalized).toBe(false);
      expect(S.traces[0].reference).toBeNull();
      expect(displayUnit.get()).toBe('dBm');

      connectWS();
      sock.onopen?.();
      sendStatus('std');
      sock.onmessage?.({ data: makePowrBuf(42, [-1, -1, -1]) } as MessageEvent);
      expect(S.traces[0].powers).toBeNull();
      sock.onmessage?.({ data: makeFreqBuf(1, freqs) } as MessageEvent);
      sock.onmessage?.({ data: makePowrBuf(1, [-95, -45, -95]) } as MessageEvent);
      expect(S.traces[0].powers?.[1]).toBe(-45);
      sendStatus('rta', { config_version: 6 });
      const nPts = 16, wfLen = 224, densLen = 100_000;
      const trigJson = new TextEncoder().encode('{}');
      const totalBytes = 32 + nPts * 12 + wfLen * 2 + 24 + densLen + 8 + trigJson.length;
      const rtaBuf = new ArrayBuffer(totalBytes);
      const dv = new DataView(rtaBuf);
      const u8 = new Uint8Array(rtaBuf);
      u8.set([0x52, 0x54, 0x41, 0x33], 0); // RTA3
      dv.setUint32(4, 10, true);
      dv.setUint32(8, nPts, true);
      dv.setUint16(12, wfLen, true);
      dv.setUint16(14, 4095, true);
      dv.setFloat64(16, 90e6, true);
      let off = 24;
      for (let i = 0; i < nPts; i++) { dv.setFloat64(off, 90e6 + i * (20e6 / nPts), true); off += 8; }
      for (let i = 0; i < nPts; i++) { dv.setFloat32(off, -80 + (i === 8 ? 30 : 0), true); off += 4; }
      for (let i = 0; i < wfLen; i++) { dv.setUint16(off, 100, true); off += 2; }
      dv.setFloat64(off, 110e6, true); off += 8;
      u8.set([0x44, 0x45, 0x4e, 0x53], off); off += 4; // DENS
      dv.setUint32(off, densLen, true); off += 4;
      dv.setFloat32(off, 0.5, true); off += 4;
      dv.setFloat32(off, -120.0, true); off += 4;
      dv.setBigUint64(off, 1n, true); off += 8;
      off += densLen;
      u8.set([0x54, 0x52, 0x49, 0x47], off); off += 4; // TRIG
      dv.setUint32(off, trigJson.length, true); off += 4;
      u8.set(trigJson, off);
      sock.onmessage?.({ data: rtaBuf } as MessageEvent);
      expect(S.rtaData).not.toBeNull();
      expect(S.rtaData.wfRow.byteLength).toBe(wfLen * 2);
      expect(S.rtaData.wfRow.buffer.byteLength).toBe(wfLen * 2);
      expect(S.rtaData.spec.buffer.byteLength).toBe(nPts * 4);
      expect(S.rtaData.freq.buffer.byteLength).toBe(nPts * 8);

      sock.close();
    } finally {
      (globalThis as any).WebSocket = origWS;
    }
  });

  it('drags a marker bound to visible T2 even when active T1 is OFF, via the interaction overlay fast path', () => {
    const cv = document.createElement('canvas');
    cv.id = 'spectrum';
    cv.getContext = (() => ({ setTransform: () => {} })) as unknown as typeof cv.getContext;
    cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: S.W, height: S.H, right: S.W, bottom: S.H, x: 0, y: 0, toJSON: () => {} });
    document.body.appendChild(cv);
    const origGetById = document.getElementById;
    document.getElementById = ((id: string) => (id === 'spectrum' ? cv : origGetById.call(document, id))) as typeof document.getElementById;
    try {
      S.initStore();
      bindCanvas();

      S.setActiveTraceIdx(0);
      S.traces[0].mode = 'OFF';
      S.traces[0].powers = null;
      S.traces[1].mode = 'CLEAR_WRITE';
      S.traces[1].powers = new Float32Array(FREQ.length).fill(-50);

      S.markers[0].enabled = true;
      S.markers[0].mode = 'NORMAL';
      S.markers[0].idx = 20;
      S.markers[0].traceId = 2;
      S.setActiveMkrId(1);

      const fullPaint = vi.fn();
      const fastPaint = vi.fn(() => true);
      setRenderer(fullPaint);
      setInteractionRenderer(fastPaint);
      const before = renderStatus().interactionPaints as number;

      setCapture({ lo: FREQ[0], hi: FREQ[FREQ.length - 1] });
      const startX = getX(20, FREQ.length);
      const endX = getX(50, FREQ.length);
      const startY = getY(-50) - 15; // marker diamond center
      const PE = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
      cv.dispatchEvent(new PE('pointerdown', { button: 0, clientX: startX, clientY: startY, pointerId: 1 } as any));
      window.dispatchEvent(new PE('pointermove', { clientX: endX, clientY: startY, pointerId: 1 } as any));
      window.dispatchEvent(new PE('pointerup', { clientX: endX, clientY: startY, pointerId: 1 } as any));

      expect(S.markers[0].idx).toBe(50);
      expect(fullPaint).not.toHaveBeenCalled();
      expect((renderStatus().interactionPaints as number) - before).toBeGreaterThanOrEqual(2);
    } finally {
      setInteractionRenderer(null);
      setRenderer(null);
      document.getElementById = origGetById;
      S.initStore();
    }
  });
});
