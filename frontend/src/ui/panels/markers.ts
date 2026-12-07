import * as S from '../../core/store';
import { t } from '../../core/i18n';
import { clampBin, markerDisplayFreqHz, markerFreqHz } from '../../core/markerCommon';
import { normalizeCenterSpan } from '../../core/frequency';
import { send } from '../../core/wsSend';
import { assignMarkerToBestPeak, toggleMarkerTracking } from '../../dsp/markerTracking';
import { fittedFrequency, getMarkerPowers, isMarkerRelativeDb, markerTraceIdx, nextExtreme, parabolaFit, setMarkerIdx } from '../../dsp/peaks';
import { nearestIdxAtX } from '../../render/plot';
import { batchRender, requestRender } from '../../render/redraw';
import { currentGraphMode } from '../graphMode';
import { displayOffset, displayUnit } from '../displayState';
import { updateFreqUIInputs } from '../freqInputs';
import { sdrCenterHz, sdrDecimate, sdrListenHz } from '../sdrState';
import { cancelSdrTuneRequest } from '../sdrTuneRequest';
import { spanHz } from '../freqState';
import { beginFrequencyCommit } from './frequency';
import { beginRtaAxisTransition, clearRtaAccum } from './rta';
import { commitRefLevel, setManualRelativeRef } from './refAmp';

function activeMarker(): S.MarkerState | undefined {
  return S.markers.find(x => x.id === S.activeMkrId);
}

function selectGlobalExtreme(peak: boolean) {
  const powers = getMarkerPowers(activeMarker());
  if (!powers) return;
  let best = -1;
  for (let i = 0; i < powers.length; i++) {
    const value = powers[i];
    if (!Number.isFinite(value)) continue;
    if (best < 0 || (peak ? value > powers[best] : value < powers[best])) best = i;
  }
  if (best < 0) return;
  const fa = S.freqArray;
  const freq = fa?.length === powers.length ? fittedFrequency(fa, best, parabolaFit(powers, best).dk) : undefined;
  setMarkerIdx(best, freq);
}

export function activeMarkerPeak() { selectGlobalExtreme(true); }
export function activeMarkerValley() { selectGlobalExtreme(false); }

export function activeMarkerNextPeakLeft() { nextExtreme('left', true); }

export function activeMarkerNextPeakRight() { nextExtreme('right', true); }

export function activeMarkerNextValleyLeft() { nextExtreme('left', false); }

export function activeMarkerNextValleyRight() { nextExtreme('right', false); }

export function markerToCenter() {
  if (S.viewMode === 'harm' || S.viewMode === 'pnm') return;
  const m = activeMarker();
  if (!m || !m.enabled) return;
  const rawCenter = markerDisplayFreqHz(m);
  const clamped = normalizeCenterSpan(rawCenter, spanHz.get(), S.FREQ_MIN, S.FREQ_MAX);
  if (!clamped) return;
  const center = clamped.center;
  // S.rtaMode includes SDR; use the graph mode to select the backend command.
  if (currentGraphMode() === 'sdr') {
    // SET_SDR retunes the demod to the new centre, so the listen frequency follows the
    // marked signal — the same "put this signal at the centre" semantics as in SWP.
    cancelSdrTuneRequest();
    sdrCenterHz.set(center);
    sdrListenHz.set(center);
    send({ cmd: 'SET_SDR', center, decimate: Math.round(sdrDecimate.get()) });
  } else if (currentGraphMode() === 'rta') {
    const request_id = beginFrequencyCommit('rta-freq-settings', { center, span: spanHz.get() });
    clearRtaAccum();
    beginRtaAxisTransition(request_id);
    updateFreqUIInputs();
    send({ cmd: 'SET_RTA', center, request_id });
  } else {
    const window = { center, span: clamped.span };
    const request_id = beginFrequencyCommit('swp-freq-settings', window);
    updateFreqUIInputs();
    send({ cmd: 'SET_FREQ', ...window, request_id });
  }
}

