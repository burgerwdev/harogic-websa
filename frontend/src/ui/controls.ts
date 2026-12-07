import { setDomProperty } from './domState';
import { sharedReceiverModeMemory, type ReceiverModeSettings } from './receiverModeMemory';
import { copyModeControls } from '../core/receiverControls';
import { clearMainReceiverControls, syncMainReceiverControls } from './mainReceiverControls';
// Control commands + data-action binding + panel collapse + marker ops + canvas interaction
import * as S from '../core/store';
import { send as sendRaw } from '../core/wsSend';
import { advanceQueuedControl, channelControlContext, confirmSdrChannels, currentSdrChannel, knownSdrChannelNumbers, setCurrentSdrChannel, type SdrChannel, type SdrChannelControl } from './sdrChannels';
import { setSdrHoverFrequency } from './sdrHoverPassband';
import { initServerMode, requestServerMode, syncServerViewMode, trackServerExit } from './serverMode';
import { isKeypadOpen } from './keypad';
import { resetWfRange, syncDisplayFftUi } from './wfRange';
import { resetAudioFormat } from './recordingFormats';
import { resetWorkbenchPreferences } from './workbenchPreferences';
import { resetEqualizer } from '../audio/equalizer';

import { clearSdrEntryState, postRefNotice, requestSdrEntryFit, resetAutoScaleState } from './refAutoScale';
import { parseNrAlgo, demodBandHz, sdrAgc, sdrAmSync, sdrAudioOn, sdrCenterHz, sdrDecimate, sdrDeemph, sdrDemod, sdrIfbw, sdrListenHz, sdrNr, sdrNrAlgo, sdrNrAtten, sdrNrStrength, sdrPitchHz, sdrSpanHz, sdrSquelch, sdrSstvMode, sdrVolume, SDR_STEP_QUICK_HZ, currentSdrStepHz, estimatedCaptureSpanHz, hasStoredSdrPrefs, renderSdrState, resetSdrState, setSdrStepForCurrentMode, sdrLocateMode, sdrChannelStepHz, sdrChannelAnchorHz, type NrAlgo } from './sdrState';
import { sdrRadiofaxAcquisition, sdrRadiofaxClockPpm, sdrRadiofaxClockRecovery, sdrRadiofaxIoc,
  sdrRadiofaxLpm, sdrRadiofaxModulation, sdrRadiofaxPhasePixels, sdrRadiofaxPolarity } from './sdrState';
import { bindSdrTuningUi, renderSdrTuningUi, cancelSdrTuningEdit } from './sdrTuningUi';
import { bindSdrFilter, cancelSdrFilterEdit, filterSpec, filterValueForMode, rememberConfirmedFilter, renderSdrFilter } from './sdrFilter';
import { sdrFilterLimits } from './sdrState';
import { clearPassbandView } from './spectrumViewport';
import { cancelFilterDrag, endFilterDrag, filterDragging, filterCenterAt, moveFilterDrag, setFilterHover, updateFilterHover, setPassbandTuneDragging, startFilterDrag, viewSdrPassband, type FilterSurface } from './sdrFilterGesture';
import { cancelSdrTuneRequest, confirmSdrTuneReport, requestSdrTune, resetSdrTuneSession, sdrTuneFollowsViewport, stopSdrTuneRepeat } from './sdrTuneRequest';
import { beginSdrLocateClick, cancelSdrLocate, commitSdrLocateClick, updateSdrLocateHover } from './sdrLocate';
import { clearSdrBadgeDrag, moveSdrBadgeDrag, sdrBadgeAt, sdrPassbandToggleAt, sdrSpectrumWindow, startSdrBadgeDrag, validateSdrBadgeDrag } from './sdrBadgeGesture';
import { sdrPassbandVisible } from './sdrPassbandState';
import { revealWaterfallPassband } from '../render/waterfall';
import { sdrChannelLabels, type SdrChannelLabel } from '../render/sdrChannelBands';
import { toggleSdrHelp } from './sdrHelp';
import type { SdrQuickChannelAction } from './sdrQuickChannel';
import { resetCarrierEvidence } from '../dsp/carrierSnap';
import { parseFreqUnit } from '../core/units';
import { centerHz, swpCenterHz } from './freqState';
import { updateInfoBar } from '../render/infobar';
import { batchRender, requestRender } from '../render/redraw';
import { getDisplayPowers, getMarkerPowers, isMarkerRelativeDb } from '../dsp/peaks';
import { clampBin, markerFreqHz } from '../core/markerCommon';

import { normRefWinUser } from './measurePrefs';
import { switchTraceTab, toggleFreeze, setTraceMode, clearRtaTrace, setTraceAverage, setTraceAverageDomain, exportActiveTraceCsv, exportPeakListCsv, syncFreezeBtn, syncAvgUI, rememberTraceMode, applyTraceFamilyMode, resetTraceFamilyModes, SDR_DEFAULT_AVG } from './traceOps';
import { exportSpectrumPng } from './exportImage';
import { normalizeActiveTrace, resetActiveTraceNormalize, updateNormalizeStatusUI, setNormalizeReferenceWindow } from '../dsp/normalize';
import { clearTraceNormalization, resetTraceAccum } from '../dsp/traces';
import { togglePeakList, peakThrManual, peakThrAuto, resetPeakThr, initPeakCountUi } from '../render/peaklist';
import { measToggle, measTab, applyMeasUI, setMeasButtons } from './measure';
import { measureAmp, clearAmp } from '../meas/amplitude';
import { measureChannel, clearChannel } from '../meas/channel';
import { measHarmApply, autoHarmSpan } from '../meas/harmonic';
import { measPnmApply, repaintPnm } from '../meas/phaseNoise';

import { t } from '../core/i18n';
import { getUiScale } from '../core/uiScale';
import { resetTrigger, syncTriggerMode } from './triggerState';
import { axisBandAt, axisDragging, axisDragEnd, axisDragMove, axisDragStart, axisWheel, confirmSdrAxisWindow, rejectAxisRef, resetAxisPreview, sdrAxisOwnsViewport, type Axis } from './axisDrag';
import { isSpectrumZoomOn, syncSpectrumZoomUi } from './spectrumZoomUi';
import {
	cancelMarqueePreview,
	commitMarquee,
	isMarqueeDrag,
	resetViewForDeviceGesture,
	spectrumFreqAtX,
	spectrumWheelZoom,
	updateMarqueePreview,
} from './spectrumZoomGestures';
import { cancelReceiverFocus, getCapture, isValidWindow, isZoomed, minSpanHz, receiverFocusEpoch, recenterOnCapture, revealOnCapture, sameWindow, SAME_WINDOW_HZ, zoomEnabled, type FreqWindow } from './spectrumViewport';
import { resetViewport } from './spectrumViewport';
import { openRefClockDetail, closeRefClockDetail } from '../core/refclock';
import { nativeAudioOwnsSpeakers, nativeAudioIsMuted, prepareSdrAudioTransition, setSdrAudioEnabled, setSdrAudioMode } from '../audio/sdrAudio';
import { initSdrDemodGroup, syncSdrDemodGroup } from './sdrDemodGroup';
import { canToggleAmSync, confirmAmSyncGeneration, initDecodeWindow, refreshDecodeWindow, setDecodeChannel, setAmInfo, setDecodeActive, setDecodeChannelMode, toggleDecodeWindow, type RadiofaxConfigPatch } from './decodeWindow';
import { resetSdrIq, setSdrIqEnabled, setSstvModePin } from '../sdr/iqStream';
import { clearRadiofax } from '../sdr/radiofaxLog';
import { sdrModeIds, availableSdrModeIds, isModeAvailable, modeDescriptor, modeStartupTimeoutMs } from '../sdr/registry';
import { resetLimits } from './limits';

// Panel modules (report finding P1-5). controls.ts keeps the wiring (event binding, canvas
// interaction, mode/preset orchestration) and imports the actions it dispatches; the
// re-exports below keep the previous public surface for the rest of the app.
import { applyCenterSpan, applyFullSpan, applyStartStop, markFrequencyDirty, resetFrequencyEditors, resetSpanStepAuto, stepSwpSpan, syncSwpSpanStep, updateCustomSpanStep } from './panels/frequency';
import { closeDeviceDetail, fillDeviceDetail } from './panels/deviceInfo';
import { applyPoints, applyRBW, applyVBW, markResolutionDirty, resetResolutionEditors, syncResolutionAvailability, setFrameDetector, setPointsStrategy, setSpurMode, setTraceAlign, setWindow } from './panels/resolution';
import { applyRta, clearRtaAccum, resetRtaAxisTransition, resetRtaDensityCfg, restoreRtaDensityCfg, rtaSpanFull, rtaSpanStep, setRtaBins, setRtaDensContrast, setRtaDensWidth, setRtaDensLayers, setRtaDensSource, setRtaHalflife, toggleDensitySettings } from './panels/rta';
import { resetAmpIntents } from './ampState';
import { activeMarkerNextPeakLeft, activeMarkerNextPeakRight, activeMarkerNextValleyLeft, activeMarkerNextValleyRight, activeMarkerPeak, activeMarkerValley, markerToCenter, markerToRefLevel, nudgeActiveMarker, placeMarkerFromX, selectMarker, syncMarkerTrackingToggle, toggleActiveMarkerTracking, toggleMarkersAll, updateMarkersAllBtn } from './panels/markers';
import { adjustRefLevel, commitLevelOffset, setAmp, setOffset, setRefAuto, setRefClock, setRefLevel, setScale,
  syncRefUI, syncLevelAvailability, resetRefClockIntent, toggleGapFill, toggleRefClkOut,
} from './panels/refAmp';
import { resetWf, setSweepSpeed, syncSweepInput, bindSweepEditor, resetSweepEditor, setWaterfall, setWfPaused, toggleWaterfall, toggleWfPause, initWfSplit, resetWfSplit, setWfEqualSplit } from './panels/waterfall';
import { closeGnssDetail, fillGnssDetail } from './panels/gnss';
import { toggleAllGroups, toggleGroup } from './panels/groups';
import { commitUnitField } from './panels/commit';
import { resetAll } from '../core/params';

// ── Frequency linking ──

// Mode-driven control policy from the backend's own command table (/api/schema). The hand
// lists in syncGraphModeStatus cover the obvious panels; this adds the schema truth for
// controls whose command is refused in the active mode — CSS dimming alone let the click
// through to a rejection dialog in RTA (FrameDet / TraceAlign / PointsStrategy / Spur).
type CommandPolicy = { session_exclusive: boolean; swp_only: boolean; denied_in_sdr: boolean };
let commandPolicy: Record<string, CommandPolicy> | null = null;
const CONTROL_COMMANDS: Readonly<Record<string, string>> = {
  'select-framedet': 'SET_FRAMEDET',
  'select-tracealign': 'SET_TRACEGRID',
  'select-points-strategy': 'SET_TRACEGRID',
  'select-spur': 'SET_SPUR',
};

function loadCommandPolicy(): void {
  fetch('/api/schema')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`status ${r.status}`))))
    .then((schema: { commands?: Record<string, CommandPolicy> }) => {
      commandPolicy = schema?.commands ?? null;
      applyCommandPolicy(currentGraphMode());
    })
    .catch(() => {
      // No schema (offline / older backend): the hand lists in syncGraphModeStatus stay
      // the only gate, exactly as before.
    });
}

/** Disable the mapped controls whose command the active mode refuses. */
export function applyCommandPolicy(mode: string): void {
  if (!commandPolicy) return;
  const isRtaLike = mode === 'rta' || mode === 'sdr';
  const isSdr = mode === 'sdr';
  const owns = measurementOwnsDevice();
  for (const [id, cmd] of Object.entries(CONTROL_COMMANDS)) {
    const flags = commandPolicy[cmd];
    if (!flags) continue;
    const off = (flags.swp_only && isRtaLike)
      || (flags.denied_in_sdr && isSdr)
      || (flags.session_exclusive && owns);
    const el = document.getElementById(id);
    if (el instanceof HTMLSelectElement || el instanceof HTMLInputElement
        || el instanceof HTMLButtonElement) setDomProperty(el, 'disabled', off);
  }
}

export function connectDevice() { send({ cmd: 'CONNECT' }); }

// ── Marker operations ──
// Graph-mode + display-reference requests are owned by ui/graphMode.ts and ui/displayRef.ts.
// They apply the four disciplines (id-matched ack, supersede, timeout notice, visible
// divergence); this module only translates them to the DOM.
import { currentGraphMode, deviceMode, graphMode, graphModeDiverges, GRAPH_MODE_TTL_MS, isGraphMode, measurementOwnsDevice, pendingGraphMode, requestGraphMode, confirmGraphMode, resetGraphMode, setGraphModeTimeoutHandler } from './graphMode';
import { resetDisplayRefMode, setDisplayRef, setDisplayRefTimeoutHandler } from './displayRef';
import { refLevel } from './refState';

let initialSdrNr: { on: boolean; strength: number; algorithm: NrAlgo; attenuation: number } | null = {
  on: sdrNr.get(), strength: sdrNrStrength.get(), algorithm: sdrNrAlgo.get(), attenuation: sdrNrAtten.get(),
};
let initialSstvMode: number | null = (() => {
  try { return localStorage.getItem('web-sa-sdr-sstv-mode') !== null ? sdrSstvMode.get() : null; }
  catch { return null; }
})();
let initialSdrAmSync: boolean | null = (() => {
  try { return localStorage.getItem('web-sa-sdr-am-sync') !== null ? sdrAmSync.get() : null; }
  catch { return null; }
})();
let amSyncSerial = 0;
let pendingAmSync: { requestId: string; timer: number } | null = null;

function clearAmSyncRequest(): void {
  if (pendingAmSync) window.clearTimeout(pendingAmSync.timer);
  pendingAmSync = null;
}

function requestSdrAmSync(enabled: boolean): void {
  clearAmSyncRequest();
  setAmInfo(null, 1);
  sdrAmSync.set(enabled);
  const epoch = sdrAmSync.epoch;
  const requestId = `sdr-am-sync-${++amSyncSerial}`;
  pendingAmSync = { requestId, timer: window.setTimeout(() => {
    pendingAmSync = null;
    if (sdrAmSync.epoch !== epoch || sdrAmSync.desiredValue() === null) return;
    sdrAmSync.reset();
    refreshDecodeWindow();
  }, 3000) };
  send({ cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), am_sync: enabled, request_id: requestId });
  refreshDecodeWindow();
}
let radiofaxSerial = 0;
const send = (message: Record<string, unknown>): void => {
  if (message.cmd === 'SET_SDR_CHANNEL') {
    const channel = Number(message.channel ?? currentSdrChannel());
    const action = message.radiofax_new_page === true || message.radiofax_reset_correction === true;
    sendRaw({ ...channelControlContext(channel), ...message,
      ...(action && !message.action_id ? {action_id: crypto.randomUUID()} : {}) });
  } else sendRaw(message);
};


let pendingRadiofax: { requestId: string; timer: number; command: Record<string, unknown> } | null = null;
let radiofaxQueue: Record<string, unknown>[] = [];

function currentRadiofaxConfig(): Required<Omit<RadiofaxConfigPatch, 'radiofax_new_page' | 'radiofax_reset_correction'>> {
  return {
    radiofax_acquisition: sdrRadiofaxAcquisition.get(), radiofax_ioc: sdrRadiofaxIoc.get(),
    radiofax_lpm: sdrRadiofaxLpm.get(), radiofax_modulation: sdrRadiofaxModulation.get(),
    radiofax_polarity: sdrRadiofaxPolarity.get(), radiofax_clock_recovery: sdrRadiofaxClockRecovery.get(),
    radiofax_phase_pixels: sdrRadiofaxPhasePixels.get(), radiofax_clock_ppm: sdrRadiofaxClockPpm.get(),
  };
}

function sendRadiofaxConfig(patch: Record<string, unknown>): void {
  const requestId = `sdr-radiofax-${++radiofaxSerial}`;
  pendingRadiofax = { requestId, command: patch, timer: window.setTimeout(() => {
    pendingRadiofax = null;
    radiofaxQueue = [];
    sdrRadiofaxAcquisition.reset(); sdrRadiofaxIoc.reset(); sdrRadiofaxLpm.reset();
    sdrRadiofaxModulation.reset(); sdrRadiofaxPolarity.reset(); sdrRadiofaxClockRecovery.reset();
    sdrRadiofaxPhasePixels.reset(); sdrRadiofaxClockPpm.reset();
    refreshDecodeWindow();
    S.setStatusError(t('sdr_filter_timeout'));
  }, 3000) };
  send({ cmd: 'SET_SDR_CHANNEL', ...patch, request_id: requestId });
}

function requestRadiofaxConfig(patch: RadiofaxConfigPatch): void {
  if (patch.radiofax_acquisition !== undefined) sdrRadiofaxAcquisition.set(patch.radiofax_acquisition);
  if (patch.radiofax_ioc !== undefined) sdrRadiofaxIoc.set(patch.radiofax_ioc);
  if (patch.radiofax_lpm !== undefined) sdrRadiofaxLpm.set(patch.radiofax_lpm);
  if (patch.radiofax_modulation !== undefined) sdrRadiofaxModulation.set(patch.radiofax_modulation);
  if (patch.radiofax_polarity !== undefined) sdrRadiofaxPolarity.set(patch.radiofax_polarity);
  if (patch.radiofax_clock_recovery !== undefined) sdrRadiofaxClockRecovery.set(patch.radiofax_clock_recovery);
  if (patch.radiofax_phase_pixels !== undefined && Number.isFinite(patch.radiofax_phase_pixels)) sdrRadiofaxPhasePixels.set(patch.radiofax_phase_pixels);
  if (patch.radiofax_clock_ppm !== undefined && Number.isFinite(patch.radiofax_clock_ppm)) sdrRadiofaxClockPpm.set(patch.radiofax_clock_ppm);
  const oneShot: RadiofaxConfigPatch = {};
  if (patch.radiofax_new_page === true) oneShot.radiofax_new_page = true;
  if (patch.radiofax_reset_correction === true) oneShot.radiofax_reset_correction = true;
  const command = {channel:currentSdrChannel(), ...channelControlContext(), ...currentRadiofaxConfig(), ...oneShot,
    ...(oneShot.radiofax_new_page || oneShot.radiofax_reset_correction ? {action_id:crypto.randomUUID()} : {})};
  if (pendingRadiofax) {
    if (radiofaxQueue.length >= 64) {S.setStatusError(t('sdr_control_busy'));return;}
    radiofaxQueue.push(command); return;
  }
  sendRadiofaxConfig(command);
  refreshDecodeWindow();
}

