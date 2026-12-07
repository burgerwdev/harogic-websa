// Amplitude units and external gain/loss compensation for absolute levels.
//
// Rules:
//  - Absolute trace levels (marker table, peak list, channel power, limit levels) are
//    converted: display = dBm + unit offset + external offset.
//  - Differences (deltas, dBc, margins, dB/div) are unit independent and never converted.
//  - Hardware Ref stays raw dBm. The Ref editor and plot top include external offset,
//    while the selected amplitude unit changes axis labels and level readouts only.
//
// Conversions are for a 50 ohm system, which is what the SAN series uses.
import * as S from '../core/store';
import { displayOffset, displayUnit } from '../ui/displayState';

export type LevelUnit = 'dBm' | 'dBmV' | 'dBuV' | 'dBV';

export const LEVEL_UNITS: LevelUnit[] = ['dBm', 'dBmV', 'dBuV', 'dBV'];

const UNIT_OFFSET_DB: Record<LevelUnit, number> = {
  dBm: 0,
  dBmV: 46.99,    // 0 dBm = 47 dBmV  (sqrt(0.001 * 50) V -> 223.6 mV)
  dBuV: 106.99,   // 0 dBm = 107 dBuV
  dBV: -13.01,    // 0 dBm = -13.01 dBV
};

export function unitOffsetDb(unit: LevelUnit): number {
  return UNIT_OFFSET_DB[unit] ?? 0;
}

/** Instrument reading (dBm) -> what the user should see, including the external offset. */
export function toDisplayLevel(dbm: number): number {
  return dbm + unitOffsetDb(S.levelUnit) + displayOffset.get();
}

/** What the user typed -> instrument-domain dBm. */
export function fromDisplayLevel(value: number): number {
  return value - unitOffsetDb(S.levelUnit) - displayOffset.get();
}

export function levelUnit(): LevelUnit {
  return S.levelUnit;
}

/**
 * Absolute level for a READOUT (marker table, marker OSD on the canvas, peak list).
 *
 * In dB (relative) mode the values on screen are differences against the reference, and
 * differences are never converted - that is why the offset must not be added there.
 */
export function fmtReadoutLevel(dbm: number, digits = 2): string {
  if (!Number.isFinite(dbm)) return '-';
  if (displayUnit.get() === 'dB') return dbm.toFixed(digits) + ' dB';
  return fmtLevel(dbm, digits);
}

export function fmtReadoutLevelFor(val: number, relativeDb: boolean, digits = 2): string {
  if (!Number.isFinite(val)) return '-';
  if (relativeDb) return val.toFixed(digits) + ' dB';
  return fmtLevel(val, digits);
}

/**
 * Y-axis tick label, e.g. the top line of the graticule.
 *
 * The absolute plot top and getY() both include the external offset. Axis labels therefore
 * convert the unit only: applying compensation again would disagree with marker readouts.
 * The relative (dB) axis converts nothing.
 */
export function fmtAxisLevel(dbm: number): string {
  if (displayUnit.get() === 'dB') return dbm.toFixed(0);   // relative axis: raw dB, no conversion
  return (dbm + unitOffsetDb(S.levelUnit)).toFixed(0);      // absolute axis: unit conversion only
}

/** Formatted absolute level in the selected unit, e.g. "-22.46 dBuV". */
export function fmtLevel(dbm: number, digits = 2): string {
  if (!Number.isFinite(dbm)) return '-';
  return `${toDisplayLevel(dbm).toFixed(digits)} ${S.levelUnit}`;
}

/** Wire the unit selector (id="select-level-unit") once at start-up. */
export function initLevelUnit(onChange: () => void): void {
  const sel = document.getElementById('select-level-unit') as HTMLSelectElement | null;
  if (!sel) return;
  sel.value = S.levelUnit;
  sel.addEventListener('change', () => {
    const v = sel.value as LevelUnit;
    S.setLevelUnit(LEVEL_UNITS.includes(v) ? v : 'dBm');
    onChange();
  });
}
