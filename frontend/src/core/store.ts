// Runtime/UI state. Parameters live in ui/*State.ts slots, measurement results in
// core/results.ts, and shared types in core/model.ts.
import type { MarkerState, TraceState } from './model';
import { requestRender } from '../render/redraw';
import { getUiScale } from './uiScale';
// Canvas
//
// initStore() assigns these ESM live bindings. Read them inside functions, not at module scope.
// Drawing coordinates are CSS pixels of the canvas content box. Geometry and readouts use
// these logical units; the backing store uses round(box × pixel ratio) for sharp rendering.
// ResizeObserver updates the size outside the frame loop to avoid forced layout per frame.
// Fallback drawing space in CSS px, used when there is nothing to measure (jsdom, a hidden
// tab, before the first layout); the live values are W/H below.
export const LOGICAL_W = 860;
export const LOGICAL_H = 480;
export let canvas!: HTMLCanvasElement;
export let ctx!: CanvasRenderingContext2D;
export let W = LOGICAL_W, H = LOGICAL_H;
export let pixelRatio = 1;
export const MARGIN = { left: 10, right: 50, top: 14, bottom: 26 };

// ── Backing-store policy: the one place to change it ──
// The bitmap is stretched onto the content box, so the backing store must be
// `round(box x ratio)`; anything else is resampled by the browser and looks soft.
// The ratio is the device pixels per *local* CSS px of this element, which is the device pixel
// ratio times the UI scale: the frame is CSS-zoomed (core/uiScale.ts), so a canvas inside it
// covers `scale` times more device pixels than its local clientWidth suggests.
//   * MAX_SCALE 4 - past that the extra samples are not visible on the panels this runs on,
//     and the canvas is repainted for every delivered frame.
//   * PIXEL_BUDGET 8M device pixels (~32MB for this canvas) - a 3840px-wide window at 2x
//     would otherwise allocate a 25M-pixel bitmap that is cleared whenever the size changes.
//     Past the budget the ratio is reduced, never below 1.
//   * Clamp the ratio to at least 1 to avoid undersampling at fractional desktop scales.
const MAX_SCALE = 4;
const PIXEL_BUDGET = 8_000_000;

let lastBox = { w: -1, h: -1, ratio: -1 };
let resizeObserver: ResizeObserver | null = null;
const resizeListeners = new Set<() => void>();

/**
 * Notified when the drawing space or the ratio changed. render/spectrum.ts uses it to
 * re-derive the waterfall canvas' box and backing store on a resize/zoom instead of reading
 * layout inside the frame loop.
 */
export function onCanvasResize(fn: () => void): void {
  resizeListeners.add(fn);
}

/** The canvas content box in CSS px - the box the bitmap is painted into. */
function cssBox(el: HTMLCanvasElement): { w: number; h: number } {
  // clientWidth/Height exclude the border and are integers, which keeps the
  // `backing == round(box x ratio)` contract exact; the rect is the pre-layout fallback and
  // the constants cover "no layout at all" (jsdom).
  if (el.clientWidth > 0 && el.clientHeight > 0) return { w: el.clientWidth, h: el.clientHeight };
  const rect = el.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) return { w: rect.width, h: rect.height };
  return { w: LOGICAL_W, h: LOGICAL_H };
}

function backingRatio(w: number, h: number): number {
  const wanted = Math.min(MAX_SCALE, Math.max(1, (window.devicePixelRatio || 1) * getUiScale()));
  if (w * h * wanted * wanted <= PIXEL_BUDGET) return wanted;
  return Math.max(1, Math.sqrt(PIXEL_BUDGET / (w * h)));
}

/**
 * Re-derive the drawing space and the backing store from the current box and DPR, and
 * re-apply the context transform. Returns true when anything changed (the caller repaints).
 */
export function syncCanvasSize(): boolean {
  const { w, h } = cssBox(canvas);
  const ratio = backingRatio(w, h);
  const backingW = Math.round(w * ratio);
  const backingH = Math.round(h * ratio);
  if (w === lastBox.w && h === lastBox.h && ratio === lastBox.ratio
      && canvas.width === backingW && canvas.height === backingH) {
    return false;
  }
  lastBox = { w, h, ratio };
  W = w;
  H = h;
  pixelRatio = ratio;
  // Setting width/height also clears the bitmap, so only do it when the value moves.
  if (canvas.width !== backingW) canvas.width = backingW;
  if (canvas.height !== backingH) canvas.height = backingH;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  resizeListeners.forEach((fn) => fn());
  return true;
}

/** Bind the spectrum canvas. Must run before the first render (main.ts calls it first). */
export function initStore(): void {
  const el = document.getElementById('spectrum') as HTMLCanvasElement | null;
  if (!el) {
    throw new Error('core/store: #spectrum is missing; initStore() must run after the DOM is ready');
  }
  canvas = el;
  ctx = el.getContext('2d') as CanvasRenderingContext2D;
  lastBox = { w: -1, h: -1, ratio: -1 };   // force the first derivation to apply
  syncCanvasSize();
  // A fluid frame means the plot box changes with the window, a UI zoom level or a display
  // switch. Repaint on those, and only on those. jsdom has no ResizeObserver and a fixed box.
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver?.disconnect();
    resizeObserver = new ResizeObserver(() => {
      if (syncCanvasSize()) requestRender();
    });
    resizeObserver.observe(el);
  }
}

