// Amplitude measurement: multi-threshold n-dB auto-location
import * as S from '../core/store';
import { getX, getY } from '../render/plot';
import { requestRender } from '../render/redraw';
import { registerMeasurementTab } from '../ui/measureRegistry';

import { getDisplayPowers } from '../dsp/peaks';
import { lowerBound } from '../dsp/grid';
import { t } from '../core/i18n';
import { fmtF } from '../core/fmt';
import { canvasColors } from '../core/theme';
import { plotRect } from '../render/plot';
import { sweptMeasurementsAvailable } from '../ui/measurementAvailability';

function thresholds(value: string): number[] {
  return value.split(',').map(s => parseFloat(s.trim()))
    .filter(v => isFinite(v) && v >= 1 && v <= 60);
}

const validationInputs = new WeakSet<HTMLInputElement>();

function thresholdValidation(input: HTMLInputElement | null, message: string): void {
  if (!input) return;
  const notice = document.getElementById('amp-threshold-validation');
  if (!validationInputs.has(input)) {
    validationInputs.add(input);
    input.addEventListener('input', () => {
      if (thresholds(input.value).length) thresholdValidation(input, '');
    });
  }
  if (notice) {
    notice.textContent = message;
    notice.hidden = !message;
  }
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

export function measureAmp() {
  if (!S.measOn || S.measTabSel !== 'amp' || !sweptMeasurementsAvailable()) return;
  const dp = getDisplayPowers();
  const fa = S.freqArray;
  if (!dp || !fa || fa.length < 2) return;
  const inp = document.getElementById('input-ampdbs') as HTMLInputElement | null;
  const thrs = thresholds(inp ? inp.value : '3,10,20');
  if (!thrs.length) { thresholdValidation(inp, t('meas_invalid_thresholds')); return; }
  thresholdValidation(inp, '');
  let pi = -1, pv = -Infinity;
  for (let i = 0; i < dp.length; i++) if (Number.isFinite(dp[i]) && dp[i] > pv) { pv = dp[i]; pi = i; }
  if (pi < 0) { S.setAmpRes(null); requestRender(); return; }
  const rows: { thr: number; lf: number; rf: number; bw: number; hasL: boolean; hasR: boolean }[] = [];
  const n = dp.length;
  for (const thr of thrs) {
    const th = pv - thr;
    let li = pi; while (li > 0 && Number.isFinite(dp[li - 1]) && dp[li - 1] > th) li--;
    let ri = pi; while (ri < n - 1 && Number.isFinite(dp[ri + 1]) && dp[ri + 1] > th) ri++;
    const hasL = li > 0;
    const hasR = ri < n - 1;
    if ((hasL && !Number.isFinite(dp[li - 1])) || (hasR && !Number.isFinite(dp[ri + 1]))) continue;
    if (!hasL && !hasR) continue;
    const lf = hasL ? crossX(dp, li, th, -1) : fa[0];
    const rf = hasR ? crossX(dp, ri, th, +1) : fa[n - 1];
    if (!Number.isFinite(lf) || !Number.isFinite(rf)) continue;
    rows.push({ thr, lf, rf, bw: rf - lf, hasL, hasR });
  }
  S.setAmpRes({ rows, peak: pv, pi });
  requestRender();
}

function crossX(powers: Float32Array, i: number, th: number, dir: number): number {
  const fa = S.freqArray!;
  const j = i + dir;
  if (j < 0 || j >= powers.length || j >= fa.length) return fa[i];
  const a = powers[i], b = powers[j];
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return fa[i];
  const t = (th - a) / (b - a);
  return fa[i] + t * (fa[j] - fa[i]);
}

export function clearAmp() { S.setAmpRes(null); requestRender(); }

export function renderAmp(_powers: Float32Array) {
  const ar = S.ampRes;
  if (!ar || !ar.rows.length || !S.freqArray) return;
  const col = canvasColors();
  const p = plotRect();
  const c = S.ctx;
  c.save();
  c.beginPath(); c.rect(p.x, p.y, p.w, p.h); c.clip();
  ar.rows.forEach((r: any) => {
    const yT = getY(ar.peak - r.thr);
    c.strokeStyle = col.axis;
    c.setLineDash([5, 4]);
    c.beginPath(); c.moveTo(p.x, yT); c.lineTo(p.x + p.w, yT); c.stroke();
    c.setLineDash([]);
    c.fillStyle = col.axis;
    if (r.hasL) {
      const x = getXIdx(r.lf);
      c.beginPath();
      c.moveTo(x, yT - 5); c.lineTo(x + 4, yT); c.lineTo(x, yT + 5); c.lineTo(x - 4, yT);
      c.fill();
    }
    if (r.hasR) {
      const x = getXIdx(r.rf);
      c.beginPath();
      c.moveTo(x, yT - 5); c.lineTo(x + 4, yT); c.lineTo(x, yT + 5); c.lineTo(x - 4, yT);
      c.fill();
    }
    const lfTxt = r.hasL ? fmtF(r.lf) : 'edge';
    const rfTxt = r.hasR ? fmtF(r.rf) : 'edge';
    const bwTxt = (r.hasL && r.hasR) ? 'BW: ' + fmtF(r.bw) : 'BW: >' + fmtF(r.bw);
    const lbl = '-' + r.thr + 'dB / ' + lfTxt + ' ' + rfTxt + ' / ' + bwTxt;
    c.font = 'bold 10px monospace';
    const tw = c.measureText(lbl).width;
    const cx = p.x + p.w - tw / 2 - 6;
    const cy = yT - 6;
    c.fillStyle = col.labelBg;
    c.fillRect(cx - tw / 2 - 3, cy - 9, tw + 6, 12);
    c.fillStyle = col.axis;
    c.textAlign = 'center'; c.textBaseline = 'bottom';
    c.fillText(lbl, cx, cy);
  });
  c.restore();
}

function getXIdx(f: number): number {
  const fa = S.freqArray!;
  const n = fa.length;
  if (n < 2) return plotRect().x;
  const i1 = Math.min(n - 1, lowerBound(fa, f));
  const i0 = Math.max(0, i1 - 1);
  if (fa[i1] === fa[i0]) return getX(i0, n);
  const t = Math.max(0, Math.min(1, (f - fa[i0]) / (fa[i1] - fa[i0])));
  return getX(i0 + t * (i1 - i0), n);
}

registerMeasurementTab({ id: 'amp', domId: 'tab-amp', apply: measureAmp });
