// Pk list: peak detection/threshold/table/on-canvas marks
import * as S from '../core/store';
import { fmtReadoutLevel } from '../core/level';
import { getX, getY } from './plot';
import { fmtF } from '../core/fmt';
import { t } from '../core/i18n';
import { percentileApprox } from '../dsp/stats';
import { centerHz, spanHz } from '../ui/freqState';
import { rbwMode, currentRBW, currentPoints } from '../ui/swpState';
import { refLevel } from '../ui/refState';
import { displayUnit } from '../ui/displayState';
import { sdrCenterHz, sdrDecimate } from '../ui/sdrState';

export function peakListOn(): boolean { return peakListVisible.get(); }

let lastPeakTableHtml = '';

export function togglePeakList() {
  const next = !peakListVisible.get();
  peakListVisible.set(next);
  if (!next) { S.setPeakMarks(null); lastPeakTableHtml = ''; }
  const btn = document.getElementById('btn-peaklist');
  if (btn) btn.textContent = next ? t('on') : t('off');
  requestRender();
}

export function findPeaks(powers: Float32Array, maxN = peakCount(), fa = S.freqArray,
    thr = peakThresholdForTrace(powers, S.activeTraceIdx)): { idx: number; amp: number; f: number }[] {
  const peaks: { idx: number; amp: number; f: number }[] = [];
  for (let i = 1; i < powers.length - 1; i++) {
    const v = powers[i], l = powers[i - 1], r = powers[i + 1];
    if (!isFinite(v) || !isFinite(l) || !isFinite(r)) continue;
    if (v > thr && v >= l && v > r) {
      peaks.push({ idx: i, amp: v, f: fa ? fa[i] : i });
    }
  }
  // Select strongest first: held weak peaks at lower frequencies must not crowd
  // a newly appearing stronger signal out of a count-limited list.
  peaks.sort((a, b) => b.amp - a.amp || a.idx - b.idx);
  const out: typeof peaks = [];
  for (const pk of peaks) {
    let replaced = false;
    for (let j = 0; j < out.length; j++) {
      if (Math.abs(out[j].idx - pk.idx) < 8 && Math.abs(out[j].amp - pk.amp) < 10) {
        if (pk.amp > out[j].amp) out[j] = pk;
        replaced = true; break;
      }
    }
    if (!replaced) {
      out.push(pk);
      if (out.length >= maxN) break;
    }
  }
  return out;
}

/** Frames medianed into one auto value, and the hysteresis that keeps it from twitching. */
const AUTO_SAMPLES = 5;
const AUTO_HYSTERESIS_DB = 2;

/** The measurement geometry the current auto threshold was fitted for. */
let fittedKey = '';
let samples: number[] = [];

function thrInput(): HTMLInputElement | null {
  return document.getElementById('input-peakthr') as HTMLInputElement | null;
}

export function syncPeakThresholdEditor(force = false) {
  const el = thrInput();
  if (!el) return;
  const unit = displayUnit.get();
  if (!force && el.dataset.unit === unit) return;
  el.dataset.unit = unit;
  el.value = String(peakThresholdSettings(unit).value.get());
  el.max = unit === 'dB' ? '200' : '0';
  const label = document.getElementById('peak-threshold-unit');
  if (label) label.textContent = unit;
}

/** The slot owns the value; the input element is only its projection. */
function setPeakThr(value: number): void {
  peakThresholdSettings().value.set(value);
  const el = thrInput();
  if (el && document.activeElement !== el) el.value = String(Math.round(value));
}

/** Geometry that moves the trace (and with it the sensible threshold). */
function geometryKey(): string {
  return [
    centerHz.get(), spanHz.get(), currentRBW.get(), rbwMode.get(), refLevel.get(),
    S.dbPerDiv, S.totalDivs, currentPoints.get(),
    S.activeTraceIdx, displayUnit.get(), S.rtaMode, S.sdrMode,
    S.sdrMode ? sdrCenterHz.get() : 0, S.sdrMode ? sdrDecimate.get() : 0,
  ].join('|');
}

/** Robust per-frame peak: the top 0.5 % of bins, so a single-bin spike cannot own it. */
function robustPeak(powers: Float32Array): number {
  return percentileApprox(powers, 0.995);
}

function commitAutoThr(robust: number): boolean {
  if (!isFinite(robust) || robust <= -200) return false;
  const thr = Math.round(robust - 50);
  if (Math.abs(thr - peakThresholdSettings().value.get()) < AUTO_HYSTERESIS_DB) return false;
  setPeakThr(thr);
  return true;
}

/**
 * Auto threshold: ONE decision per measurement geometry.
 *
 * Fit from the median of several frames after span/RBW/Ref/dB-per-div/points/centre changes,
 * then latch the threshold for peak-table membership and marker searches. A manual edit
 * owns the threshold until Auto is pressed again.
 */
export function autoPeakThr(powers: Float32Array | null) {
  if (peakThresholdSettings().manual.get()) return;
  if (!powers) return;
  if (!peakListVisible.get() && !S.markers.some(m => m.enabled)) return;
  const key = geometryKey();
  if (key !== fittedKey) {
    fittedKey = key;
    samples = [];
  }
  if (samples.length >= AUTO_SAMPLES) return;      // already fitted for this geometry
  const el = thrInput();
  if (el && document.activeElement === el) return;
  samples.push(robustPeak(powers));
  if (samples.length < AUTO_SAMPLES) return;
  const sorted = [...samples].sort((a, b) => a - b);
  commitAutoThr(sorted[sorted.length >> 1]);
}

