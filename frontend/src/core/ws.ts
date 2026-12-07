import { acceptScanStatus } from '../ui/sdrScan';
import { syncSelectValue } from '../ui/selectControl';
// WebSocket protocol layer + STATUS handling
import { requestRender, requestStreamRender, streamRenderInterval } from '../render/redraw';
import { updateFreqUIInputs } from '../ui/freqInputs';
import * as S from './store';
import { decodeFrame, type FreqFrame } from './frames';
import { t, hasKey } from './i18n';
import { updateInfoBar } from '../render/infobar';
import {
  fillGnssDetail,
  syncGraphModeStatus,
  supersedeSdrEntryReplay,
  setGraphMode,
  releaseGraphModePending,
  syncPresetStatus, rejectPresetRequest,
  rejectSdrRadiofaxRequest,
  rejectSdrAmSyncRequest,
  rejectSdrAgcRequest,
  rejectSdrFilterRequest,
  rejectSdrCenterTune,
  disconnectSdrSession,
  syncScaleButtons,
  syncSwpSpanStep,
  syncSdrPanel,
  currentGraphMode,
} from '../ui/controls';
import { rejectSdrTuneRequest } from '../ui/sdrTuneRequest';
import { observeCarrierSpectrum, resetCarrierEvidence } from '../dsp/carrierSnap';
import { invalidateAllTraces, processTraces } from '../dsp/traces';
import { syncAvgUI, showNormalizeClearedHint } from '../ui/traceOps';
import { accumulateTrace } from '../dsp/accumulator';
import { pushSpectrumRow } from '../render/waterfall';
import { sampleSwpWaterfall } from '../ui/panels/waterfall';
import { onCommandSent, publishCommandReply, send, setWS } from './wsSend';
import { premiumRefClockLabel, refreshRefClockHint } from './refclock';
import { retrackMarkers } from './markerCommon';
import { confirmTriggerMetadata, noteFrameArrived, onTriggerReset, prepareTriggerFrame, resetTriggerConnection } from '../ui/triggerEvents';
import { confirmTriggerFromStatus, rejectTriggerEdit, triggerMode } from '../ui/triggerState';
import { evaluateSwpTrigger } from '../ui/swpTrigger';
import { onHarmResult } from '../meas/harmonic';
import { onPnmResult } from '../meas/phaseNoise';
import { confirmMeasurementSession, endMeasurementSessions } from '../meas/session';
import { plausibleSpectrum } from '../dsp/stats';
import { advanceDensity, advancePacketDensity } from '../dsp/rtaDensity';
import { alignToDisplayWindow, sameFrequencyGrid } from '../dsp/grid';
import { displayRefDiverges, getAbsoluteDisplayRef, getDisplayRef, rawToDisplayRef, resetDisplayRefMode, setDisplayRef, noteDisplayRefReport } from '../ui/displayRef';
import { updateTrackingMarkers } from '../dsp/markerTracking';
import { confirmRefLevel, refLevel } from '../ui/refState';
import { maybeRequestSdrFit, noteSdrRefState, noteTraceObservation, requestSdrEntryFit, resetAutoScaleState, syncAutoScaleStatus }
  from '../ui/refAutoScale';
import { spanHz, swpCenterHz } from '../ui/freqState';
import {
  rbwMode, vbwMode, currentPoints, currentSpur,
  frameDetector, traceAlign, pointsStrategy,
} from '../ui/swpState';
import { rtaAmpBins, rtaDensSource, rtaDensLayers, rtaHalflife, waterfallOn, wfPaused } from '../ui/waterfallState';
import { displayOffset } from '../ui/displayState';
import { getCapture, resetViewport, sameSpan, setCapture } from '../ui/spectrumViewport';
import { confirmSdrChannelRegistry, confirmSdrReceiverError, failSdrReceiver, sdrIqStats } from '../sdr/iqStream';
import { rejectAmpRequest, resetAmpIntents, syncAmpStatus } from '../ui/ampState';
import { rejectManualRef, syncLevelAvailability, syncRefClockStatus, rejectRefClockRequest, resetRefClockIntent } from '../ui/panels/refAmp';
import { confirmFrequencyStatus, rejectFrequencyCommit, resetFrequencyEditors } from '../ui/panels/frequency';
import { confirmResolutionStatus, rejectResolutionCommit, resetResolutionEditors } from '../ui/panels/resolution';
import { syncSweepStatus, rejectSweepRequest, resetSweepEditor } from '../ui/panels/waterfall';
import { acceptRtaAxisFrame, rejectRtaAxisTransition, resetRtaAxisTransition } from '../ui/panels/rta';
import { sdrCenterHz, sdrDecimate } from '../ui/sdrState';
import { deviceMode } from '../ui/graphMode';
import { rejectServerCommand, setServerConnection, syncServerStatus } from '../ui/serverMode';
import { confirmAxisRef, previewCaptureWindow, rejectAxisRef, rejectSdrAxisWindow, resetAxisPreview } from '../ui/axisDrag';

function localizedError(msg: any): string {
  const code = String(msg?.code || '');
  const params: Record<string, string | number> = { ...(msg?.params || {}) };
  if (params.session) {
    params.session = t(String(params.session) === 'pnm' ? 'phase_noise' : 'harmonic');
  }
  const key = code ? `err_${code}` : '';
  const text = key && hasKey(key) ? t(key, params) : (msg?.msg || t('err_command'));
  return `${t('alert_device')}: ${text}`;
}

type SentCommand = { sequence: number; command: Readonly<Record<string, unknown>>; recovered?: boolean };
const pendingCommands = new Map<unknown, SentCommand>();
let commandSequence = 0;
let commandFailure: { sequence: number; scope: string; text: string } | null = null;

function recoveryScope(command: Readonly<Record<string, unknown>>): string {
  const cmd = String(command.cmd);
  const channel = command.channel ?? 1;
  if (cmd === 'SET_SDR' || cmd === 'SET_SDR_TUNE'
      || (cmd === 'SET_SDR_CHANNEL' && ('freq' in command || 'listen' in command))) {
    return `sdr-frequency:${cmd === 'SET_SDR_CHANNEL' ? channel : 1}`;
  }
  if (cmd === 'SET_SDR_CHANNEL') {
    const fields = Object.keys(command).filter(key => key !== 'cmd' && key !== 'channel' && key !== 'request_id').sort();
    return `${cmd}:${channel}:${fields.join(',')}`;
  }
  return cmd;
}

