// Spectrum rendering main module: grid/traces/markers/OSD/3dB/peak marks
import * as S from '../core/store';
import { centerHz, spanHz } from '../ui/freqState';
import { getDisplayTop, getDisplayRange, levelAxisOffset } from '../ui/displayRef';
import { ctx, onCanvasResize, pixelRatio, W, H } from '../core/store';
import { getX, getY, markerX, plotRect, plottableLevel } from './plot';
import { previewFreqWindow, previewLevelWindow, yAxisTransform } from '../ui/axisDrag';
import { canvasColors, isLightTheme } from '../core/theme';
import { t } from '../core/i18n';
import { formatFreqHz, fmtAxis, fmtF } from '../core/fmt';
import { getDisplayPowers, getMarkerPowers, getTraceDisplay, isMarkerRelativeDb } from '../dsp/peaks';
import { getActiveAbsolutePowers } from '../dsp/absoluteTrace';
import { trigLevel, trigSource } from '../ui/triggerState';
import { clampBin, markerDisplayFreqHz, markerFreqHz } from '../core/markerCommon';
import { syncPeakThresholdEditor, autoPeakThr, updatePeakTable, renderPeakMarks, peakListOn } from './peaklist';
import { formatSignedDeltaDb, formatSignedDeltaFreq, updateMarkerTable } from './markerTable';
import { renderAmp } from '../meas/amplitude';
import { renderChannel, updateChanTable } from '../meas/channel';
import { renderWaterfall, renderWaterfallOverlay, releaseWaterfallCanvas } from './waterfall';
import { setInteractionRenderer, setRenderer } from './redraw';
import { peakListVisible } from '../ui/measurePrefs';
import { getViewRenderer, registerViewRenderer } from './registry';
import { buildLimitArray, evaluateAgainst, violationRuns, type LimitEval } from '../dsp/limits';
import { pushStatus, renderStatusBlocks, resetStatusBlocks } from './statusStack';
import { rtaDensContrast, rtaDensWidth, rtaDensLayers, rtaDensSource, rtaHalflife, waterfallOn } from '../ui/waterfallState';
import { rasterDensity, rasterSparseDensity, densityLevelPlacement, densityLut, densityPalette, paintDensity, paintProbabilityDensity, MAX_DENSITY, type DensityGrid, type DensityPalette, type DensityRasterBounds } from '../dsp/rtaDensity';
import { DensityRelease } from '../dsp/densityRelease';
import { DensityTexture } from './densityTexture';
import { TraceTexture } from './traceTexture';
import { sameFrequencyGrid, visibleBinRange } from '../dsp/grid';
import { displayOffset, displayUnit, smoothBins } from '../ui/displayState';
import { fmtAxisLevel, fmtLevel, fmtReadoutLevel, fmtReadoutLevelFor } from '../core/level';
import { getCapture, getView, isZoomed } from '../ui/spectrumViewport';
import { getMarqueePreview } from '../ui/spectrumZoomGestures';
import { renderSpectrumZoomOverview } from './zoomOverview';
import { syncSpectrumZoomUi } from '../ui/spectrumZoomUi';
import { renderFilterHandles, renderFilterPassband } from '../ui/sdrFilterGesture';
import { sdrPassbandVisible } from '../ui/sdrPassbandState';
import { renderIdentifyBand } from './sdrIdentifyBand';
import { renderSdrChannelBands } from './sdrChannelBands';
import { renderSdrLocate } from '../ui/sdrLocate';
import { SDR_BADGE_FONT, sdrBadgeDragFrequency, sdrBadgeGeometry, sdrSpectrumWindow, validateSdrBadgeDrag } from '../ui/sdrBadgeGesture';
import { CanvasLayer } from './canvasLayer';

// Take mutable references from the store (snapshot at module level, re-read during render)
function cur() {
  // The axis labels follow a level gesture exactly like the trace does (ui/axisDrag.ts): both read
  // the same window, so the numbers and the pixels cannot disagree while the pointer is down.
  const lv = previewLevelWindow();
  return {
    centerHz: centerHz.get(), spanHz: spanHz.get(),
    dbPerDiv: lv ? lv.range / S.totalDivs : getDisplayRange() / S.totalDivs,
    displayRef: lv ? lv.ref : getDisplayTop(),
    displayUnit: displayUnit.get(), viewMode: S.viewMode,
    measOn: S.measOn, measTabSel: S.measTabSel, traces: S.traces, markers: S.markers,
    activeMkrId: S.activeMkrId, freqArray: S.freqArray, m3dB: S.m3dB, harm: S.harm,
    ampRes: S.ampRes, peakListOn: peakListVisible.get(), smoothBins: smoothBins.get(),
  };
}

// Fixed plot rectangle: W/H/MARGIN move with the window, so this is recomputed per draw
// rather than cached - allocating one small object per frame is not the hot path (points are).
const frequencyLabels = new CanvasLayer(), levelLabels = new CanvasLayer();
let traceTexture: TraceTexture | null = null;
function tracePath(p: ReturnType<typeof plotRect>): TraceTexture | CanvasRenderingContext2D {
  traceTexture ??= new TraceTexture();
  const gpu = traceTexture.begin(p, pixelRatio), renderer = gpu ? 'webgl2' : 'canvas2d';
  if (ctx.canvas.dataset.traceRenderer !== renderer) ctx.canvas.dataset.traceRenderer = renderer;
  return gpu ? traceTexture : ctx;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { traceTexture?.dispose(); traceTexture = null; }
});
function drawFreqRow(lo: number, hi: number, col: any, p: any) {
  const key = `${lo}:${hi}:${col.axis}:${col.text}:${W}`;
  if (frequencyLabels.draw(ctx, key, p.x, p.y + p.h + 8, W - p.x, 18, pixelRatio,
    layer => paintFreqRow(layer, lo, hi, col, 0, 0))) return;
  paintFreqRow(ctx, lo, hi, col, p.x, p.y + p.h + 8);
}
function paintFreqRow(ctx: CanvasRenderingContext2D, lo: number, hi: number, col: any, x: number, y: number) {
  ctx.font = '11px monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  let fx = x;
  const fy = y;
  const cHz = (lo + hi) / 2;
  const segs: [string, string][] = [
    ['Start ', formatFreqHz(lo)],
    ['Stop ', formatFreqHz(hi)],
    ['Center ', formatFreqHz(cHz)],
    ['Span ', formatFreqHz(hi - lo)],
  ];
  for (const [l, v] of segs) {
    ctx.fillStyle = col.axis;
    ctx.fillText(l, fx, fy);
    fx += ctx.measureText(l).width;
    ctx.fillStyle = col.text;
    ctx.fillText(v, fx, fy);
    fx += ctx.measureText(v).width + 16;
  }
}

function drawMarqueeOverlay(ctx = S.ctx) {
  if (ctx === S.ctx && spectrumOverlay()) return;
  const m = getMarqueePreview();
  if (!m) return;
  const view = previewFreqWindow() ?? getView();
  if (!view || !(view.hi > view.lo)) return;
  const p = plotRect();
  const x1 = p.x + (m.lo - view.lo) / (view.hi - view.lo) * p.w;
  const x2 = p.x + (m.hi - view.lo) / (view.hi - view.lo) * p.w;
  const col = canvasColors();
  ctx.save();
  ctx.beginPath(); ctx.rect(p.x, p.y, p.w, p.h); ctx.clip();
  ctx.fillStyle = 'rgba(0,229,255,0.08)';
  ctx.fillRect(x1, p.y, Math.max(1, x2 - x1), p.h);
  ctx.strokeStyle = col.text;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(x1, p.y, Math.max(1, x2 - x1), p.h);
  ctx.setLineDash([]);
  ctx.fillStyle = col.text;
  ctx.fillRect(x1 - 1, p.y, 2, p.h);
  ctx.fillRect(x2 - 1, p.y, 2, p.h);
  ctx.restore();
}

