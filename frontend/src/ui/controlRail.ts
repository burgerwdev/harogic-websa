// Left-side jump rail: one click scrolls to a control group (expanding it when collapsed).
//
// Labels are taken from the localized group titles, so the rail needs no i18n keys of
// its own and follows a language switch automatically. Collapsing is delegated to the
// group's own toggle button, keeping a single owner for the collapse state.
import { hasKey, onLangChange, t } from '../core/i18n';
import { getUiScale, onUiScaleChange } from '../core/uiScale';
import { activeIndex } from './railMath';
import { workbenchIcon } from './workbenchIcons';

interface RailItem { el: HTMLButtonElement; group: HTMLElement; }

let items: RailItem[] = [];
let scrollRaf = 0;
let lockedGroup: HTMLElement | null = null;   // keeps a jumped-to group highlighted
let lockUntil = 0;

function panel(): HTMLElement | null {
  return document.querySelector('.control-panel');
}

function railGroups(): HTMLElement[] {
  const p = panel();
  if (!p) return [];
  return Array.from(p.children).filter((e): e is HTMLElement => e.classList.contains('control-group'));
}

// Read the label from the dictionary, not from textContent: setLang() notifies
// listeners before applyI18n() rewrites the DOM, so copying the DOM here would lag
// one language switch behind.
const RAIL_LS_KEY = 'web-sa-rail';

/** Short rail label from the dictionary, falling back to the full group title. */
function railLabel(group: HTMLElement): string {
  const key = (group.querySelector('.group-title') as HTMLElement | null)?.dataset.i18n;
  if (key && hasKey(`rail_${key}`)) return t(`rail_${key}`);
  return titleOf(group);
}

function titleOf(group: HTMLElement): string {
  const el = group.querySelector('.group-title') as HTMLElement | null;
  const key = el?.dataset.i18n;
  if (key && hasKey(key)) return t(key);
  return (el?.textContent ?? '').trim();
}

function isCollapsed(group: HTMLElement): boolean {
  const body = group.querySelector('.group-body') as HTMLElement | null;
  return !!body && body.offsetParent === null;
}

/** Group tops in scroll coordinates, independent of the offsetParent chain. */
function groupTops(p: HTMLElement): number[] {
  // The rects are in screen px, scrollTop is in local px: under a UI scale they differ by the
  // zoom factor, so divide it out before mixing them (core/uiScale.ts).
  const scale = getUiScale();
  const panelTop = p.getBoundingClientRect().top;
  return items.map((it) => (it.group.getBoundingClientRect().top - panelTop) / scale + p.scrollTop);
}

function markActive(group: HTMLElement | null): void {
  items.forEach((it) => it.el.classList.toggle('active', it.group === group));
}

function jumpTo(group: HTMLElement): void {
  // A jump target inside a hidden panel cannot be scrolled to: bring the panel back first.
  // The rAF below measures after the expansion, so the scroll lands on the real position.
  if (isPanelHidden()) setPanelHidden(false);
  if (isCollapsed(group)) {
    // reuse the app's own toggle so collapse state has one owner
    const toggle = group.querySelector('.group-head .panel-toggle') as HTMLElement | null;
    toggle?.click();
  }
  // Expanding changes the layout, so position after the next frame. In the stacked
  // layout the panel has its full natural height and the document owns scrolling.
  // The desktop layout keeps the plot fixed while only the panel moves.
  requestAnimationFrame(() => {
    const p = panel();
    const idx = items.findIndex((it) => it.group === group);
    if (p && idx >= 0) {
      if (document.documentElement.classList.contains('ui-stacked')) {
        group.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'smooth' });
      } else {
        p.scrollTo({ top: Math.max(0, groupTops(p)[idx]), behavior: 'smooth' });
      }
    }
    group.classList.add('rail-flash');
    window.setTimeout(() => group.classList.remove('rail-flash'), 700);
    // The last groups can never reach the viewport top, so the scroll spy would move the
    // highlight elsewhere right after the jump; hold the clicked group for a moment.
    lockedGroup = group;
    lockUntil = performance.now() + 1500;
    markActive(group);
  });
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

// Vertical text belongs on the span so WebKit recalculates the button width on language changes.
function renderRailLabel(el: HTMLButtonElement, label: string): void {
  const isCjk = CJK_RE.test(label);
  el.classList.toggle('rail-item-cjk', isCjk);
  if (!isCjk) {
    const span = document.createElement('span');
    span.className = 'rail-item-vert';
    span.textContent = label;
    el.replaceChildren(span);
    return;
  }
  el.replaceChildren(...Array.from(label, (ch) => {
    const span = document.createElement('span');
    span.textContent = ch;
    return span;
  }));
}