function takeCommandReply(reply: Readonly<Record<string, unknown>>): SentCommand | undefined {
  const sent = pendingCommands.get(reply.request_id);
  if (!sent || sent.command.cmd !== reply.response_to) return;
  pendingCommands.delete(reply.request_id);
  return sent;
}

function reportCommandError(reply: Readonly<Record<string, unknown>>) {
  const sent = takeCommandReply(reply);
  if (sent?.recovered) return;
  // Late failures must not replace a diagnostic from a newer request.
  if (sent && commandFailure && sent.sequence < commandFailure.sequence) return;
  const text = localizedError(reply);
  commandFailure = typeof reply.response_to === 'string' ? {
    sequence: sent?.sequence ?? commandSequence,
    scope: recoveryScope(sent?.command ?? { cmd: reply.response_to }), text,
  } : null;
  S.setStatusError(text);
}

function confirmCommandRecovery(reply: Readonly<Record<string, unknown>>) {
  const sent = takeCommandReply(reply);
  if (!sent) return;
  const cmd = sent.command.cmd;
  const scope = recoveryScope(sent.command);
  // Keep recovery evidence on still-pending older requests, even when there is
  // no visible failure yet. Their delayed ERROR cannot undo confirmed recovery.
  for (const pending of pendingCommands.values()) {
    if (pending.sequence < sent.sequence && (cmd === 'SET_MODE' || cmd === 'CONNECT'
        || recoveryScope(pending.command) === scope)) pending.recovered = true;
  }
  if (!commandFailure || sent.sequence <= commandFailure.sequence) return;
  if (cmd !== 'SET_MODE' && cmd !== 'CONNECT'
      && recoveryScope(sent.command) !== commandFailure.scope) return;
  if (S.statusError === commandFailure.text) S.setStatusError(null);
  commandFailure = null;
}

let ws: WebSocket | null = null;
let reconnectTimer: number | null = null;
let reconnectDelay = 1000;
let statusVersion = -1;
let confirmedModeKnown = false;
let lastSwpFreqVersion = -1;
let pendingSwpFreq: { frame: FreqFrame; waitFor: 'mode' | 'power' } | null = null;
let swpHoldTraceDirty = false;
let lastRtaProcess = 0;
let rtaFrames = 0;
let lastInfoPts = -1;
let lastSdrWindowKey = '';
let lastRtaInfoAt = 0;
let sdrTransition: { center: number; decimate: number; version: number } | null = null;

// Only spectrum arrivals use this trailing throttle; UI redraws remain synchronous.
const SPECTRUM_INTERVAL = 1000 / 30;
const RTA_DISPLAY_SHARE = .3;
const BACKGROUND_SPECTRUM_INTERVAL = 1000;
let spectrumTimer: number | null = null;
let pendingSpectrumWork: (() => void) | null = null;
let lastSpectrumDraw = -Infinity;

function cancelSpectrumWork() {
  if (spectrumTimer !== null) window.clearTimeout(spectrumTimer);
  spectrumTimer = null;
  pendingSpectrumWork = null;
}

function drawSpectrumFrame(immediate = false) {
  const first = lastSpectrumDraw === -Infinity;
  lastSpectrumDraw = performance.now();
  // First/changed-axis frames and trigger captures must replace the old view
  // synchronously. Only ordinary arrivals share the display budget.
  if (immediate || first) requestRender(); else requestStreamRender();
}

function scheduleSpectrumWork(work: () => void, immediate = false, packetDensity = false) {
  const mode = currentGraphMode(), view = S.viewMode, owner = deviceMode.get();
  // Rejected settling packets still consume a processing slot without a draw.
  const lastWork = mode === 'rta' || mode === 'sdr' ? Math.max(lastSpectrumDraw, lastRtaProcess) : lastSpectrumDraw;
  const center = sdrCenterHz.get(), decimate = sdrDecimate.get(), version = S.configVersion;
  const guardedWork = () => {
    if (currentGraphMode() !== mode || S.viewMode !== view || deviceMode.get() !== owner) return;
    if (S.configVersion !== version) return;
    if (mode === 'sdr' && (sdrCenterHz.get() !== center || sdrDecimate.get() !== decimate)) return;
    work();
  };
  // Preparing density/trace history at 30 Hz while painting at 10–15 Hz spends
  // CPU on superseded display frames. Use the same deadline as painting. Armed
  // triggers still admit synchronously; receiver IQ/audio/decodes are separate.
  const interval = document.hidden && !S.trigArmed ? BACKGROUND_SPECTRUM_INTERVAL
    : Math.max(SPECTRUM_INTERVAL, streamRenderInterval(packetDensity ? RTA_DISPLAY_SHARE : undefined));
  // Keep armed trigger admission immediate; background display snapshots only
  // need the newest packet. Audio, decode and backend recording keep their clocks.
  if (immediate && (!document.hidden || S.trigArmed) || performance.now() - lastWork >= interval) {
    cancelSpectrumWork();
    guardedWork();
    return;
  }
  pendingSpectrumWork = guardedWork;
  if (spectrumTimer !== null) return;
  spectrumTimer = window.setTimeout(() => {
    const latest = pendingSpectrumWork;
    spectrumTimer = null;
    pendingSpectrumWork = null;
    latest?.();
  }, Math.ceil(interval - (performance.now() - lastWork)));
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && pendingSpectrumWork) {
    const work = pendingSpectrumWork; cancelSpectrumWork(); work();
  }
}, true);

onTriggerReset(cancelSpectrumWork);
onCommandSent(command => {
  supersedeSdrEntryReplay(command);
  if (command.cmd === 'SET_MODE') initialModeSync = false;
  if (command.cmd !== 'STATUS') {
    pendingCommands.set(command.request_id, { sequence: ++commandSequence, command });
    // Missing replies cannot grow this ledger indefinitely. Evicted/unknown ACKs
    // conservatively retain the diagnostic because their ordering is unproven.
    if (pendingCommands.size > 256) pendingCommands.delete(pendingCommands.keys().next().value);
  }
  if (command.cmd === 'SET_MODE' || command.cmd === 'SET_PRESET'
      || command.cmd === 'SET_RTA' || command.cmd === 'SET_SDR'
      || command.cmd === 'SET_TRIGGER') cancelSpectrumWork();
});


// Restore the graph preference once, after learning whether Server owns the device.
let initialModeSync = false;
let firstConnect = true;
let nativeSdrDisplayReady = false;

function scheduleReconnect() {
  if (reconnectTimer !== null) return;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    connectWS();
  }, reconnectDelay);
  reconnectDelay = Math.min(10000, reconnectDelay * 2);
}