export function renderGrid() {
  const c = cur();
  const col = canvasColors();
  ctx.clearRect(0, 0, W, H);
  const p = plotRect();
  ctx.strokeStyle = col.grid; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < S.totalDivs; i++) {
    const x = p.x + i * p.w / S.totalDivs;
    ctx.moveTo(x, p.y); ctx.lineTo(x, p.y + p.h);
    const y = p.y + i * p.h / S.totalDivs;
    ctx.moveTo(p.x, y); ctx.lineTo(p.x + p.w, y);
  }
  ctx.stroke();
  ctx.strokeStyle = col.axis;
  ctx.strokeRect(p.x, p.y, p.w, p.h);

  drawYAxisLabels(p, col, c.displayRef, c.dbPerDiv);

  let loHz = c.centerHz - c.spanHz / 2, hiHz = c.centerHz + c.spanHz / 2;
  if (S.freqArray && S.freqArray!.length > 1) { loHz = S.freqArray![0]; hiHz = S.freqArray![S.freqArray!.length - 1]; }
  // The frequency row states the window the gesture is asking for, not the one the frame on
  // screen was measured in, so the numbers track the drag exactly.
  const pw = previewFreqWindow();
  if (pw) { loHz = pw.lo; hiHz = pw.hi; }
  else if (isZoomed()) {
    // Display-only zoom: the row states the VIEW window (what the pixels show), while the
    // acquisition values above stay untouched (design §3).
    const v = getView();
    if (v) { loHz = v.lo; hiHz = v.hi; }
  }
  drawFreqRow(loHz, hiHz, col, p);

  if (c.displayUnit === 'dB') {
    ctx.strokeStyle = col.axis;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    const y0 = getY(0);
    ctx.moveTo(p.x, y0); ctx.lineTo(p.x + p.w, y0);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export function renderTraceLine(t: S.TraceState) {
  if (!t.powers || t.mode === 'OFF') return;
  const n = t.powers.length;
  if (n < 2) return;
  const col = canvasColors();
  const p = plotRect();
  ctx.save();
  ctx.beginPath(); ctx.rect(p.x, p.y, p.w, p.h); ctx.clip();
  ctx.strokeStyle = col.traces[t.id - 1] || col.traces[0];
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const path = tracePath(p);
  let pen = false;
  const view = previewFreqWindow() ?? (isZoomed() ? getView() : getCapture());
  const freq = S.freqArray;
  const nativeAxis = freq && freq.length === n ? freq : null;
  const [first, end] = view && nativeAxis ? visibleBinRange(nativeAxis, view.lo, view.hi) : [0, n];
  // A viewport-local smoothing percentile would change the apparent amplitude while panning.
  const data = getTraceDisplay(t) ?? t.powers;
  const axisFirst = nativeAxis ? nativeAxis[0] : 0;
  const axisLast = nativeAxis ? nativeAxis[n - 1] : n - 1;
  const axisSpan = axisLast - axisFirst;
  if (!(axisSpan > 0)) { ctx.restore(); return; }
  const xFirst = getX(0, n);
  const xScale = (getX(n - 1, n) - xFirst) / axisSpan;
  const yTop = getDisplayTop(), yRange = getDisplayRange(), yOff = levelAxisOffset(t.isNormalized && !!t.reference);
  const yT = yAxisTransform(), yScale = p.h / yRange;
  const yAt = (v: number) => {
    const raw = p.y + (yTop - (v + yOff)) * yScale;
    return yT ? p.y + (raw - p.y) * yT.sy + yT.dyFrac * p.h : raw;
  };
  const after = Math.min(n, end);
  let i = first;
  while (i < after) {
    if (!plottableLevel(data[i])) { pen = false; i++; continue; }
    const start = i;
    const column = Math.floor((xFirst + ((nativeAxis ? nativeAxis[i] : i) - axisFirst) * xScale - p.x) * pixelRatio);
    let min = i, max = i;
    i++;
    while (i < after && plottableLevel(data[i])
        && Math.floor((xFirst + ((nativeAxis ? nativeAxis[i] : i) - axisFirst) * xScale - p.x) * pixelRatio) === column) {
      if (data[i] < data[min]) min = i;
      if (data[i] > data[max]) max = i;
      i++;
    }
    const last = i - 1;
    let previous = -1;
    for (let vertex = 0; vertex < 4; vertex++) {
      const index = vertex === 0 ? start : vertex === 3 ? last
        : vertex === 1 ? Math.min(min, max) : Math.max(min, max);
      if (index === previous) continue;
      previous = index;
      const x = xFirst + ((nativeAxis ? nativeAxis[index] : index) - axisFirst) * xScale;
      const y = yAt(data[index]);
      if (!pen) { path.moveTo(x, y); pen = true; } else path.lineTo(x, y);
    }
  }
  if (path instanceof TraceTexture) {
    path.stroke(col.traces[t.id - 1] || col.traces[0], 1.5); path.composite(ctx);
  } else ctx.stroke();
  ctx.restore();
}

// -3dB measurement overlay
function render3dB(powers: Float32Array) {
  const m3 = cur().m3dB;
  if (!m3 || !S.freqArray) return;
  const col = canvasColors();
  const p = plotRect();
  ctx.save();
  ctx.beginPath(); ctx.rect(p.x, p.y, p.w, p.h); ctx.clip();
  const yT = getY(m3.thresh);
  ctx.strokeStyle = col.axis;
  ctx.setLineDash([6, 4]);
  ctx.beginPath(); ctx.moveTo(p.x, yT); ctx.lineTo(p.x + p.w, yT); ctx.stroke();
  ctx.setLineDash([]);
  const xL = getX(Math.min(m3.li, powers.length - 1), powers.length);
  const xR = getX(Math.min(m3.ri, powers.length - 1), powers.length);
  ctx.fillStyle = col.text;
  for (const x of [xL, xR]) {
    ctx.beginPath();
    ctx.moveTo(x, yT - 5); ctx.lineTo(x + 4, yT); ctx.lineTo(x, yT + 5); ctx.lineTo(x - 4, yT);
    ctx.closePath(); ctx.fill();
  }
  const yLabel = p.y + 4;
  ctx.fillStyle = col.text;
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('-' + (m3.thr || 3) + 'dB BW: ' + formatFreqHz(m3.bw) +
    '  (' + fmtAxis(m3.lf) + ' ~ ' + fmtAxis(m3.rf) + ')', p.x + 4, yLabel);
  ctx.restore();
}

function renderMarkersOnCanvas(powers: Float32Array | null, c2d: CanvasRenderingContext2D = ctx) {
  const c = cur();
  const col = canvasColors();
  const p = plotRect();
  c2d.save();
  c2d.beginPath(); c2d.rect(p.x, p.y, p.w, p.h); c2d.clip();
  let deltaRow = 0;
  c.markers.forEach((m, mi) => {
    if (!m.enabled || m.mode === 'OFF') return;
    const mp = m.traceId != null ? getMarkerPowers(m) : (powers ?? getMarkerPowers(m));
    if (!mp || !mp.length) return;
    const n = mp.length;
    const idx = clampBin(m.idx, n);
    const v = mp[idx];
    const x = markerX(m, n);
    const isActive = m.id === c.activeMkrId;
    const mcol = col.markerColors[mi] || col.marker;
    c2d.strokeStyle = mcol;
    c2d.globalAlpha = isActive ? 0.6 : 0.45;
    c2d.setLineDash([3, 4]);
    c2d.lineWidth = isActive ? 1.6 : 1;
    c2d.beginPath(); c2d.moveTo(x, p.y); c2d.lineTo(x, p.y + p.h); c2d.stroke();
    c2d.setLineDash([]);
    c2d.globalAlpha = 1;
    if (isFinite(v)) {
      const y = getY(v, isMarkerRelativeDb(m));
      const isV = idx > 0 && idx < n - 1 && v <= mp[idx - 1] && v <= mp[idx + 1];
      const isPk = idx > 0 && idx < n - 1 && v >= mp[idx - 1] && v >= mp[idx + 1];
      const rawYd = (isV && !isPk) ? y + 15 : y - 15;
      const yd = Math.max(p.y + 8, Math.min(p.y + p.h - 8, rawYd));
      c2d.fillStyle = mcol;
      c2d.beginPath();
      c2d.moveTo(x, yd - 7); c2d.lineTo(x + 5, yd); c2d.lineTo(x, yd + 7); c2d.lineTo(x - 5, yd);
      c2d.closePath(); c2d.fill();
      if (isActive) {
        c2d.strokeStyle = col.text;
        c2d.lineWidth = 1.4;
        c2d.beginPath();
        c2d.moveTo(x, yd - 8); c2d.lineTo(x + 6, yd); c2d.lineTo(x, yd + 8); c2d.lineTo(x - 6, yd);
        c2d.closePath(); c2d.stroke();
        c2d.lineWidth = 1;
      }
      c2d.font = 'bold 11px monospace';
      c2d.textAlign = x > p.x + p.w - 60 ? 'right' : 'left';
      c2d.fillStyle = mcol;
      let ly = yd - 10;
      if (ly < p.y + 10) ly = yd + 14;
      if (isV && !isPk) {
        ly = yd + 18;
        if (ly > p.y + p.h - 4) ly = yd - 12;
      }
      const tag = m.traceId != null ? `M${m.id}[T${m.traceId}]` : `M${m.id}`;
      c2d.fillText(tag, x + (x > p.x + p.w - 60 ? -8 : 8), ly);
    }
    if (m.mode === 'DELTA') {
      const ref = c.markers.find(x => x.id === m.refId);
      if (ref && ref.id !== m.id && ref.enabled && ref.mode !== 'OFF') {
        const rp = ref.traceId != null ? getMarkerPowers(ref) : (powers ?? getMarkerPowers(ref));
        if (!rp?.length) return;
        const xr = markerX(ref, rp.length);
        c2d.save();
        c2d.strokeStyle = col.axis;
        c2d.globalAlpha = 0.45;
        c2d.setLineDash([2, 5]);
        c2d.beginPath(); c2d.moveTo(xr, p.y); c2d.lineTo(xr, p.y + p.h); c2d.stroke();
        c2d.restore();
        drawDimLine(x, xr, p, m, ref, deltaRow++, c2d);
      }
    }
  });
  c2d.restore();
}

function drawDimLine(
  x1: number, x2: number, p: { x: number; y: number; w: number; h: number },
  m: S.MarkerState, ref: S.MarkerState, row = 0, c2d: CanvasRenderingContext2D = ctx,
) {
  if ((x1 < p.x && x2 < p.x) || (x1 > p.x + p.w && x2 > p.x + p.w)) return;
  const col = canvasColors();
  const xL = Math.min(x1, x2), xR = Math.max(x1, x2);
  const yLine = p.y + 14 + row * 16;
  const df = markerDisplayFreqHz(m) - markerDisplayFreqHz(ref);
  c2d.save();
  c2d.strokeStyle = col.axis;
  c2d.fillStyle = col.axis;
  c2d.lineWidth = 1;
  c2d.setLineDash([4, 3]);
  c2d.beginPath();
  c2d.moveTo(xL, p.y); c2d.lineTo(xL, yLine);
  c2d.moveTo(xR, p.y); c2d.lineTo(xR, yLine);
  c2d.stroke();
  c2d.setLineDash([]);
  c2d.beginPath();
  c2d.moveTo(xL, yLine); c2d.lineTo(xR, yLine);
  c2d.moveTo(xL - 5, yLine); c2d.lineTo(xL + 5, yLine);
  c2d.moveTo(xR - 5, yLine); c2d.lineTo(xR + 5, yLine);
  c2d.stroke();
  const label = formatSignedDeltaFreq(df);
  c2d.font = 'bold 10px monospace';
  const tw = c2d.measureText(label).width;
  let cx = (xL + xR) / 2;
  cx = Math.max(p.x + tw / 2 + 2, Math.min(p.x + p.w - tw / 2 - 2, cx));
  const lx = cx - tw / 2 - 2, rx = cx + tw / 2 + 2;
  if (rx - lx > (xR - xL)) {
    cx = Math.min(p.x + p.w - tw / 2 - 2, xR + 12 + tw / 2);
  }
  const ty = yLine - 3;
  c2d.fillStyle = col.labelBg;
  c2d.fillRect(cx - tw / 2 - 3, ty - 8, tw + 6, 11);
  c2d.strokeStyle = col.labelBorder;
  c2d.lineWidth = 0.8;
  c2d.strokeRect(cx - tw / 2 - 3, ty - 8, tw + 6, 11);
  c2d.fillStyle = col.text;
  c2d.textAlign = 'center'; c2d.textBaseline = 'bottom';
  c2d.fillText(label, cx, ty);
  c2d.restore();
}

// ---- Top-left plot text stack -------------------------------------------------------------
//
// One owner for that corner. Line 0 belongs to the corner slot: the RTA or SDR mode badge in the
// real-time view, the 3 dB BW label in the swept view, and the H labels of the harmonic view.
// The cursor readout shares that line when the mode badge has it, so the operator reads the mode
// and the hovered point as one row. The readout takes the next line when a wide label owns line 0.
// The marker readouts follow it. One place computes the line numbers. Thus a hover cannot cover
// the mode badge, and a hover never moves the badge.
const TL_LINE = 14;

/** The text of the mode badge in the real-time view. renderRta draws the badge on line 0. */
function modeBadgeText(): string {
  return S.sdrMode ? 'SDR' : 'RTA';
}

/** The right edge of the RTA/SDR badge. The cursor readout starts after it. */
function modeBadgeRight(): number {
  ctx.font = '11px monospace';
  return plotRect().x + 4 + ctx.measureText(modeBadgeText()).width + 4;
}

/**
 * Draw the RTA/SDR corner badge. The badge holds the mode name and a plate. The border colour is
 * the text colour (col.axis), so the badge and the readout on the same line read as one row.
 */
function drawModeBadge() {
  const p = plotRect();
  const col = canvasColors();
  const x = p.x + 4;
  const y = tlY(0);
  const w = modeBadgeRight() - x;
  ctx.font = '11px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = col.labelBg;
  ctx.fillRect(x, y, w, 12);
  ctx.strokeStyle = col.axis;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, 12);
  ctx.fillStyle = col.axis;
  ctx.fillText(modeBadgeText(), x + 2, y + 12);
}