export function markerToRefLevel() {
  if (S.viewMode === 'harm' || S.viewMode === 'pnm') return;
  const m = activeMarker();
  if (!m || !m.enabled || m.mode === 'OFF') return;
  const p = getMarkerPowers(m);
  if (!p || !p.length) return;
  const val = p[clampBin(m.idx, p.length)];
  if (!Number.isFinite(val)) return;
  if (isMarkerRelativeDb(m)) {
    // SET_REF accepts absolute dBm.
    if (displayUnit.get() === 'dB') {
      const targetDb = Math.round(val * 10) / 10;
      setManualRelativeRef(Math.max(-200, Math.min(200, targetDb)));
      requestRender();
    }
    return;
  }
  const target = Math.round((val + displayOffset.get()) * 10) / 10;
  commitRefLevel(target);
}

export function nudgeActiveMarker(deltaBins: number) {
  const m = activeMarker();
  if (!m || !m.enabled || m.mode === 'OFF') return;
  const p = getMarkerPowers(m);
  if (!p || !p.length) return;
  batchRender(() => setMarkerIdx(clampBin(m.idx + deltaBins, p.length)), true);
}

export function selectMarker(id: number) {
  S.setActiveMkrId(id);
  document.querySelectorAll('.mkr-btn').forEach(b => b.classList.remove('active'));
  const b = document.querySelector(`.mkr-btn.M${id}`);
  if (b) b.classList.add('active');
  const m = S.markers.find(x => x.id === id);
  if (!m) return;
  const wasOff = !m.enabled || m.mode === 'OFF';
  m.enabled = true;
  if (m.mode === 'OFF') m.mode = 'NORMAL';
  if (wasOff && m.freq == null) autoTrackMarker(m);
  updateMarkersAllBtn();
  syncMarkerTrackingToggle();
  requestRender();
}

export function autoTrackMarker(m: S.MarkerState) {
  assignMarkerToBestPeak(m);
}

export function syncMarkerTrackingToggle() {
  const marker = S.markers.find(item => item.id === S.activeMkrId);
  const button = document.getElementById('btn-marker-tracking');
  if (!marker || !button) return;
  button.textContent = t('tracking');
  button.classList.toggle('active', marker.tracking);
  button.setAttribute('aria-pressed', String(marker.tracking));
}

export function toggleActiveMarkerTracking() {
  const marker = S.markers.find(item => item.id === S.activeMkrId);
  if (!marker) return;
  toggleMarkerTracking(marker);
  syncMarkerTrackingToggle();
  requestRender();
}

export function updateMarkersAllBtn() {
  const allOn = S.markers.every(m => m.enabled && m.mode !== 'OFF');
  const el = document.getElementById('btn-markers-all');
  if (el) {
    const label = allOn ? t('all_on') : t('all_off');
    if (el.textContent !== label) el.textContent = label;
    el.classList.toggle('active', allOn);
  }
}

export function toggleMarkersAll() {
  const allOn = S.markers.every(m => m.enabled && m.mode !== 'OFF');
  if (allOn) {
    S.markers.forEach(m => { m.enabled = false; m.mode = 'OFF'; m.tracking = false; });
  } else {
    const occupiedByTrace = new Map<number, number[]>();
    const fa = S.freqArray;
    const fallbackIdx = fa && fa.length > 0 ? Math.floor(fa.length / 2) : 0;
    S.markers.forEach(m => {
      m.enabled = true;
      if (m.mode === 'OFF') m.mode = 'NORMAL';
      const ti = markerTraceIdx(m);
      let occupied = occupiedByTrace.get(ti);
      if (!occupied) { occupied = []; occupiedByTrace.set(ti, occupied); }
      if (!assignMarkerToBestPeak(m, occupied) && m.freq == null) {
        m.idx = fallbackIdx;
        m.freq = markerFreqHz(fallbackIdx);
        occupied.push(fallbackIdx);
      }
    });
  }
  updateMarkersAllBtn();
  syncMarkerTrackingToggle();
  requestRender();
}

export function placeMarkerFromX(x: number, p: Float32Array) {
  // Search the drawn native-Hz positions in both full capture and local zoom.
  setMarkerIdx(nearestIdxAtX(x, p.length));
}
