// Shared state types (leaf: no imports, so store.ts and results.ts can both use them).
// Measurement results remain independent of core/store.ts.

export interface RtaPacket {
  samples: Uint8Array;
  scale: number;
  offset: number;
  sequence: bigint;
}

export interface TraceState {
  id: number;
  mode: string;
  prevMode?: string;   // mode before Freeze (View) toggle, to restore on unfreeze
  raw: Float32Array | null;
  swpBandwidth?: { rbw: number; vbw: number };
  powers: Float32Array | null;
  avgSum: Float32Array | null;
  avgBinCounts?: Uint32Array | null;
  avgCount: number;
  reference: Float32Array | null;
  referenceRaw?: Float32Array | null;
  absorbedBins?: Uint8Array;
  isNormalized: boolean;
  _settling?: boolean;
  _normRefUserLocked?: boolean;
  _lastAbsorb?: number;
  _settleStart?: number;
  _noiseFloorT?: number;
  _floorAt?: number;
  _normBuf?: Float32Array | null;
  avgTarget: number;      // SWP average depth (0 = continuous)
  avgTargetRta: number;   // RTA average depth (mode-private, 0 = continuous)
  avgDomain?: 'log' | 'power'; // log (video dB mean) or linear power (RMS mW)
  rev?: number;           // monotonic mutation counter for display smoothing cache
  _smoothCache?: { src: Float32Array; rev: number; mode: string; w: number; out: Float32Array } | null;
  done: boolean;       // finite average completed
}

export interface MarkerState {
  id: number;
  enabled: boolean;
  mode: string; // OFF | NORMAL | DELTA
  idx: number;
  refId: number;
  traceId?: number | null; // null/undefined = active trace; 1..4 = specific trace T1..T4
  freq: number | null;
  tracking: boolean;
}

export interface ExtremaItem { i: number; v: number; sv?: number; f: number; a: number; }

export interface M3dBResult { peak: number; thresh: number; thr: number; pi: number; li: number; ri: number; lf: number; rf: number; lv: number; rv: number; bw: number; peakF: number; }

export interface HarmResult { f0: number; p0: number; count: number; list: { n: number; f: number; amp: number | null; dbc: number | null; idx: number; inSpan: boolean }[]; }

export interface StdSnap { traces: { mode: string }[]; markers: MarkerState[]; }

export interface ChanResult {
  centerHz: number; channelBw: number; obwPercent: number; acpOffset: number; acpBw: number;
  mainDbm: number | null;
  lowerDbc: number | null; upperDbc: number | null;
  obw: number | null; obwLow: number | null; obwHigh: number | null;
}

