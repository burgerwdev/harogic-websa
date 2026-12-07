// Marker table (fixed layout)
import * as S from '../core/store';
import { fmtReadoutLevelFor } from '../core/level';
import { formatFreqHz } from '../core/fmt';
import { clampBin, markerDisplayFreqHz } from '../core/markerCommon';
import { requestRender } from './redraw';
import { t } from '../core/i18n';
import { assignMarkerToBestPeak, updateTrackingMarkers } from '../dsp/markerTracking';
import { getMarkerPowers, isMarkerRelativeDb } from '../dsp/peaks';
import { updateMarkersAllBtn } from '../ui/panels/markers';
import { setDomAttribute, setDomProperty } from '../ui/domState';
import { syncSelectValue } from '../ui/selectControl';

function defaultRefIdFor(id: number): number {
  return id === 1 ? 2 : 1;
}

export function formatSignedDeltaFreq(df: number): string {
  if (!Number.isFinite(df)) return '-';
  const sign = df > 0 ? '+' : df < 0 ? '-' : '';
  return `Δ${sign}${formatFreqHz(Math.abs(df))}`;
}

export function formatSignedDeltaDb(da: number): string {
  if (!Number.isFinite(da)) return 'Δ-';
  const sign = da > 0 ? '+' : '';
  return `Δ${sign}${da.toFixed(2)} dB`;
}

export function initMarkerTable() {
  const tbody = document.getElementById('marker-tbody');
  if (!tbody || tbody.children.length) return;
  S.markers.forEach((m, mi) => {
    if (m.refId === m.id) m.refId = defaultRefIdFor(m.id);
    const tr = document.createElement('tr');
    tr.dataset.mid = String(m.id);

    const td0 = document.createElement('td');
    td0.className = 'mk-cell';
    const activeBtn = document.createElement('button');
    activeBtn.className = 'mk-active';
    activeBtn.type = 'button';
    activeBtn.title = 'Set as active marker';
    activeBtn.textContent = '\u25b6';
    activeBtn.style.setProperty('--marker-color', `var(--m${mi + 1})`);
    activeBtn.onclick = () => document.dispatchEvent(
      new CustomEvent('websa:marker-active', { detail: { id: m.id } }));
    td0.appendChild(activeBtn);
    const toggle = document.createElement('button');
    toggle.className = 'marker-toggle';
    toggle.type = 'button';
    toggle.style.setProperty('--marker-color', `var(--m${mi + 1})`);
    toggle.setAttribute('aria-pressed', 'false');
    toggle.onclick = () => toggleMarkerEnabled(m.id);
    const swatch = document.createElement('span');
    swatch.className = 'mk-swatch';
    const label = document.createElement('span');
    label.textContent = `M${m.id}`;
    const tracking = document.createElement('span');
    tracking.className = 'mk-track-indicator';
    tracking.textContent = 'T';
    toggle.append(swatch, label, tracking);
    td0.appendChild(toggle);
    tr.appendChild(td0);

    const td1 = document.createElement('td');
    const sel = document.createElement('select');
    ['NORMAL', 'DELTA'].forEach(o => {
      const op = document.createElement('option'); op.value = o; op.textContent = o; sel.appendChild(op);
    });
    sel.onchange = () => updateMarkerMode(m.id, sel.value);
    td1.appendChild(sel); tr.appendChild(td1);

    const td2 = document.createElement('td'); td2.className = 'num'; td2.textContent = '-'; tr.appendChild(td2);
    const td3 = document.createElement('td'); td3.className = 'num'; td3.textContent = '-'; tr.appendChild(td3);
    const td4 = document.createElement('td');
    const selr = document.createElement('select');
    for (let i = 0; i < 4; i++) {
      if (i + 1 === m.id) continue;
      const op = document.createElement('option'); op.value = String(i + 1); op.textContent = `M${i + 1}`; selr.appendChild(op);
    }
    selr.value = String(m.refId);
    selr.onchange = () => {
      const next = parseInt(selr.value, 10);
      if (next !== m.id) m.refId = next;
      if (m.mode !== 'OFF') m.mode = 'DELTA';
      requestRender();
    };
    td4.appendChild(selr); tr.appendChild(td4);

    const td5 = document.createElement('td');
    const selt = document.createElement('select');
    selt.className = 'mk-trace-select';
    const activeOpt = document.createElement('option');
    activeOpt.value = '0';
    activeOpt.textContent = t('mk_trace_active');
    selt.appendChild(activeOpt);
    for (let i = 1; i <= 4; i++) {
      const op = document.createElement('option'); op.value = String(i); op.textContent = `T${i}`; selt.appendChild(op);
    }
    selt.value = String(m.traceId ?? 0);
    selt.onchange = () => {
      const v = parseInt(selt.value, 10);
      m.traceId = v >= 1 && v <= 4 ? v : null;
      if (m.tracking) updateTrackingMarkers();
      requestRender();
    };
    td5.appendChild(selt); tr.appendChild(td5);

    tbody.appendChild(tr);
  });
}