function finishRadiofaxConfig(acknowledgement?: SdrChannelControl): void {
  if (pendingRadiofax) for (const command of radiofaxQueue) {
    advanceQueuedControl(command, pendingRadiofax.command, acknowledgement);
  }
  if (pendingRadiofax) window.clearTimeout(pendingRadiofax.timer);
  pendingRadiofax = null;
  const next = radiofaxQueue.shift();
  if (next) sendRadiofaxConfig(next);
  refreshDecodeWindow();
}

export function rejectSdrRadiofaxRequest(responseTo?: string, requestId?: string | number): void {
  if (responseTo !== 'SET_SDR_CHANNEL' || !pendingRadiofax || pendingRadiofax.requestId !== requestId) return;
  window.clearTimeout(pendingRadiofax.timer);
  pendingRadiofax = null;
  radiofaxQueue = [];
  sdrRadiofaxAcquisition.reset(); sdrRadiofaxIoc.reset(); sdrRadiofaxLpm.reset();
  sdrRadiofaxModulation.reset(); sdrRadiofaxPolarity.reset(); sdrRadiofaxClockRecovery.reset();
  sdrRadiofaxPhasePixels.reset(); sdrRadiofaxClockPpm.reset();
  refreshDecodeWindow();
}

/** Radiofax edits queue behind the in-flight request so acknowledgement stays ordered. */
function clearRadiofaxRequest(): void {
  if (pendingRadiofax) window.clearTimeout(pendingRadiofax.timer);
  pendingRadiofax = null;
  radiofaxQueue = [];
}
export function rejectSdrAmSyncRequest(responseTo?: string, requestId?: string | number): void {
  if (responseTo !== 'SET_SDR_CHANNEL' || !pendingAmSync || pendingAmSync.requestId !== requestId) return;
  clearAmSyncRequest();
  sdrAmSync.reset();
  refreshDecodeWindow();
}

/** A lost control/device connection ends the receiver session and all unconfirmed detector intent. */
export function disconnectSdrSession(): void {
  clearSdrEntryReplay();
  clearMainReceiverControls();
  lastSdrPanelReport = null;
  confirmSdrChannels([]);
  setCurrentSdrChannel(1);
  setSdrHoverFrequency(null);
  acknowledgedSdrCapture = null;
  centerTuneRequest = null;
  cancelSdrCanvasGesture();
  resetSdrTuneSession();
  resetCarrierEvidence();
  cancelSdrTuningEdit();
  clearAmSyncRequest();
  sdrAmSync.reset();
  resetSdrAgcRequest();
  clearReceiverEdit();
  sdrDemod.reset();
  sdrIfbw.reset();
  clearPassbandView();
  sdrFilterLimits.confirm(null);
  clearRadiofaxRequest();
  sdrRadiofaxAcquisition.reset(); sdrRadiofaxIoc.reset(); sdrRadiofaxLpm.reset();
  sdrRadiofaxModulation.reset(); sdrRadiofaxPolarity.reset(); sdrRadiofaxClockRecovery.reset();
  sdrRadiofaxPhasePixels.reset(); sdrRadiofaxClockPpm.reset();
  cancelSdrFilterEdit();
  confirmAmSyncGeneration(null);
  setSdrIqEnabled(false);
  resetSdrIq();
  setDecodeActive(false);
  const picker = document.getElementById('sdr-demod-group');
  if (picker) syncSdrDemodGroup(picker, sdrDemod.get());
}

function amSyncSessionAvailable(): boolean {
  return S.deviceConnected && deviceMode.get() === 'sdr' && !measurementOwnsDevice()
    && !(S.measOn && (S.viewMode === 'harm' || S.viewMode === 'pnm'));
}

let sdrAudioHandoffTimer: number | null = null;
let sdrAudioSessionReady = false;
/** Centre captured when the user asked to enter SDR. A disconnected confirm must not consume it. */
let pendingSdrEntryHz: number | null = null;
/** True only after the user (or a saved-mode restore) asks to enter SDR, not after a spontaneous STATUS. */
let sdrEntryPending = false;
let sdrEntrySerial = 0;
let sdrEntryReplay: { requestId: string; receiver: Record<string, unknown>; timer: number } | null = null;

function clearSdrEntryReplay(): void {
  if (sdrEntryReplay) window.clearTimeout(sdrEntryReplay.timer);
  sdrEntryReplay = null;
}

/** New control intent supersedes the unsent part of a mode-entry restore. */
export function supersedeSdrEntryReplay(command: Readonly<Record<string, unknown>>): void {
  if (sdrEntryReplay && command.request_id !== sdrEntryReplay.requestId
      && ['SET_MODE', 'SET_PRESET', 'SET_SDR', 'SET_SDR_CHANNEL', 'SET_SDR_TUNE', 'SET_SDR_DEMOD'].includes(String(command.cmd))) {
    clearSdrEntryReplay();
  }
}

// Transient hint notices. A held notice (a timeout report) must not be overwritten by the
// high-frequency pending-state refresh, so it owns the field until it expires.
const hintHoldUntil = new Map<string, number>();
function setHint(id: string, text: string, holdMs = 0): void {
  const el = document.getElementById(id);
  if (!el) return;
  const now = Date.now();
  if (holdMs === 0 && (hintHoldUntil.get(id) ?? 0) > now) return;   // a held notice owns it
  if (holdMs > 0) hintHoldUntil.set(id, now + holdMs);
  else hintHoldUntil.delete(id);
  el.textContent = text;
}
function flashHint(id: string, text: string, holdMs = 5000): void {
  setHint(id, text, holdMs);
  window.setTimeout(() => {
    if ((hintHoldUntil.get(id) ?? 0) <= Date.now()) setHint(id, '');
  }, holdMs + 50);
}

setGraphModeTimeoutHandler((want) => {
  releaseGraphModePending();
  flashHint('mode-hint', t('mode_switch_timeout', { mode: want.toUpperCase() }));
});
setDisplayRefTimeoutHandler(() => {
  // Same place as the Auto Scale outcome: it is a message about the reference the user is
  // looking at, and the input already carries the local "unconfirmed" outline (ref-pending).
  postRefNotice(t('ref_switch_timeout'), 5000);
  refLevel.reset();
  rejectAxisRef();
  syncRefUI(true);
  requestRender();
});

function deferSdrAudioPreference() {
  if (sdrAudioHandoffTimer !== null) window.clearTimeout(sdrAudioHandoffTimer);
  // Drop samples from the pre-SDR/default demod chain until the final SDR commands settle.
  // While the device is still opening, keep the preference muted; the healthy entry restarts this.
  setSdrAudioEnabled(false);
  if (!S.deviceConnected || deviceMode.get() !== 'sdr') {
    sdrAudioHandoffTimer = null;
    return;
  }
  sdrAudioSessionReady = true;
  sdrAudioHandoffTimer = window.setTimeout(() => {
    sdrAudioHandoffTimer = null;
    if (currentGraphMode() === 'sdr' && S.deviceConnected) applySdrAudioPreference();
  }, 800);
}

/** Mark the mode buttons while a request is unconfirmed. They stay enabled so that a new
 *  click supersedes the request instead of being swallowed (discipline 2 + 4). */
function syncModeButtons(): void {
  const want = pendingGraphMode();
  const busy = want !== null && graphModeDiverges();
  for (const id of ['btn-mode-rta', 'btn-mode-sdr']) {
    const b = document.getElementById(id) as HTMLButtonElement | null;
    if (!b) continue;
    b.classList.toggle('pending', busy);
    setDomProperty(b, 'disabled', false);
  }
  setHint('mode-hint', busy ? t('mode_switching', { mode: want!.toUpperCase() }) : '');
}

export function setGraphMode(mode: string, { restore = false, handoffHz }: { restore?: boolean; handoffHz?: number } = {}) {
  if (deviceMode.get() === 'server') {
    const target = mode === 'rta' ? 'rta' : mode === 'sdr' ? 'sdr' : 'std';
    const timeoutMs = target === 'sdr' ? Math.max(GRAPH_MODE_TTL_MS, modeStartupTimeoutMs(sdrDemod.get())) : GRAPH_MODE_TTL_MS;
    if (trackServerExit(target, timeoutMs) && target === 'sdr') beginSdrEntry(handoffHz);
    return;
  }
  const target: 'std' | 'rta' | 'sdr' =
    mode === 'rta' ? 'rta' : mode === 'sdr' ? 'sdr' : 'std';
  if (!restore && pendingGraphMode() === null && target === currentGraphMode()) return;
  clearSdrEntryReplay();
  if (target !== 'std' && S.measOn) {
    exitMeasModePub(false);
    S.setMeasOn(false);
    const button = document.getElementById('btn-meas-onoff');
    if (button) button.textContent = t('off');
    setMeasButtons(false);
  }
  // A newer request replaces the previous one and restarts its timeout (discipline 2).
  requestGraphMode(target, target === 'sdr' ? Math.max(GRAPH_MODE_TTL_MS, modeStartupTimeoutMs(sdrDemod.get())) : GRAPH_MODE_TTL_MS);
  cancelSdrTuneRequest();
  cancelSdrCanvasGesture();
  cancelSdrFilterEdit();
  if (target !== 'sdr') {
    cancelSdrTuningEdit();
    clearReceiverEdit();
    sdrDemod.reset();
    sdrIfbw.reset();
  }
  syncModeButtons();
  syncResolutionAvailability();
  // Sweep-to-SDR handoff: entering SDR from the swept view demodulates the frequency
  // the user located (active marker), or the current centre if no marker is set.
  if (target === 'sdr') beginSdrEntry(handoffHz);
  else {
    sdrEntryPending = false;
    pendingSdrEntryHz = null;
    sdrCenterHz.reset();
    if (sdrAudioHandoffTimer !== null) {
      window.clearTimeout(sdrAudioHandoffTimer);
      sdrAudioHandoffTimer = null;
    }
    setSdrAudioEnabled(false);
    setSdrIqEnabled(false);
  }
  send({ cmd: 'SET_MODE', mode: target });
}

/** Re-assert the remembered receiver before the entry STATUS sends it.
 *  Server mode must not send hardware commands; the healthy SDR STATUS does. */
function beginSdrEntry(handoffHz?: number) {
  // Stage the explicit handoff after mode-change cancellation clears the old tune request.
  if (handoffHz !== undefined) {
    sdrCenterHz.set(handoffHz);
    sdrListenHz.set(handoffHz);
  }
  // Priority: an explicit handoff, then the user's own SDR tuning, then - first run only -
  // the active marker or the swept centre.
  // Returning to SDR used to re-derive everything from the swept view, which discarded the
  // tuning and the listening setup the user had left there (reported).
  if (!sdrCenterHz.pending()) {
    const remembered = sdrCenterHz.confirmedValue();
    if (remembered !== null && remembered > 0) {
      sdrCenterHz.set(remembered);           // re-assert: the entry below sends it
    } else {
      const active = S.markers.find(x => x.id === S.activeMkrId && x.enabled);
      const m = active ?? S.markers.find(x => x.enabled);
      // Prefer the last centre confirmed by a SWP-family STATUS: centerHz.get() is refreshed
      // from every STATUS (including SDR ones), so it can still hold the value from before
      // a preset/re-tune when this runs.
      const base = swpCenterHz.get() > 0 ? swpCenterHz.get() : centerHz.get();
      const mHz = m ? (m.freq !== null && Number.isFinite(m.freq) && m.freq > 0 ? m.freq : markerFreqHz(m.idx)) : 0;
      sdrCenterHz.set(mHz > 0 ? mHz : base);
    }
  }
  pendingSdrEntryHz = sdrCenterHz.get() > 0 ? sdrCenterHz.get() : null;
  sdrEntryPending = true;
  deferSdrAudioPreference();
}

/** Drop a pending request (socket loss / command error): the UI follows the backend again. */
export function releaseGraphModePending() {
  clearSdrEntryReplay();
  resetGraphMode();
  sdrEntryPending = false;
  pendingSdrEntryHz = null;
  syncModeButtons();
  syncResolutionAvailability();
}

export function syncGraphModeStatus(mode: string, deferSdrEntry = false) {
  if (mode !== 'sdr') clearSdrEntryReplay();
  const wasServer = deviceMode.get() === 'server';
  // The raw reported mode is recorded FIRST: the measurement sessions are not view modes, but they
  // own the device, and everything mode-gated has to see that (see `deviceMode`).
  deviceMode.confirm(mode);
  syncServerViewMode(mode);
  syncTriggerMode(mode);
  syncLevelAvailability(mode);
  syncResolutionAvailability(mode);
  setDecodeActive(S.deviceConnected && mode === 'sdr');
  const picker = document.getElementById('sdr-demod-group');
  if (picker) syncSdrDemodGroup(picker, sdrDemod.get());
  if (!isGraphMode(mode)) {
    if (mode === 'server') {
      resetGraphMode();
      if (sdrAudioHandoffTimer !== null) window.clearTimeout(sdrAudioHandoffTimer);
      sdrAudioHandoffTimer = null;
      setSdrAudioEnabled(false);
      setSdrIqEnabled(false);
    }
    cancelSdrCanvasGesture();
    cancelSdrTuningEdit();
    applyMeasUI();
    return;
  }
  // The family being left, read before the confirm: that is the trace mode to remember.
  const previousMode = currentGraphMode();
  // The very first STATUS after a page load "confirms" std without any mode change having
  // happened — and the SWP FREQ frame that seeded the zoom capture will not repeat until
  // the next reconfiguration. Only a real confirmed-mode SWITCH may drop the view (§4.3).
  const hadConfirmedMode = graphMode.confirmedValue() !== null;
  // Discipline 1: an older reply (a STATUS still on another mode) is not our answer.
  const changed = confirmGraphMode(mode) || wasServer;
  syncModeButtons();
  // The disconnected confirm already consumed the mode change. The held entry still has
  // to run once, on the later healthy SDR STATUS, and must not repeat after that.
  if (!changed) {
    if (mode === 'sdr' && S.deviceConnected && sdrEntryPending && !deferSdrEntry) finishSdrEntry();
    applyMeasUI();
    return;
  }
  resetDisplayRefMode();
  resetTrigger();
  resetFrequencyEditors();
  resetResolutionEditors();
  resetRtaAxisTransition();
  S.setBadData(false);
  const isRtaLike = mode === 'rta' || mode === 'sdr';
  const isSdr = mode === 'sdr';
  // A SWP FREQ frame can arrive before the STATUS that confirms the mode.
  if (hadConfirmedMode && isRtaLike) S.setFreqVersion(-1);
  S.setRtaMode(isRtaLike);
  S.setViewMode(isRtaLike ? 'rta' : 'std');
  S.setSdrMode(isSdr);
  const activeTrace = S.traces[S.activeTraceIdx];
  displayUnit.set(!isRtaLike && activeTrace?.isNormalized && activeTrace.reference ? 'dB' : 'dBm');
  S.setRtaData(null);
  clearRtaAccum();
  setWfEqualSplit(isSdr);
  if (isSdr) setWaterfall(true);
  applyMeasUI();
  // An axis gesture previews the window of the mode it started in; a mode change invalidates it.
  resetAxisPreview();
  cancelSdrCanvasGesture();
  if (!isSdr) cancelSdrTuningEdit();
  // A display view belongs to the data of the mode it was drawn in (design §4.3): drop it
  // on any confirmed mode change; the toggle itself stays as the user set it.
  if (hadConfirmedMode) {
    resetViewport();
    cancelZoomGesture();
    syncSpectrumZoomUi();
  }
  // Each display family keeps its own trace mode: SDR opens on an Average (the depth defaults to
  // the panel's 16), the swept/RTA views keep Clear Write, and whatever the user picked inside a
  // family is what that family shows when it is entered again. Applied here - once, on a CONFIRMED
  // mode change - and never from the per-frame STATUS loop, which would overwrite a gesture the
  // user just made (see ui/traceOps.ts).
  rememberTraceMode(previousMode === 'sdr');
  applyTraceFamilyMode(isSdr);
  // Only a request that began this entry is replayed. A disconnected confirm must not clear
  // that request; a healthy one finishes it. Leaving SDR, or arriving in SDR unasked, does not.
  if (isSdr && sdrEntryPending && S.deviceConnected && !deferSdrEntry) finishSdrEntry();
  else if (!isSdr) {
    sdrEntryPending = false;
    pendingSdrEntryHz = null;
    // Leaving SDR stops the audio PIPELINE; the user's preference is theirs and must survive the
    // trip. Writing it off here is what made "audio on" silently become "audio off" after a visit
    // to RTA/SWP (measured: localStorage flipped 1 -> 0 on the way out).
    setSdrAudioEnabled(false);
    setSdrIqEnabled(false);
    syncSdrAudioButton();
    clearSdrEntryState();       // the entry hand-off (display scale + one fit) starts over next time
  }
  const modeButton = document.getElementById('btn-mode-rta');
  if (modeButton) modeButton.classList.toggle('active', mode === 'rta');
  const sdrButton = document.getElementById('btn-mode-sdr');
  if (sdrButton) sdrButton.classList.toggle('active', isSdr);
  try { localStorage.setItem('web-sa-mode', mode); } catch { /* The confirmed mode must render even without persistence. */ }
  if (isRtaLike) restoreRtaDensityCfg();

  document.body.classList.toggle('rta-mode', isRtaLike);
  const rtaDisable = [
    'select-smooth', 'select-refwin', 'btn-normalize', 'select-window',
    'select-detector', 'select-framedet', 'select-tracealign', 'select-points-strategy',
    'select-spur', 'input-points', 'btn-points',
  ];
  // SDR-only: controls that do not apply to the IQ receive path (SWP RBW/VBW/sweep/spur
  // and the device trigger). Gain/amp, reference clock and the shared Ref stay enabled.
  const setDisabled = (id: string, off: boolean) => {
    const el = document.getElementById(id) as HTMLElement | null;
    if (!el) return;
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement
        || el instanceof HTMLButtonElement) {
      setDomProperty(el, 'disabled', off);
    }
    el.querySelectorAll('input,select,button').forEach((c) => {
      setDomProperty((c as HTMLInputElement), 'disabled', off);
    });
  };
  ['select-rbw-mode', 'input-rbw', 'unit-rbw-group',
    'select-vbw-mode', 'input-vbw', 'unit-vbw-group', 'btn-vbw-set',
    'select-sweep-mode', 'sweep-panel',
    'select-spur', 'btn-gapfill',
  ].forEach((id) => setDisabled(id, isSdr));
  rtaDisable.forEach((id) => {
    const element = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    if (element) setDomProperty(element, 'disabled', isRtaLike);
  });
  const rbwSelect = document.getElementById('select-rbw-mode') as HTMLSelectElement | null;
  if (rbwSelect) {
    for (const option of rbwSelect.options) {
      setDomProperty(option, 'disabled', mode !== 'std' && option.value !== 'auto' && option.value !== 'manual');
    }
  }
  // The schema's own verdict for the mapped controls, applied after the hand lists: in RTA
  // this is what actually disables FrameDet / TraceAlign / PointsStrategy / Spur.
  applyCommandPolicy(mode);
  syncResolutionAvailability(mode);
  const resetButton = document.querySelector(
    '[data-action="reset-norm"]') as HTMLButtonElement | null;
  if (resetButton) setDomProperty(resetButton, 'disabled', isRtaLike);
  for (const id of ['select-rta-fade', 'select-rta-dens-source',
    'select-rta-dens-layers', 'select-rta-dens-contrast', 'select-rta-dens-width']) {
    setDisabled(id, mode === 'std');
  }
  const grain = document.getElementById('select-rta-bins') as HTMLSelectElement | null;
  if (grain) {
    setDomProperty(grain, 'disabled', mode === 'std');
    setDomProperty(grain.dataset, 'i18n', 'tip_select-rta-bins');
    setDomProperty(grain, 'title', t(grain.dataset.i18n!));
  }
  const rtaFrequency = document.getElementById('rta-freq-settings');
  const swpFrequency = document.getElementById('swp-freq-settings');
  const sdrSettings = document.getElementById('sdr-settings');
  if (rtaFrequency) rtaFrequency.style.display = mode === 'rta' ? '' : 'none';
  if (swpFrequency) swpFrequency.style.display = mode === 'std' ? '' : 'none';
  if (sdrSettings) sdrSettings.style.display = isSdr ? '' : 'none';
  requestRender();
}