/** Refresh the labels (init and language switch). */
function syncLabels(): void {
  items.forEach((it) => {
    const full = titleOf(it.group);          // tooltip keeps the full, unambiguous name
    renderRailLabel(it.el, railLabel(it.group));
    it.el.title = full;
    it.el.setAttribute('aria-label', full);
  });
  const toggle = document.getElementById('rail-toggle');
  if (toggle) toggle.title = t(isCollapsedRail() ? 'rail_expand' : 'rail_collapse');
  const visToggle = document.getElementById('panel-vis-toggle');
  if (visToggle) visToggle.title = t(isPanelHidden() ? 'panel_show' : 'panel_hide');
  syncZoomSwitchLabel();
  for (const key of ['horizontal', 'top', 'bottom']) {
    const label = document.getElementById(`zoom-rail-${key}-label`);
    const input = document.getElementById(`zoom-rail-${key}`);
    if (label) label.textContent = t(`zoom_rail_${key}`);
    if (input) {
      input.setAttribute('aria-label', t(`zoom_rail_${key}_tip`));
      input.title = t(`zoom_rail_${key}_tip`);
    }
  }
}

function isCollapsedRail(): boolean {
  return document.getElementById('control-rail')?.classList.contains('collapsed') ?? false;
}

/** Collapse/expand the rail and remember it (default stays expanded). */
function setRailCollapsed(collapsed: boolean): void {
  const host = document.getElementById('control-rail');
  const toggle = document.getElementById('rail-toggle');
  if (!host) return;
  host.classList.toggle('collapsed', collapsed);
  if (toggle) {
    toggle.innerHTML = workbenchIcon(collapsed ? 'chevron-right' : 'chevron-left');
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.title = t(collapsed ? 'rail_expand' : 'rail_collapse');
    toggle.setAttribute('aria-label', toggle.title);
  }
  try { localStorage.setItem(RAIL_LS_KEY, collapsed ? 'collapsed' : 'expanded'); } catch { /* ignore */ }
}

const PANEL_LS_KEY = 'web-sa-panel';

function isPanelHidden(): boolean {
  return panel()?.classList.contains('panel-hidden') ?? false;
}

/** Hide/show the whole control panel and remember it (glyph points where the panel goes). */
function setPanelHidden(hidden: boolean): void {
  const p = panel();
  const btn = document.getElementById('panel-vis-toggle');
  if (!p || !btn) return;
  p.classList.toggle('panel-hidden', hidden);
  // Mirror the state on the rail: with the panel gone the plot takes its width and would
  // push a collapsed rail's floating toggles past the viewport edge (unreachable).
  document.getElementById('control-rail')?.classList.toggle('panel-hidden', hidden);
  // +/- like the group collapse buttons: - hides the panel, + shows it.
  btn.innerHTML = workbenchIcon(hidden ? 'plus' : 'minus');
  btn.setAttribute('aria-expanded', String(!hidden));
  btn.title = t(hidden ? 'panel_show' : 'panel_hide');
  btn.setAttribute('aria-label', btn.title);
  try { localStorage.setItem(PANEL_LS_KEY, hidden ? 'hidden' : 'shown'); } catch { /* ignore */ }
}

/** Highlight the group the user is currently looking at. */
function syncActive(): void {
  const p = panel();
  if (!p) return;
  if (lockedGroup && performance.now() < lockUntil) {
    markActive(lockedGroup);
    return;
  }
  lockedGroup = null;
  const stacked = document.documentElement.classList.contains('ui-stacked');
  // Document scrolling is already reflected in viewport-relative rects. Keep the
  // existing eight-local-pixel tolerance at either scale and for either owner.
  const tops = stacked ? items.map((it) => it.group.getBoundingClientRect().top / getUiScale()) : groupTops(p);
  const idx = activeIndex(tops, stacked ? 0 : p.scrollTop);
  items.forEach((it, i) => it.el.classList.toggle('active', i === idx));
}

/** True while zoom is on and the operator has chosen the group buttons over the sliders. */
let zoomShowsGroups = false;