/**
 * The line of the top-left stack for each block in this frame, and whether the readout shares the
 * line of the mode badge.
 */
export function topLeftLines(): { readout: number; osd: number; shareMode: boolean } {
  const c = cur();
  const modeBadge = c.viewMode === 'rta';
  // A view that owns line 0 with its own labels (harmonic, phase noise), or the 3 dB BW label.
  // The 3 dB label is on the swept path only: a stale reading must not move the readout in the
  // RTA view.
  const lineZeroLabel = (!modeBadge && !!getViewRenderer(c.viewMode))
    || (!getViewRenderer(c.viewMode) && !!c.m3dB);
  const readout = modeBadge ? 0 : (lineZeroLabel ? 1 : 0);
  return { readout, osd: readout + 1, shareMode: modeBadge };
}

/** The y position of a top-left stack line. The text baseline is 'top'. */
function tlY(line: number): number {
  return plotRect().y + 4 + line * TL_LINE;
}

/**
 * Cursor readout: the frequency and the level of the bin under the pointer. In the real-time view
 * the readout shares the line of the mode badge and its colour (col.axis). The readout keeps the
 * plate behind the text and no border, so a row of readouts does not compete with the badge. The
 * number format is the format of the marker readouts: fmtReadoutLevel applies the display unit
 * and the external offset. The function draws nothing while the pointer is outside the plot.
 */