/** One SDR entry: IQ, audio, and the remembered receiver, only while the device is healthy. */
function finishSdrEntry(nativeReceiver = false): void {
  sdrEntryPending = false;
  // Decode events and receiver telemetry arrive independently of speaker playback.
  setSdrIqEnabled(true);
  deferSdrAudioPreference();
  if (initialSdrNr) {
    sdrNr.set(initialSdrNr.on);
    sdrNrStrength.set(initialSdrNr.strength);
    sdrNrAlgo.set(initialSdrNr.algorithm);
    sdrNrAtten.set(initialSdrNr.attenuation);
    initialSdrNr = null;
  }
  if (!nativeReceiver) sendSdrNr();
  if (initialSstvMode !== null) {
    sdrSstvMode.set(initialSstvMode);
    setSstvModePin(initialSstvMode < 0 ? null : initialSstvMode, 1);
    initialSstvMode = null;
    refreshDecodeWindow();
  }
  // The service owns the active receiver set; entering SDR must preserve auxiliary lanes.
  replaySdrEntry(nativeReceiver);
}

/** Send the centre captured by beginSdrEntry, then the listening setup.
 *  Restored preferences are already confirmed, so set() would not mark them pending and
 *  the SET_SDR would be skipped. Reset first, then set the held centre. */
function replaySdrEntry(nativeReceiver: boolean): void {
  const held = pendingSdrEntryHz;
  pendingSdrEntryHz = null;
  if (held !== null && held > 0) {
    sdrCenterHz.reset();
    sdrCenterHz.set(held);
  }
  if (!(sdrCenterHz.pending() && sdrCenterHz.get() > 0)) {
    requestSdrEntryFit();
    return;
  }
  const f = sdrCenterHz.get();
  if (!hasStoredSdrPrefs()) {
    // First run (or right after a Preset): pick a sensible listening setup for the band the
    // user landed in. Once they have their own preferences, those win - the band presets
    // (FM/AIR/VHF/UHF) are the deliberate way to switch bands.
    const inFm = f >= 87.5e6 && f <= 108e6;
    const inAir = f >= 118e6 && f <= 137e6;
    sdrDecimate.set(16);
    sdrDemod.set(inFm ? 'wfm' : 'am');
    sdrIfbw.set(inFm ? 180000 : (inAir ? 25000 : 12000));
    sdrDeemph.set(-1);
  }
  const decimate = sdrDecimate.get() || 16;
  sdrSpanHz.set(estimatedCaptureSpanHz(decimate));  // estimate until the device reports it
  if (!(sdrListenHz.get() > 0)) sdrListenHz.set(f);
  renderSdrState();
  if (initialSdrAmSync !== null) {
    sdrAmSync.set(initialSdrAmSync);
    initialSdrAmSync = null;
  }
  if (nativeReceiver) {
    // Capture fitting can change this receiver's revision. Restore all receiver
    // settings together, only after our capture acknowledgement supplies it.
    const requestId = `sdr-entry-${++sdrEntrySerial}`;
    clearSdrEntryReplay();
    sdrEntryReplay = { requestId, receiver: { ...channelControlContext(),
      cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), enabled: true,
      freq: sdrListenHz.get(), ...sdrReceiverSettings() }, timer: window.setTimeout(() => {
        clearSdrEntryReplay();
        S.setStatusError(t('mode_switch_timeout', { mode: 'SDR' }));
      }, Math.max(GRAPH_MODE_TTL_MS, modeStartupTimeoutMs(sdrDemod.get()))) };
    send({ cmd: 'SET_SDR', center: f, decimate, request_id: requestId });
    return;
  }
  send({ cmd: 'SET_SDR', center: f, decimate });
  send({ cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), freq: sdrListenHz.get() });
  applySdrDemod();
  // Entry setup sends SET commands, which cancel older fits. Arm the new one only after
  // that hand-off finishes; an existing SDR hardware level is preserved by the fit owner.
  requestSdrEntryFit();
}

// Density persistence/grain restored on page load + RTA entry (independent memory keys)
// ── SDR mode controls ──

// STATUS can acknowledge a capture before its frame arrives. Keep its bounds even
// when a manual overview drag cancels the automatic focus awaiting that frame.
let acknowledgedSdrCapture: FreqWindow | null = null;
let centerTuneSerial = 0;
let centerTuneRequest: { id: string; hz: number; decimate: number; focus: boolean; startedAt: number; focusEpoch: number } | null = null;

export function rejectSdrCenterTune(responseTo?: string, requestId?: string | number): void {
  if (!centerTuneRequest || responseTo !== 'SET_SDR' || requestId !== centerTuneRequest.id) return;
  centerTuneRequest = null;
  sdrCenterHz.reset();
  sdrDecimate.reset();
  sdrListenHz.reset();
  renderSdrState();
  requestRender();
}

/** A repeated submission obeys the same focus rule as an acknowledged change. */
function refocusConfirmedSdrFrequency(hz: number, confirmed: number | null, listen = false): void {
  if (currentGraphMode() !== 'sdr' || !S.deviceConnected || !acknowledgedSdrCapture
      || !getCapture() || !isZoomed() || confirmed === null || !Number.isFinite(confirmed)
      || !Number.isFinite(hz) || hz <= 0 || Math.abs(hz - confirmed) >= SAME_WINDOW_HZ
      || Math.abs(sdrCenterHz.get() - (sdrCenterHz.confirmedValue() ?? 0)) >= SAME_WINDOW_HZ
      || sdrDecimate.get() !== sdrDecimate.confirmedValue()
      || Math.abs(sdrListenHz.get() - (sdrListenHz.confirmedValue() ?? 0)) >= SAME_WINDOW_HZ) return;
  if (listen) {
    const [lo, hi] = demodBandHz(sdrDemod.get(), sdrIfbw.get());
    revealOnCapture(confirmed, { lo: confirmed + lo, hi: confirmed + hi },
      acknowledgedSdrCapture, minSpanHz(S.freqArray));
  } else recenterOnCapture(confirmed, acknowledgedSdrCapture, minSpanHz(S.freqArray));
  syncSpectrumZoomUi();
  requestRender();
}

function sdrNumber(id: string, fallback: number): number {
  const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
  const v = el ? parseFloat(el.value) : NaN;
  return isFinite(v) ? v : fallback;
}

export function applySdr() {
  const centerMhz = sdrNumber('input-sdr-center', NaN);
  const decimate = Math.round(sdrNumber('select-sdr-decimate', 32));
  const center = centerMhz * 1e6;
  if (!Number.isFinite(center) || center <= 0) return;
  cancelSdrTuneRequest();
  resetAxisPreview();
  cancelReceiverFocus();
  const request = { id: `sdr-center-${++centerTuneSerial}`, hz: center, decimate,
    focus: Math.abs(center - (sdrCenterHz.confirmedValue() ?? 0)) >= SAME_WINDOW_HZ
      || Math.abs(center - (sdrListenHz.confirmedValue() ?? 0)) >= SAME_WINDOW_HZ
      || decimate !== sdrDecimate.confirmedValue(), startedAt: Date.now(), focusEpoch: receiverFocusEpoch() };
  centerTuneRequest = request;
  // Record what the user typed as the intent; the STATUS confirms it later.
  sdrCenterHz.set(center);
  sdrDecimate.set(decimate);
  if (!request.focus) {
    refocusConfirmedSdrFrequency(center, sdrCenterHz.confirmedValue());
  }
  if (currentSdrChannel() === 1) sdrListenHz.set(center);
  renderSdrState();
  prepareSdrAudioTransition();
  send({ cmd: 'SET_SDR', center, listen: center, decimate, request_id: request.id });
}

// Changing only the capture bandwidth keeps the listen frequency unchanged. The tuning step
// follows the bandwidth on its own: renderSdrState shows the stored step for it, or the
// span-derived default, and the slots keep no second copy that could disagree.
export function applySdrBw() {
  centerTuneRequest = null;
  cancelSdrTuneRequest();
  const decimate = Math.round(sdrNumber('select-sdr-decimate', 32));
  sdrDecimate.set(decimate);
  const center = sdrCenterHz.get();
  renderSdrState();
  prepareSdrAudioTransition();
  send({ cmd: 'SET_SDR', center, decimate });
}

export function applySdrTune() {
  const listenMhz = sdrNumber('input-sdr-listen', NaN);
  const f = listenMhz * 1e6;
  if (!Number.isFinite(f) || f <= 0) return;
  centerTuneRequest = null;
  resetAxisPreview();
  const confirmed = sdrListenHz.confirmedValue();
  const refocus = confirmed !== null && Math.abs(sdrListenHz.get() - confirmed) < SAME_WINDOW_HZ;
  // Enter is an explicit listen intent, even if the last periodic STATUS still
  // describes the same frequency as running after a workbench Stop.
  requestSdrTune(f, { force: true });
  if (refocus) refocusConfirmedSdrFrequency(f, confirmed, true);
}

/**
 * Apply the step the user typed, read in the unit shown by the shared unit buttons. The
 * value is stored for the current capture bandwidth, so each bandwidth keeps the step its
 * user chose for it. An empty or invalid box leaves the current step alone.
 */
export function applySdrStep() {
  const hz = parseFreqUnit('sdr_step');
  if (!(hz > 0)) return;
  setSdrStepForCurrentMode(hz);
  renderSdrTuningUi();
}

/**
 * To Center: make the listen frequency the wideband centre. The demodulator is already on
 * the signal, so only the capture window moves around it. Explicitly focus the local
 * view too, including when the device frequencies are already equal.
 */
export function sdrToCenter() {
  const listen = sdrListenHz.get();
  if (!(listen > 0)) return;
  centerTuneRequest = null;
  cancelSdrTuneRequest();
  resetAxisPreview();
  sdrCenterHz.set(listen);
  refocusConfirmedSdrFrequency(listen, sdrCenterHz.confirmedValue());
  renderSdrState();
  prepareSdrAudioTransition();
  send({ cmd: 'SET_SDR', center: listen, decimate: Math.round(sdrDecimate.get()) });
}

function sdrReceiverSettings(): Record<string, unknown> {
  return { mode: sdrDemod.get(), ifbw: sdrIfbw.get(), volume: sdrVolume.get(), squelch: sdrSquelch.get(),
    agc: sdrAgc.get(), am_sync: sdrAmSync.get(), deemph_us: sdrDeemph.get(), nr: sdrNr.get(),
    nr_strength: sdrNrStrength.get(), nr_algorithm: sdrNrAlgo.get(), nr_atten_db: sdrNrAtten.get(),
    sstv_mode: sdrSstvMode.get() < 0 ? null : sdrSstvMode.get(), ...currentRadiofaxConfig() };
}

export function applySdrDemod(restoringMode = false, filterOnly = false, remembered?:ReceiverModeSettings) {
  const mode = sdrDemod.get();
  setSdrAudioMode(currentSdrChannel(), mode);
  const descriptor = modeDescriptor(mode);
  if (descriptor && !descriptor.bandwidthEditable && sdrIfbw.get() !== descriptor.defaultBandwidthHz) {
    sdrIfbw.set(descriptor.defaultBandwidthHz);
  }
  const ifbw = sdrIfbw.get();
  // Only a demod-mode / IF-bandwidth / de-emphasis change rebuilds the chain and needs the
  // reset handshake. Volume/squelch/AGC are applied live, so muting them would just add a
  // gap. "Changed" is the slot's own pending state now, not a separate copy of the last
  // value sent (those caches were one more thing that could disagree with the truth).
  if (sdrDemod.pending() || sdrIfbw.pending() || sdrDeemph.pending()) {
    prepareSdrAudioTransition();
  }
  const context = channelControlContext();
  // The main panel restores demodulator controls, then derives IQ geometry from
  // that mode and filter. Workbench IQ constraints may belong to an older capture
  // or processor and must not be replayed as part of a main-panel mode switch.
  const restored = remembered ? {...copyModeControls(remembered),volume:remembered.pcm_gain,agc:remembered.agc,squelch:remembered.squelch_dbm,
    nr:remembered.nr,nr_algorithm:remembered.nr_algorithm,nr_strength:remembered.nr_strength,nr_atten_db:remembered.nr_atten_db,
    processing_enabled:true,baseband:null} : {};
  const payload = filterOnly ? { ...context, ...restored, cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), enabled: true, mode, ifbw }
    : { ...context, cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), enabled: true, ...sdrReceiverSettings() };
  if (receiverInFlight) {
    receiverQueued = { payload, mode, ifbw, restoringMode };
  } else if (sdrDemod.pending() || sdrIfbw.pending()) {
    sendReceiverEdit({ payload, mode, ifbw, restoringMode });
  } else send(payload);
}

/** Noise reduction is applied by the backend receiver. */
export function toggleSdrNr() {
  if (sdrDemod.get() === 'drm' || sdrDemod.get() === 'drmplus') return;
  const on = !sdrNr.get();
  sdrNr.set(on);
  sendSdrNr();
  renderSdrState();
}

/** How hard the reducer pushes (0..1), applied live. */
export function setSdrNrStrength(strength: number) {
  if (sdrDemod.get() === 'drm' || sdrDemod.get() === 'drmplus') return;
  if (!Number.isFinite(strength)) return;
  sdrNrStrength.set(strength);
  sendSdrNr();
  renderSdrState();
}

/** Select the receiver's noise reduction algorithm. */
export function setSdrNrAlgo(algo: NrAlgo) {
  if (sdrDemod.get() === 'drm' || sdrDemod.get() === 'drmplus') return;
  sdrNrAlgo.set(algo);
  sendSdrNr();
  renderSdrState();
}

/** DeepFilterNet3's attenuation limit in dB, applied live. */
export function setSdrNrAtten(atten: number) {
  if (sdrDemod.get() === 'drm' || sdrDemod.get() === 'drmplus') return;
  if (!Number.isFinite(atten)) return;
  sdrNrAtten.set(atten);
  sendSdrNr();
  renderSdrState();
}

function sendSdrNr(): void {
  send({ cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), nr: sdrNr.get(), nr_strength: sdrNrStrength.get(),
         nr_algorithm: sdrNrAlgo.get(), nr_atten_db: sdrNrAtten.get() });
}

let agcSerial = 0;
let pendingAgc: { requestId: string; enabled: boolean; timer: number } | null = null;

function renderSdrAgc(): void {
  const button = document.getElementById('btn-sdr-agc');
  if (!button) return;
  const on = sdrAgc.get();
  button.classList.toggle('active', on);
  button.setAttribute('aria-pressed', String(on));
  button.dataset.i18n = on ? 'agc_on' : 'agc_off';
  button.textContent = t(on ? 'agc_on' : 'agc_off');
}

export function resetSdrAgcRequest(): void {
  if (pendingAgc) window.clearTimeout(pendingAgc.timer);
  pendingAgc = null;
  sdrAgc.reset();
  renderSdrAgc();
}

export function rejectSdrAgcRequest(responseTo?: string, requestId?: string | number): void {
  if (responseTo === 'SET_SDR_CHANNEL' && pendingAgc && pendingAgc.requestId === requestId) resetSdrAgcRequest();
}

function toggleSdrAgc() {
  if (sdrDemod.get() === 'drm' || sdrDemod.get() === 'drmplus') return;
  const enabled = !sdrAgc.get();
  if (pendingAgc) window.clearTimeout(pendingAgc.timer);
  sdrAgc.set(enabled);
  const requestId = `sdr-agc-${++agcSerial}`;
  pendingAgc = { requestId, enabled, timer: window.setTimeout(() => {
    if (pendingAgc?.requestId === requestId) resetSdrAgcRequest();
  }, 3000) };
  renderSdrAgc();
  send({ cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), agc: enabled, request_id: requestId });
}

// Band presets (centre, capture bandwidth, demod, IF bandwidth)
const SDR_BANDS: Record<string, { center: number; decimate: number; demod: string; ifbw: number }> = {
  fm: { center: 98e6, decimate: 2, demod: 'wfm', ifbw: 180000 },
  air: { center: 127.5e6, decimate: 16, demod: 'am', ifbw: 25000 },
  vhf: { center: 145e6, decimate: 16, demod: 'nfm', ifbw: 12000 },
  uhf: { center: 435e6, decimate: 16, demod: 'nfm', ifbw: 12000 },
};

export function applySdrBand(name: string) {
  const b = SDR_BANDS[name];
  if (!b) return;
  centerTuneRequest = null;
  cancelSdrTuneRequest();
  cancelSdrTuningEdit();
  cancelSdrCanvasGesture();
  prepareSdrAudioTransition();
  sdrCenterHz.set(b.center);
  sdrDecimate.set(b.decimate);
  sdrSpanHz.set(estimatedCaptureSpanHz(b.decimate)); // estimate until the device reports the real span
  sdrDemod.set(b.demod);
  sdrIfbw.set(b.ifbw);
  sdrListenHz.set(b.center);
  renderSdrState();
  renderSdrTuningUi();
  send({ cmd: 'SET_SDR', center: b.center, decimate: b.decimate });
  send({ cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), freq: b.center });
  applySdrDemod();
}

export function listenAtFreq(hz: number) {
  if (!isFinite(hz) || hz <= 0) return;
  if (currentGraphMode() === 'sdr') {
    centerTuneRequest = null;
    requestSdrTune(hz);
    return;
  }
  // From the swept view: hand this frequency to SDR for demodulation. BOTH the capture centre and
  // the listen frequency go there - setting only the centre left the previous listen frequency in
  // place, so the backend re-centred the capture to chase a channel the user never asked for
  // (measured: Shift+click at 216 MHz landed SDR at 987 MHz).
  setGraphMode('sdr', { handoffHz: hz });
}