function syncZoomSwitchLabel(): void {
  const button = document.getElementById('zoom-rail-switch');
  if (!button) return;
  const label = t(zoomShowsGroups ? 'zoom_rail_show_sliders' : 'zoom_rail_show_groups');
  button.title = label;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', String(zoomShowsGroups));
  button.textContent = zoomShowsGroups ? '\u2261' : '\u2195';
}

/** Keep the navigation buttons intact while zoom temporarily owns the rail. */
export function syncControlRailZoom(on: boolean): void {
  const host = document.getElementById('control-rail');
  if (!on) zoomShowsGroups = false;
  if (host?.classList.contains('zoom-rail') !== on) {
    const itemsHost = document.getElementById('rail-items');
    if (itemsHost) { itemsHost.scrollLeft = 0; itemsHost.scrollTop = 0; }
  }
  host?.classList.toggle('zoom-rail', on);
  const groups = on && !zoomShowsGroups;
  items.forEach(({ el }) => { el.hidden = groups; });
  const controls = document.getElementById('zoom-rail-controls');
  if (controls) controls.hidden = !on;
  const button = document.getElementById('zoom-rail-switch');
  if (button) button.hidden = !on;
  controls?.classList.toggle('showing-groups', on && zoomShowsGroups);
  syncZoomSwitchLabel();
}

/** The zoom-only switch between group buttons and sliders; pinned at the rail's top. */
function createZoomSwitch(): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'zoom-rail-switch';
  button.className = 'rail-toggle zoom-rail-switch';
  button.hidden = true;
  button.addEventListener('click', () => {
    if (!document.getElementById('control-rail')?.classList.contains('zoom-rail')) return;
    zoomShowsGroups = !zoomShowsGroups;
    syncControlRailZoom(true);
  });
  return button;
}

function createZoomRail(): HTMLElement {
  const controls = document.createElement('div');
  controls.id = 'zoom-rail-controls';
  controls.className = 'zoom-rail-controls';
  controls.hidden = true;
  for (const key of ['horizontal', 'top', 'bottom']) {
    const group = document.createElement('label');
    group.className = 'zoom-rail-control';
    const label = document.createElement('span');
    label.id = `zoom-rail-${key}-label`;
    const input = document.createElement('input');
    input.type = 'range';
    input.id = `zoom-rail-${key}`;
    input.disabled = true;
    input.setAttribute('aria-orientation', 'vertical');
    const value = document.createElement('output');
    value.id = `zoom-rail-${key}-value`;
    value.setAttribute('for', input.id);
    group.append(label, input, value);
    controls.appendChild(group);
  }
  return controls;
}

export function initControlRail(): void {
  const host = document.getElementById('control-rail');
  const p = panel();
  if (!host || !p) return;
  items = railGroups().map((group) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'rail-item';
    el.addEventListener('click', () => jumpTo(group));
    return { el, group };
  });
  // The rail itself may scroll when the viewport is short; the toggle stays put.
  const itemsHost = document.getElementById('rail-items');
  if (itemsHost) {
    itemsHost.innerHTML = '';
    itemsHost.appendChild(createZoomSwitch());
    items.forEach((it) => itemsHost.appendChild(it.el));
    itemsHost.appendChild(createZoomRail());
  }
  const toggle = document.getElementById('rail-toggle');
  toggle?.addEventListener('click', () => {
    const collapsed = !isCollapsedRail();
    setRailCollapsed(collapsed);
    // Expanding the rail brings the control panel back: the two "open" actions are one
    // gesture for the operator, while collapsing stays independent. The link lives here,
    // not in setRailCollapsed, so the init-time state restore keeps its independence.
    if (!collapsed) setPanelHidden(false);
  });
  try { setRailCollapsed(localStorage.getItem(RAIL_LS_KEY) === 'collapsed'); }
  catch { setRailCollapsed(false); }
  // The control-panel visibility toggle sits under the rail toggle and follows the same
  // pattern: glyph + aria-expanded + title switch, and the choice is remembered.
  const visToggle = document.getElementById('panel-vis-toggle');
  visToggle?.addEventListener('click', () => setPanelHidden(!isPanelHidden()));
  try { setPanelHidden(localStorage.getItem(PANEL_LS_KEY) === 'hidden'); }
  catch { setPanelHidden(false); }
  syncLabels();
  const onScroll = () => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; syncActive(); });
  };
  p.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', syncActive);
  onUiScaleChange(syncActive);
  onLangChange(syncLabels);
  syncActive();
}
