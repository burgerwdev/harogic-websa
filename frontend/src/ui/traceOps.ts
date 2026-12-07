// Trace UI ops: tab switching / mode setting
import * as S from '../core/store';
import { currentRBW, currentVBW } from './swpState';
import { setRelativeDisplayRef } from './displayRef';
import { updateInfoBar } from '../render/infobar';
import { updateNormalizeStatusUI } from '../dsp/normalize';
import { applyTraceMode, normalizedTraceTop, restoreAbsoluteTraceScale } from '../dsp/traces';
import { normalizeAvgCount, setAverageCount } from '../dsp/accumulator';
import { requestRender } from '../render/redraw';
import { t } from '../core/i18n';
import { displayUnit, smoothBins } from './displayState';
import { findPeaks, peakListOn } from '../render/peaklist';
import { getDisplayPowers, peakThresholdForTrace } from '../dsp/peaks';
import { postRefNotice } from './refAutoScale';
import { syncSelectValue } from './selectControl';

// Freeze (View) toggle button state — reflects the active trace's mode
export function syncFreezeBtn() {
  const t = S.traces[S.activeTraceIdx];
  const btn = document.getElementById('btn-view-freeze');
  if (!btn) return;
  btn.classList.toggle('active', t.mode === 'VIEW');
}

export function toggleFreeze() {
  const t = S.traces[S.activeTraceIdx];
  if (t.mode === 'VIEW') {
    setTraceMode(t.prevMode && t.prevMode !== 'VIEW' ? t.prevMode : 'CLEAR_WRITE');
  } else {
    t.prevMode = t.mode;
    setTraceMode('VIEW');
  }
  requestRender();
}

export function switchTraceTab(idx: number) {
  const changedTrace = idx !== S.activeTraceIdx;
  S.setActiveTraceIdx(idx);
  document.querySelectorAll('.trace-btn').forEach(b => b.classList.remove('active'));
  const btns = document.querySelectorAll('.trace-btn');
  if (btns[idx]) btns[idx].classList.add('active');
  const t = S.traces[idx];
  const sel = document.getElementById('select-trace-mode') as HTMLSelectElement;
  if (sel) sel.value = t.mode === 'VIEW' ? (t.prevMode || 'CLEAR_WRITE') : t.mode;
  syncFreezeBtn();
  syncAvgUI();
  const isNorm = !S.rtaMode && !!(t.reference && t.isNormalized);
  const previousUnit = displayUnit.get();
  if (isNorm && (changedTrace || previousUnit !== 'dB')) {
    displayUnit.set('dB');
    t._normRefUserLocked = false;
    setRelativeDisplayRef(normalizedTraceTop(t));
  } else if (!isNorm && previousUnit === 'dB') {
    restoreAbsoluteTraceScale();
  }
  updateNormalizeStatusUI();
  updateInfoBar();
  requestRender();
}

export function clearRtaTrace() {
  // Clear the active trace + the probability-density background so the spectrum restarts
  // fresh from the live signal. The waterfall has its own Clear (wf-reset) and is left
  // untouched here.
  const idx = S.activeTraceIdx;
  const arr = S.rtaDisplays.slice();
  arr[idx] = null;
  S.rtaAvgN[idx] = 0;
  S.rtaAvgSum[idx] = null;
  S.rtaAvgBinCounts[idx] = null;
  S.rtaDone[idx] = false;
  S.setRtaDisplays(arr);
  S.setRtaDensity2d(null);
  syncAvgUI();
  requestRender();
}

export function setTraceMode(mode: string) {
  const idx = S.activeTraceIdx;
  const previous = S.traces[idx].mode;
  if (mode !== 'VIEW' && mode !== previous && S.rtaDensity2d?.source !== 'live') {
    S.setRtaDensity2d(null);
  }
  applyTraceMode(S.traces[idx], mode);
  const preservingRtaAvg = mode === 'VIEW' || (previous === 'VIEW' && mode === 'AVERAGE' && S.rtaAvgN[idx] > 0);
  if (!preservingRtaAvg) resetRtaAverage(idx);
  const sel = document.getElementById('select-trace-mode') as HTMLSelectElement | null;
  if (sel) sel.value = currentTraceMode();
  syncFreezeBtn();
  syncAvgUI();
  requestRender();
}