function syncSdrButtons() {
  const mode = sdrDemod.get();
  const picker = document.getElementById('sdr-demod-group');
  if (picker) syncSdrDemodGroup(picker, mode);
  document.querySelectorAll('[data-sdr-demod]').forEach((el) => {
    el.classList.toggle('active', (el as HTMLElement).dataset.sdrDemod === mode);
  });
  const drm = mode === 'drm' || mode === 'drmplus';
  for (const id of ['btn-sdr-agc', 'input-sdr-squelch', 'btn-sdr-nr',
    'select-sdr-nr-algo', 'select-sdr-nr-strength', 'input-sdr-nr-atten']) {
    const control = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | HTMLButtonElement | null;
    if (control) setDomProperty(control, 'disabled', drm || (id === 'select-sdr-nr-strength' && sdrNrAlgo.get() !== 'wiener'));
  }
  renderSdrFilter();
  const dv = sdrDeemph.get();
  document.querySelectorAll<HTMLButtonElement>('[data-sdr-deemph]').forEach((el) => {
    setDomProperty(el, 'disabled', drm);
    el.classList.toggle('active', Number((el as HTMLElement).dataset.sdrDeemph) === dv);
  });
}

// ── SDR audio enable + amplitude reference ──

let filterSerial = 0;
type ReceiverEdit = { payload: Record<string, unknown>; mode: string; ifbw: number; restoringMode: boolean };
let receiverInFlight: (ReceiverEdit & { requestId: string; timer: number }) | null = null;
let receiverQueued: ReceiverEdit | null = null;
let receiverConfigVersion = -1;

function clearReceiverEdit(): void {
  if (receiverInFlight) window.clearTimeout(receiverInFlight.timer);
  receiverInFlight = null;
  receiverConfigVersion = -1;
  receiverQueued = null;
}

function sendReceiverEdit(edit: ReceiverEdit): void {
  const requestId = `sdr-filter-${++filterSerial}`;
  receiverInFlight = { ...edit, requestId, timer: window.setTimeout(() => {
    if (receiverInFlight?.requestId !== requestId) return;
    finishReceiverEdit(false);
    S.setStatusError(t('sdr_filter_timeout'));
  }, modeStartupTimeoutMs(edit.mode)) };
  const liveAudio = 'volume' in edit.payload && !('baseband' in edit.payload) ? {
    volume: sdrVolume.get(), squelch: sdrSquelch.get(), agc: sdrAgc.get(), am_sync: sdrAmSync.get(),
    deemph_us: sdrDeemph.get(), nr: sdrNr.get(), nr_strength: sdrNrStrength.get(),
    nr_algorithm: sdrNrAlgo.get(), nr_atten_db: sdrNrAtten.get(),
    sstv_mode: sdrSstvMode.get() < 0 ? null : sdrSstvMode.get(), ...currentRadiofaxConfig(),
  } : {};
  send({ ...edit.payload, ...liveAudio, request_id: requestId });
}

function finishReceiverEdit(accepted: boolean, acknowledgement?: SdrChannelControl): void {
  if (accepted && receiverQueued && receiverInFlight) {
    advanceQueuedControl(receiverQueued.payload, receiverInFlight.payload, acknowledgement);
  }
  if (receiverInFlight) window.clearTimeout(receiverInFlight.timer);
  receiverInFlight = null;
  const next = receiverQueued;
  receiverQueued = null;
  if (next) {
    sdrDemod.set(next.mode);
    sdrDemod.touch(next.mode);
    sdrIfbw.set(next.ifbw);
    sdrIfbw.touch(next.ifbw);
    sendReceiverEdit(next);
  } else {
    sdrDemod.reset();
    sdrIfbw.reset();
    if (!accepted) cancelSdrCanvasGesture();
  }
  setSdrAudioMode(currentSdrChannel(), sdrDemod.get());
  renderSdrState();
  syncSdrButtons();
  requestRender();
}

export function rejectSdrFilterRequest(responseTo?: string, requestId?: string | number, receiverFailed = false): void {
  const rejected = receiverInFlight;
  if (receiverFailed && responseTo === undefined) {
    receiverQueued = null;
    if (rejected) finishReceiverEdit(false);
    return;
  }
  if (responseTo !== 'SET_SDR_CHANNEL' || !rejected || rejected.requestId !== requestId) return;
  if (receiverFailed) { receiverQueued = null; finishReceiverEdit(false); return; }
  if (!receiverQueued && rejected.restoringMode
      && (rejected.ifbw !== filterSpec(rejected.mode).defaultHz || rejected.payload.baseband != null)) {
    sdrDemod.set(rejected.mode);
    sdrIfbw.set(filterSpec(rejected.mode).defaultHz);
    receiverQueued = { mode: rejected.mode, ifbw: filterSpec(rejected.mode).defaultHz, restoringMode: false,
      payload: { ...rejected.payload, baseband: null, processing_enabled: true,
        ifbw: filterSpec(rejected.mode).defaultHz } };
  }
  finishReceiverEdit(false);
}

/** The same user selection action serves the registry buttons and the M shortcut. */
export function selectSdrDemod(id: string): void {
  if (!amSyncSessionAvailable() || !isModeAvailable(id)) return;
  cancelSdrTuneRequest();
  cancelSdrCanvasGesture();
  cancelSdrTuningEdit();
  clearPassbandView();
  cancelSdrFilterEdit();
  sdrDemod.set(id);
  const context=channelControlContext();
  const remembered=typeof context.receiver_uid==='string' ? sharedReceiverModeMemory.get(context.receiver_uid,id) : undefined;
  sdrIfbw.set(remembered?.bandwidth_hz ?? filterValueForMode(id));
  renderSdrState();
  renderSdrTuningUi();
  syncSdrButtons();
  applySdrDemod(true, true, remembered);
}

/** Both click and keyboard bandwidth choices are explicit manual choices. */
export function selectSdrIfbw(ifbw: number): void {
  const spec = filterSpec(sdrDemod.get());
  if (!spec.editable || !Number.isFinite(ifbw) || ifbw < spec.minimumHz
      || ifbw > (spec.maximumHz ?? Infinity)) return;
  sdrIfbw.set(ifbw);
  renderSdrState();
  syncSdrButtons();
  applySdrDemod(false, true);
  requestRender();
}

function syncSdrAudioButton() {
  const b = document.getElementById('btn-sdr-audio');
  if (b) {
    const muted = nativeAudioOwnsSpeakers() ? nativeAudioIsMuted() : !sdrAudioOn.get();
    b.dataset.i18n = muted ? 'sdr_mute_on' : 'sdr_mute_off';
    b.textContent = t(b.dataset.i18n);
    b.classList.toggle('active', muted);
    b.setAttribute('aria-pressed', String(muted));
  }
}

function applySdrAudioPreference() {
  const on = sdrAudioOn.get();
  sdrAudioOn.set(on);
  setSdrAudioMode(currentSdrChannel(), sdrDemod.get());
  setSdrAudioEnabled(on);
  syncSdrAudioButton();
}

export function toggleSdrAudio() {
  if (nativeAudioOwnsSpeakers()) { document.dispatchEvent(new CustomEvent('websa:monitor-toggle-mute')); return; }
  const on = !sdrAudioOn.get();
  sdrAudioOn.set(on); // the slot persists it (single writer)
  setSdrAudioMode(currentSdrChannel(), sdrDemod.get());
  setSdrAudioEnabled(on);
  syncSdrAudioButton();
}

// SDR status -> panel readouts (called on every STATUS)
function sdrSet(id: string, value: string) {
  const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
  if (el && el.value !== value && !el.contains(el.ownerDocument.activeElement)) el.value = value;
}

// Live SDR geometry for click/drag/wheel interaction (updated from STATUS).
let lastSdrPanelReport: any = null;
let nativeChannelsStarting = false;

function syncSdrChannelButtons(): void {
  const add = document.querySelector('[data-action="sdr-channel-add"]');
  add?.setAttribute('aria-label', t('sdr_channel_add_tip'));
}

function resetMainReceiverInteraction(): void {
  clearSdrEntryReplay();
  cancelSdrCanvasGesture(); cancelSdrTuningEdit(); cancelSdrFilterEdit();
  clearReceiverEdit(); clearAmSyncRequest(); clearRadiofaxRequest(); resetSdrAgcRequest();
  resetSdrTuneSession(); clearPassbandView(); sdrFilterLimits.confirm(null);
  confirmAmSyncGeneration(null);
  setSdrHoverFrequency(null); resetCarrierEvidence();
  sdrDemod.reset(); sdrIfbw.reset(); sdrAmSync.reset();
}

export function selectMainSdrChannel(channel: SdrChannel): void {
  if (channel !== 1) return;
  if (channel === currentSdrChannel() || !lastSdrPanelReport) return;
  resetMainReceiverInteraction();
  setCurrentSdrChannel(channel);
  setDecodeChannel(channel);
  syncSdrPanel({ ...lastSdrPanelReport, response_to: 'STATUS', request_id: undefined });
  document.dispatchEvent(new CustomEvent('websa:sdr-channel-selection'));
  requestRender();
}

export function syncSdrPanel(s: any) {
  const sdr = s?.sdr;
  const active = s?.connected === true && s?.mode === 'sdr';
  syncDisplayFftUi(active, sdr?.actual?.display_fft, s?.mode);
  if (!active) {
    setSdrHoverFrequency(null);
    sdrAudioSessionReady = false;
    acknowledgedSdrCapture = null;
    centerTuneRequest = null;
  }
  // Server keeps the device exclusively and forces connected=false. That report is not a lost
  // receiver session, and it must not confirm or reset the remembered SDR setup.
  if (s?.mode === 'server') return;
  // The first SDR STATUS after leaving Server is disconnected while the capture opens.
  // It is not a lost session, and it must not consume the entry still waiting to be sent.
  if (s?.connected !== true) {
    if (!(s?.mode === 'sdr' && sdrEntryPending)) disconnectSdrSession();
    return;
  }
  setDecodeActive(active);
  if (!active) {
    clearMainReceiverControls();
    if (canvasGesture?.sdr) cancelSdrCanvasGesture();
    cancelSdrTuningEdit();
    clearPassbandView();
    sdrFilterLimits.confirm(null);
    clearReceiverEdit();
    resetSdrTuneSession();
    resetSdrAgcRequest();
    cancelSdrFilterEdit();
    sdrDemod.reset();
    sdrIfbw.reset();
    confirmAmSyncGeneration(null);
    setSdrIqEnabled(false);
    return;
  }
  setSdrIqEnabled(true);
  // A reload/reconnect can join an already-running SDR without a local entry
  // request. Attach playback once, retaining the user's stored mute preference.
  if (!sdrAudioSessionReady && !sdrEntryPending) deferSdrAudioPreference();
  if (!sdr) {
    confirmAmSyncGeneration(null);
    return;
  }
  const a = sdr.actual || {};
  const channels = Array.isArray(sdr.channels) ? sdr.channels : [];
  const primary = channels.find((channel: { channel: number }) => channel.channel === currentSdrChannel());
  const previous = lastSdrPanelReport?.sdr?.channels?.find((channel: { channel: number }) => channel.channel === currentSdrChannel());
  const previousVersion = Number(lastSdrPanelReport?.config_version), nextVersion = Number(s.config_version);
  const serviceChanged = previous?.control?.service_id && primary?.control?.service_id
    && previous.control.service_id !== primary.control.service_id;
  const currentReport = serviceChanged || !Number.isFinite(previousVersion) || !Number.isFinite(nextVersion) || nextVersion >= previousVersion;
  if (currentReport) {
    // Retiring the selected receiver leaves this tuning slot vacant. It must never
    // transfer edits to a saved receiver, nor replay queued input onto a new UID.
    if (previous && (serviceChanged || previous.control?.receiver_uid !== primary?.control?.receiver_uid
      || previous.enabled && primary?.enabled === false)) resetMainReceiverInteraction();
    confirmSdrChannels(channels);
    lastSdrPanelReport = s;
  }
  if (currentReport && sdrEntryPending) finishSdrEntry(true);
  if (sdrEntryReplay && s.response_to === 'SET_SDR' && s.request_id === sdrEntryReplay.requestId) {
    const { receiver } = sdrEntryReplay;
    clearSdrEntryReplay();
    const acknowledged = channels.find((row: { channel: number }) => row.channel === receiver.channel)?.control;
    if (currentReport && acknowledged && acknowledged.service_id === receiver.service_id
        && acknowledged.receiver_uid === receiver.receiver_uid) {
      send({ ...receiver, expected_revision: acknowledged.revision, action_token: acknowledged.action_token });
      requestSdrEntryFit();
    }
  }
  const descriptors = sdrModeIds().map(modeDescriptor).filter((mode): mode is NonNullable<typeof mode> => mode!==undefined);
  if (currentReport && descriptors.length && channels.some((row:any)=>row.control?.receiver_uid)) {
    sharedReceiverModeMemory.observe({service_id:channels.find((row:any)=>row.control?.receiver_uid)?.control.service_id,
      capabilities:{mode_descriptors:descriptors},receivers:channels.filter((row:any)=>row.control?.receiver_uid&&row.confirmed)
        .map((row:any)=>({receiver_uid:row.control.receiver_uid,revision:row.control.revision,confirmed:row.confirmed}))});
  }
  syncSdrChannelButtons();
  const receiver = primary || sdr;
  if (currentReport) {
    if (primary) syncMainReceiverControls(primary, send);
    else clearMainReceiverControls();
  }
  const ownReply = typeof s.request_id === 'string' && s.request_id.startsWith('sdr-filter-');
  const version = Number(s.config_version);
  const receiverAck = receiverInFlight !== null && s.response_to === 'SET_SDR_CHANNEL'
    && s.request_id === receiverInFlight.requestId;
  const acceptSnapshot = currentReport && (!ownReply || s.request_id === receiverInFlight?.requestId || version > receiverConfigVersion)
    && !(Number.isFinite(version) && version < receiverConfigVersion);
  const reportedCenter = Number(sdr.center) || 0;
  const focusCaptureCenter = sdrCenterHz.pending()
    && Math.abs(sdrCenterHz.get() - reportedCenter) <= SAME_WINDOW_HZ;
  const actualMode = String((primary ? primary.mode : sdr.demod) || 'am');
  const previousCenter = sdrCenterHz.confirmedValue();
  const previousDecimate = sdrDecimate.confirmedValue();
  const contextChanged = actualMode !== sdrDemod.confirmedValue()
    || (previousCenter !== null && previousCenter > 0 && reportedCenter > 0
      && Math.abs(reportedCenter - previousCenter) >= 0.5)
    || (previousDecimate !== null && Number(sdr.decimate) > 0 && Number(sdr.decimate) !== previousDecimate);
  const listenBeforeAck = sdrListenHz.confirmedValue();
  const reportedListen = Number(primary ? primary.freq : sdr.listen);
  const followListen = sdrTuneFollowsViewport(reportedListen, s.request_id);
  const axisOwnsViewport = sdrAxisOwnsViewport(s.request_id);
  if (!confirmSdrTuneReport(reportedListen, s.response_to, s.request_id,
    s.config_version, { acceptSnapshot, contextChanged, receiverEnabled: primary?.enabled, control: primary?.control })) {
    // A stale snapshot still completes its exact request; only the confirmed state
    // stays unchanged, and the latest unsent edit can now proceed.
    if (receiverAck) finishReceiverEdit(true, primary?.control);
    if (pendingRadiofax && s.response_to === 'SET_SDR_CHANNEL' && s.request_id === pendingRadiofax.requestId) {
      finishRadiofaxConfig(primary?.control);
    }
    return;
  }
  if (centerTuneRequest && Date.now() - centerTuneRequest.startedAt > 3000) centerTuneRequest = null;
  const centerTune = centerTuneRequest && (
    (s.response_to === 'SET_SDR' && s.request_id === centerTuneRequest.id)
    || (Math.abs(reportedCenter - centerTuneRequest.hz) <= SAME_WINDOW_HZ
      && Math.abs(reportedListen - centerTuneRequest.hz) <= SAME_WINDOW_HZ
      && Number(sdr.decimate) === centerTuneRequest.decimate)) ? centerTuneRequest : null;
  const awaitingCenterTune = centerTuneRequest !== null && centerTune === null;
  const centerFocusCancelled = centerTune !== null && centerTune.focusEpoch !== receiverFocusEpoch();
  if (awaitingCenterTune) sdrListenHz.set(centerTuneRequest!.hz);
  if (centerTune) centerTuneRequest = null;
  const generation = primary?.am_sync_generation;
  confirmAmSyncGeneration(typeof generation === 'number' && Number.isInteger(generation)
    && generation >= 0 && generation <= 0xffffffff ? generation : null);
  // The saved detector preference is replayed only once, when a connected SDR STATUS
  // first arrives; a disconnected mode report is not an entry into a receiver session.
  if (sdr.receiver_api === 'multichannel-draft-v1') {
    initialSdrAmSync = null;
    if (!nativeChannelsStarting) {
      nativeChannelsStarting = true;
      void import('./nativeWorkbench').then(module => module.initNativeSdrChannels())
        .catch(() => { nativeChannelsStarting = false; });
    }
  }
  if (initialSdrAmSync !== null) {
    const enabled = initialSdrAmSync;
    initialSdrAmSync = null;
    requestSdrAmSync(enabled);
  }
  // Confirm the tuning group from the backend, then render it from the slots (the only
  // writer of those controls). The demod group still uses the DOM for now.
  // While an entry is still waiting for a healthy device, this report must not confirm
  // the centre the replay is about to send.
  if (!sdrEntryPending) sdrCenterHz.confirm(reportedCenter);
  sdrDecimate.confirm(Number(sdr.decimate) || 32);
  if (a.start != null && a.stop != null) sdrSpanHz.confirm(Number(a.stop) - Number(a.start));
  // The presented span can be shorter than the requested window at an RF limit; the axis
  // gesture tracks the requested centre so panning stays on the user's tuning, not the
  // clipped midpoint.
  const requestedSpan = estimatedCaptureSpanHz(Number(sdr.decimate) || 32);
  const displaySpan = a.start != null && a.stop != null
    ? Math.max(Number(a.stop) - Number(a.start), requestedSpan) : requestedSpan;
  confirmSdrAxisWindow(Number(sdr.center), displaySpan, Number(s.config_version), s.response_to, s.request_id);
  // Reveal accepted tuning from channel ACKs and periodic STATUS as well as SET_SDR.
  // Desired (possibly queued or rejected) frequencies must not move the zoom window.
  // Defer a capture relocation until its frame arrives so old data keeps its own axis.
  const listen = sdrListenHz.confirmedValue() ?? 0;
  const center = sdrCenterHz.confirmedValue() ?? 0;
  const listenMoved = Number.isFinite(listen) && listen > 0 && listenBeforeAck !== null
    && Math.abs(listen - listenBeforeAck) > SAME_WINDOW_HZ;
  const centerMoved = Number.isFinite(center) && center > 0 && previousCenter !== null
    && Math.abs(center - previousCenter) > SAME_WINDOW_HZ;
  const capture = getCapture();
  const estimated = { lo: Math.max(S.FREQ_MIN, center - requestedSpan / 2),
    hi: Math.min(S.FREQ_MAX, center + requestedSpan / 2) };
  const measured = { lo: a.start, hi: a.stop };
  // SDR actual geometry is published by spectrum presentation, independently of
  // command acknowledgement. A new center can therefore arrive with the OLD bounds.
  // Bind focus to the acknowledged configuration instead of starting it on old data
  // and then losing it when the first new capture translates the animated view.
  const measuredCenter = Number.isFinite(a.center) ? a.center : a.iq_center;
  const currentGeometry = isValidWindow(measured)
    && (!Number.isFinite(a.decimate) || a.decimate === sdrDecimate.confirmedValue())
    && (Number.isFinite(measuredCenter)
      ? Math.abs(measuredCenter - center) <= SAME_WINDOW_HZ
      : sameWindow(measured, estimated)
        || Math.abs((measured.lo + measured.hi) / 2 - center) <= SAME_WINDOW_HZ);
  const expected = currentGeometry ? measured
    : centerMoved || !capture ? estimated : acknowledgedSdrCapture ?? capture;
  acknowledgedSdrCapture = isValidWindow(expected) ? expected : null;
  const actualFilter = Number(receiver.if_bw) || 6000;
  if (!awaitingCenterTune && !centerFocusCancelled && !axisOwnsViewport && followListen && (centerTune?.focus || listenMoved || centerMoved)
      && capture && isZoomed() && acknowledgedSdrCapture) {
    if (centerTune?.focus || centerMoved) {
      resetAxisPreview();
      // A capture edit focuses the requested center. A receiver tune that also
      // relocates capture still follows the receiver's absolute frequency.
      recenterOnCapture(focusCaptureCenter || s.response_to === 'SET_SDR' ? center
        : Number.isFinite(listen) && listen > 0 ? listen : center,
        acknowledgedSdrCapture, minSpanHz(S.freqArray));
    } else {
      const [lo, hi] = demodBandHz(actualMode, actualFilter, Number(receiver.pitch) || sdrPitchHz.get());
      revealOnCapture(listen, { lo: listen + lo, hi: listen + hi },
        acknowledgedSdrCapture, minSpanHz(S.freqArray));
    }
  }
  if (Number.isFinite(version)) receiverConfigVersion = version;
  if (actualMode !== sdrDemod.confirmedValue()) {
    clearPassbandView();
    cancelSdrCanvasGesture();
    cancelSdrFilterEdit();
    resetCarrierEvidence();
  } else if (receiver.pitch != null && receiver.pitch !== sdrPitchHz.get()) { cancelSdrCanvasGesture(); resetCarrierEvidence(); }
  sdrDemod.confirm(actualMode);
  sdrIfbw.confirm(actualFilter);
  if (receiver.pitch != null) sdrPitchHz.confirm(Number(receiver.pitch));
  const limits = currentSdrChannel() === 1 ? sdr.filter_limits : null;
  sdrFilterLimits.confirm(limits && limits.mode === actualMode && Number.isFinite(limits.min_hz)
    && (limits.max_hz === null || Number.isFinite(limits.max_hz)) ? limits : null);
  rememberConfirmedFilter(actualMode, actualFilter);
  if (receiverInFlight) {
    const ack = s.response_to === 'SET_SDR_CHANNEL' && s.request_id === receiverInFlight.requestId;
    if (ack) finishReceiverEdit(true, primary?.control);
    else {
      const target = receiverQueued ?? receiverInFlight;
      sdrDemod.set(target.mode);
      sdrIfbw.set(target.ifbw);
      sdrDemod.touch(target.mode);
      sdrIfbw.touch(target.ifbw);
    }
  }
  const audioMode = modeDescriptor(actualMode);
  // Bind main-panel playback to the confirmed logical receiver from the start.
  // The workbench can then adopt its existing UID consumer without re-priming.
  setSdrAudioMode(currentSdrChannel(), sdrDemod.get(), primary?.control ? { ...primary.control,
    available: primary.enabled === true && primary.processing_enabled !== false && audioMode?.available === true
      && (audioMode.outputs.includes('audio') || audioMode.audioCompanion !== null) } : null);
  renderSdrTuningUi();
  if ('sstv_mode' in receiver) sdrSstvMode.confirm(receiver.sstv_mode == null ? -1 : Number(receiver.sstv_mode));
  if (receiver.radiofax_acquisition === 'auto' || receiver.radiofax_acquisition === 'manual') sdrRadiofaxAcquisition.confirm(receiver.radiofax_acquisition);
  if (receiver.radiofax_ioc === 'auto' || receiver.radiofax_ioc === '288' || receiver.radiofax_ioc === '576') sdrRadiofaxIoc.confirm(receiver.radiofax_ioc);
  if (receiver.radiofax_lpm !== undefined && ['auto', '60', '90', '120', '180', '240'].includes(receiver.radiofax_lpm)) sdrRadiofaxLpm.confirm(receiver.radiofax_lpm);
  if (receiver.radiofax_modulation === 'fm' || receiver.radiofax_modulation === 'am') sdrRadiofaxModulation.confirm(receiver.radiofax_modulation);
  if (receiver.radiofax_polarity === 'normal' || receiver.radiofax_polarity === 'inverted') sdrRadiofaxPolarity.confirm(receiver.radiofax_polarity);
  if (receiver.radiofax_clock_recovery === 'auto' || receiver.radiofax_clock_recovery === 'off') sdrRadiofaxClockRecovery.confirm(receiver.radiofax_clock_recovery);
  if (typeof receiver.radiofax_phase_pixels === 'number' && Number.isFinite(receiver.radiofax_phase_pixels)) sdrRadiofaxPhasePixels.confirm(receiver.radiofax_phase_pixels);
  if (typeof receiver.radiofax_clock_ppm === 'number' && Number.isFinite(receiver.radiofax_clock_ppm)) sdrRadiofaxClockPpm.confirm(receiver.radiofax_clock_ppm);
  if (pendingRadiofax && s.response_to === 'SET_SDR_CHANNEL' && s.request_id === pendingRadiofax.requestId) finishRadiofaxConfig(primary?.control);
  if (typeof primary?.am_sync === 'boolean') {
    sdrAmSync.confirm(primary.am_sync);
    if (!sdrAmSync.pending()) clearAmSyncRequest();
  }
  refreshDecodeWindow();
  if (receiver.deemph_us != null) sdrDeemph.confirm(Number(receiver.deemph_us));
  if (receiver.volume != null) sdrVolume.confirm(Number(receiver.volume));
  if (receiver.squelch != null) sdrSquelch.confirm(Number(receiver.squelch));
  const agcReply = typeof s.request_id === 'string' && s.request_id.startsWith('sdr-agc-');
  if (typeof receiver.agc === 'boolean' && (!agcReply || s.request_id === pendingAgc?.requestId)) {
    sdrAgc.confirm(receiver.agc);
    if (pendingAgc) {
      if (s.response_to === 'SET_SDR_CHANNEL' && s.request_id === pendingAgc.requestId) resetSdrAgcRequest();
      else sdrAgc.set(pendingAgc.enabled);
    }
  }
  if (receiver.nr != null) sdrNr.confirm(!!receiver.nr);
  if (receiver.nr_strength != null) sdrNrStrength.confirm(Number(receiver.nr_strength));
  if (receiver.nr_algorithm != null) sdrNrAlgo.confirm(parseNrAlgo(receiver.nr_algorithm));
  if (receiver.nr_atten_db != null) sdrNrAtten.confirm(Number(receiver.nr_atten_db));
  for (const channel of channels) {
    if (channel.channel !== currentSdrChannel() && knownSdrChannelNumbers().includes(channel.channel)) {
      setDecodeChannelMode(channel.channel, channel.enabled && channel.processing_enabled !== false ? channel.mode : '');
    }
  }
  renderSdrState();
  // The demod group's controls are projections of the slots (the slots own the values, so a
  // preference restored from storage cannot disagree with the form).
  sdrSet('input-sdr-volume', String(sdrVolume.get()));
  // Squelch and its dBm readout are rendered by renderSdrState, including fractional dB.
  renderSdrAgc();
  const lvl = document.getElementById('cur-sdr-level');
  if (lvl) {
    const value = primary ? primary.level_dbfs : sdr.level_dbfs;
    lvl.textContent = typeof value === 'number' && Number.isFinite(value)
      ? value.toFixed(1) + ' dBFS' : '--- dBFS';
    lvl.removeAttribute('title');
  }
  syncSdrButtons();
  syncSdrAudioButton();
  syncRefUI();
  setDecodeChannelMode(currentSdrChannel(), primary && (!primary.enabled || primary.processing_enabled === false) ? '' : sdrDemod.get());
  // A tune can settle while spectrum frames are paused; paint the confirmed view now.
  if (listenMoved || centerMoved) requestRender();
}
// 仅 ×N(6)/Manual(7) 需要输入框+Set 按钮; 其余固定档隐藏
// Turn all markers on/off at once (toggle)
// Preset
let presetSerial = 0;
let pendingPreset: { requestId: string; timer: number } | null = null;