function renderCursorReadout(ctx = S.ctx) {
  if (S.viewMode === 'harm' || S.viewMode === 'pnm') {
    if (S.canvas.dataset.cursor !== '') S.canvas.dataset.cursor = '';
    return;
  }
  if (ctx === S.ctx && spectrumOverlay()) return;
  const idx = S.plotCursorIdx;
  const powers = getDisplayPowers();
  const usable = idx !== null && !!powers && powers.length > 1;
  const i = usable ? Math.max(0, Math.min(powers!.length - 1, idx!)) : 0;
  const text = usable
    ? `${formatFreqHz(markerFreqHz(i))}  ${fmtReadoutLevel(powers![i])}`
    : '';
  // Diagnostic/e2e hook (same pattern as dataset.notice). The readout is canvas text, so the value
  // must be readable from outside the canvas. Written only on change.
  if (S.canvas.dataset.cursor !== text) S.canvas.dataset.cursor = text;
  if (!usable) return;
  const lines = topLeftLines();
  const col = canvasColors();
  ctx.font = '11px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  const w = ctx.measureText(text).width + 4;
  const x = lines.shareMode ? modeBadgeRight() + 6 : plotRect().x + 4;
  const y = tlY(lines.readout);
  ctx.fillStyle = col.labelBg;
  ctx.fillRect(x, y, w, 12);
  ctx.fillStyle = col.axis;
  ctx.fillText(text, x + 2, y + 12);
}

function renderOSD(powers: Float32Array | null, c2d: CanvasRenderingContext2D = ctx) {
  const c = cur();
  const col = canvasColors();
  const active = c.markers.filter(m => m.enabled && m.mode !== 'OFF');
  if (!active.length) return;
  const p = plotRect();
  c2d.font = '11px monospace';
  c2d.textAlign = 'left';
  c2d.textBaseline = 'top';
  const top = tlY(topLeftLines().osd);
  let line = 0;
  active.forEach(m => {
    const mp = m.traceId != null ? getMarkerPowers(m) : (powers ?? getMarkerPowers(m));
    if (!mp || !mp.length) return;
    const cy = top + line * TL_LINE;
    const idx = clampBin(m.idx, mp.length);
    const f = markerDisplayFreqHz(m, idx), a = mp[idx];
    const relM = isMarkerRelativeDb(m);
    const lvl = fmtReadoutLevelFor(a, relM);
    const tag = m.traceId != null ? `M${m.id}[T${m.traceId}]` : `M${m.id}`;
    let txt: string;
    if (m.mode === 'NORMAL') {
      txt = `${tag} ${formatFreqHz(f)}  ${lvl}`;
    } else if (m.mode === 'DELTA') {
      const ref = c.markers.find(x => x.id === m.refId);
      if (ref && ref.id !== m.id && ref.enabled && ref.mode !== 'OFF') {
        const rp = ref.traceId != null ? getMarkerPowers(ref) : (powers ?? getMarkerPowers(ref));
        const rIdx = rp && rp.length ? clampBin(ref.idx, rp.length) : clampBin(ref.idx, mp.length);
        const rf = markerDisplayFreqHz(ref, rIdx);
        const ra = rp && rp.length ? rp[rIdx] : NaN;
        const sameDomain = relM === isMarkerRelativeDb(ref);
        txt = `${tag} ${formatSignedDeltaFreq(f - rf)}  ${sameDomain ? formatSignedDeltaDb(a - ra) : 'Δ-'}`;
      } else txt = `${tag} ${formatFreqHz(f)}  ${lvl}`;
    } else txt = tag;
    c2d.strokeStyle = col.osdStroke;
    c2d.lineWidth = 3;
    c2d.strokeText(txt, p.x + 8, cy);
    c2d.fillStyle = col.osdFill;
    c2d.fillText(txt, p.x + 8, cy);
    line++;
  });
}

// ---- Limit line + pass/fail overlay (drawn under markers and OSD) ----
let lastLimitEval: LimitEval | null = null;

/** Limit verdict as a status block; the stack owns the canvas status area. */
function limitStatusBlock(): { lines: string[]; accent?: string } | null {
  if (!S.limits.on) return null;
  if (!S.rtaMode && S.traces[S.activeTraceIdx]?.isNormalized) {
    return { lines: [t('absolute_trace_unavailable')] };
  }
  const ev = lastLimitEval;
  if (!ev || !ev.checked) return { lines: [t('limit_canvas_na')] };
  if (ev.pass) return { lines: [t('limit_canvas_pass')], accent: '#00c853' };
  const w = ev.worst!;
  return {
    lines: [
      `!${t('limit_canvas_fail', { n: ev.violations })}`,
      `!${t('limit_canvas_worst', { db: w.margin.toFixed(1), f: fmtF(w.freqHz) })}`,
    ],
    accent: '#ff5252',
  };
}