// Unusable frames are expected for a moment after a reconfiguration; dropping them for ever
// leaves a blank canvas with no explanation, so the drop is bounded and reported.
const RTA_BAD_MAX_FRAMES = 20;
const RTA_BAD_MAX_MS = 300;
let rtaBadFirst = 0;
let rtaBadCount = 0;

let lastOverflowWarning = false;
// The canvas repaint for a link change is driven here, not by the frame loop: a disconnected
// device sends no frames, so the warning would otherwise never be drawn (same rule as -12).
let lastDisconnected = false;

export function connectWS() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  cancelSpectrumWork();
  lastSpectrumDraw = -Infinity;
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  // The display connection carries neither audio nor IQ: SDR playback has its own `?audio=1`
  // socket inside the audio worker and the DSP has its own `?iq=1` socket inside the IQ
  // worker, so a busy main thread cannot starve either of them - and the display socket never
  // pays for a stream it does not render.
  const params = new URLSearchParams();
  params.set('noaudio', '1');
  params.set('noiq', '1');
  ws = new WebSocket(`${protocol}//${location.host}/ws?${params.toString()}`);
  setWS(ws);   // Key: all commands (send) go through the unified wsSend exit, must be initialized
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    lastSdrWindowKey = '';
    cancelSpectrumWork();
    lastSpectrumDraw = -Infinity;
    statusVersion = -1;
    confirmedModeKnown = false;
    lastSwpFreqVersion = -1;
    pendingSwpFreq = null;
    swpHoldTraceDirty = false;
    lastInfoPts = -1;
    if (firstConnect) { firstConnect = false; initialModeSync = true; }
    reconnectDelay = 1000;
    setServerConnection(true);
    S.setFreqVersion(-1);
    S.setRtaData(null);
    S.setRtaDensity2d(null);
    resetRtaAxisTransition();
    send({ cmd: 'STATUS' });
  };
  ws.onerror = () => ws?.close();
  ws.onclose = () => {
    acceptScanStatus({ connected: false });
    nativeSdrDisplayReady = false;
    setServerConnection(false);
    pendingCommands.clear();
    cancelSpectrumWork();
    endMeasurementSessions();
    S.setDeviceConnected(false);
    S.setFreqVersion(-1);
    S.setLastMeasKey('');
    invalidateAllTraces();
    lastSwpFreqVersion = -1;
    pendingSwpFreq = null;
    swpHoldTraceDirty = false;
    disconnectSdrSession();
    resetTriggerConnection();
    releaseGraphModePending();
    resetDisplayRefMode();
    resetAxisPreview();
    resetAutoScaleState();
    resetRtaAxisTransition();
    resetFrequencyEditors();
    resetResolutionEditors();
    resetSweepEditor();
    resetRefClockIntent();
    resetAmpIntents();
    updateInfoBar();
    setWS(null);
    ws = null;
    scheduleReconnect();
  };
  ws.onmessage = (event: MessageEvent) => {
    if (typeof event.data === 'string') {
      try {
        const msg = JSON.parse(event.data as string);
        publishCommandReply(msg);
        if (msg.cmd === 'STATUS') { confirmMeasurementSession(msg); updateStatus(msg); }
        else if (msg.cmd === 'HARM') onHarmResult(msg.list, msg.session_id);
        else if (msg.cmd === 'PNM') onPnmResult(msg);
        else if (msg.cmd === 'RECEIVER_ERROR' || (msg.cmd === 'ERROR'
            && (msg.code === 'receiver_failed' || msg.code === 'receiver_retiring'))) {
          failSdrReceiver(String(msg.error || msg.msg || t('receiver_failed')));
          takeCommandReply(msg);
          if (msg.cmd === 'ERROR') {
            rejectServerCommand(msg);
            rejectSdrAgcRequest(msg.response_to, msg.request_id);
            rejectSdrAmSyncRequest(msg.response_to, msg.request_id);
            rejectSdrRadiofaxRequest(msg.response_to, msg.request_id);
            rejectSdrFilterRequest(msg.response_to, msg.request_id, true);
            rejectSdrTuneRequest(msg.response_to, msg.request_id);
            rejectSdrCenterTune(msg.response_to, msg.request_id);
            rejectSdrAxisWindow(msg.response_to, msg.request_id);
            if (msg.response_to === 'SET_MODE') releaseGraphModePending();
          } else rejectSdrFilterRequest(undefined, undefined, true);
        }
        else if (msg.cmd === 'ERROR') {
          reportCommandError(msg);
          releaseGraphModePending();
          rejectServerCommand(msg);
          if (msg.response_to === 'SET_TRIGGER') rejectTriggerEdit();
          if (msg.response_to === 'SET_REF') { rejectAxisRef(); rejectManualRef(); }
          rejectFrequencyCommit(msg.response_to, msg.request_id);
          rejectResolutionCommit(msg.response_to, msg.request_id);
          rejectRtaAxisTransition(msg.response_to, msg.request_id);
          rejectSdrAxisWindow(msg.response_to, msg.request_id);
          if (msg.response_to === 'SET_SWEEP') rejectSweepRequest(msg.request_id);
          rejectRefClockRequest(msg.response_to, msg.request_id);
          rejectAmpRequest(msg.response_to, msg.request_id);
          rejectPresetRequest(msg.response_to, msg.request_id);
          rejectSdrAgcRequest(msg.response_to, msg.request_id);
          rejectSdrAmSyncRequest(msg.response_to, msg.request_id);
          rejectSdrRadiofaxRequest(msg.response_to, msg.request_id);
          rejectSdrFilterRequest(msg.response_to, msg.request_id);
          rejectSdrTuneRequest(msg.response_to, msg.request_id);
          rejectSdrCenterTune(msg.response_to, msg.request_id);
        }
      } catch (error) {
        console.error('Invalid WebSocket JSON message', error);
      }
      return;
    }
    if (!(event.data instanceof ArrayBuffer)) return;
    const frame = decodeFrame(event.data);
    // Raw IQ has its own connection and cannot feed the spectrum renderer.
    if (frame === null || frame.kind === 'baseband') return;
    const { points } = frame;
    if (frame.kind !== 'rta' && frame.sweepMs > 0 && frame.sweepMs !== S.sweepMs) {
      S.setSweepMs(frame.sweepMs);
      updateInfoBar();
    }
    if (points < 2) return;
    if (frame.kind === 'rta') {
      if (confirmedModeKnown && !S.rtaMode) return;
      if (S.rtaData && frame.version < S.rtaData.ver) return;
      if (!acceptRtaAxisFrame(frame.version, frame.startHz, frame.stopHz)) return;
      const captureFrame = triggerMode() === 'rta' ? prepareTriggerFrame(frame.trigger) : 'continue';
      if (captureFrame === 'ignore') return;
      // RTA frame layout lives in core/frames.ts (magic + ver + pts + wfLen + maxD +
      // startHz, then freq(f8) + spec(f4) + wfRow(u2) + stopHz(f8)); the decoder has
      // already validated every length, so nothing here has to re-derive strides.
      const { version: ver, maxDensity, startHz, stopHz } = frame;
      const capFreq = frame.freq;
      const capSpec = frame.spec;
      const pts = frame.points;
      // Keep native Hz and levels; uncovered display edges are left empty by the renderer.
      const aligned = alignToDisplayWindow(capFreq, capSpec, startHz, stopHz);
      const { shifted } = aligned;
      const previous = S.rtaData;
      const sameGrid = !!previous && sameFrequencyGrid(previous.freq, aligned.freq);
      // Copy retained views so a frozen trace can release the full DENS packet.
      const freq = frame.packet
        ? (sameGrid ? previous!.freq : new Float64Array(aligned.freq))
        : aligned.freq;
      const spec = frame.packet ? new Float32Array(aligned.spec) : aligned.spec;
      const wfRow = frame.packet ? new Uint16Array(frame.wfRow) : frame.wfRow;
      const geometryChanged = !previous || previous.ver !== ver
        || Math.abs(startHz - previous.startHz) > 0.5
        || Math.abs(stopHz - previous.stopHz) > 0.5
        || !sameGrid;
      if (currentGraphMode() === 'sdr' && (sdrCenterHz.pending() || sdrDecimate.pending())) {
        const center = sdrCenterHz.get(), decimate = sdrDecimate.get();
        if (!sdrTransition || sdrTransition.center !== center || sdrTransition.decimate !== decimate) {
          sdrTransition = { center, decimate, version: previous?.ver ?? -1 };
        }
        if (ver <= sdrTransition.version) return;
      } else sdrTransition = null;
      const processAt = performance.now();
      const packetDensity = !S.sdrMode && !!frame.packet && rtaDensSource.get() === 'live';
      if (packetDensity) {
        if (captureFrame === 'first') S.setRtaDensity2d(null);
        S.setRtaDensity2d(document.hidden || rtaDensLayers.get() === 'trace' ? null
          : advancePacketDensity(S.rtaDensity2d, frame.packet!, spec, freq,
            rtaAmpBins.get(), rtaHalflife.get(), ver, processAt));
      }
      // The first packet of a new capture must replace both layers immediately.
      const immediate = geometryChanged || captureFrame === 'first' || S.trigArmed;
      const processRtaFrame = () => {
        // Axis or trigger admission can change while a normal packet waits for its deadline.
        if (!acceptRtaAxisFrame(ver, startHz, stopHz) || (S.rtaData && ver < S.rtaData.ver)) return;
        if (!immediate && triggerMode() === 'rta' && prepareTriggerFrame(frame.trigger) === 'ignore') return;
        lastRtaProcess = performance.now();
        {
          // Debug/verification aid: the windows the renderer actually uses (e2e reads it).
          if (shifted || currentGraphMode() === 'sdr') {
            const capLo = Number(capFreq[0]), capHi = Number(capFreq[pts - 1]);
            const winKey = `${startHz}|${stopHz}|${capLo}|${capHi}|${shifted}`;
            if (winKey !== lastSdrWindowKey) {
              lastSdrWindowKey = winKey;
              const cvW = document.getElementById('spectrum');
              if (cvW) {
                cvW.dataset.sdrWindow = JSON.stringify({
                  lo: startHz, hi: stopHz, capLo, capHi, shifted,
                });
              }
            }
          }
        }
        const plausible = plausibleSpectrum(spec);
        if (plausible) {
          rtaBadCount = 0;
          if (S.badData) S.setBadData(false);
        } else {
          if (rtaBadCount === 0) rtaBadFirst = performance.now();
          rtaBadCount++;
        }
        const settleOver = rtaBadCount > RTA_BAD_MAX_FRAMES || performance.now() - rtaBadFirst > RTA_BAD_MAX_MS;
        if (!plausible && !settleOver && !S.trigArmed) return;
        if (!plausible) S.setBadData(true);       // past it, show the data and say so
        // SDR: the swept reference level is meaningless here (often 0 dBm against a -100 dBm
        // noise floor), so entering the mode asks the backend for one fit; the client applies the
        // reported target to the display scale (see ui/refAutoScale.ts). Nothing runs unattended.
        if (currentGraphMode() === 'sdr') {
          maybeRequestSdrFit();
        }
        // Live traces and probability density belong to this capture only. SDR
        // waterfall rows retain their original RF coordinates: reproject those
        // observations into the new view instead of erasing history on every retune.
        const axisChanged = geometryChanged;
        if (currentGraphMode() === 'sdr') {
          if (axisChanged || !plausible) resetCarrierEvidence();
          if (plausible) observeCarrierSpectrum(capFreq, capSpec, performance.now(), `${ver}:${startHz.toFixed(1)}:${stopHz.toFixed(1)}`);
        }
        if (axisChanged || captureFrame === 'first') {
          if (!packetDensity) S.setRtaDensity2d(null);
          for (let ti = 0; ti < S.rtaDisplays.length; ti++) S.rtaDisplays[ti] = null;
          for (let ti = 0; ti < S.rtaAvgN.length; ti++) { S.rtaAvgN[ti] = 0; S.rtaAvgSum[ti] = null; S.rtaAvgBinCounts[ti] = null; S.rtaDone[ti] = false; }
          if (currentGraphMode() !== 'sdr' || !previous || captureFrame === 'first') S.resetWaterfall();
        }
        // The frame's display window is the capture the zoom feature navigates in (design
        // §4.2). A same-width pan shifts the view; a changed span drops it (setCapture).
        setCapture({ lo: startHz, hi: stopHz });
        S.setRtaData({ ver, freq, spec, wfRow, maxDensity, startHz, stopHz });
        {
          // Debug/verification aid: proves a frame was actually decoded and handed to the
          // renderer, which the mode flag alone does not (e2e reads it).
          const cvF = document.getElementById('spectrum');
          if (cvF) cvF.dataset.rtaFrames = String(rtaFrames++);
        }
        // Refresh info-bar (BW/RBW follow the frame's start/stop) at a throttled rate
        const _nowU = performance.now();
        if (_nowU - lastRtaInfoAt > 400) {
          lastRtaInfoAt = _nowU;
          updateInfoBar();
        }
        // RTA mode has no FREQ frames; sync the frequency axis so markers map correctly
        S.setFreqArray(freq);
        if (axisChanged) retrackMarkers();
        // Per-trace accumulation (multi-trace like the official SW): each enabled trace
        // accumulates its own RTA display according to its mode.
        // RTA reuses the shared accumulator (single semantics with SWP). rtaDisplays stays
        // the storage so rendering, markers and waterfall are untouched.
        S.traces.forEach((tr, ti) => {
          if (tr.mode === 'OFF') return;
          const shim = {
            id: ti + 1, mode: tr.mode, prevMode: tr.prevMode,
            raw: null, powers: S.rtaDisplays[ti], avgSum: S.rtaAvgSum[ti],
            avgBinCounts: S.rtaAvgBinCounts[ti],
            avgCount: S.rtaAvgN[ti], avgTarget: tr.avgTargetRta ?? 16,
            avgDomain: tr.avgDomain ?? 'log', done: S.rtaDone[ti],
            reference: null, isNormalized: false,
          } as unknown as S.TraceState;
          accumulateTrace(shim, spec);
          S.rtaDisplays[ti] = shim.powers;
          S.rtaAvgSum[ti] = shim.avgSum;
          S.rtaAvgBinCounts[ti] = shim.avgBinCounts ?? null;
          S.rtaAvgN[ti] = shim.avgCount;
          S.rtaDone[ti] = shim.done;
        });
        if (S.traces[S.activeTraceIdx]?.mode === 'AVERAGE' && !(S.traces[S.activeTraceIdx]?.avgTargetRta)) {
          syncAvgUI();
        }
        // The trace-following density uses the selected, mode-processed trace; the live
        // source accumulates the frame exactly as received, before any Average/Max Hold.
        // Both store raw dBm: offset is a render transform and must also work with no new
        // frames.
        const active = S.traces[S.activeTraceIdx];
        const range = S.totalDivs * S.dbPerDiv;
        const densSource = rtaDensSource.get();
        const densSpec = densSource === 'live' ? spec : S.rtaDisplays[S.activeTraceIdx];
        // Keep every amplitude choice through 65536 native points (192 bins = 96 MiB).
        // Bound values + links for larger transport grids without reducing supported FFT tiers.
        const bins = S.sdrMode
          ? Math.max(1, Math.min(rtaAmpBins.get(), Math.floor(96 * 1024 * 1024 / (spec.length * 8))))
          : rtaAmpBins.get();
        // Density is display history. Hidden pages and trace-only views have
        // no density consumer; release live history, retaining a frozen VIEW.
        if (!packetDensity) S.setRtaDensity2d(document.hidden || rtaDensLayers.get() === 'trace'
          ? (densSource === 'trace' && active.mode === 'VIEW' ? S.rtaDensity2d : null) : advanceDensity(S.rtaDensity2d, densSpec,
          bins, rtaHalflife.get(), getDisplayRef() - displayOffset.get(), range / bins,
          densSource === 'live' ? 'CLEAR_WRITE' : active.mode, freq, densSource, processAt));
        updateTrackingMarkers();
        if (waterfallOn.get() && S.rtaMode && !wfPaused.get()) {
          // bitmap rows are often all-zero; derive waterfall row from the live trace
          pushSpectrumRow(spec, freq, startHz, stopHz, 100);
        }
        if (pts !== lastInfoPts) {
          lastInfoPts = pts;
          const el = document.getElementById('info-pts');
          if (el) el.textContent = String(pts);
        }
        const captureComplete = triggerMode() === 'rta' && noteFrameArrived(frame.trigger);
        // Capture listeners synchronously paint the completed packet and its overlay.
        if (captureComplete) lastSpectrumDraw = performance.now();
        else drawSpectrumFrame(immediate || !!frame.packet);
      };
      scheduleSpectrumWork(processRtaFrame, immediate, !!frame.packet);
      return;
    }
    if (frame.kind === 'freq') {
      if (frame.version < lastSwpFreqVersion || (pendingSwpFreq && frame.version < pendingSwpFreq.frame.version)) return;
      if (confirmedModeKnown && S.rtaMode) {
        if (frame.version > lastSwpFreqVersion) {
          pendingSwpFreq = { frame, waitFor: 'mode' };
        }
        return;
      }
      if (S.swpHold || pendingSwpFreq?.waitFor === 'power') {
        pendingSwpFreq = { frame, waitFor: 'power' };
        if (!sameFrequencyGrid(S.freqArray, frame.freq)) swpHoldTraceDirty = true;
        return;
      }
      applySwpFreqFrame(frame);
    } else if (frame.kind === 'powr') {
      if (confirmedModeKnown && S.rtaMode) return;
      if (S.swpHold) return;
      if (pendingSwpFreq?.waitFor === 'power') {
        const axis = pendingSwpFreq.frame;
        if (frame.version !== axis.version || points !== axis.points) return;
        pendingSwpFreq = null;
        applySwpFreqFrame(axis);
      }
      if (frame.version !== S.freqVersion || points !== S.freqArray?.length) return;
      if (swpHoldTraceDirty) {
        resetSwpAcquisition();
      }
      processTraces(frame.power);
      if (S.traces[S.activeTraceIdx]?.mode === 'AVERAGE' && !(S.traces[S.activeTraceIdx]?.avgTarget)) {
        syncAvgUI();
      }
      const canvas = document.getElementById('spectrum');
      if (canvas) canvas.dataset.swpFrames = String(Number(canvas.dataset.swpFrames ?? 0) + 1);
      sampleSwpWaterfall(frame.power, S.freqArray);
      if (triggerMode() === 'std') evaluateSwpTrigger(frame.power);
      if (S.swpHold) {
        // The hit listener already painted the frozen sweep and trigger overlay.
        cancelSpectrumWork();
        lastSpectrumDraw = performance.now();
      } else scheduleSpectrumWork(drawSpectrumFrame);
    }
  };
}

