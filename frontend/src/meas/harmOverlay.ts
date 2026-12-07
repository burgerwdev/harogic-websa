// Harmonic annotation lines (on the real spectrum) — renderHarmOverlay
import * as S from '../core/store';
import { getX, plotRect } from '../render/plot';
import { nearestFreqBin } from '../core/markerCommon';
import { canvasColors } from '../core/theme';
import { fmtLevel } from '../core/level';

export function renderHarmOverlay(powers: Float32Array) {
  const h = S.harm;
  const fa = S.freqArray;
  if (!h || !h.list || !fa || !fa.length) return;
  const col = S.ctx;
  const palette = canvasColors();
  const p = plotRect(), n = powers.length;
  col.save();
  col.beginPath(); col.rect(p.x, p.y, p.w, p.h); col.clip();
  col.font = 'bold 10px monospace';
  h.list.forEach((hh: any) => {
    if (!isFinite(hh.f) || !isFinite(hh.amp)) return;
    if (hh.f < fa[0] || hh.f > fa[fa.length - 1]) return;
    const best = nearestFreqBin(fa, hh.f);
    const x = getX(best, n);
    const isFund = hh.n === 1;
    col.strokeStyle = isFund ? '#00ff88' : '#0088ff';
    col.globalAlpha = 0.6;
    col.setLineDash([4, 4]);
    col.lineWidth = isFund ? 1.6 : 1;
    col.beginPath(); col.moveTo(x, p.y); col.lineTo(x, p.y + p.h); col.stroke();
    col.setLineDash([]);
    const label = 'H' + hh.n + (isFund ? ' ' + fmtLevel(hh.amp, 1) : ' ' + (Number.isFinite(hh.dbc) ? hh.dbc.toFixed(1) + 'dBc' : '-'));
    const tw = col.measureText(label).width;
    let tx = x - tw / 2;
    tx = Math.max(p.x + 2, Math.min(p.x + p.w - tw - 2, tx));
    col.globalAlpha = 1;
    col.fillStyle = palette.labelBg;
    col.fillRect(tx, p.y + 2, tw + 4, 12);
    col.strokeStyle = palette.labelBorder;
    col.lineWidth = 0.8;
    col.strokeRect(tx, p.y + 2, tw + 4, 12);
    col.fillStyle = isFund ? '#00ff88' : '#44ccff';
    col.textAlign = 'left'; col.textBaseline = 'bottom';
    col.fillText(label, tx + 2, p.y + 14);
  });
  col.restore();
}