export function presetAll() {
  centerTuneRequest = null;
  cancelSdrTuneRequest();
  cancelSdrTuningEdit();
  resetAxisPreview();
  clearPassbandView();
  sdrFilterLimits.confirm(null);
  clearReceiverEdit();
  cancelSdrCanvasGesture();
  cancelSdrFilterEdit();
  sdrDemod.reset();
  sdrIfbw.reset();
  if (pendingPreset) window.clearTimeout(pendingPreset.timer);
  const requestId = `acq-preset-${++presetSerial}`;
  pendingPreset = { requestId, timer: window.setTimeout(() => { pendingPreset = null; }, 3000) };
  send({ cmd: 'SET_PRESET', request_id: requestId });
}

export function rejectPresetRequest(responseTo?: string, requestId?: string | number) {
  const pending = pendingPreset;
  if (responseTo !== 'SET_PRESET' || !pending || pending.requestId !== requestId) return;
  window.clearTimeout(pending.timer);
  pendingPreset = null;
}

export function syncPresetStatus(responseTo?: string, requestId?: string | number) {
  const pending = pendingPreset;
  if (responseTo !== 'SET_PRESET' || !pending || pending.requestId !== requestId) return false;
  window.clearTimeout(pending.timer);
  pendingPreset = null;
  applyPresetSuccess();
  return true;
}