function resetSwpAcquisition() {
  const hadNormalization = S.traces.some(trace => trace.isNormalized && trace.reference);
  swpHoldTraceDirty = false;
  invalidateAllTraces();
  S.setSwpPrev(null);
  S.resetWaterfall();
  if (hadNormalization) showNormalizeClearedHint();
}

function applySwpFreqFrame({ version, freq, points }: FreqFrame) {
  if (S.freqVersion >= 0 && version < S.freqVersion) return;
  lastSwpFreqVersion = Math.max(lastSwpFreqVersion, version);
  const changedGrid = !sameFrequencyGrid(S.freqArray, freq);
  if (version !== S.freqVersion || changedGrid) {
    cancelSpectrumWork();
    lastSpectrumDraw = -Infinity;
  }
  if (changedGrid) resetSwpAcquisition();
  // The device can round a retuned window's endpoints to adjacent frequency bins.
  const pendingCapture = previewCaptureWindow();
  const previousCapture = getCapture();
  const previousGrid = S.freqArray;
  S.setFreqArray(freq);
  S.setFreqVersion(version);
  if (freq.length > 1) {
    const next = { lo: freq[0], hi: freq[freq.length - 1] };
    const edgeStep = Math.max(
      freq[1] - next.lo, next.hi - freq[freq.length - 2],
      previousGrid && previousGrid.length > 1 ? previousGrid[1] - previousGrid[0] : 0,
      previousGrid && previousGrid.length > 1
        ? previousGrid[previousGrid.length - 1] - previousGrid[previousGrid.length - 2] : 0);
    const tolerance = Math.max(0.5, 2 * edgeStep);
    const settlingPan = pendingCapture && previousCapture && sameSpan(pendingCapture, previousCapture)
      && Math.abs(next.lo - pendingCapture.lo) <= tolerance
      && Math.abs(next.hi - pendingCapture.hi) <= tolerance;
    setCapture(next, settlingPan ? tolerance : undefined);
  }
  if (points !== lastInfoPts) {
    lastInfoPts = points;
    const el = document.getElementById('info-pts');
    if (el) el.textContent = String(points);
  }
  retrackMarkers();
}