function renderLimits() {
  const powers = getActiveAbsolutePowers();
  const freq = S.freqArray;
  if (!powers || !freq) {
    lastLimitEval = null;
    const canvas = document.getElementById('spectrum');
    if (canvas) delete canvas.dataset.limitsDbg;
    return;
  }
  const n = Math.min(powers.length, freq.length);
  const lim = buildLimitArray(freq, S.limits.points, n);
  if (!lim) { lastLimitEval = null; return; }
  const p = plotRect();
  ctx.save();
  ctx.beginPath();
  ctx.rect(p.x, p.y, p.w, p.h);
  ctx.clip();
  // Draw the limit line and PASS/FAIL status; retain overlay geometry for diagnostics.
  const runs = violationRuns(powers, lim, S.limits.tol);
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffb300';
  const yTop = getDisplayTop(), yRange = getDisplayRange(), yOff = displayOffset.get();
  const yT = yAxisTransform(), yScale = p.h / yRange;
  const yAt = (v: number) => {
    const raw = p.y + (yTop - (v + yOff)) * yScale;
    return yT ? p.y + (raw - p.y) * yT.sy + yT.dyFrac * p.h : raw;
  };
  const x0 = getX(0, n), xSpan = getX(n - 1, n) - x0;
  const f0 = freq[0], fSpan = freq[n - 1] - f0;
  ctx.beginPath();
  if (fSpan > 0 && n > 64) {
    const sorted = [...S.limits.points].sort((a, b) => a.freqHz - b.freqHz);
    const xOfHz = (hz: number) => x0 + (hz - f0) / fSpan * xSpan;
    ctx.moveTo(x0, yAt(lim[0]));
    for (const pt of sorted) {
      if (pt.freqHz > f0 && pt.freqHz < freq[n - 1]) {
        ctx.lineTo(xOfHz(pt.freqHz), yAt(pt.level));
      }
    }
    ctx.lineTo(x0 + xSpan, yAt(lim[n - 1]));
  } else {
    for (let i = 0; i < n; i++) {
      const x = getX(i, n);
      const y = yAt(lim[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
  lastLimitEval = evaluateAgainst(powers, lim, freq, S.limits.tol);
  {
    // Debug/verification aid: the geometry the overlay actually used.
    const cv = document.getElementById('spectrum');
    if (cv) {
      let peakIdx = 0, peakVal = -1e9;
      for (let i = 0; i < n; i++) {
        const v = powers[i];
        if (Number.isFinite(v) && v > peakVal) { peakVal = v; peakIdx = i; }
      }
      cv.dataset.limitsDbg = JSON.stringify({
        n, tol: S.limits.tol,
        runs: runs.map((r) => [r.start, r.end]),
        above: runs.reduce((a, r) => a + (r.end - r.start + 1), 0),
        peakIdx, peakDbm: Math.round(peakVal * 10) / 10,
        limAtPeak: Math.round(lim[peakIdx] * 10) / 10,
        margin: Math.round((peakVal - lim[peakIdx]) * 10) / 10,
      });
    }
  }
}

/** Drawing primitives shared with registered views. */
function viewContext() {
  return { renderGrid, renderTraceLine, getDisplayPowers };
}

/** RTA/SDR view: the real-time trace, trigger overlay, limits and the table swaps. */
function renderRtaView() {
    renderRta();
    renderTriggerLevel();                           // outside renderRta: still drawn when the
    renderTriggerOverlay();                         // canvas is empty while waiting
    if (S.limits.on) { renderLimits(); pushStatus(limitStatusBlock()); }
    if (S.badData) pushStatus({ lines: [`!${t('bad_data')}`], accent: '#ff7043' });
    renderWaterfallIfOn();
    const rp = getDisplayPowers();
    if (rp) autoPeakThr(rp);
    if (waterfallOn.get()) {
      ['marker-table', 'peak-table', 'harmonic-table', 'pnm-table'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
    } else if (peakListVisible.get()) {
      const mt2 = document.getElementById('marker-table');
      if (mt2) mt2.style.display = 'none';
      updatePeakTable(rp);
      if (rp) renderPeakMarks(rp);
    } else {
      const mt2 = document.getElementById('marker-table');
      if (mt2) mt2.style.display = '';
      const pt = document.getElementById('peak-table');
      if (pt) pt.style.display = 'none';   // pk list off -> no leftover peak table
      updateMarkerTable(rp);
    }
    if (S.rtaData && S.freqArray && !spectrumOverlay()) {
      renderMarkersOnCanvas(rp);
      renderOSD(rp);
    }
  }

export function renderAll() {
  syncPeakThresholdEditor();
  validateSdrBadgeDrag();
  const c = cur();
  if (!S.rtaMode || !S.rtaDensity2d || !(rtaHalflife.get() > 0) || rtaDensLayers.get() === 'trace') releaseRtaDensityRaster();
  resetStatusBlocks();                             // status area is rebuilt every pass
  // Waterfall container replaces the table slot in ALL modes (incl. RTA)
  const wfc = document.getElementById('waterfall-container');
  if (wfc) wfc.style.display = waterfallOn.get() ? '' : 'none';

  // Use the swept path when no renderer is registered for the active mode.
  const view = getViewRenderer(c.viewMode);
  if (view) {
    view.render(viewContext());
    renderStatusBlocks();
    renderCursorReadout();          // top-left, drawn over every view's own labels
    drawMarqueeOverlay();
    renderSpectrumZoomOverview();
    syncSpectrumZoomUi();
    renderInteraction(false);
    return;
  }
  renderGrid();
  c.traces.forEach(t => renderTraceLine(t));
  const powers = getDisplayPowers();
  autoPeakThr(powers);
  if (S.swpArmed || S.swpHold) {           // SWP software trigger is visual too
    renderTriggerLevel();
    renderTriggerOverlay();
  }
  if (S.limits.on) { renderLimits(); pushStatus(limitStatusBlock()); }
  if (waterfallOn.get()) {
    ['marker-table', 'peak-table', 'harmonic-table', 'pnm-table', 'chan-table'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
  } else {
    if (peakListOn() && c.viewMode === 'std') {
      const mt = document.getElementById('marker-table');
      if (mt) mt.style.display = 'none';
      const ct = document.getElementById('chan-table');
      if (ct) ct.style.display = 'none';
      updatePeakTable(powers);
      if (powers) renderPeakMarks(powers);
    } else if (c.measOn && c.measTabSel === 'chan') {
      const mt = document.getElementById('marker-table');
      if (mt) mt.style.display = 'none';
      const pt = document.getElementById('peak-table');
      if (pt) pt.style.display = 'none';
      const ct = document.getElementById('chan-table');
      if (ct) ct.style.display = '';
      updateChanTable();
    } else {
      const mt = document.getElementById('marker-table');
      if (mt) mt.style.display = '';
      const pt = document.getElementById('peak-table');
      if (pt) pt.style.display = 'none';
      updateMarkerTable(powers);
    }
  }
  if (S.freqArray) {
    if (powers) {
      if (c.measOn && c.measTabSel === 'amp') renderAmp(powers);
      if (c.measOn && c.measTabSel === 'chan') renderChannel(powers);
    }
    if (!spectrumOverlay()) {
      renderMarkersOnCanvas(powers);
      renderOSD(powers);
    }
    if (powers) render3dB(powers);
  }
  renderCursorReadout();
  drawMarqueeOverlay();
  renderStatusBlocks();
  renderWaterfallIfOn();
  renderSpectrumZoomOverview();
  syncSpectrumZoomUi();
  renderInteraction(false);
}

// Repaint callers depend on redraw.ts; this module owns the renderer.
setRenderer(renderAll);
setInteractionRenderer(renderInteraction);
// The real-time view is part of the hub itself, so it registers locally.
registerViewRenderer({ mode: 'rta', render: () => renderRtaView() });


function drawYAxisLabels(p: { x: number; y: number; w: number; h: number },
                         col: { axis: string }, displayRef: number, dbPerDiv: number) {
  const labelX = p.x + p.w + 42;
  const labels: string[] = [];
  for (let i = 0; i <= S.totalDivs; i++) {
    labels.push(fmtAxisLevel(displayRef - i * dbPerDiv));
  }
  // Written only on change (this runs on every pass; they change with ref/dB-per-div/offset/unit).
  const text = labels.join(',');
  if (ctx.canvas.dataset.yLabels !== text) ctx.canvas.dataset.yLabels = text;
  // Diagnostic/e2e hook: which display domain the axis is in. It decides what the level-axis
  // gesture means (device Ref or the local relative top), and
  // canvas text cannot tell the two apart from outside.
  const unit = displayUnit.get();
  if (ctx.canvas.dataset.levelUnit !== unit) ctx.canvas.dataset.levelUnit = unit;
  const paint = (drawing: CanvasRenderingContext2D, x: number, y: number): void => {
    drawing.fillStyle = col.axis; drawing.font = '11px monospace';
    drawing.textAlign = 'right'; drawing.textBaseline = 'middle';
    labels.forEach((text, i) => drawing.fillText(text, x, y + i * p.h / S.totalDivs));
  };
  if (!levelLabels.draw(ctx, `${text}:${col.axis}:${p.h}`, p.x + p.w, p.y - 10, 44, p.h + 20,
    pixelRatio, layer => paint(layer, 42, 10))) paint(ctx, labelX, p.y);
}

// Persistent trigger status chip (top-right) plus the warning lines under it. It is drawn
// even when the packet stream is empty (waiting), so the canvas always says which mode it
// is in and never looks like a stale or broken picture.
function renderTriggerOverlay() {
  const lines = S.trigOverlay;
  pushStatus({
    lines,
    accent: S.trigHit ? '#00c853' : (S.trigWaiting ? '#ff7043' : '#00cc00'),
  });
}

function renderTriggerLevel() {
  if (displayUnit.get() === 'dB') return;
  if (trigSource.get() !== 'level' && !S.swpArmed && !S.swpHold) return;
  const p = plotRect();
  const raw = getY(trigLevel.get());
  if (!Number.isFinite(raw)) return;
  // Changing Ref (manually or through Auto Ref) re-scales the display; keep the threshold
  // visible by pinning it to the nearest edge instead of dropping the line entirely.
  const offscreen = raw < p.y ? -1 : raw > p.y + p.h ? 1 : 0;
  const y = Math.min(Math.max(raw, p.y + 1), p.y + p.h - 1);
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ff7043';
  ctx.beginPath();
  ctx.moveTo(p.x, y);
  ctx.lineTo(p.x + p.w, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ff7043';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${offscreen ? (offscreen < 0 ? '\u25b2 ' : '\u25bc ') : ''}TRG ${fmtLevel(trigLevel.get(), 1)}`,
    p.x + 4, offscreen < 0 ? y + 11 : y - 2);
  ctx.restore();
}

// ---- RTA 实时频谱渲染 ----

function renderRta() {
  const col = canvasColors();
  ctx.clearRect(0, 0, W, H);
  const p = plotRect();
  // 背景 + 网格
  ctx.fillStyle = col.bg;
  ctx.fillRect(p.x, p.y, p.w, p.h);
  ctx.strokeStyle = col.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < S.totalDivs; i++) {
    const x = p.x + i * p.w / S.totalDivs;
    ctx.moveTo(x, p.y); ctx.lineTo(x, p.y + p.h);
    const y = p.y + i * p.h / S.totalDivs;
    ctx.moveTo(p.x, y); ctx.lineTo(p.x + p.w, y);
  }
  ctx.stroke();
  ctx.strokeStyle = col.axis;
  ctx.strokeRect(p.x, p.y, p.w, p.h);
  drawYAxisLabels(p, col, cur().displayRef, cur().dbPerDiv);
  // Corner badge "RTA"/"SDR". The cursor readout continues on this line (topLeftLines()).
  drawModeBadge();
  const d = S.rtaData;
  if (!d || !d.freq || d.freq.length < 2) { clearRtaDensityRelease(); return; }
  const n = d.freq.length;
  const window = sdrSpectrumWindow();
  if (!window) { clearRtaDensityRelease(); return; }
  const { lo, hi } = window;
  const viewDiagnostic = JSON.stringify({ lo, hi });
  if (ctx.canvas.dataset.frequencyView !== viewDiagnostic) ctx.canvas.dataset.frequencyView = viewDiagnostic;
  ctx.save();
  ctx.beginPath(); ctx.rect(p.x, p.y, p.w, p.h); ctx.clip();
  const activeTrace = S.traces[S.activeTraceIdx];
  const densityOn = rtaHalflife.get() > 0 && rtaDensLayers.get() !== 'trace'
    && (rtaDensSource.get() === 'live' || activeTrace.mode !== 'OFF');
  const density = S.rtaDensity2d;
  const densityVisible = densityOn && !!density && (!density.freq || sameFrequencyGrid(density.freq, d.freq));
  // Native history is rasterised only for this visible Hz window at screen resolution.
  if (densityVisible) drawRtaDensityLayer(density!, d.freq, lo, hi, p);
  else clearRtaDensityRelease();
  // Without density, retain the graticule and background. clearRect runs at frame start.
  // Diagnostic/e2e hook (same pattern as `dataset.yLabels`): the pixel scan cannot tell a dark
  // density layer from the plain background, so the contract is read from here.
  const densityState = densityVisible ? 'on' : 'off';
  if (ctx.canvas.dataset.density !== densityState) ctx.canvas.dataset.density = densityState;
  // A drawn density layer carries the lingering trail, so the active trace drops its wide
  // glow and stays a thin line: overlapping layers would only hide the density below.
  const thinTraces = densityVisible;
  // Until the first frame of a new history arrives, retain the trace instead of showing an
  // empty plot. The live source also remains drawable when its trace is OFF.
  const hideTraces = rtaDensLayers.get() === 'density' && densityVisible;
  const [firstBin, afterBin] = visibleBinRange(d.freq, lo, hi);
  const xScale = p.w / (hi - lo);
  const levelOffset = displayOffset.get();
  const levelRef = getDisplayTop();
  const yScale = p.h / getDisplayRange();
  const levelTransform = yAxisTransform();
  S.traces.forEach((tr, ti) => {
    if (hideTraces || tr.mode === 'OFF') return;
    const disp = S.rtaDisplays[ti];
    if (!disp || disp.length < 2) return;
    const dn = Math.min(n, disp.length);   // guard against point-count mismatch
    const tcol = col.traces[ti] || col.rta;
    ctx.save();
    ctx.beginPath(); ctx.rect(p.x, p.y, p.w, p.h); ctx.clip();
    ctx.beginPath();
    let pen = false;
    const path = tracePath(p);
    const end = Math.min(dn, afterBin);
    // Keep native samples in storage; the canvas only needs each device column's
    // first/min/max/last original vertices. Split runs at every missing bin.
    let i = firstBin;
    while (i < end) {
      if (!plottableLevel(disp[i])) { pen = false; i++; continue; }
      const first = i;
      const column = Math.floor((d.freq[i] - lo) * xScale * pixelRatio);
      let min = i, max = i;
      i++;
      while (i < end && plottableLevel(disp[i])
          && Math.floor((d.freq[i] - lo) * xScale * pixelRatio) === column) {
        if (disp[i] < disp[min]) min = i;
        if (disp[i] > disp[max]) max = i;
        i++;
      }
      const last = i - 1;
      let previous = -1;
      for (let vertex = 0; vertex < 4; vertex++) {
        const index = vertex === 0 ? first : vertex === 3 ? last
          : vertex === 1 ? Math.min(min, max) : Math.max(min, max);
        if (index === previous) continue;
        previous = index;
        const x = p.x + (d.freq[index] - lo) * xScale;
        let y = p.y + (levelRef - (disp[index] + levelOffset)) * yScale;
        if (levelTransform) y = p.y + (y - p.y) * levelTransform.sy + levelTransform.dyFrac * p.h;
        if (!pen) { path.moveTo(x, y); pen = true; } else path.lineTo(x, y);
      }
    }
    // SDR uses a single fine stroke; persistence already supplies its measured trail.
    if (path instanceof TraceTexture) {
      if (!thinTraces && !S.sdrMode) path.stroke(tcol, 5, 0.22);
      path.stroke(tcol, S.sdrMode ? 1 : 1.5); path.composite(ctx);
    } else if (!thinTraces && !S.sdrMode) {
      ctx.globalAlpha = 0.22; ctx.lineWidth = 5; ctx.strokeStyle = tcol;
      ctx.stroke();
    }
    // main line
    ctx.globalAlpha = 1; ctx.lineWidth = S.sdrMode ? 1 : 1.5; ctx.strokeStyle = tcol;
    if (!(path instanceof TraceTexture)) ctx.stroke();
    ctx.restore();
  });
  ctx.restore();
  if (densityVisible && density!.population !== undefined) {
    ctx.canvas.dataset.densitySpectra = String(density!.spectra);
  }
  drawFreqRow(lo, hi, col, p);
  if (!spectrumOverlay()) renderRtaOverlays(ctx);
}

function renderRtaOverlays(ctx: CanvasRenderingContext2D): void {
  const view = sdrSpectrumWindow();
  if (!view || !S.rtaData) return;
  const { lo, hi } = view, p = plotRect(), col = canvasColors();
  ctx.save(); ctx.beginPath(); ctx.rect(p.x, p.y, p.w, p.h); ctx.clip();
  // Preview the dial and passband together while the badge owns the pointer.
  renderSdrChannelBands(ctx, lo, hi, p, true);
  renderIdentifyBand(ctx, lo, hi, p, true);
  renderFilterPassband(lo, hi, sdrBadgeDragFrequency(), ctx);
  renderSdrLocate(lo, hi, ctx);
  ctx.restore();
  renderFilterHandles(ctx);
  const badge = sdrBadgeGeometry();
  if (badge) {
    ctx.save();
    ctx.font = SDR_BADGE_FONT;
    ctx.fillStyle = col.rta;
    ctx.fillRect(badge.left, badge.top, badge.width, badge.height);
    ctx.fillStyle = col.bg;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(badge.label, badge.left + badge.width / 2, badge.top + badge.height / 2, badge.width - 8);
    const box = badge.toggle;
    const toggleGeometry = JSON.stringify(box);
    if (S.canvas.dataset.passbandToggle !== toggleGeometry) S.canvas.dataset.passbandToggle = toggleGeometry;
    ctx.strokeStyle = col.rta; ctx.lineWidth = 1;
    ctx.strokeRect(box.left + 0.5, box.top + 0.5, box.width - 1, box.height - 1);
    if (sdrPassbandVisible.get()) {
      ctx.fillStyle = col.rta;
      ctx.fillRect(box.left + 3, box.top + 3, box.width - 6, box.height - 6);
    }
    ctx.restore();
  } else delete S.canvas.dataset.passbandToggle;
  const passbandVisible = String(sdrPassbandVisible.get());
  if (S.canvas.dataset.passbandVisible !== passbandVisible) S.canvas.dataset.passbandVisible = passbandVisible;
}

function spectrumOverlay(): CanvasRenderingContext2D | null {
  const canvas = document.getElementById('spectrum-overlay') as HTMLCanvasElement | null;
  if (!canvas) return null;
  if (canvas.width !== S.canvas.width) canvas.width = S.canvas.width;
  if (canvas.height !== S.canvas.height) canvas.height = S.canvas.height;
  const context = canvas.getContext('2d');
  context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  return context;
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  for (const id of ['spectrum-overlay', 'waterfall-overlay']) {
    const canvas = document.getElementById(id) as HTMLCanvasElement | null;
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
});

function renderInteraction(interactionOnly = true): boolean {
  const overlay = spectrumOverlay();
  if (!overlay) return false;
  overlay.clearRect(0, 0, W, H);
  if (S.rtaMode) renderRtaOverlays(overlay);
  if (S.viewMode !== 'harm' && S.viewMode !== 'pnm' && S.freqArray && (!S.rtaMode || S.rtaData)) {
    const p = getDisplayPowers();
    renderMarkersOnCanvas(p, overlay);
    renderOSD(p, overlay);
    if (interactionOnly && !waterfallOn.get() && !peakListVisible.get() && !(S.measOn && S.measTabSel === 'chan')) {
      updateMarkerTable(p);
    }
  }
  renderCursorReadout(overlay);
  drawMarqueeOverlay(overlay);
  if (interactionOnly) {
    renderSpectrumZoomOverview(true);
    if (waterfallOn.get()) renderWaterfallOverlay();
  }
  return true;
}

// 瀑布: 渲染到容器内 canvas(容器替换 marker 表槽位, 布局稳定)
// The waterfall canvas is sized here, never inside the frame loop: reading clientWidth/
// clientHeight per frame forces a layout per frame (render/dsp/meas are covered by
// hotPathLayout.test.ts). It is re-derived when the plot box changes - core/store.ts pushes
// that through onCanvasResize below - and when the waterfall is switched on.
let wfSized = false;
onCanvasResize(() => { wfSized = false; });

function sizeWaterfall(wf: HTMLCanvasElement): void {
  // Drawing units are CSS px of the spectrum content box, so the waterfall's CSS box is the
  // plot rectangle as-is: no scale factor, no conversion.
  const pr = plotRect();
  const left = pr.x.toFixed(3) + 'px';
  if (wf.style.left !== left) wf.style.left = left;
  const width = pr.w.toFixed(3) + 'px';
  if (wf.style.width !== width) wf.style.width = width;
  // Size the backing store from the actual content box and spectrum pixel ratio.
  // Browser rounding requires measuring the box. layout-read-ok: resize/zoom/enable only.
  const backW = Math.max(60, Math.round(wf.clientWidth * pixelRatio));    // layout-read-ok: resize path only
  const backH = Math.max(40, Math.round(wf.clientHeight * pixelRatio));   // layout-read-ok: resize path only
  if (wf.width !== backW) wf.width = backW;
  if (wf.height !== backH) wf.height = backH;
  wfSized = true;
}

function renderWaterfallIfOn() {
  if (!waterfallOn.get()) {
    if (wfSized) releaseWaterfallCanvas();
    wfSized = false;
    return;
  }
  const wf = document.getElementById('waterfall') as HTMLCanvasElement | null;
  if (!wf) return;
  if (!wfSized) sizeWaterfall(wf);
  renderWaterfall(wf, 100, pixelRatio);
}


let rtaDensLayer: HTMLCanvasElement | null = null;
let rtaDensTexture: DensityTexture | null = null;
let lastDensGpu = false;
let lastDensCols = 0, lastDensRows = 0;
let rtaDensCtx: CanvasRenderingContext2D | null = null;
let rtaDensImage: ImageData | null = null;
let rtaDensRaster = new Float32Array(0);
const rtaDensBounds: DensityRasterBounds = { firstBin: 0, endBin: 0 };
const rtaDensReleaseBounds: DensityRasterBounds = { firstBin: 0, endBin: 0 };
let lastDensPaintTop = 0, lastDensPaintEnd = 0;
let lastDensGrid: DensityGrid | null = null;
let lastDensFreq: Float64Array | null = null;
let lastDensRevision = -1;
let lastDensLo = NaN, lastDensHi = NaN;
let lastDensTheme: string | undefined;
let lastDensContrast = NaN;
let lastDensWidth = NaN, lastDensCentre = NaN, lastDensPitch = NaN;
let rtaDensLut: Uint32Array | null = null;
let rtaDensPalette: DensityPalette | undefined;
let lastDensSoftFootprint = false;
let lastDensProbability = false;
const rtaDensRelease = new DensityRelease();
let rtaDensFiniteMask = new Uint8Array(0);
let lastDensFirst = -1, lastDensEnd = -1;
let lastDensSource: DensityGrid['source'] | undefined;
let lastDensBins = -1, lastDensRefTop = NaN, lastDensDbPerBin = NaN;
let lastDensPlotWidth = NaN, lastDensPlotHeight = NaN, lastDensPixelRatio = NaN;

function clearRtaDensityRelease(): void {
  rtaDensRelease.clear();
  rtaDensReleaseBounds.firstBin = rtaDensReleaseBounds.endBin = 0;
  if (rtaDensPalette) rtaDensPalette.rasterBits = undefined;
  if (rtaDensFiniteMask.length) rtaDensFiniteMask = new Uint8Array(0);
  lastDensFirst = lastDensEnd = -1;
  lastDensRevision = -1;
}


function releaseRtaDensityRaster(): void {
  clearRtaDensityRelease();
  rtaDensTexture?.dispose(); rtaDensTexture = null;
  lastDensGpu = false; lastDensCols = lastDensRows = 0;
  if (rtaDensLayer) { rtaDensLayer.width = 0; rtaDensLayer.height = 0; }
  rtaDensLayer = null; rtaDensCtx = null; rtaDensImage = null;
  if (rtaDensRaster.length) rtaDensRaster = new Float32Array(0);
  lastDensGrid = null; lastDensFreq = null;
  lastDensPaintTop = lastDensPaintEnd = 0;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (rtaDensSource.get() !== 'trace' || S.traces[S.activeTraceIdx]?.mode !== 'VIEW') S.setRtaDensity2d(null);
    releaseRtaDensityRaster();
  }
});


function drawRtaDensityLayer(
  grid: DensityGrid, freq: Float64Array, lo: number, hi: number,
  p: { x: number; y: number; w: number; h: number },
) {
  const cols = Math.max(1, Math.ceil(p.w * pixelRatio));
  const rows = Math.max(1, Math.ceil(p.h * pixelRatio));
  const resized = lastDensCols !== cols || lastDensRows !== rows;
  const theme = document.documentElement.dataset.theme;
  const themeChanged = lastDensTheme !== theme || !rtaDensLut;
  if (themeChanged) { rtaDensLut = densityLut(isLightTheme()); lastDensTheme = theme; }
  const contrast = rtaDensContrast.get();
  const probability = grid.population !== undefined;
  let softFootprint = false;
  let first = 0, end = 0;
  if (S.sdrMode && hi > lo) {
    [first, end] = visibleBinRange(freq, lo, hi);
    // Only soften detail views where native frequency spacing exceeds two CSS pixels.
    softFootprint = end - first > 1
      && (freq[end - 1] - freq[first]) * p.w > 2 * (hi - lo) * (end - first - 1);
  }
  if (themeChanged || lastDensContrast !== contrast || lastDensProbability !== probability || !rtaDensPalette) {
    rtaDensPalette = densityPalette(contrast, rtaDensLut!, probability);
    lastDensProbability = probability;
  }
  // Reproject frozen history on every offset/reference/scale/gesture change. The footprint
  // remains CSS pixels even when the native amplitude grid stretches or the DPR changes.
  const level = densityLevelPlacement(grid, getDisplayTop(), getDisplayRange(), displayOffset.get());
  const yt = yAxisTransform();
  const sy = yt ? yt.sy : 1;
  const pitch = level.height / grid.bins * sy * rows;
  const centre = (level.top * sy + (yt ? yt.dyFrac : 0)) * rows + pitch / 2;
  const width = Math.max(rtaDensWidth.get() * rows / p.h, probability ? Math.abs(pitch) : 0);
  // SDR native histories already replace their grid on a changed frequency axis;
  // packets may carry equal axes in freshly allocated arrays.
  const geometryChanged = resized || lastDensGrid !== grid || (!grid.freq && lastDensFreq !== freq)
    || lastDensLo !== lo || lastDensHi !== hi || lastDensSource !== grid.source
    || lastDensPlotWidth !== p.w || lastDensPlotHeight !== p.h || lastDensPixelRatio !== pixelRatio
    || lastDensBins !== grid.bins || lastDensRefTop !== grid.refTop || lastDensDbPerBin !== grid.dBPerBin
    || lastDensSoftFootprint !== softFootprint
    || (softFootprint && (lastDensCentre !== centre || lastDensPitch !== pitch));
  const rasterChanged = geometryChanged || lastDensRevision !== grid.revision;
  if (rasterChanged) {
    const rasterBins = softFootprint ? rows : grid.bins;
    if (rtaDensRaster.length !== cols * rasterBins) rtaDensRaster = new Float32Array(cols * rasterBins);
    if (softFootprint) rasterSparseDensity(grid, freq, lo, hi, cols, rtaDensRaster,
      { bins: rows, origin: centre - 0.5, scale: pitch }, rtaDensBounds);
    else rasterDensity(grid, freq, lo, hi, cols, rtaDensRaster, rtaDensBounds);
    if (probability) {
      const scale = MAX_DENSITY / grid.population!;
      const startIdx = Math.min(rtaDensBounds.firstBin, rtaDensBounds.endBin) * cols;
      const endIdx = Math.min(rtaDensRaster.length, rtaDensBounds.endBin * cols);
      for (let i = startIdx; i < endIdx; i++) rtaDensRaster[i] *= scale;
    }
    if (softFootprint) {
      let reset = geometryChanged || !rtaDensRelease.values.length
        || lastDensFirst !== first || lastDensEnd !== end;
      if (rtaDensFiniteMask.length !== grid.samples.length) {
        rtaDensFiniteMask = new Uint8Array(grid.samples.length);
        reset = true;
      }
      // Only visible samples (including clipping neighbours) affect this raster's gaps.
      // Track finite topology, never changing finite amplitudes or expired histogram cells.
      for (let i = first; i < end; i++) {
        const finite = Number.isFinite(grid.samples[i]) ? 1 : 0;
        if (rtaDensFiniteMask[i] !== finite) reset = true;
        rtaDensFiniteMask[i] = finite;
      }
      rtaDensRelease.apply(rtaDensRaster, grid.lastMs, rtaHalflife.get(), reset,
        Math.min(rtaDensBounds.firstBin, rtaDensBounds.endBin) * cols, rtaDensBounds.endBin * cols);
      const occupied = rtaDensRelease.occupiedRange();
      if (occupied.end > occupied.first) {
        rtaDensReleaseBounds.firstBin = Math.floor(occupied.first / cols);
        rtaDensReleaseBounds.endBin = Math.ceil(occupied.end / cols);
      } else {
        rtaDensReleaseBounds.firstBin = rows;
        rtaDensReleaseBounds.endBin = 0;
      }
      lastDensFirst = first; lastDensEnd = end;
    } else clearRtaDensityRelease();
  }
  const bounds = softFootprint ? rtaDensReleaseBounds : rtaDensBounds;
  const paintCentre = softFootprint ? 0.5 : centre, paintPitch = softFootprint ? 1 : pitch;
  const top = Math.max(0, Math.min(rows, Math.floor(paintCentre + bounds.firstBin * paintPitch - width / 2)));
  const bottom = bounds.firstBin < bounds.endBin
    ? Math.max(top, Math.min(rows, Math.ceil(paintCentre + (bounds.endBin - 1) * paintPitch + width / 2))) : top;
  const height = bottom - top;
  rtaDensTexture ??= new DensityTexture();
  if (rasterChanged && height === 0) rtaDensTexture.markDirty();
  const gpu = height > 0 && rtaDensTexture.draw({
    raster: softFootprint ? rtaDensRelease.values : rtaDensRaster,
    columns: cols, bins: softFootprint ? rows : grid.bins, rows, top, height,
    centre: paintCentre, pitch: paintPitch, width, soft: softFootprint, probability,
    palette: rtaDensPalette!, bounds, changed: rasterChanged,
  });
  const renderer = gpu || (height === 0 && lastDensGpu) ? 'webgl2' : 'canvas2d';
  if (ctx.canvas.dataset.densityRenderer !== renderer) ctx.canvas.dataset.densityRenderer = renderer;
  if (!gpu && !(height === 0 && lastDensGpu) && (lastDensGpu || rasterChanged || themeChanged || lastDensContrast !== contrast
      || lastDensWidth !== width || lastDensCentre !== centre || lastDensPitch !== pitch)) {
    if (!rtaDensLayer) {
      rtaDensLayer = document.createElement('canvas');
      rtaDensCtx = rtaDensLayer.getContext('2d');
    }
    if (rtaDensLayer.width !== cols) rtaDensLayer.width = cols;
    if (rtaDensLayer.height !== rows) rtaDensLayer.height = rows;
    const lc = rtaDensCtx!;
    // Keep physical-pixel coverage, but never paint or upload the empty amplitude area.
    // Grow in bands so fluctuating signal bounds reuse the same backing allocation.
    if (height > 0) {
      if (!rtaDensImage || rtaDensImage.width !== cols || rtaDensImage.height < height || rtaDensImage.height > rows) {
        rtaDensImage = lc.createImageData(cols, Math.min(rows, Math.ceil(height / 64) * 64));
      }
      if (probability) paintProbabilityDensity(rtaDensRaster, cols, grid.bins, rtaDensImage.data,
        paintCentre, paintPitch, width, rtaDensPalette!, top, height);
      else paintDensity(softFootprint ? rtaDensRelease.values : rtaDensRaster, cols, softFootprint ? rows : grid.bins, rtaDensImage.data, rows,
        paintCentre, paintPitch, width, contrast, rtaDensLut!, softFootprint, rtaDensPalette, bounds, top);
      lc.putImageData(rtaDensImage, 0, top, 0, 0, cols, height);
    }
    // Erase history which left the occupied band, including a completely empty frame.
    if (!resized && lastDensPaintTop < top) lc.clearRect(0, lastDensPaintTop, cols, Math.min(top, lastDensPaintEnd) - lastDensPaintTop);
    if (!resized && lastDensPaintEnd > bottom) lc.clearRect(0, Math.max(bottom, lastDensPaintTop), cols, lastDensPaintEnd - Math.max(bottom, lastDensPaintTop));
  }
  if (gpu || rasterChanged || themeChanged || lastDensContrast !== contrast
      || lastDensWidth !== width || lastDensCentre !== centre || lastDensPitch !== pitch) {
    lastDensPaintTop = top; lastDensPaintEnd = bottom;
    lastDensGrid = grid; lastDensRevision = grid.revision;
    lastDensFreq = freq;
    lastDensLo = lo; lastDensHi = hi; lastDensContrast = contrast;
    lastDensWidth = width; lastDensCentre = centre; lastDensPitch = pitch;
    lastDensSoftFootprint = softFootprint;
    lastDensSource = grid.source; lastDensBins = grid.bins;
    lastDensRefTop = grid.refTop; lastDensDbPerBin = grid.dBPerBin;
    lastDensPlotWidth = p.w; lastDensPlotHeight = p.h; lastDensPixelRatio = pixelRatio;
    lastDensCols = cols; lastDensRows = rows;
  }
  lastDensGpu = height > 0 ? gpu : lastDensGpu;
  if (gpu) {
    if (rtaDensLayer) { rtaDensLayer.width = rtaDensLayer.height = 0; }
    rtaDensLayer = null; rtaDensCtx = null; rtaDensImage = null;
    ctx.save(); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(rtaDensTexture.canvas, 0, 0, cols, height,
      p.x, p.y + top / rows * p.h, p.w, height / rows * p.h);
    ctx.restore();
  } else if (lastDensPaintEnd > lastDensPaintTop && rtaDensLayer) {
    // Include transparent neighbours for the existing smoothed detail interpolation.
    const top = Math.max(0, lastDensPaintTop - 1), bottom = Math.min(rows, lastDensPaintEnd + 1);
    ctx.save();
    ctx.imageSmoothingEnabled = softFootprint;
    ctx.drawImage(rtaDensLayer, 0, top, cols, bottom - top,
      p.x, p.y + top / rows * p.h, p.w, (bottom - top) / rows * p.h);
    ctx.restore();
  }
}