function applyPresetSuccess() {
  sharedReceiverModeMemory.reset();
  resetAudioFormat();
  resetWorkbenchPreferences();
  resetEqualizer();
  document.dispatchEvent(new Event('websa:preset-applied'));
  setCurrentSdrChannel(1);
  setDecodeChannel(1);
  syncSdrChannelButtons();
  document.dispatchEvent(new CustomEvent('websa:sdr-channel-selection'));
  resetAxisPreview();
  resetCarrierEvidence();
  resetFrequencyEditors();
  resetResolutionEditors();
  resetSweepEditor();
  resetRefClockIntent();
  resetAmpIntents();
  resetAll('swp');
  resetAll('rta');
  resetAll('ref');
  resetAll('meas');
  resetTraceFamilyModes();
  setScale(10);
  resetTrigger();
  exitMeasModePub();
  S.setMeasOn(false);
  const b = document.getElementById('btn-meas-onoff');
  if (b) b.textContent = t('off');
  setMeasButtons(false);
  // SDR keeps the raw display window until the one-shot fit returns; compensation resets now.
  commitLevelOffset(0);
  if (currentGraphMode() !== 'sdr') setDisplayRef('preset', 0);
  const of = document.getElementById('input-offset') as HTMLInputElement;
  if (of) of.value = '0';
  const presetTraceMode = currentGraphMode() === 'sdr' ? 'AVERAGE' : 'CLEAR_WRITE';
  displayUnit.set('dBm');
  S.setBadData(false);
  S.traces.forEach((t, i) => {
    resetTraceAccum(t);
    clearTraceNormalization(t);
    t.mode = i === 0 ? presetTraceMode : 'OFF';
    t.avgTarget = 16; t.avgTargetRta = SDR_DEFAULT_AVG; t.avgDomain = 'log'; t.prevMode = undefined;
  });
  S.setSwpPower(null);
  S.setRtaData(null);
  clearRtaAccum();
  // The trace panel must follow the state back to the factory defaults (reported: after a
  // Preset the panel still showed the last trace's Mode/Avg/Freeze and the Smooth/RefWin
  // selects kept their old values, while the traces themselves were already reset - the
  // display and the state disagreed until the next reload). switchTraceTab's display-side
  // effects are deliberately NOT reused here: it would re-derive the display ref from the
  // not-yet-reset ref level; the panel widgets are synced directly instead.
  S.setActiveTraceIdx(0);
  document.querySelectorAll('.trace-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
  const modeSel = document.getElementById('select-trace-mode') as HTMLSelectElement | null;
  if (modeSel) modeSel.value = presetTraceMode;
  syncFreezeBtn();
  syncAvgUI();
  updateNormalizeStatusUI();
  const smoothSel = document.getElementById('select-smooth') as HTMLSelectElement | null;
  if (smoothSel) smoothSel.value = '1';
  const refwinSel = document.getElementById('select-refwin') as HTMLSelectElement | null;
  if (refwinSel) refwinSel.value = '0';
  normRefWinUser.set(0);
  S.markers.forEach((m, i) => {
    m.enabled = false; m.mode = 'OFF'; m.tracking = false;
    m.idx = 0; m.freq = null; m.traceId = null; m.refId = i === 0 ? 2 : 1;
  });
  updateMarkersAllBtn();
  S.setM3dB(null); S.setAmpRes(null); S.setHarm(null); S.setPnmData(null);
  S.setPnmCarAcc(null);
  clearChannel();
  peakListVisible.set(false); S.setPeakMarks(null);
  resetPeakThr();
  const pl = document.getElementById('btn-peaklist');
  if (pl) pl.textContent = t('off');
  S.setActiveMkrId(1);
  syncMarkerTrackingToggle();
  // Preset also resets the RTA session (backend reset_defaults) and clears the RTA
  // memory + UI so re-entering RTA starts from factory defaults.
  if (S.rtaMode) {
    const spanSel = document.getElementById('select-rta-span') as HTMLSelectElement | null;
    if (spanSel) spanSel.value = '50781250';
    const rbwSel = document.getElementById('select-rbw-mode') as HTMLSelectElement | null;
    if (rbwSel) rbwSel.value = 'auto';
    const vbwSel = document.getElementById('select-vbw-mode') as HTMLSelectElement | null;
    if (vbwSel) vbwSel.value = 'equal';
    const sm = document.getElementById('select-sweep-mode') as HTMLSelectElement;
    if (sm) { sm.value = '2'; syncSweepInput(); }
  }
  // Preset resets acquisition settings while keeping the active mode. Preserve its saved
  // confirmation too: a same-mode STATUS does not repeat the mode-change persistence above.
  try {
    ['web-sa-sdr-audio', 'web-sa-sdr-ref-auto'].forEach((k) => localStorage.removeItem(k));
  } catch { /* ignore */ }
  resetRtaDensityCfg();
  resetWfRange();
  resetLimits();
  S.resetWaterfall();
  setWfPaused(false);
  resetWfSplit(currentGraphMode() === 'sdr');
  if (currentGraphMode() === 'sdr') setWaterfall(true);
  // Preset restores acquisition defaults: the zoom view dies with the old window (§4.3).
  resetViewport();
  cancelZoomGesture();
  syncSpectrumZoomUi(true);
  smoothBins.set(1);
  spanStepAuto.set(true);
  // Preset resets the device, not the listener: the audio switch and the IQ ingress survive. The
  // backend's reconfigure re-anchors the stream with its own flush frame, so stopping the ingress
  // here only orphaned it (re-enabling audio afterwards still heard nothing until a reload).
  clearReceiverEdit();
  cancelSdrCanvasGesture();
  const audioWasOn = sdrAudioOn.get();
  resetSdrIq();
  for (const channel of knownSdrChannelNumbers()) clearRadiofax(channel);

  // Every pending SDR intent (including a hand-off centre) is dropped by one call - the old
  // code cleared the fields by hand and missed one, so a Preset could reapply the previous
  // frequency.
  initialSdrNr = null;
  initialSstvMode = null;
  initialSdrAmSync = null;
  clearAmSyncRequest();
  resetSdrAgcRequest();
  resetSdrState();
  centerTuneRequest = null;
  sdrAudioOn.set(audioWasOn);
  renderSdrState();
  refreshDecodeWindow();
  resetAutoScaleState();               // the reference is about to be reset: forget the last fit
  // A preset makes the SDR level-less again (`sdr.ref_set` false). That is the state the entry
  // fit exists for, so arm it. The display keeps its scale until the placement answers.
  if (currentGraphMode() === 'sdr') requestSdrEntryFit(false);
  setSdrAudioEnabled(audioWasOn);
  syncSdrAudioButton();
  updateInfoBar(); applyMeasUI(); requestRender();
}

// Current frontend time (shown when not locked)
// GNSS detail popover: fill + show/close
// Sync all toggle button texts when the language changes
// ── Panel collapse ──
// ── data-action binding ──
export function bindActions() {
  document.addEventListener('websa:sdr-channels-changed', () => send({ cmd: 'STATUS' }));
  initServerMode(setGraphMode);
  document.addEventListener('pointerdown', (event) => {
    if (!(event.target instanceof Element)) return;
    const takeover = event.target.closest('#sdr-demod-group [data-sdr-demod], #btn-mode-sdr, #btn-mode-rta, [data-action="preset"], [data-sdr-band]');
    if (takeover && !takeover.matches(':disabled')) cancelSdrTuningEdit();
  }, true);
  loadCommandPolicy();
  initPeakCountUi();
  bindSdrTuningUi({
    onStepCommit: (tier, hz) => { setSdrStepForCurrentMode(hz, tier); renderSdrState(); renderSdrTuningUi(); },
    onLocateSelect: (mode) => { sdrLocateMode.set(mode); renderSdrTuningUi(); },
    onGridCommit: (stepHz, anchorHz) => { sdrChannelStepHz.set(stepHz); sdrChannelAnchorHz.set(anchorHz); renderSdrTuningUi(); },
  });
  const act: Record<string, (el: HTMLElement) => void> = {
    'apply-center-span': () => applyCenterSpan(),
    'apply-start-stop': () => applyStartStop(),
    'full-span': () => applyFullSpan(),
    'swp-span-down': () => stepSwpSpan(-1),
    'swp-span-up': () => stepSwpSpan(1),
    'span-step-auto': () => resetSpanStepAuto(),
    'set-ref-level': () => setRefLevel(),
    'set-ref-auto': () => setRefAuto(),
    'ref-down': () => adjustRefLevel(-1),
    'ref-up': () => adjustRefLevel(1),
    'apply-rbw': () => applyRBW(),
    'apply-vbw': () => applyVBW(),
    'apply-points': () => applyPoints(),
    'set-window': (el) => setWindow((el as HTMLSelectElement).value),
    'set-spur': (el) => setSpurMode((el as HTMLSelectElement).value),
    'set-detector': (el) => send({ cmd: 'SET_DETECTOR', mode: (el as HTMLSelectElement).value }),
    'set-framedet': (el) => setFrameDetector((el as HTMLSelectElement).value),
    'set-trace-align': (el) => setTraceAlign((el as HTMLSelectElement).value),
    'set-points-strategy': (el) => setPointsStrategy((el as HTMLSelectElement).value),
    'set-refclock': (el) => setRefClock((el as HTMLSelectElement).value),
    'toggle-refclkout': () => toggleRefClkOut(),
    'set-amp': (el) => setAmp(el as HTMLSelectElement),
    'set-trace-mode': (el) => setTraceMode((el as HTMLSelectElement).value),
    'set-trace-avg': (el) => setTraceAverage(parseInt((el as HTMLSelectElement).value) || 0),
    'set-trace-avg-domain': (el) => setTraceAverageDomain((el as HTMLSelectElement).value === 'power' ? 'power' : 'log'),
    'export-csv': () => exportActiveTraceCsv(),
    'export-png': () => exportSpectrumPng(),
    'export-peaks-csv': () => exportPeakListCsv(),
    'set-smooth': (el) => { smoothBins.set(parseInt((el as HTMLSelectElement).value) || 1); requestRender(); },
    'set-norm-refwin': (el) => setNormalizeReferenceWindow(parseInt((el as HTMLSelectElement).value) || 0),
    'toggle-freeze': () => toggleFreeze(),
    'normalize': () => normalizeActiveTrace(),
    'reset-norm': () => resetActiveTraceNormalize(),
    'clear-trace': () => {
      if (S.rtaMode) { clearRtaTrace(); }
      else { resetTraceAccum(S.traces[S.activeTraceIdx]); syncAvgUI(); requestRender(); }
    },
    'mkr-peak': () => activeMarkerPeak(),
    'mkr-peak-left': () => activeMarkerNextPeakLeft(),
    'mkr-peak-right': () => activeMarkerNextPeakRight(),
    'mkr-valley': () => activeMarkerValley(),
    'mkr-valley-left': () => activeMarkerNextValleyLeft(),
    'mkr-valley-right': () => activeMarkerNextValleyRight(),
    'mkr-center': () => markerToCenter(),
    'mkr-ref': () => markerToRefLevel(),
    'peakthr-auto': () => peakThrAuto(),
    'toggle-peaklist': () => togglePeakList(),
    'meas-toggle': () => measToggle(),
    'meas-amp': () => measureAmp(),
    'clear-amp': () => clearAmp(),
    'meas-chan': () => measureChannel(),
    'clear-chan': () => clearChannel(),
    'meas-harm': () => measHarmApply(),
    'meas-pnm': () => measPnmApply(),
    'connect': () => connectDevice(),
    'gnss-detail': () => fillGnssDetail(),
    'gnss-close': () => closeGnssDetail(),
    'device-detail': () => fillDeviceDetail(),
    'device-close': () => closeDeviceDetail(),
    'refclk-detail': () => openRefClockDetail(),
    'refclk-close': () => closeRefClockDetail(),
    'markers-all': () => toggleMarkersAll(),
    'marker-tracking': () => toggleActiveMarkerTracking(),
    'set-sweep': () => { syncSweepInput(); setSweepSpeed(); },
    // During a handoff, clicking the still-highlighted mode supersedes the pending
    // request. Only a settled active-mode click means "return to sweep".
    'toggle-rta': () => setGraphMode(pendingGraphMode() === null && currentGraphMode() === 'rta' ? 'swp' : 'rta'),
    'apply-rta': () => applyRta(),
    'toggle-sdr': () => setGraphMode(pendingGraphMode() === null && currentGraphMode() === 'sdr' ? 'swp' : 'sdr'),
    'toggle-server': () => { resetGraphMode(); requestServerMode(); },
    'apply-sdr': () => applySdr(),
    'apply-sdr-bw': () => applySdrBw(),
    'apply-sdr-tune': () => applySdrTune(),
    'sdr-tune-down': () => sdrTuneBy(-currentSdrStepHz()),
    'sdr-tune-up': () => sdrTuneBy(currentSdrStepHz()),
    'sdr-to-center': () => sdrToCenter(),
    'sdr-workbench': () => { void import('./nativeWorkbench').then(module => module.openNativeWorkbench())
      .catch(error => postRefNotice(String(error), 4000)); },
    'sdr-overview': () => { void import('./nativeWorkbench').then(module => module.openNativeChannelOverview())
      .catch(error => postRefNotice(String(error), 4000)); },
    'sdr-help': () => toggleSdrHelp(),
    'sdr-channel-add': (el) => {
      setDomProperty((el as HTMLButtonElement), 'disabled', true);
      void import('./nativeWorkbench').then(module => module.addCurrentSdrChannel())
        .then(message => { if (message) postRefNotice(message, 3000); })
        .catch(error => postRefNotice(String(error.message ?? error), 5000))
        .finally(() => { setDomProperty((el as HTMLButtonElement), 'disabled', false); });
    },
    'set-sdr-demod': () => applySdrDemod(),
    'toggle-sdr-agc': () => toggleSdrAgc(),
    'toggle-sdr-nr': () => toggleSdrNr(),
    'toggle-decode-window': () => toggleDecodeWindow(),
    'set-sdr-nr-strength': (el) => setSdrNrStrength(Number((el as HTMLSelectElement).value)),
    'set-sdr-nr-algo': (el) => setSdrNrAlgo(parseNrAlgo((el as HTMLSelectElement).value)),
    'set-sdr-nr-atten': (el) => setSdrNrAtten(Number((el as HTMLInputElement).value)),
    'toggle-sdr-audio': () => toggleSdrAudio(),
    'rta-span-down': () => rtaSpanStep(1),
    'rta-span-up': () => rtaSpanStep(-1),
    'rta-span-full': () => rtaSpanFull(),
    'set-rta-fade': (el) => setRtaHalflife(parseFloat((el as HTMLSelectElement).value)),
    'set-rta-bins': (el) => setRtaBins(parseInt((el as HTMLSelectElement).value) || 128),
    'set-rta-dens-source': (el) => setRtaDensSource((el as HTMLSelectElement).value === 'live' ? 'live' : 'trace'),
    'set-rta-dens-layers': (el) => setRtaDensLayers((el as HTMLSelectElement).value as 'both' | 'density' | 'trace'),
    'set-rta-dens-contrast': (el) => setRtaDensContrast(parseFloat((el as HTMLSelectElement).value)),
    'set-rta-dens-width': (el) => setRtaDensWidth(Number((el as HTMLSelectElement).value)),
    'toggle-density-settings': () => toggleDensitySettings(),
    'wf-pause': () => toggleWfPause(),
    'wf-reset': () => resetWf(),
    'preset': () => presetAll(),
    'toggle-gapfill': () => toggleGapFill(),
    'toggle-group': (el) => toggleGroup(el),
    'toggle-all-groups': () => toggleAllGroups(),
  };
  document.querySelectorAll('[data-action]').forEach(el => {
    const a = el.getAttribute('data-action')!;
    const handler = act[a];
    if (!handler) return;
    const invoke = () => { if (deviceMode.get() !== 'server' || el.closest('#server-view')) handler(el as HTMLElement); };
    if (el.tagName === 'SELECT') {
      (el as HTMLSelectElement).addEventListener('change', invoke);
    } else {
      el.addEventListener('click', invoke);
    }
    // Non-native activatable elements (panel headers, info readouts) get button
    // semantics: keyboard focus + Enter/Space activation, matching the click handler.
    if (!['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A', 'LABEL'].includes(el.tagName)) {
      (el as HTMLElement).tabIndex = 0;
      el.setAttribute('role', 'button');
      (el as HTMLElement).addEventListener('keydown', (ev: KeyboardEvent) => {
        if ((ev.key !== 'Enter' && ev.key !== ' ') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
        ev.preventDefault();
        invoke();
      });
    }
  });
  document.addEventListener('websa:unit-commit', (event) => {
    const detail = (event as CustomEvent<{ field: string; commit: boolean }>).detail;
    // The step box is not a panel field; apply it here instead of in commitUnitField.
    if (detail.field === 'sdr_step' && detail.commit) applySdrStep();
    commitUnitField(detail.field, detail.commit);
  });

  const selectOnFocus = [
    'input-center', 'input-span', 'input-start', 'input-stop', 'input-rta-center',
    'input-rbw', 'input-vbw', 'input-pnm', 'input-span-step',
    'input-sdr-center', 'input-sdr-listen',
  ];
  for (const id of selectOnFocus) {
    const input = document.getElementById(id) as HTMLInputElement | null;
    input?.addEventListener('focus', () => requestAnimationFrame(() => input.select()));
  }

  // SDR demod panel: ranges commit on change (not on every drag pixel), and the
  // frequency inputs commit on Enter.
  document.addEventListener('websa:monitor-owner', syncSdrAudioButton);
  document.addEventListener('websa:monitor-master', syncSdrAudioButton);
  const volumeEl = document.getElementById('input-sdr-volume') as HTMLInputElement | null;
  volumeEl?.addEventListener('change', () => {
    // A slider at its left end means 0, which is silence - `x || 0.8` read that 0 as "unset" and put
    // the volume back to 0.8, so the listener heard the noise floor at nearly full level, louder than
    // at the settings just beside it, and no amount of turning the level down reached silence.
    const wanted = Number.parseFloat(volumeEl.value);
    sdrVolume.set(Number.isFinite(wanted) ? Math.max(0, Math.min(2, wanted)) : 0.8);
    if (nativeAudioOwnsSpeakers()) send({ cmd: 'SET_SDR_CHANNEL', channel: currentSdrChannel(), volume: sdrVolume.get() });
    else applySdrDemod();
  });
  const squelchEl = document.getElementById('input-sdr-squelch') as HTMLInputElement | null;
  squelchEl?.addEventListener('input', () => {
    const label = document.getElementById('cur-sdr-squelch');
    if (label) {
      const threshold = Number(squelchEl.value);
      if (threshold <= -160) label.dataset.i18n = 'squelch_off';
      else delete label.dataset.i18n;
      label.textContent = threshold <= -160 ? t('squelch_off') : `${threshold.toFixed(1)} dBm`;
    }
  });
  squelchEl?.addEventListener('change', () => {
    if (sdrDemod.get() === 'drm' || sdrDemod.get() === 'drmplus') return;
    const wanted = Number.parseFloat(squelchEl.value);
    sdrSquelch.set(Number.isFinite(wanted) ? wanted : -160);
    applySdrDemod();
  });
  // All catalog selections use the same acknowledged receiver edit path.
  initDecodeWindow({
    onSstvMode: (index) => {
      if (deviceMode.get() !== 'sdr') return;
      sdrSstvMode.set(index ?? -1);
      setSstvModePin(index, currentSdrChannel());
      refreshDecodeWindow();
    },
    canAmSync: amSyncSessionAvailable,
    onAmSync: (enabled) => {
      if (!amSyncSessionAvailable() || !canToggleAmSync() || sdrDemod.confirmedValue() !== 'am') return;
      requestSdrAmSync(enabled);
    },
    onRadiofaxConfig: (config) => {
      if (deviceMode.get() !== 'sdr') return;
      requestRadiofaxConfig(config);
    },
  });
  const demodGroup = document.getElementById('sdr-demod-group');
  if (demodGroup) {
    void initSdrDemodGroup(demodGroup, {
      onSelect: selectSdrDemod,
      selected: () => sdrDemod.get(),
      canSelect: amSyncSessionAvailable,
    }).then(() => { syncSdrButtons(); renderSdrTuningUi(); refreshDecodeWindow(); requestRender(); });
  }
  bindSdrFilter({ onCommit: selectSdrIfbw, onView: viewSdrPassband });
  document.querySelectorAll('[data-sdr-deemph]').forEach((el) => {
    el.addEventListener('click', () => {
      if (sdrDemod.get() === 'drm' || sdrDemod.get() === 'drmplus') return;
      const value = Number((el as HTMLElement).dataset.sdrDeemph ?? -1);
      sdrDeemph.set(value);
      renderSdrState();
      applySdrDemod();
    });
  });
  document.querySelectorAll('[data-sdr-band]').forEach((el) => {
    el.addEventListener('click', () => applySdrBand((el as HTMLElement).dataset.sdrBand || 'fm'));
  });
  const sdrListenEl = document.getElementById('input-sdr-listen') as HTMLInputElement | null;
  if (sdrListenEl) sdrListenEl.addEventListener('change', () => applySdrTune());
  const sdrCenterEl = document.getElementById('input-sdr-center') as HTMLInputElement | null;
  if (sdrCenterEl) sdrCenterEl.addEventListener('change', () => applySdr());
  // Persisted SDR preferences are restored by the slots themselves (core/params.ts).
  syncSdrAudioButton();
  syncRefUI();
  const sdrCenter = document.getElementById('input-sdr-center') as HTMLInputElement | null;
  if (sdrCenter) sdrCenter.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Enter') applySdr();
  });
  const sdrListen = document.getElementById('input-sdr-listen') as HTMLInputElement | null;
  if (sdrListen) sdrListen.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Enter') applySdrTune();
  });
  // The step box: the shared unit buttons (unit-sdr_step-group, built by buildUnitGroups)
  // convert the value and report websa:unit-commit; Enter and change apply it. One writer
  // (setSdrStepForCurrentMode) and one render path (renderSdrState), like every other SDR
  // control.
  const sdrStepEl = document.getElementById('input-sdr-step') as HTMLInputElement | null;
  if (sdrStepEl) {
    sdrStepEl.addEventListener('input', () => { sdrStepEl.dataset.edited = '1'; });
    sdrStepEl.addEventListener('change', () => applySdrStep());
    sdrStepEl.addEventListener('keydown', (ev) => {
      if ((ev as KeyboardEvent).key === 'Enter') { ev.preventDefault(); applySdrStep(); }
    });
  }
  const sdrStepQuick = document.getElementById('sdr-step-quick');
  if (sdrStepQuick) {
    for (const hz of SDR_STEP_QUICK_HZ) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.type = 'button';
      btn.dataset.stepHz = String(hz);
      btn.textContent = hz >= 1e6 ? `${hz / 1e6}M` : hz >= 1e3 ? `${hz / 1e3}k` : String(hz);
      btn.title = `${hz.toLocaleString('en-US')} Hz`;
      btn.addEventListener('click', () => { setSdrStepForCurrentMode(hz); renderSdrState(); renderSdrTuningUi(); });
      sdrStepQuick.appendChild(btn);
    }
  }

  // Special bindings: trace tab / meas tab / marker select / scale / peakthr input
  document.querySelectorAll('[data-trace-tab]').forEach(el => {
    el.addEventListener('click', () => switchTraceTab(parseInt((el as HTMLElement).dataset.traceTab || '0')));
  });
  document.querySelectorAll('[data-meas-tab]').forEach(el => {
    el.addEventListener('click', () => measTab((el as HTMLElement).dataset.measTab || 'amp'));
  });

  const wfBtn = document.getElementById('btn-waterfall');
  if (wfBtn) wfBtn.addEventListener('click', () => toggleWaterfall());
  // The spectrum/waterfall divider: it restores the remembered split and follows the toggle.
  initWfSplit();
  document.querySelectorAll('[data-marker-select]').forEach(el => {
    el.addEventListener('click', () => selectMarker(parseInt((el as HTMLElement).dataset.markerSelect || '1')));
  });
  // The marker table's active-arrow dispatches this so the table can switch the active
  // marker without importing controls (and syncs the right-hand Marker buttons).
  document.addEventListener('websa:marker-active', (event) => {
    const id = (event as CustomEvent<{ id: number }>).detail?.id;
    if (id) selectMarker(Number(id));
  });
  document.querySelectorAll('[data-scale]').forEach(el => {
    el.addEventListener('click', () => setScale(parseFloat((el as HTMLElement).dataset.scale || '10')));
  });
  bindSweepEditor();
  document.getElementById('select-pnm-smooth')?.addEventListener('change', repaintPnm);
  document.getElementById('input-pnm-win')?.addEventListener('input', repaintPnm);
  document.getElementById('input-pnm-win')?.addEventListener('change', repaintPnm);
  const pt = document.getElementById('input-peakthr') as HTMLInputElement;
  if (pt) {
    pt.addEventListener('input', () => peakThrManual());
    pt.addEventListener('change', () => peakThrManual());
  }
  const off = document.getElementById('input-offset') as HTMLInputElement;
  if (off) off.addEventListener('change', () => setOffset());
  ['center', 'span', 'start', 'stop'].forEach(f => {
    const el = document.getElementById(`input-${f}`) as HTMLInputElement;
    if (!el) return;
    el.addEventListener('input', () => {
      el.dataset.edited = '1';
      markFrequencyDirty('swp-freq-settings');
    });
    el.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (f === 'center' || f === 'span') applyCenterSpan();
      else applyStartStop();
    });
  });
  const rtaCenter = document.getElementById('input-rta-center') as HTMLInputElement | null;
  if (rtaCenter) {
    rtaCenter.addEventListener('input', () => {
      rtaCenter.dataset.edited = '1';
      markFrequencyDirty('rta-freq-settings');
    });
    rtaCenter.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); applyRta(); }
    });
  }
  for (const id of ['input-rbw', 'input-vbw', 'input-pnm']) {
    const input = document.getElementById(id) as HTMLInputElement | null;
    input?.addEventListener('input', () => {
      input.dataset.edited = '1';
      if (id === 'input-rbw' || id === 'input-vbw') markResolutionDirty(id === 'input-rbw' ? 'rbw' : 'vbw');
    });
  }
  const spanStep = document.getElementById('input-span-step') as HTMLInputElement | null;
  if (spanStep) {
    spanStep.addEventListener('input', () => updateCustomSpanStep());
    spanStep.addEventListener('change', () => updateCustomSpanStep());
  }
  syncSwpSpanStep();
  const refInput = document.getElementById('input-ref') as HTMLInputElement | null;
  if (refInput) refInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); setRefLevel(); }
  });
  const hf = document.getElementById('input-harm-f0') as HTMLInputElement;
  if (hf) hf.addEventListener('input', () => autoHarmSpan());
}