/**
 * The trace mode each display family remembers.
 *
 * The trace mode is not persisted anywhere (it is per-trace, per-session state), so it is
 * remembered here in memory, one entry per family: the SDR receive view and the swept/RTA views
 * are different instruments - the first is a panadapter whose noise floor is what an average
 * smooths, the second is a sweeper that wants Clear Write.
 *
 * SDR therefore OPENS on an Average at the default depth (16, the panel's own default), while a
 * gesture inside SDR is the user's and stays until they change it - leaving the mode and coming
 * back is not allowed to reset it (the same rule the audio preference and the tuning already
 * follow). Leaving SDR restores the swept/RTA mode, which keeps its factory Clear Write.
 * Preset deliberately discards both remembered choices: SDR restarts Average at depth 16,
 * swept/RTA restart Clear Write, and every trace's accumulation starts empty.
 */
export type TraceFamily = 'sdr' | 'swept';

/** The depth an SDR entry starts from: the panel's own default option, not a second number. */
export const SDR_DEFAULT_AVG = 16;

const FAMILY_DEFAULT: Record<TraceFamily, string> = { sdr: 'AVERAGE', swept: 'CLEAR_WRITE' };
const remembered: Record<TraceFamily, string> = { ...FAMILY_DEFAULT };

/** Preset resets the per-session family choices along with the traces. */
export function resetTraceFamilyModes(): void {
  remembered.sdr = FAMILY_DEFAULT.sdr;
  remembered.swept = FAMILY_DEFAULT.swept;
}

function traceFamily(sdr: boolean): TraceFamily {
  return sdr ? 'sdr' : 'swept';
}

/** The mode on screen, with a frozen (VIEW) trace reported as the mode it froze from. */
function currentTraceMode(): string {
  const trace = S.traces[S.activeTraceIdx];
  return trace.mode === 'VIEW' ? (trace.prevMode ?? 'CLEAR_WRITE') : trace.mode;
}

export function rememberTraceMode(sdr: boolean): void {
  remembered[traceFamily(sdr)] = currentTraceMode();
}

/** Restore the family's mode without replacing its already configured average depth. */
export function applyTraceFamilyMode(sdr: boolean): void {
  S.setRtaDensity2d(null);
  setTraceMode(remembered[traceFamily(sdr)]);
}

/** Reset RTA-specific accumulators when starting a fresh average. */
function resetRtaAverage(idx: number): void {
  S.rtaAvgSum[idx] = null;
  S.rtaAvgBinCounts[idx] = null;
  S.rtaAvgN[idx] = 0;
  S.rtaDone[idx] = false;
}

/** Average count UI: select value + "count/target" status for the active trace. */
export function syncAvgUI(): void {
  const idx = S.activeTraceIdx;
  const t = S.traces[idx];
  const row = document.getElementById('trace-avg-row');
  if (row) row.style.display = t.mode === 'AVERAGE' ? '' : 'none';
  const sel = document.getElementById('select-trace-avg') as HTMLSelectElement | null;
  const depth = S.rtaMode ? (t.avgTargetRta ?? 16) : (t.avgTarget ?? 16);
  syncSelectValue(sel, String(depth));
  const domSel = document.getElementById('select-trace-avg-domain') as HTMLSelectElement | null;
  syncSelectValue(domSel, t.avgDomain === 'power' ? 'power' : 'log');
  const st = document.getElementById('trace-avg-status');
  if (!st) return;
  if (t.mode !== 'AVERAGE') { st.textContent = ''; return; }
  // RTA keeps its own accumulator, so the frame count lives in rtaAvgN (not traces[i].avgCount).
  const count = S.rtaMode ? S.rtaAvgN[idx] : t.avgCount;
  const nextText = depth ? `${depth}` : `∞ (${count})`;
  if (st.textContent !== nextText) st.textContent = nextText;
}

export function setTraceAverage(count: number): void {
  const idx = S.activeTraceIdx;
  const trace = S.traces[idx];
  if (S.rtaMode) trace.avgTargetRta = normalizeAvgCount(count);   // RTA depth is mode-private
  else setAverageCount(trace, count);
  resetRtaAverage(idx);
  if (S.rtaDensity2d?.source !== 'live') S.setRtaDensity2d(null);
  syncAvgUI();
  requestRender();
}

export function setTraceAverageDomain(domain: 'log' | 'power'): void {
  const idx = S.activeTraceIdx;
  const trace = S.traces[idx];
  const next = domain === 'power' ? 'power' : 'log';
  if ((trace.avgDomain ?? 'log') === next) return;
  trace.avgDomain = next;
  trace.avgSum = null;
  trace.avgBinCounts = null;
  trace.avgCount = 0;
  trace.done = false;
  resetRtaAverage(idx);
  if (S.rtaDensity2d?.source !== 'live') S.setRtaDensity2d(null);
  syncAvgUI();
  requestRender();
}