// Frequency/amplitude state
//
// dbPerDiv, levelUnit, and currentGapFill are single-writer plain values read in per-bin loops.
export let FREQ_MIN = 9e3, FREQ_MAX = 9e9;
export function setFrequencyLimits(minimum: number, maximum: number) {
  if (isFinite(minimum) && isFinite(maximum) && minimum > 0 && maximum > minimum) {
    FREQ_MIN = minimum;
    FREQ_MAX = maximum;
  }
}
// Reference level/mode live in ui/refState.ts; STATUS `ref` is effective for the active mode.
// The device Ref ROW is an auto-placement input, not a user Ref limit (see panels/refAmp.ts).
export let configVersion = 0;
export function setConfigVersion(v: number) { configVersion = v; }

export let dbPerDiv = 10.0;
export function setDbPerDiv(v: number) { dbPerDiv = v; }
export const totalDivs = 10;
// RBW/VBW mode and effective values, points, and spur mode live in ui/swpState.ts.
export let currentGapFill = true;
export function setCurrentGapFill(v: boolean) { currentGapFill = v; }
export let sweepMs = 0;
export function setSweepMs(v: number) { sweepMs = v; }
export let sweepMsMeas = 0;
export function setSweepMsMeas(v: number) { sweepMsMeas = v; }
export let deviceConnected = false;
// Received frames are unusable (saturated/undefined); expose this condition on the canvas.
export let badData = false;
export function setBadData(v: boolean) { badData = v; }
// Nearest drawn bin under the pointer while the pointer is inside the plot. The value is null
// when the pointer is outside. The canvas draws the readout; the pointer code publishes only the
// index (see render/spectrum.ts). A hover repaints only when the pointer moves to another bin.
export let plotCursorIdx: number | null = null;
export function setPlotCursorIdx(v: number | null) { plotCursorIdx = v; }
export function setDeviceConnected(v: boolean) { deviceConnected = v; }
export let lastMeasKey = '';
export function setLastMeasKey(v: string) { lastMeasKey = v; }
// Display reference level ownership lives in ui/displayRef.ts.
export let levelUnit: 'dBm' | 'dBmV' | 'dBuV' | 'dBV' = 'dBm';
export function setLevelUnit(v: 'dBm' | 'dBmV' | 'dBuV' | 'dBV') { levelUnit = v; }
// RTA trigger parameters live in ui/triggerState.ts slots.
// SWP software level trigger: the swept engine has no level trigger, so the condition is
// evaluated in software across consecutive sweeps (see ui/swpTrigger.ts).
export let swpArmed = false;
export function setSwpArmed(v: boolean) { swpArmed = v; }
export let swpHold = false;
export function setSwpHold(v: boolean) { swpHold = v; }
export let swpPrev: Float32Array | null = null;
export function setSwpPrev(v: Float32Array | null) { swpPrev = v; }
export let trigArmed = false;
export function setTrigArmed(v: boolean) { trigArmed = v; }
export let trigWaiting = false;
export function setTrigWaiting(v: boolean) { trigWaiting = v; }
export let trigHit = false;
export function setTrigHit(v: boolean) { trigHit = v; }
export let trigOverlay: string[] = [];      // status chip + warnings, drawn top-right
// Vendor warning lines for the same canvas stack (lines starting with '!' draw as warnings).
export let statusWarnings: string[] = [];
export function setStatusWarnings(v: string[]) { statusWarnings = v; }
//: One transient message drawn in the canvas status stack (below the warnings). Written by the
//: reference Auto Scale feedback, read by render/statusStack.ts; a single slot, so a newer
//: message replaces the previous one instead of piling up.
export let noticeText: string | null = null;
export function setNoticeText(v: string | null) { noticeText = v; }
// Device/command diagnostic, separate from transient reference notices. Repeated
// failures replace this slot; ws.ts clears command failures only on correlated recovery.
export let statusError: string | null = null;
export function setStatusError(v: string | null) {
  if (statusError === v) return;
  statusError = v;
  const live = document.getElementById('status-error');
  if (live) live.textContent = v ?? '';
  requestRender();
}
export function setTrigOverlay(v: string[]) { trigOverlay = v; }

// Limit line + pass/fail check (state owned by ui/limits.ts, math by dsp/limits.ts)
export interface LimitPointState { freqHz: number; level: number; }
export interface LimitsState { on: boolean; tol: number; points: LimitPointState[]; }
export let limits: LimitsState = { on: false, tol: 0, points: [] };
export function setLimits(v: LimitsState) { limits = v; }