export function updateStatus(s: any) {
  if (!s || !s.req || !s.actual) return;
  confirmCommandRecovery(s);
  const version = Number(s.config_version);
  if (s.response_to === 'SET_SDR_CHANNEL' && Number.isFinite(version) && version < statusVersion) {
    // Delayed receiver ACKs still settle their request, but cannot roll back the
    // device snapshot or invalidate spectrum work queued against its newer version.
    if (s.mode === 'sdr' && deviceMode.get() === 'sdr') syncSdrPanel(s);
    return;
  }
  if (Number.isFinite(version)) statusVersion = Math.max(statusVersion, version);
  confirmedModeKnown = true;
  let restoreMode: string | null = null;
  if (initialModeSync && s.mode !== 'server') {
    try { restoreMode = localStorage.getItem('web-sa-mode'); } catch { /* Optional browser preference. */ }
  }
  // A native receiver service owns its live capture/set. Opening another browser
  // must not stop it or replay this browser's remembered operating mode.
  const shouldRestoreMode = initialModeSync && s.mode !== 'server'
    && s.sdr?.receiver_api !== 'multichannel-draft-v1';
  initialModeSync = false;
  const modeChanged = s.mode !== deviceMode.get();
  if (s.connected === false || modeChanged) cancelSpectrumWork();
  document.body.dataset.deviceMode = String(s.mode);
  syncPresetStatus(s.response_to, s.request_id);
  S.setDeviceConnected(s.connected === true);
  const previousReceiverError = sdrIqStats().lastError;
  confirmSdrChannelRegistry(Array.isArray(s.actual.channel_registry) ? s.actual.channel_registry : null);
  const recoveredReceiver = confirmSdrReceiverError(s.connected === true ? s.sdr?.receiver_error : undefined,
    s.connected === true && Array.isArray(s.sdr?.channels) ? s.sdr.channels : undefined);
  if (typeof s.sdr?.receiver_error === 'string') rejectSdrFilterRequest(undefined, undefined, true);
  if (recoveredReceiver && previousReceiverError
      && S.statusError === localizedError({ msg: previousReceiverError })) S.setStatusError(null);
  acceptScanStatus(s);
  const nativeSdr = s.mode === 'sdr' && s.sdr?.receiver_api === 'multichannel-draft-v1';
  syncGraphModeStatus(s.mode, nativeSdr);
  if (s.connected === false || (s.mode !== 'std' && (modeChanged || s.response_to === 'SET_MODE'))) {
    pendingSwpFreq = null;
    swpHoldTraceDirty = false;
  } else if (s.mode === 'std' && !S.rtaMode && pendingSwpFreq?.waitFor === 'mode') {
    const queued = pendingSwpFreq.frame;
    pendingSwpFreq = null;
    applySwpFreqFrame(queued);
  }
  // Adopting an existing native receiver set skips the legacy SET_MODE/SET_SDR
  // replay. Its display still needs the one-time, display-only entry fit.
  if (!nativeSdr || s.connected !== true) nativeSdrDisplayReady = false;
  else if (!nativeSdrDisplayReady) { nativeSdrDisplayReady = true; requestSdrEntryFit(); }
  syncServerStatus(s);
  if (s.caps) {
    S.setFrequencyLimits(Number(s.caps.fmin), Number(s.caps.fmax));
  }
  // STATUS top-level fields are the effective values for the active hardware mode.
  const isRtaStatus = s.mode === 'rta';
  confirmFrequencyStatus(s);
  if (s.mode !== 'rta' && s.mode !== 'sdr') swpCenterHz.confirm(Number(s.center));
  // -12 = APIRETVAL_WARNING_IFOverflow: the IF saturates when Ref is set low (gain rises as
  // Ref falls) and the device then stops delivering frames, so the display looks frozen.
  // The vendor's remedy is to RAISE the reference level. Shown in the canvas warning stack
  // (top-right) and as a pulsing outline on the Ref control. Cleared by a good frame.
  {
    const over = Number(s.status_warning) === -12;
    const disconnected = s.connected === false;
    const refEl = document.getElementById('input-ref') as HTMLInputElement | null;
    if (refEl) {
      refEl.classList.toggle('ref-warn', over);
      refEl.title = over ? `${t('if_overflow_hint')} ${t('tip_input-ref')}` : t('tip_input-ref');
    }
    const warnings: string[] = [];
    if (over) warnings.push('!' + t('if_overflow_short'), '!' + t('if_overflow_hint'));
    if (disconnected) {
      warnings.push('!' + t('device_disconnected_short'), '!' + t('device_disconnected_hint'));
    }
    S.setStatusWarnings(warnings);
  // Warning changes need a repaint even when overflow or disconnect stops incoming frames.
  if (over !== lastOverflowWarning || disconnected !== lastDisconnected) {
    lastOverflowWarning = over;
    lastDisconnected = disconnected;
    // A disconnect invalidates the "currently drawn frame" assumption: drop the zoom view
    // (design §4.3). The toggle stays as the user set it.
    if (disconnected) resetViewport();
    requestRender();
  }
  }
  const storedRef = s.req?.[s.mode === 'std' ? 'swp' : s.mode]?.ref;
  confirmRefLevel(s.mode, s.ref,
    s.response_to === 'SET_REF' ? storedRef : undefined, storedRef);
  S.setConfigVersion(Number(s.config_version) || 0);
  confirmResolutionStatus(s);
  currentPoints.confirm(Number(s.points) || Number(s.req.swp?.points) || 1001);
  currentSpur.confirm(s.req.swp?.spur || s.spur || 'bypass');
  frameDetector.confirm(s.req.swp?.frame_detector || s.frame_detector || 'device_default');
  traceAlign.confirm(s.req.swp?.trace_align || s.trace_align || 'start');
  pointsStrategy.confirm(s.req.swp?.points_strategy || s.points_strategy || 'speed');
  if (typeof s.sweep_ms === 'number') S.setSweepMs(s.sweep_ms);
  if (typeof s.sweep_ms_meas === 'number') S.setSweepMsMeas(s.sweep_ms_meas);
  confirmTriggerFromStatus(s.req.rta ?? {});
  if (triggerMode() === 'rta') confirmTriggerMetadata(s.req.rta?.trigger_actual ?? {});
  syncAvgUI();
  syncSwpSpanStep(Number(s.req.swp?.span) || spanHz.get());

  // Internal harmonic retunes do not change the display window or invalidate its trace.
  // The first SWP sweep fills in STATUS.actual without sending another FREQ frame.
  const harmonicMeasuring = S.measOn && S.viewMode === 'harm';
  const confirmedSwp = s.req?.swp ?? {};
  const isSwp = s.mode === 'std';
  const measKey = [
    s.mode,
    isSwp ? (confirmedSwp.center ?? s.center) : s.center,
    isSwp ? (confirmedSwp.span ?? s.span) : s.span,
    isSwp ? (confirmedSwp.points ?? s.points) : (s.points ?? confirmedSwp.points),
    isSwp ? (confirmedSwp.rbw ?? s.rbw) : (s.rbw ?? confirmedSwp.rbw),
    isSwp ? (confirmedSwp.rbw_mode ?? s.rbw_mode) : (s.rbw_mode ?? confirmedSwp.rbw_mode),
    isSwp ? (confirmedSwp.vbw ?? s.vbw) : (s.vbw ?? confirmedSwp.vbw),
    isSwp ? (confirmedSwp.vbw_mode ?? s.vbw_mode) : (s.vbw_mode ?? confirmedSwp.vbw_mode),
    isSwp ? (confirmedSwp.window ?? s.window) : (s.window ?? confirmedSwp.window),
    isSwp ? (confirmedSwp.detector ?? s.detector) : (s.detector ?? confirmedSwp.detector),
    isSwp ? (confirmedSwp.spur ?? s.spur) : (s.spur ?? confirmedSwp.spur),
    isSwp ? (confirmedSwp.frame_detector ?? s.frame_detector) : (s.frame_detector ?? confirmedSwp.frame_detector),
    isSwp ? (confirmedSwp.trace_align ?? s.trace_align) : (s.trace_align ?? confirmedSwp.trace_align),
    isSwp ? (confirmedSwp.points_strategy ?? s.points_strategy) : (s.points_strategy ?? confirmedSwp.points_strategy),
  ].join('|');
  if (measKey !== S.lastMeasKey) {
    S.setLastMeasKey(measKey);
    if (!harmonicMeasuring) {
      if (S.swpHold) {
        swpHoldTraceDirty = true;
      } else if (pendingSwpFreq?.waitFor === 'power') {
        swpHoldTraceDirty = true;
        S.setSwpPrev(null);
        S.resetWaterfall();
      } else if (swpHoldTraceDirty) {
        resetSwpAcquisition();
      } else {
        const hadNormalization = S.traces.some(trace => trace.isNormalized && trace.reference);
        invalidateAllTraces();
        if (hadNormalization) showNormalizeClearedHint();
      }
    }
  }
  if (s.mode === 'sdr') {
    if (typeof s.sdr?.ref === 'number') noteDisplayRefReport(s.sdr.ref);
  } else if (typeof storedRef === 'number') noteDisplayRefReport(storedRef);
  // SDR owns two refs (its IQS level and the client's display scale): this brings the display onto
  // the level the SDR itself stores, once per entry, and tells the entry fit whether to run at all.
  noteSdrRefState(s.sdr);
  setDisplayRef('mode', rawToDisplayRef(refLevel.get()));
  if (s.mode === 'sdr') confirmAxisRef(s.sdr?.ref);
  else if (s.response_to === 'SET_REF') confirmAxisRef(storedRef);
  syncScaleButtons();

  const frequencyCommitted = s.response_to === 'SET_FREQ' || s.response_to === 'SET_RTA';
  updateFreqUIInputs(frequencyCommitted);
  const cur = getAbsoluteDisplayRef();
  const refText = Number.isInteger(cur) ? cur.toFixed(0) : cur.toFixed(1);
  // The editor holds compensated dBm even when readouts use another amplitude unit.
  // Relative display mode changes the rendered axis, not this absolute reference editor.
  setInput('input-ref', refText);
  const refInput = document.getElementById('input-ref') as HTMLInputElement | null;
  // Nothing locks the reference any more: Auto Scale is a one-shot action, so the input, the
  // Set button and the step arrows stay usable and only their pending state is shown.
  if (refInput) refInput.classList.toggle('ref-pending', displayRefDiverges());
  syncLevelAvailability(s.mode);
  // The step arrows are never greyed at a range end any more: the range end is not a state the
  // user has to be locked out of, and the value that results from a press is clamped to the
  // local viewport range silently (see panels/refAmp.ts adjustRefLevel).
  const refDown = document.getElementById('btn-ref-down') as HTMLButtonElement | null;
  const refUp = document.getElementById('btn-ref-up') as HTMLButtonElement | null;
  if (refDown) refDown.title = t('ref_down');
  if (refUp) refUp.title = t('ref_up');
  // Auto Scale feedback: the button glows while a fit is in flight (the backend reports it via
  // auto_ref.adjusting, and the client keeps its own fallback timer), then reports the result.
  syncAutoScaleStatus(s);
  // A refusal notice describes the trace in front of the user: withdraw it the moment the trace
  // no longer matches (first frame arrived, or the peak moved away from the decision's basis).
  noteTraceObservation(s.auto_ref);
  setInput('input-points', String(currentPoints.get()));
  setSelect('select-rbw-mode', rbwMode.get());
  setSelect('select-vbw-mode', vbwMode.get());
  setSelect('select-spur', currentSpur.get());
  setSelect('select-detector', s.detector || 'auto');
  setSelect('select-framedet', frameDetector.get());
  setSelect('select-tracealign', traceAlign.get());
  setSelect('select-points-strategy', pointsStrategy.get());
  const wsel = document.getElementById('select-window') as HTMLSelectElement;
  if (s.window != null) syncSelectValue(wsel, String(s.window));
  syncSweepStatus(s);
  if (isRtaStatus) {
    const spanSelect = document.getElementById('select-rta-span') as HTMLSelectElement | null;
    if (spanSelect && document.activeElement !== spanSelect) {
      const options = [...spanSelect.options];
      const nearest = options.reduce((best, option) =>
        Math.abs(Number(option.value) - spanHz.get()) < Math.abs(Number(best.value) - spanHz.get())
          ? option : best, options[0]);
      if (nearest) syncSelectValue(spanSelect, nearest.value);
    }
  }

  const dd = s.device_detail;
  if (dd) {
    const set = (id: string, v: string) => { const el = document.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
    // Decoded strings come from the backend (version_info.py, the same source as the official
    // About panel). The code falls back to the raw numbers when an older backend omits them.
    // The device bar shows the model and the three versions that an operator reads first
    // (MFW/FFW/API). The other rows (UID/HW/BUS/PMU/AGU/Warn) stay in the Device popover.
    set('info-device', dd.model_name || dd.model);
    set('dev-mfw', dd.mfw_str || dd.mfw);
    set('dev-ffw', dd.ffw_str || dd.ffw);
    set('dev-api', 'v' + (dd.api_str || dd.api_ver));
    set('dev-d-model', dd.model_name || dd.model);
    set('dev-d-uid', dd.uid);
    set('dev-d-hw', dd.hw);
    set('dev-d-mfw', dd.mfw_str || dd.mfw);
    set('dev-d-ffw', dd.ffw_str || dd.ffw);
    set('dev-d-bus', dd.bus_speed + ' / ' + (dd.bus_str || ('v' + dd.bus_ver))
        + (dd.bus_bandwidth ? ' / ' + Math.round(dd.bus_bandwidth / 1e6) + ' MB/s' : ''));
    set('dev-d-api', 'v' + (dd.api_str || dd.api_ver));
    set('dev-d-pmu', dd.pmu_str || dd.pmu || '-');
    set('dev-d-agu', dd.agu_str || dd.agu || '-');
    set('dev-d-warn', dd.warnings);
  }
  S.setLastGnss(s.gnss);
  for (const id of ['gnss-d-docxo', 'gnss-d-docxo_mode']) {
    const row = document.getElementById(id)?.closest<HTMLElement>('.param-row');
    if (row) row.hidden = s.has_docxo !== true;
  }
  const g = document.getElementById('info-gnss');
  if (g) {
    // The top bar shows only the locked state (details such as satellite count live in the detail popover)
    const gnssText = s.gnss?.stale ? t('status_stale')
      : s.gnss?.lock === 1 ? t('status_locked')
      : s.gnss?.lock === 0 ? t('status_nolock') : t('status_unavailable');
    const gnssColor = s.gnss?.stale ? 'var(--muted)'
      : s.gnss?.lock === 1 ? 'var(--dot-on)'
      : s.gnss?.lock === 0 ? 'var(--dot-off)' : 'var(--muted)';
    if (g.textContent !== gnssText) g.textContent = gnssText;
    if (g.style.color !== gnssColor) g.style.color = gnssColor;
    // Update the detail popover synchronously (if open)
    const pop = document.getElementById('gnss-popover');
    if (pop && pop.style.display !== 'none') fillGnssDetail();
  }
  const rc = document.getElementById('select-refclk') as HTMLSelectElement;
  if (rc && !rc.contains(rc.ownerDocument.activeElement)) {
    let premium = rc.querySelector<HTMLOptionElement>('option[value="premium"]');
    const available = s.has_premium_ref_clock === true;
    if (available && !premium) {
      premium = document.createElement('option');
      premium.value = 'premium';
      rc.appendChild(premium);
    } else if (!available && premium) {
      premium.remove();
      premium = null;
    }
    if (premium) {
      const label = premiumRefClockLabel(s);
      if (premium.textContent !== label) premium.textContent = label;
    }
  }
  refreshRefClockHint(s, s.response_to);
  syncRefClockStatus(s);
  if (s.amp) syncAmpStatus(s.amp, s.response_to, s.request_id);
  const of = document.getElementById('input-offset') as HTMLInputElement;
  if (of && document.activeElement !== of && Math.abs(parseFloat(of.value) - displayOffset.get()) > 0.01)
    of.value = displayOffset.get().toFixed(1);
  const gf = document.getElementById('btn-gapfill');
  if (gf) {
    gf.textContent = S.currentGapFill ? t('on') : t('off');
    gf.classList.toggle('active', !!S.currentGapFill);
  }
  updateInfoBar();
  syncSdrPanel(s);   // last: in SDR it owns the shared Ref widgets
  if (sdrIqStats().receiverFailed) {
    const level = document.getElementById('cur-sdr-level');
    if (level) { level.textContent = '--- dBFS'; level.removeAttribute('title'); }
  }
  if (shouldRestoreMode) {
    const mode = restoreMode === 'rta' ? 'rta' : restoreMode === 'sdr' ? 'sdr' : 'std';
    // Reload must initialize SDR playback and its display fit even if the device
    // is already in the saved mode when the first STATUS arrives.
    if (mode === 'sdr') setGraphMode(mode, { restore: true });
    else send({ cmd: 'SET_MODE', mode });
  }
}

function setInput(id: string, v: string, force = false) {
  const el = document.getElementById(id) as HTMLInputElement;
  if (el && el.value !== v && (force || document.activeElement !== el)) el.value = v;
}
function setSelect(id: string, v: string) {
  const el = document.getElementById(id) as HTMLSelectElement;
  syncSelectValue(el, v);
}

// Sync frequency input fields