function csvAcquisition(freq: Float64Array) {
  const rta = S.rtaMode ? S.rtaData : null;
  const hasRtaWindow = rta && Number.isFinite(rta.startHz) && Number.isFinite(rta.stopHz) && rta.stopHz > rta.startHz;
  const lo = hasRtaWindow ? rta.startHz : freq[0];
  const hi = hasRtaWindow ? rta.stopHz : freq[freq.length - 1];
  const trace = S.traces[S.activeTraceIdx];
  const bandwidth = S.rtaMode ? undefined : trace.swpBandwidth;
  return {
    center: (lo + hi) / 2, span: hi - lo, rbw: bandwidth?.rbw ?? currentRBW.get(),
    vbw: bandwidth?.vbw ?? currentVBW.get(), unit: !S.rtaMode && trace.isNormalized ? 'dB' : 'dBm',
  };
}

export function exportPeakListCsv(): void {
  if (!peakListOn()) return;
  const powers = getDisplayPowers();
  const freq: Float64Array | null = S.rtaMode ? S.rtaData?.freq : S.freqArray;
  if (!powers?.length || powers.length !== freq?.length) return;
  const thr = peakThresholdForTrace(powers, S.activeTraceIdx);
  const peaks = findPeaks(powers, undefined, freq, thr);
  if (!peaks.length) return;
  const strongest = peaks[0].amp;
  const { center, span, rbw, unit } = csvAcquisition(freq);
  const isRelDb = unit === 'dB';
  const head = [
    '# peak_list',
    `center_hz=${center}`, `span_hz=${span}`,
    `rbw_hz=${rbw}`, `${isRelDb ? 'threshold_db' : 'threshold_dbm'}=${thr}`,
    `display_unit=${unit}`,
    `smooth_bins=${S.rtaMode ? 1 : smoothBins.get()}`, `time=${new Date().toISOString()}`,
    `n,bin,freq_hz,${isRelDb ? 'level_db' : 'level_dbm'},delta_from_strongest_db`,
  ];
  const rows = peaks.map((p, i) =>
    `${i + 1},${p.idx},${p.f.toFixed(3)},${p.amp.toFixed(3)},${(strongest - p.amp).toFixed(3)}`);
  const blob = new Blob([head.concat(rows).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `websa_peaks_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportActiveTraceCsv(): void {
  const trace = S.traces[S.activeTraceIdx];
  const rta = S.rtaMode ? S.rtaData : null;
  const powers = S.rtaMode ? S.rtaDisplays[S.activeTraceIdx] : trace?.powers;
  const freq = S.rtaMode ? rta?.freq : S.freqArray;
  if (!trace || trace.mode === 'OFF' || !powers?.length || !freq?.length || powers.length !== freq.length) {
    postRefNotice(t('trace_export_no_data'));
    return;
  }
  const n = powers.length;
  const { center, span, rbw, vbw, unit } = csvAcquisition(freq);
  const head = [
    `# trace=T${trace.id}`, `mode=${trace.mode}`,
    `center_hz=${center}`,
    `span_hz=${span}`,
    `rbw_hz=${rbw}`, `vbw_hz=${vbw}`,
    `display_unit=${unit}`, `normalized=${!S.rtaMode && trace.isNormalized}`,
    `smooth_bins=${S.rtaMode ? 1 : smoothBins.get()}`, `time=${new Date().toISOString()}`,
    'freq_hz,power',
  ];
  const rows: string[] = [];
  for (let i = 0; i < n; i++) {
    const v = powers[i];
    rows.push(`${Number(freq[i]).toFixed(3)},${isFinite(v) ? v.toFixed(3) : ''}`);
  }
  const blob = new Blob([head.concat(rows).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `websa_T${trace.id}_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}


// Traces' normalization references die whenever the measurement settings change (the
// reference is no longer valid). Say so once instead of letting it vanish silently.
let normHintTimer: number | null = null;

export function showNormalizeClearedHint(): void {
  const el = document.getElementById('norm-hint');
  if (!el) return;
  el.textContent = t('norm_cleared');
  if (normHintTimer !== null) window.clearTimeout(normHintTimer);
  normHintTimer = window.setTimeout(() => {
    el.textContent = '';
    normHintTimer = null;
  }, 4000);
}