export function updateMarkerTable(powers: Float32Array | null) {
  initMarkerTable();
  updateMarkersAllBtn();
  const tbody = document.getElementById('marker-tbody');
  if (!tbody) return;
  const anyOn = S.markers.some(mk => mk.enabled && mk.mode !== 'OFF');
  document.querySelectorAll('.mkr-btn').forEach(btn => {
    const id = Number(btn.getAttribute('data-marker-select'));
    btn.classList.toggle('active', anyOn && id === S.activeMkrId);
  });
  const activeTraceLabel = t('mk_trace_active');
  S.markers.forEach((m, i) => {
    const row = tbody.children[i] as HTMLTableRowElement;
    if (!row) return;
    if (m.refId === m.id) m.refId = defaultRefIdFor(m.id);
    const cells = row.children;
    const markerToggle = cells[0].querySelector('.marker-toggle') as HTMLButtonElement;
    const activeBtn = cells[0].querySelector('.mk-active') as HTMLButtonElement | null;
    if (activeBtn) activeBtn.classList.toggle('active', anyOn && m.id === S.activeMkrId);
    const markerOn = m.enabled && m.mode !== 'OFF';
    markerToggle.classList.toggle('active', markerOn);
    markerToggle.classList.toggle('tracking', markerOn && m.tracking);
    setDomAttribute(markerToggle, 'aria-pressed', String(markerOn));
    setDomProperty(markerToggle, 'title', markerOn ? t('off') : t('on'));
    const selMode = cells[1].querySelector('select') as HTMLSelectElement;
    const showMode = m.mode === 'OFF' ? 'NORMAL' : m.mode;
    syncSelectValue(selMode, showMode);
    setDomProperty(selMode, 'disabled', !markerOn);
    const selRef = cells[4].querySelector('select') as HTMLSelectElement;
    syncSelectValue(selRef, String(m.refId));
    setDomProperty(selRef, 'disabled', !markerOn);
    const selTrace = cells[5]?.querySelector('select') as HTMLSelectElement | null;
    if (selTrace) {
      if (selTrace.options[0] && selTrace.options[0].textContent !== activeTraceLabel) {
        selTrace.options[0].textContent = activeTraceLabel;
      }
      syncSelectValue(selTrace, String(m.traceId ?? 0));
      setDomProperty(selTrace, 'disabled', !markerOn);
    }

    let fStr = '-', aStr = '-';
    const mp = m.traceId != null ? getMarkerPowers(m) : (powers ?? getMarkerPowers(m));
    if (markerOn && mp && mp.length > 0) {
      const idx = clampBin(m.idx, mp.length);
      const f = markerDisplayFreqHz(m, idx), a = mp[idx];
      const relM = isMarkerRelativeDb(m);
      const lvl = fmtReadoutLevelFor(a, relM);
      if (m.mode === 'NORMAL') {
        fStr = formatFreqHz(f);
        aStr = lvl;
      } else if (m.mode === 'DELTA') {
        const ref = S.markers.find(x => x.id === m.refId);
        if (ref && ref.id !== m.id && ref.enabled && ref.mode !== 'OFF') {
          const rp = ref.traceId != null ? getMarkerPowers(ref) : (powers ?? getMarkerPowers(ref));
          const rIdx = rp && rp.length > 0 ? clampBin(ref.idx, rp.length) : clampBin(ref.idx, mp.length);
          const rf = markerDisplayFreqHz(ref, rIdx);
          const ra = rp && rp.length > 0 ? rp[rIdx] : NaN;
          const sameDomain = relM === isMarkerRelativeDb(ref);
          fStr = `${formatSignedDeltaFreq(f - rf)} / ${formatFreqHz(f)}`;
          aStr = `${sameDomain ? formatSignedDeltaDb(a - ra) : 'Δ-'} / ${lvl}`;
        } else {
          fStr = `- / ${formatFreqHz(f)}`;
          aStr = `- / ${lvl}`;
        }
      }
    }
    if (cells[2].textContent !== fStr) cells[2].textContent = fStr;
    if (cells[3].textContent !== aStr) cells[3].textContent = aStr;
  });
  const active = S.markers.find(marker => marker.id === S.activeMkrId);
  const trackingButton = document.getElementById('btn-marker-tracking');
  if (active && trackingButton) {
    setDomProperty(trackingButton, 'textContent', t('tracking'));
    trackingButton.classList.toggle('active', active.enabled && active.mode !== 'OFF' && active.tracking);
    setDomAttribute(trackingButton, 'aria-pressed', String(active.enabled && active.mode !== 'OFF' && active.tracking));
  }
}

function toggleMarkerEnabled(id: number) {
  const marker = S.markers.find(item => item.id === id);
  if (!marker) return;
  marker.enabled = !marker.enabled;
  if (!marker.enabled) {
    marker.tracking = false;
    if (S.activeMkrId === id) {
      const remaining = S.markers.find(other => other.enabled && other.mode !== 'OFF');
      if (remaining) S.setActiveMkrId(remaining.id);
    }
  } else {
    if (marker.mode === 'OFF') marker.mode = 'NORMAL';
    if (marker.freq == null) assignMarkerToBestPeak(marker);
  }
  updateMarkersAllBtn();
  requestRender();
}

function updateMarkerMode(id: number, mode: string) {
  const m = S.markers.find(x => x.id === id);
  if (!m) return;
  if (mode === 'OFF') {
    m.enabled = false;
    m.mode = 'OFF';
    m.tracking = false;
  } else {
    m.enabled = true;
    m.mode = mode;
    if (mode === 'DELTA' && m.refId === m.id) m.refId = defaultRefIdFor(m.id);
  }
  updateMarkersAllBtn();
  requestRender();
}