export function peakThrManual() {
  const el = thrInput();
  const v = el ? parseFloat(el.value) : NaN;
  if (!Number.isFinite(v)) return;
  const settings = peakThresholdSettings();
  settings.value.set(v);
  settings.manual.set(true);
  requestRender();
}

/** The user pressed Auto: fit once, now, from the trace they are looking at. */
export function peakThrAuto() {
  peakThresholdSettings().manual.set(false);
  fittedKey = '';
  samples = [];
  const dp = getDisplayPowers();
  if (dp) commitAutoThr(robustPeak(dp));
  requestRender();
}

/** Factory defaults: back to the automatic value (used by Preset). */
export function resetPeakThr() {
  for (const unit of ['dB', 'dBm'] as const) {
    const settings = peakThresholdSettings(unit);
    settings.manual.reset();
    settings.value.reset();
  }
  fittedKey = '';
  samples = [];
  syncPeakThresholdEditor(true);
  const count = document.getElementById('input-peakcnt') as HTMLInputElement | null;
  if (count) count.value = '20';
}

function peakCount(syncInput = false): number {
  const input = document.getElementById('input-peakcnt') as HTMLInputElement | null;
  const text = input?.value?.trim() ?? '';
  if (!text) return 20;
  const raw = Number(text);
  const count = Number.isFinite(raw) ? Math.max(1, Math.min(20, Math.trunc(raw))) : 20;
  if (input && (syncInput || document.activeElement !== input)) input.value = String(count);
  return count;
}

export function initPeakCountUi(): void {
  const input = document.getElementById('input-peakcnt');
  const repaint = () => {
    peakCount(true);
    updatePeakTable(getDisplayPowers());
    requestRender();
  };
  input?.addEventListener('input', repaint);
  input?.addEventListener('change', repaint);
}

export function updatePeakTable(powers: Float32Array | null) {
  const tb = document.getElementById('peak-table');
  const tb2 = document.getElementById('peak-tbody');
  if (!tb || !tb2) return;
  if (!peakListVisible.get()) { tb.style.display = 'none'; lastPeakTableHtml = ''; return; }
  const maxN = peakCount();
  const peaks = powers && S.freqArray ? findPeaks(powers, maxN) : [];
  S.setPeakMarks(peaks.map((pk, i) => Object.assign({}, pk, { n: i + 1 })));
  tb.style.display = '';
  // Reserve the configured rows even with no signals; spectrum height must not
  // depend on how many peaks happen to cross the threshold in this frame.
  const maxCols = 5, maxRows = Math.ceil(maxN / maxCols);
  let html = '';
  for (let r = 0; r < maxRows; r++) {
    let cells = '';
    for (let c = 0; c < maxCols; c++) {
      const idx = r * maxCols + c;
      const pk = idx < peaks.length ? peaks[idx] : null;
      if (!pk) {
        cells += '<td class="pk-empty" aria-hidden="true">&nbsp;</td>';
        continue;
      }
      cells += '<td class="pk-cell" title="Peak P' + (idx + 1) + '">' +
        '<span class="pk-id">P' + (idx + 1) + ':</span> ' +
        '<span class="pk-f">' + fmtF(pk.f) + '</span> / ' +
        '<span class="pk-a">' + fmtReadoutLevel(pk.amp, 1) + '</span></td>';
    }
    html += '<tr>' + cells + '</tr>';
  }
  if (html !== lastPeakTableHtml) {
    lastPeakTableHtml = html;
    tb2.innerHTML = html;
  }
}

export function renderPeakMarks(powers: Float32Array) {
  if (!peakListVisible.get() || !S.peakMarks || !S.freqArray) return;
  const col = getColors();
  const p = plotRectLocal();
  const n = powers.length;
  ctx2.save();
  ctx2.beginPath(); ctx2.rect(p.x, p.y, p.w, p.h); ctx2.clip();
  ctx2.font = 'bold 9px monospace';
  S.peakMarks!.forEach((pk) => {
    if (pk.idx < 0 || pk.idx >= n) return;
    const x = getX(pk.idx, n);
    const y = getY(pk.amp);
    const yd = y - 10;
    ctx2.fillStyle = col.peak;
    ctx2.beginPath();
    ctx2.moveTo(x, yd - 4); ctx2.lineTo(x + 3, yd); ctx2.lineTo(x, yd + 4); ctx2.lineTo(x - 3, yd);
    ctx2.closePath(); ctx2.fill();
    const lbl = 'P' + pk.n;
    const tw = ctx2.measureText(lbl).width;
    let ly = yd - 6;
    if (ly < p.y + 8) ly = yd + 10;
    ctx2.fillStyle = col.labelBg;
    ctx2.fillRect(x - tw / 2 - 2, ly - 7, tw + 4, 10);
    ctx2.fillStyle = col.peak;
    ctx2.textAlign = 'center'; ctx2.textBaseline = 'bottom';
    ctx2.fillText(lbl, x, ly);
  });
  ctx2.restore();
}

import { ctx as ctx2, W as _W, H as _H, MARGIN as _M } from '../core/store';
import { plotRect as plotRectLocal } from './plot';
import { canvasColors as getColors } from '../core/theme';
import { getDisplayPowers, peakThresholdForTrace } from '../dsp/peaks';
import { requestRender } from './redraw';
import { peakListVisible, peakThresholdSettings } from '../ui/measurePrefs';