// Canvas click/drag
function canvasX(e: MouseEvent | PointerEvent, canvas: HTMLCanvasElement): number {
  // The drawing space is the canvas content box (core/store.ts W). Under a UI scale the
  // element is CSS-zoomed, so clientWidth is in *local* px while the pointer and the rect are
  // in screen px: convert with the zoomed width (rect includes the 1px border on each side).
  const rect = canvas.getBoundingClientRect();
  const scale = getUiScale();
  const border = (parseFloat(getComputedStyle(canvas).borderLeftWidth) || 0) * scale;
  const box = Math.max(1, rect.width - 2 * border);
  return (e.clientX - rect.left - border) * (S.W / box);
}

function canvasY(e: MouseEvent | PointerEvent, canvas: HTMLCanvasElement): number {
  // Same conversion as canvasX, on the other axis.
  const rect = canvas.getBoundingClientRect();
  const scale = getUiScale();
  const border = (parseFloat(getComputedStyle(canvas).borderTopWidth) || 0) * scale;
  const box = Math.max(1, rect.height - 2 * border);
  return (e.clientY - rect.top - border) * (S.H / box);
}

/**
 * The axis band under a canvas point, or null while a measurement OWNS the device.
 *
 * While a harmonic / PNM measurement is running the control rail is greyed out (`body.meas-mode`)
 * and the command layer refuses the SWP-owned commands behind it, so a canvas gesture has to obey
 * the same rule: without this a drag sent a command that could only be refused, and the refusal
 * arrives as an alert popup.
 */
function axisBandFor(x: number, y: number,
                     pr: { x: number; y: number; w: number; h: number }): Axis | null {
  // Two checks, because the client's own measurement flag only knows about a measurement IT started:
  // the device's reported mode covers the ones started elsewhere.
  if (measurementOwnsDevice()) return null;
  if (S.measOn && (S.viewMode === 'harm' || S.viewMode === 'pnm')) return null;
  return axisBandAt(x, y, pr);
}

function axisBandCursor(band: Axis | null): string {
  return band === 'x' ? 'ew-resize' : band === 'y' ? 'ns-resize' : '';
}

type CanvasGesture = {
  surface: HTMLCanvasElement;
  owner: 'axis' | 'filter' | 'marker' | 'zoom' | 'tune' | 'jump' | 'badge' | 'channel';
  sdr: boolean;
  mode: string;
  demod: string;
  zoom: boolean;
  zoomEpoch: number;
  x0: number;
  clientX0: number;
  clientY0: number;
  moved: boolean;
  marquee: boolean;
  shift: boolean;
  marker?: S.MarkerState;
  markerBefore?: S.MarkerState;
  activeBefore?: number;
  channel?: SdrChannelLabel;
};
let canvasGesture: CanvasGesture | null = null;
let canvasPointerId: number | null = null;

function cancelZoomGesture(): void {
  if (cancelMarqueePreview()) requestRender();
}

function syncCanvasMarkerSelection(): void {
  document.querySelectorAll('.mkr-btn').forEach(button => {
    button.classList.toggle('active', button.classList.contains(`M${S.activeMkrId}`));
  });
  syncMarkerTrackingToggle();
  updateMarkersAllBtn();
}

function markerDiamondAt(
  x: number, y: number, canvas: HTMLCanvasElement,
  scaleX?: number, scaleY?: number,
): S.MarkerState | null {
  if (S.viewMode === 'harm' || S.viewMode === 'pnm') return null;
  const pr = plotRectPub();
  if (x < pr.x - 10 || x > pr.x + pr.w + 10 || y < pr.y - 10 || y > pr.y + pr.h + 10) return null;
  let sx = scaleX, sy = scaleY;
  if (sx == null || sy == null) {
    const rect = canvas.getBoundingClientRect();
    const style = getComputedStyle(canvas);
    sx = Math.max(1, rect.width - 2 * (parseFloat(style.borderLeftWidth) || 0) * getUiScale()) / S.W;
    sy = Math.max(1, rect.height - 2 * (parseFloat(style.borderTopWidth) || 0) * getUiScale()) / S.H;
  }
  let nearest: S.MarkerState | null = null;
  let distance = Infinity;
  for (const marker of S.markers) {
    if (!marker.enabled || marker.mode === 'OFF') continue;
    const powers = getMarkerPowers(marker);
    if (!powers?.length) continue;
    const idx = clampBin(marker.idx, powers.length);
    const power = powers[idx];
    if (!Number.isFinite(power)) continue;
    const mx = markerX(marker, powers.length);
    if (mx < pr.x || mx > pr.x + pr.w) continue;
    const valley = idx > 0 && idx < powers.length - 1 && power <= powers[idx - 1] && power <= powers[idx + 1];
    const peak = idx > 0 && idx < powers.length - 1 && power >= powers[idx - 1] && power >= powers[idx + 1];
    const my = Math.max(pr.y + 8, Math.min(pr.y + pr.h - 8, getY(power, isMarkerRelativeDb(marker)) + (valley && !peak ? 15 : -15)));
    const dx = (x - mx) * sx;
    const dy = (y - my) * sy;
    const d = dx * dx + dy * dy;
    if (Math.abs(dx) <= 9 && Math.abs(dy) <= 9
        && (d < distance || (d === distance && marker.id === S.activeMkrId))) {
      nearest = marker;
      distance = d;
    }
  }
  return nearest;
}

function cancelSdrCanvasGesture(restore = true): void {
  const gesture = canvasGesture;
  const pointerId = canvasPointerId;
  canvasGesture = null;
  canvasPointerId = null;
  clearSdrBadgeDrag();
  setPassbandTuneDragging(false);
  const canvas = (document.getElementById('spectrum') as HTMLCanvasElement | null) ?? S.canvas;
  const surface = gesture?.surface ?? canvas;
  if (pointerId !== null && surface?.hasPointerCapture?.(pointerId)) surface.releasePointerCapture(pointerId);
  if (surface) { surface.style.cursor = ''; surface.removeAttribute('title'); }
  if (canvas) canvas.style.cursor = '';
  if (canvas) canvas.removeAttribute('title');
  cancelFilterDrag();
  setFilterHover(null);
  cancelSdrLocate();
  if (axisDragging()) resetAxisPreview();
  cancelZoomGesture();
  if (restore && gesture?.owner === 'tune' && gesture.moved) sdrListenHz.reset();
  if (restore && gesture?.marker && gesture.markerBefore) {
    Object.assign(gesture.marker, gesture.markerBefore);
    S.setActiveMkrId(gesture.activeBefore!);
    syncCanvasMarkerSelection();
  }
  S.setDragging(false);
  requestRender();
}

function canvasGestureCurrent(): boolean {
  const gesture = canvasGesture;
  if (!gesture) return false;
  if (gesture.owner === 'badge' && !validateSdrBadgeDrag()) return false;
  if (gesture.mode !== currentGraphMode() || gesture.zoom !== isSpectrumZoomOn()
      || gesture.zoomEpoch !== zoomEnabled.epoch || (gesture.sdr && gesture.demod !== sdrDemod.get())) {
    cancelSdrCanvasGesture();
    return false;
  }
  return true;
}