// Traces
export const traces: TraceState[] = [
  { id: 1, mode: 'CLEAR_WRITE', raw: null, powers: null, avgSum: null, avgCount: 0, reference: null, isNormalized: false, avgTarget: 16, avgTargetRta: 16, done: false },
  { id: 2, mode: 'OFF', raw: null, powers: null, avgSum: null, avgCount: 0, reference: null, isNormalized: false, avgTarget: 16, avgTargetRta: 16, done: false },
  { id: 3, mode: 'OFF', raw: null, powers: null, avgSum: null, avgCount: 0, reference: null, isNormalized: false, avgTarget: 16, avgTargetRta: 16, done: false },
  { id: 4, mode: 'OFF', raw: null, powers: null, avgSum: null, avgCount: 0, reference: null, isNormalized: false, avgTarget: 16, avgTargetRta: 16, done: false },
];

// Markers
export const markers: MarkerState[] = [
  { id: 1, enabled: false, mode: 'OFF', idx: 0, refId: 2, traceId: null, freq: null, tracking: false },
  { id: 2, enabled: false, mode: 'OFF', idx: 0, refId: 1, traceId: null, freq: null, tracking: false },
  { id: 3, enabled: false, mode: 'OFF', idx: 0, refId: 1, traceId: null, freq: null, tracking: false },
  { id: 4, enabled: false, mode: 'OFF', idx: 0, refId: 1, traceId: null, freq: null, tracking: false },
];

// Measurement state

export let measOn = false;
export function setMeasOn(v: boolean) { measOn = v; }
export let measTabSel = 'amp';
export function setMeasTabSel(v: string) { measTabSel = v; }
export let viewMode: string = 'std';
export function setViewMode(v: string) { viewMode = v; }

// Channel measurements: channel power / OBW / ACPR of the displayed trace

// Smoothing / peak finding

// Peak list
// Latest GNSS status (for the detail popover)
// RTA 实时频谱 + 瀑布
   // per-trace RTA accumulation
// Density persistence params (UI-configurable in RTA mode)
   // freq x amp probability density (signal trace path)
export const waterfallRows: Uint16Array[] = [];
export let waterfallPushes = 0;   // monotonic row counter (rows array saturates at 512)
export const WATERFALL_HISTORY_BYTES = 64 * 1024 * 1024;
export let waterfallBytes = 0;
const waterfallAxes = new Map<Float64Array, number>();
const waterfallRowAxes = new WeakMap<Uint16Array, Float64Array>();
export function pushWaterfallRow(row: Uint16Array, axis?: Float64Array | null) {
  waterfallBytes += row.byteLength;
  if (axis) {
    waterfallRowAxes.set(row, axis);
    const count = waterfallAxes.get(axis) ?? 0;
    waterfallAxes.set(axis, count + 1);
    if (!count) waterfallBytes += axis.byteLength;
  }
  waterfallRows.push(row);
  waterfallPushes++;
  while (waterfallRows.length > 512 || waterfallBytes > WATERFALL_HISTORY_BYTES) {
    const old = waterfallRows.shift()!;
    waterfallBytes -= old.byteLength;
    const axis = waterfallRowAxes.get(old);
    if (!axis) continue;
    const refs = waterfallAxes.get(axis)! - 1;
    if (refs) waterfallAxes.set(axis, refs);
    else { waterfallAxes.delete(axis); waterfallBytes -= axis.byteLength; }
  }
}
export function resetWaterfall() { waterfallRows.length = 0; waterfallPushes = 0; waterfallBytes = 0; waterfallAxes.clear(); }
// Waterfall range and appearance live in ui/waterfallState.ts.
export let rtaMode = false;
export function setRtaMode(v: boolean) { rtaMode = v; }
// SDR mode: reuses the RTA renderer, but auto-scales the amplitude and draws a
// listen-frequency marker / passband.
export let sdrMode = false;
export function setSdrMode(v: boolean) { sdrMode = v; }
// SDR parameters live in ui/sdrState.ts.
// Audio is OFF until the user explicitly enables it ("Listen").
// (The SDR auto-scale and audio preferences live in ui/sdrState.ts.)

export let lastGnss: any = null;
export function setLastGnss(v: any) { lastGnss = v; }
export let dragging = false;
export function setDragging(v: boolean) { dragging = v; }

// Constants
export const NORM_POS_CAP = 0.0;
export const ABSORB_THRESH = 0.3;
export const NORM_REF_RBW_FACTOR = 60;
export const PNM_OFFSETS = [100, 1000, 10000, 100000, 1000000, 10000000];

// Shared results and types
export type {
  ChanResult, ExtremaItem, HarmResult, M3dBResult, MarkerState, StdSnap, TraceState,
} from './model';
export {
  activeMkrId, activeTraceIdx, ampRes, chanRes, freqArray, freqVersion, harm, harmAccum,
  lastHarmList, m3dB, peakMarks, pnmCarAcc, pnmData, rtaAvgBinCounts, rtaAvgN, rtaAvgSum, rtaData,
  rtaDensity2d, rtaDisplays, rtaDone, setActiveMkrId, setActiveTraceIdx, setAmpRes,
  setChanRes, setFreqArray, setFreqVersion, setHarm, setHarmAccum, setLastHarmList, setM3dB,
  setPeakMarks, setPnmCarAcc, setPnmData, setRtaData,
  setRtaDensity2d, setRtaDisplays, setStdSnap, setSwpPower, stdSnap, swpPower,
} from './results';