export function bindCanvas() {
  const canvas = document.getElementById('spectrum') as HTMLCanvasElement;
  if (!canvas) return;
  const channelLabelAt = (x: number, y: number): SdrChannelLabel | undefined => {
    const view = sdrSpectrumWindow();
    return view && S.ctx ? sdrChannelLabels(S.ctx, view.lo, view.hi, plotRectPub())
      .find(box => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) : undefined;
  };

  const gesturePoint = (event: MouseEvent, gesture: CanvasGesture) => {
    if (gesture.surface === canvas) return { x: canvasX(event, canvas), y: canvasY(event, canvas) };
    const rect = gesture.surface.getBoundingClientRect(), plot = plotRectPub();
    if (gesture.owner === 'filter') return {
      x: (event.clientX - rect.left) / Math.max(1, rect.width) * plot.w,
      y: (event.clientY - rect.top) / getUiScale(),
    };
    return { x: plot.x + (event.clientX - rect.left) / Math.max(1, rect.width) * plot.w,
      y: plot.y + (event.clientY - rect.top) / Math.max(1, rect.height) * plot.h };
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || canvasPointerId !== null) return;
    setSdrHoverFrequency(null);
    // Gestures preventDefault, which suppresses normal focus transfer. Commit a
    // departing editor before taking the gesture snapshot and give arrows to the plot.
    canvas.focus({ preventScroll: true });
    const pr = plotRectPub();
    const x = canvasX(e, canvas), y = canvasY(e, canvas);
    const mode = currentGraphMode();
    const sdr = mode === 'sdr';
    const zoom = isSpectrumZoomOn();
    if (sdr && x >= pr.x && x <= pr.x + pr.w && y >= pr.y && y <= pr.y + pr.h) revealWaterfallPassband();
    if (sdr && !e.ctrlKey && !e.metaKey && sdrPassbandToggleAt(x, y)) {
      toggleSdrPassband();
      e.preventDefault();
      return;
    }
    const accept = (owner: CanvasGesture['owner']): CanvasGesture => {
      cancelReceiverFocus();
      const gesture: CanvasGesture = {
        surface: canvas, owner, sdr, mode, demod: sdrDemod.get(), zoom, zoomEpoch: zoomEnabled.epoch,
        x0: x, clientX0: e.clientX, clientY0: e.clientY,
        moved: false, marquee: false, shift: e.shiftKey,
      };
      canvasGesture = gesture;
      canvasPointerId = e.pointerId;
      setFilterHover(null);
      S.setDragging(true);
      canvas.setPointerCapture?.(e.pointerId);
      e.preventDefault();
      return gesture;
    };
    const badge = sdr && !e.ctrlKey && sdrBadgeAt(x, y);
    if (badge) {
      cancelSdrLocate();
      accept('badge');
      startSdrBadgeDrag(x, badge, cancelSdrCanvasGesture);
      canvas.style.cursor = 'grabbing';
      canvas.title = t('sdr_passband_tune_tip');
      requestRender();
      return;
    }
    const channel = sdr && !e.ctrlKey && !e.metaKey && channelLabelAt(x, y);
    if (channel) {
      cancelSdrLocate(); accept('channel').channel = channel;
      canvas.style.cursor = 'pointer'; return;
    }
    if (S.viewMode === 'harm' || S.viewMode === 'pnm') return;
    const hit = markerDiamondAt(x, y, canvas);
    const tolerance = 8 * S.W / Math.max(1, canvas.getBoundingClientRect().width);
    const edge = sdr && !e.ctrlKey && !hit ? updateFilterHover(x, y, tolerance) : null;
    if (edge && startFilterDrag(edge, e.pointerId, x)) {
      cancelSdrLocate();
      accept('filter');
      canvas.style.cursor = 'ew-resize';
      canvas.title = t('sdr_passband_edge_tip');
      return;
    }
    const band = axisBandFor(x, y, pr);
    if (band) {
      cancelSdrLocate();
      if (axisDragStart(band, x, y, pr)) {
        accept('axis');
        canvas.style.cursor = 'grabbing';
      }
      return;
    }
    if (x < pr.x || x > pr.x + pr.w || y < pr.y || y > pr.y + pr.h) return;
    const activePowers = getDisplayPowers();
    setFilterHover(null);
    if (e.ctrlKey || hit || (!sdr && !zoom && !e.shiftKey)) {
      cancelSdrLocate();
      const marker = e.ctrlKey ? S.markers.find(m => m.id === S.activeMkrId) : hit ?? S.markers.find(m => m.id === S.activeMkrId);
      const markerPowers = getMarkerPowers(marker) ?? activePowers;
      if (!markerPowers || !marker) return;
      const gesture = accept('marker');
      gesture.marker = marker;
      gesture.markerBefore = { ...marker };
      gesture.activeBefore = S.activeMkrId;
      S.setActiveMkrId(marker.id);
      marker.tracking = false;
      batchRender(() => {
        if (!hit || e.ctrlKey) placeMarkerFromX(x, markerPowers);
        syncCanvasMarkerSelection();
        requestRender();
      }, true);
      return;
    }
    if (sdr) {
      // Freeze a locate candidate for a possible click; ownership is decided by zoom.
      beginSdrLocateClick(x, y, S.W / Math.max(1, canvas.getBoundingClientRect().width));
      accept(zoom ? 'zoom' : 'tune');
    } else if (activePowers) {
      cancelSdrLocate();
      accept(zoom ? 'zoom' : 'jump');
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== canvasPointerId || !canvasGestureCurrent()) return;
    const gesture = canvasGesture!;
    const { x, y } = gesturePoint(e, gesture);
    const dx = e.clientX - gesture.clientX0, dy = e.clientY - gesture.clientY0;
    if (Math.hypot(dx, dy) > 4) gesture.moved = true;
    if (gesture.owner === 'badge') {
      moveSdrBadgeDrag(x);
      requestRender();
    } else if (gesture.owner === 'filter') {
      moveFilterDrag(x, e.pointerId);
    } else if (gesture.owner === 'axis') {
      axisDragMove(x, y);
      requestRender();
    } else if (gesture.owner === 'zoom') {
      if (gesture.marquee || isMarqueeDrag(dx, dy)) {
        gesture.marquee = true;
        cancelSdrLocate();
        if (updateMarqueePreview(gesture.x0, x)) batchRender(() => requestRender(), true);
      }
    } else if (gesture.owner === 'marker') {
      const powers = getMarkerPowers(gesture.marker) ?? getDisplayPowers();
      if (powers && gesture.moved) {
        batchRender(() => {
          S.setActiveMkrId(gesture.marker!.id);
          placeMarkerFromX(x, powers);
        }, true);
      }
    } else if (gesture.owner === 'tune' && gesture.moved) {
      cancelSdrLocate();
      setPassbandTuneDragging(true);
      const f = spectrumFreqAtX(x);
      if (f != null) sdrListenHz.set(Math.max(S.FREQ_MIN, Math.min(S.FREQ_MAX, f)));
      requestRender();
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (e.pointerId !== canvasPointerId || !canvasGestureCurrent()) return;
    const gesture = canvasGesture!;
    const { x, y } = gesturePoint(e, gesture);
    const pr = plotRectPub();
    const inside = x >= pr.x && x <= pr.x + pr.w && y >= pr.y && y <= pr.y + pr.h;
    let tune: number | null = null;
    let jump: number | null = null;
    let filter: number | null = null;
    if (gesture.owner === 'channel') {
      const hit = channelLabelAt(x, y), original = gesture.channel!;
      if (!gesture.moved && hit?.mark.channel === original.mark.channel && hit.mark.freq === original.mark.freq
        && hit.mark.control?.receiver_uid === original.mark.control?.receiver_uid) tune = hit.mark.freq;
    } else if (gesture.owner === 'badge') {
      tune = gesture.moved ? moveSdrBadgeDrag(x) : null;
    } else if (gesture.owner === 'filter') {
      filter = endFilterDrag(e.pointerId);
    } else if (gesture.owner === 'axis') {
      axisDragEnd();
    } else if (gesture.owner === 'zoom' && gesture.marquee) {
      commitMarquee(gesture.x0, x, minSpanHz(S.freqArray));
      syncSpectrumZoomUi(true);
    } else if (gesture.owner === 'tune' || gesture.owner === 'zoom') {
      if (gesture.owner === 'tune' && gesture.moved) {
        tune = spectrumFreqAtX(x);
        if (tune !== null) tune = Math.max(S.FREQ_MIN, Math.min(S.FREQ_MAX, tune));
      } else if (inside && !gesture.moved) {
        const raw = spectrumFreqAtX(x);
        if (gesture.sdr) tune = raw === null ? null : commitSdrLocateClick(raw);
        else if (gesture.shift) jump = raw;
        else {
          const active = S.markers.find(m => m.id === S.activeMkrId);
          const powers = getMarkerPowers(active) ?? getDisplayPowers();
          if (powers) batchRender(() => placeMarkerFromX(x, powers), true);
        }
      }
    } else if (gesture.owner === 'marker' && gesture.moved) {
      const powers = getMarkerPowers(gesture.marker) ?? getDisplayPowers();
      if (powers) {
        batchRender(() => {
          S.setActiveMkrId(gesture.marker!.id);
          placeMarkerFromX(x, powers);
        }, true);
      }
    } else if (gesture.owner === 'jump' && inside && !gesture.moved) {
      jump = spectrumFreqAtX(x);
    }
    if (gesture.owner === 'tune' && gesture.moved && tune === null) sdrListenHz.reset();
    if (gesture.owner === 'marker') batchRender(() => cancelSdrCanvasGesture(false), true);
    else cancelSdrCanvasGesture(false);
    if (filter !== null) selectSdrIfbw(filter);
    if (tune !== null) { centerTuneRequest = null; requestSdrTune(tune, { followViewport: false }); }
    if (jump !== null) listenAtFreq(jump);
  });

  // Hover feedback for the axis bands: without a cursor change the handles are invisible, and
  // the bands sit in the margins where nothing else ever happened before.
  const updateCanvasHover = (x: number, y: number, ctrl: boolean, scale: number, scaleX?: number, scaleY?: number) => {
    if (canvasPointerId !== null || axisDragging() || filterDragging()) return;
    const plot = plotRectPub();
    const inSdrPlot = currentGraphMode() === 'sdr' && x >= plot.x && x <= plot.x + plot.w
      && y >= plot.y && y <= plot.y + plot.h;
    if (inSdrPlot) revealWaterfallPassband();
    if (currentGraphMode() === 'sdr' && !ctrl && sdrPassbandToggleAt(x, y)) {
      setSdrHoverFrequency(null); setFilterHover(null); cancelSdrLocate();
      canvas.style.cursor = 'pointer';
      canvas.title = t('sdr_passband_toggle_tip');
      return;
    }
    const channel = currentGraphMode() === 'sdr' && !ctrl && channelLabelAt(x, y);
    if (channel) {
      setSdrHoverFrequency(null); setFilterHover(null); cancelSdrLocate();
      canvas.style.cursor = 'pointer';
      canvas.title = `${channel.text} · ${channel.mark.freq.toLocaleString()} Hz · ${t('sdr_channel_label_tip')}`;
      return;
    }
    setSdrHoverFrequency(inSdrPlot ? spectrumFreqAtX(x) : null);
    const tolerance = 8 * scale;
    const marker = markerDiamondAt(x, y, canvas, scaleX, scaleY);
    const edge = currentGraphMode() === 'sdr' && !marker && !ctrl
      ? updateFilterHover(x, y, tolerance) : null;
    if (marker || ctrl || currentGraphMode() !== 'sdr') setFilterHover(null);
    const badge = currentGraphMode() === 'sdr' && !ctrl && sdrBadgeAt(x, y);
    if (badge) {
      updateFilterHover(x, Math.max(y, plotRectPub().y), tolerance);
      cancelSdrLocate();
      canvas.style.cursor = 'grab';
      canvas.title = t('sdr_passband_tune_tip');
      return;
    }
    const band = axisBandFor(x, y, plotRectPub());
    if (!marker && !ctrl && edge) {
      canvas.title = t('sdr_passband_edge_tip');
    } else canvas.removeAttribute('title');
    if (currentGraphMode() === 'sdr' && !edge && !marker && !ctrl && !band) {
      updateSdrLocateHover(x, y, scale);
    } else cancelSdrLocate();
    const center = currentGraphMode() === 'sdr' && filterCenterAt(x, y, tolerance);
    const cursor = marker || ctrl ? 'crosshair' : edge ? 'ew-resize'
      : band ? axisBandCursor(band) : center ? 'crosshair' : '';
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
  };
  // One coalesced pointer path per movement: duplicated compatibility events caused multiple
  // full repaints per move, the stutter users saw with the pointer inside the plot.
  const hasPointerEvents = typeof window.onpointerdown !== 'undefined'
    || Object.prototype.hasOwnProperty.call(window, 'onpointermove');
  let hoverX = 0, hoverY = 0, hoverCtrl = false, hoverPending = false;
  const runCanvasHover = () => {
    if (!hoverPending) return;
    hoverPending = false;
    // Same conversion as canvasX/canvasY: the pointer is in screen px, the plot in
    // content-box px; borders and the element offset must come out first.
    const rect = canvas.getBoundingClientRect();
    const ui = getUiScale();
    const borderX = (parseFloat(getComputedStyle(canvas).borderLeftWidth) || 0) * ui;
    const borderY = (parseFloat(getComputedStyle(canvas).borderTopWidth) || 0) * ui;
    const boxX = Math.max(1, rect.width - 2 * borderX);
    const boxY = Math.max(1, rect.height - 2 * borderY);
    const x = (hoverX - rect.left - borderX) * (S.W / boxX);
    const y = (hoverY - rect.top - borderY) * (S.H / boxY);
    batchRender(() => {
      updateCanvasHover(x, y, hoverCtrl, S.W / boxX, boxX / S.W, boxY / S.H);
      publishCursor(x, y);
    }, true);
  };
  const queueCanvasHover = (e: MouseEvent) => {
    hoverX = e.clientX;
    hoverY = e.clientY;
    hoverCtrl = e.ctrlKey;
    if (hoverPending) return;
    hoverPending = true;
    window.requestAnimationFrame(runCanvasHover);
  };
  canvas.addEventListener('pointermove', queueCanvasHover);
  // Browsers deliver pointermove wherever pointer events exist; the compatibility mousemove
  // path only serves environments without them (and tests that synthesize bare mousemove).
  canvas.addEventListener('mousemove', (e) => {
    if (!hasPointerEvents) queueCanvasHover(e);
  });
  // Cursor readout: publish the drawn bin under the pointer while the pointer is inside the
  // plot. Only a change of bin repaints, and the coalesced hover frame above has already
  // scheduled that paint when the locate/cursor work changed anything.
  let cursorIdx: number | null = null;
  const publishCursor = (x: number, y: number) => {
    if (S.viewMode === 'harm' || S.viewMode === 'pnm') {
      if (cursorIdx !== null) { cursorIdx = null; S.setPlotCursorIdx(null); requestRender(); }
      return;
    }
    const pr = plotRectPub();
    const powers = getDisplayPowers();
    const inside = x >= pr.x && x <= pr.x + pr.w && y >= pr.y && y <= pr.y + pr.h;
    const idx = inside && powers && powers.length > 1 ? nearestIdxAtX(x, powers.length) : null;
    if (idx === cursorIdx) return;
    cursorIdx = idx;
    S.setPlotCursorIdx(idx);
    requestRender();
  };
  const clearCanvasHover = () => {
    hoverPending = false;
    setSdrHoverFrequency(null);
    publishCursor(-1e9, -1e9);
    if (canvasPointerId === null) {
      setFilterHover(null);
      canvas.removeAttribute('title');
      cancelSdrLocate();
    }
  };
  canvas.addEventListener('pointerleave', clearCanvasHover);
  canvas.addEventListener('mouseleave', clearCanvasHover);

  const waterfall = document.getElementById('waterfall') as HTMLCanvasElement | null;
  const waterfallFilterSurface = (): FilterSurface | undefined => {
    const view = sdrSpectrumWindow();
    if (!waterfall || !view) return;
    const rect = waterfall.getBoundingClientRect();
    return { plot: { x: 0, y: 0, w: plotRectPub().w, h: rect.height / getUiScale() },
      width: plotRectPub().w, view };
  };
  waterfall?.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || canvasPointerId !== null
      || currentGraphMode() !== 'sdr' || !S.deviceConnected) return;
    waterfall.focus({ preventScroll: true });
    const rect = waterfall.getBoundingClientRect(), plot = plotRectPub();
    if (!(rect.width > 0 && rect.height > 0)) return;
    revealWaterfallPassband();
    const zoom = isSpectrumZoomOn();
    const surface = waterfallFilterSurface();
    const localX = (event.clientX - rect.left) / rect.width * plot.w;
    const localY = (event.clientY - rect.top) / getUiScale();
    const edge = surface ? updateFilterHover(localX, localY, 8 * plot.w / rect.width, surface) : null;
    const filter = edge && startFilterDrag(edge, event.pointerId, localX, surface);
    const gesture: CanvasGesture = { surface: waterfall, owner: zoom ? 'zoom' : 'tune', sdr: true,
      mode: 'sdr', demod: sdrDemod.get(), zoom, zoomEpoch: zoomEnabled.epoch,
      x0: 0, clientX0: event.clientX, clientY0: event.clientY, moved: false, marquee: false, shift: event.shiftKey };
    if (filter) gesture.owner = 'filter';
    const { x, y } = gesturePoint(event, gesture);
    if (!filter && (x < plot.x || x > plot.x + plot.w || y < plot.y || y > plot.y + plot.h)) return;
    gesture.x0 = x;
    setSdrHoverFrequency(null); setFilterHover(null); cancelReceiverFocus();
    if (filter) {
      cancelSdrLocate(); waterfall.style.cursor = 'ew-resize'; waterfall.title = t('sdr_passband_edge_tip');
    } else beginSdrLocateClick(x, y, plot.w / rect.width);
    canvasGesture = gesture; canvasPointerId = event.pointerId; S.setDragging(true);
    waterfall.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  });
  let wfHoverPending = false, wfX = 0, wfY = 0;
  const updateWaterfallHover = () => {
    if (!wfHoverPending || !waterfall) return;
    wfHoverPending = false;
    if (canvasPointerId !== null) return;
    const rect = waterfall.getBoundingClientRect(), plot = plotRectPub();
    const inside = wfX >= rect.left && wfX <= rect.right && wfY >= rect.top && wfY <= rect.bottom;
    if (!inside || !(rect.width > 0 && rect.height > 0)) { clearWaterfallHover(); return; }
    const x = plot.x + (wfX - rect.left) / rect.width * plot.w;
    const y = plot.y + plot.h / 2;
    publishCursor(x, y);
    if (currentGraphMode() === 'sdr') {
      revealWaterfallPassband();
      const surface = waterfallFilterSurface();
      const edge = surface ? updateFilterHover(x - plot.x, (wfY - rect.top) / getUiScale(), 8 * plot.w / rect.width, surface) : null;
      waterfall.style.cursor = edge ? 'ew-resize' : '';
      if (edge) waterfall.title = t('sdr_passband_edge_tip'); else waterfall.removeAttribute('title');
      if (edge) { setSdrHoverFrequency(null); cancelSdrLocate(); return; }
      updateSdrLocateHover(x, y, plot.w / rect.width);
      setSdrHoverFrequency(spectrumFreqAtX(x));
    } else { setSdrHoverFrequency(null); cancelSdrLocate(); }
  };
  const queueWaterfallHover = (event: MouseEvent) => {
    wfX = event.clientX; wfY = event.clientY;
    if (wfHoverPending) return;
    wfHoverPending = true; window.requestAnimationFrame(() => batchRender(updateWaterfallHover, true));
  };
  const clearWaterfallHover = () => {
    wfHoverPending = false;
    publishCursor(-1e9, -1e9);
    setSdrHoverFrequency(null); cancelSdrLocate();
    if (canvasPointerId === null) {
      setFilterHover(null);
      if (waterfall) { waterfall.style.cursor = ''; waterfall.removeAttribute('title'); }
    }
  };
  waterfall?.addEventListener('pointermove', queueWaterfallHover);
  waterfall?.addEventListener('mousemove', event => { if (!hasPointerEvents) queueWaterfallHover(event as MouseEvent); });
  waterfall?.addEventListener('pointerleave', clearWaterfallHover);
  waterfall?.addEventListener('mouseleave', clearWaterfallHover);

  // Wheel on an axis band zooms that axis (span on the frequency row, dB/div on the level
  // labels); inside the plot the wheel zooms the DISPLAY view while the toggle is On
  // (Ctrl/Cmd stays browser zoom), and stays page scrolling otherwise.
  canvas.addEventListener('wheel', (e) => {
    // Touchpad pinch arrives as Ctrl+wheel. Inside the plot the modifier already means
    // browser zoom; an axis band must obey the same rule — without this the pinch over the
    // frequency row accumulated a device window change and committed it (a retune the user
    // never asked for).
    if (e.ctrlKey || e.metaKey || canvasPointerId !== null) return;
    const pr = plotRectPub();
    const x = canvasX(e, canvas);
    const y = canvasY(e, canvas);
    const band = axisBandFor(x, y, pr);
    if (band) {
      cancelSdrLocate();
      if (band === 'x' && isSpectrumZoomOn()) {
        resetViewForDeviceGesture();
        syncSpectrumZoomUi();
      }
      e.preventDefault();
      axisWheel(band, e.deltaY, x, y, pr);
      return;
    }
    if (isSpectrumZoomOn() && !e.ctrlKey && !e.metaKey
        && y >= pr.y && y <= pr.y + pr.h
        && spectrumWheelZoom(e.deltaY, x, minSpanHz(S.freqArray))) {
      e.preventDefault();
      cancelSdrLocate();
      syncSpectrumZoomUi();
      requestRender();
    }
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Control' && canvasPointerId === null) {
      cancelSdrLocate();
      setFilterHover(null);
      canvas.removeAttribute('title');
    }
    if (e.key === 'Escape') {
      setFilterHover(null);
      canvas.removeAttribute('title');
    }
    if (e.key === 'Escape' && canvasPointerId !== null) {
      cancelSdrCanvasGesture();
      canvas.style.cursor = '';
      e.preventDefault();
    }
  });
  window.addEventListener('pointercancel', (e) => {
    if (e.pointerId === canvasPointerId) cancelSdrCanvasGesture();
  });
  canvas.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === canvasPointerId) cancelSdrCanvasGesture();
  });
  waterfall?.addEventListener('lostpointercapture', event => {
    if (event.pointerId === canvasPointerId) cancelSdrCanvasGesture();
  });
  let allowKeyRepeat = true;
  const stopKeyboardTune = () => {
    clearCanvasHover(); clearWaterfallHover();
    allowKeyRepeat = false;
    stopSdrTuneRepeat();
    cancelSdrCanvasGesture();
    canvas.style.cursor = '';
  };
  window.addEventListener('blur', stopKeyboardTune);
  window.addEventListener('pagehide', () => { nativeChannelsStarting = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopKeyboardTune(); });

  // Keyboard / trackpad-only operation (no mouse required).
  document.addEventListener('keydown', (e) => {
    if (deviceMode.get() === 'server' || isKeypadOpen()) return;
    if (e.defaultPrevented || e.altKey || e.metaKey || e.isComposing
        || (e.ctrlKey && e.shiftKey) || canvasPointerId !== null || document.hidden) return;
    const el = document.activeElement as HTMLElement | null;
    const graphModeNow = currentGraphMode();
    if (graphModeNow !== 'sdr') {
      if (S.viewMode === 'harm' || S.viewMode === 'pnm') return;
      if (el?.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"]),[role="dialog"],.keypad,#zoom-overview-box')) return;
      if (!e.ctrlKey && !e.shiftKey && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        if (!e.repeat) selectMarker(Number(e.key));
        e.preventDefault(); return;
      }
      if (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'p') {
        if (!e.repeat) activeMarkerPeak();
        e.preventDefault(); return;
      }
      if (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'm') {
        if (!e.repeat) toggleActiveMarkerTracking();
        e.preventDefault(); return;
      }
      if (!e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const active = S.markers.find(m => m.id === S.activeMkrId);
        if (active?.enabled && active.mode !== 'OFF') {
          const step = e.shiftKey ? 10 : 1;
          nudgeActiveMarker(e.key === 'ArrowLeft' ? -step : step);
          e.preventDefault();
        }
      }
      return;
    }
    if (e.key === '?' && !e.ctrlKey && !el?.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"])')) {
      if (!e.repeat) toggleSdrHelp();
      e.preventDefault(); return;
    }
    if (el?.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"]),[role="dialog"],.keypad,#zoom-overview-box')) return;
    if (!e.ctrlKey && !e.shiftKey && ['a', 'l', 'r', 'i', 'v'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.repeat) return;
      const key = e.key.toLowerCase();
      if (key === 'v') void import('./nativeWorkbench').then(module => module.toggleNativeChannelOverview())
        .catch(error => postRefNotice(String(error.message ?? error), 5000));
      else {
        const action = ({ a: 'add', l: 'listen', r: 'audio', i: 'iq' } as Record<string, SdrQuickChannelAction>)[key];
        void import('./nativeWorkbench').then(module => module.addCurrentSdrChannel(action))
          .then(message => { if (message) postRefNotice(message, 3000); })
          .catch(error => postRefNotice(String(error.message ?? error), 5000));
      }
      return;
    }
    if (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'h') {
      if (!e.repeat) toggleSdrPassband();
      e.preventDefault();
      return;
    }
    const arrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    if (el?.tagName === 'BUTTON' && !arrow) return;
    if ((e.ctrlKey || e.shiftKey) && !arrow) return;
    if (e.repeat && !allowKeyRepeat) return;
    if (!e.repeat) allowKeyRepeat = true;
    const step = currentSdrStepHz(e.ctrlKey ? 'fine' : e.shiftKey ? 'coarse' : 'normal');
    let handled = true;
    if (e.key === 'ArrowLeft') sdrTuneBy(-step);
    else if (e.key === 'ArrowRight') sdrTuneBy(step);
    else if (e.key === 'ArrowUp') sdrNudgeVolume(0.05);
    else if (e.key === 'ArrowDown') sdrNudgeVolume(-0.05);
    else if (e.key === 'PageUp') sdrCycleIfbw(1);
    else if (e.key === 'PageDown') sdrCycleIfbw(-1);
    else if (e.key === 'm' || e.key === 'M') sdrCycleDemod();
    else if (e.key === ' ') toggleSdrAudio();
    else handled = false;
    if (handled) e.preventDefault();
  });
}

// ── SDR keyboard helpers ──
// Filter keyboard choices use the current mode's presets.

function toggleSdrPassband(): void {
  cancelSdrCanvasGesture();
  setSdrHoverFrequency(null);
  sdrPassbandVisible.set(!sdrPassbandVisible.get());
  requestRender();
}

function sdrTuneBy(dHz: number) {
  const center = sdrCenterHz.get();
  const span = sdrSpanHz.get();
  if (!(center > 0) || !(span > 0)) return;
  const f = Math.max(S.FREQ_MIN, center - span / 2,
    Math.min(S.FREQ_MAX, center + span / 2, (sdrListenHz.get() || center) + dHz));
  centerTuneRequest = null;
  requestSdrTune(f);
}

function sdrCycleIfbw(dir: number) {
  const spec = filterSpec(sdrDemod.get());
  if (!spec.editable) return;
  const cur = sdrIfbw.get();
  const choices = spec.presets;
  const next = dir > 0 ? choices.find(v => v > cur) : [...choices].reverse().find(v => v < cur);
  if (next != null) selectSdrIfbw(next);
}

function sdrCycleDemod() {
  // The cycle is the registry's list (analog then digital), not a copy of it: a mode added to the
  // DSP appears here without another edit.
  const modes = availableSdrModeIds();
  if (modes.length === 0) return;                 // manifest not loaded yet: keep the current mode
  const current = sdrDemod.get();
  const index = modes.indexOf(current);
  selectSdrDemod(modes[(index + 1) % modes.length]);
}

function sdrNudgeVolume(dv: number) {
  // `|| 0.8` here had the same defect as the slider's: at 0 the nudge started from 0.8 again.
  const from = Number.isFinite(sdrVolume.get()) ? sdrVolume.get() : 0.8;
  const next = Math.max(0, Math.min(2, from + dv));
  sdrVolume.set(next);
  const inp = document.getElementById('input-sdr-volume') as HTMLInputElement | null;
  if (inp) inp.value = String(next);
  applySdrDemod();
}
import { plotRect as plotRectPub, nearestIdxAtX, markerX, getY } from '../render/plot';
import { exitMeasMode as exitMeasModePub } from './measure';
import { displayUnit, smoothBins } from './displayState';
import { peakListVisible } from './measurePrefs';
import { spanStepAuto } from './swpState';

// ── Re-exports for the rest of the app ──
// The panel modules own these actions; the previous public surface (everything imported
// from ui/controls) is kept so no caller had to change (report finding P1-5).
export {
  applyCenterSpan, applyFullSpan, applyStartStop, markFrequencyDirty, resetSpanStepAuto,
  stepSwpSpan, syncFrequencyEditorStatus, syncSwpSpanStep, updateCustomSpanStep,
} from './panels/frequency';
export { applyPoints, applyRBW, applyVBW, setFrameDetector, setPointsStrategy, setSpurMode, setTraceAlign, setWindow } from './panels/resolution';
export {
  applyRta, clearRtaAccum, restoreRtaDensityCfg, rtaSpanFull, rtaSpanStep, setRtaBins, setRtaDensSource, setRtaHalflife,
} from './panels/rta';
export {
  activeMarkerPeak, activeMarkerValley, autoTrackMarker, markerToCenter, placeMarkerFromX,
  selectMarker, syncMarkerTrackingToggle, toggleActiveMarkerTracking, toggleMarkersAll,
  updateMarkersAllBtn,
} from './panels/markers';
export {
  adjustRefLevel, refStepDbm, setAmp, setOffset, setRefAuto, setRefClock, setRefLevel,
  setScale, syncRefClockStatus, syncScaleButtons, toggleGapFill, toggleRefClkOut,
} from './panels/refAmp';
export {
  resetWf, setSweepSpeed, syncSweepInput, toggleWaterfall, toggleWfPause,
} from './panels/waterfall';
export { closeGnssDetail, fillGnssDetail } from './panels/gnss';
export { syncToggleIcons, syncToggleTexts, toggleAllGroups, toggleGroup } from './panels/groups';
export { commitUnitField } from './panels/commit';
export { currentGraphMode };
