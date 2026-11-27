/**
 * EditorLens — shared shapes.
 *
 * The recorder observes; it never patches CM internals. Everything here is
 * produced from public seams: `EditorView.updateListener`, the block-widget
 * kernel's own lifecycle hooks, and explicit measure-site calls.
 */

export type WidgetEventKind =
  | "construct"
  | "eqHit"
  | "eqMiss"
  | "toDom"
  | "updateDOM"
  | "destroy";

export interface WidgetEvent {
  kind: WidgetEventKind;
  specId: string;
  /** Content identity used by `BlockWidget.eq`. */
  key: string;
  /** Render mode participates in identity: a live widget never adopts a
   *  reading-mode DOM, so an event without the mode is not attributable. */
  mode: string;
  from: number;
  /** Wall time of the lifecycle span, 0 for events that carry no work. */
  ms: number;
  t: number;
  /** rAF-sampled frame index (see `frame.ts`). */
  frame: number;
}

/** One rAF-sampled frame. `updates` counts dispatch-driven updates; a
 *  `measureUpdates` entry is the same listener firing from CM's measure phase
 *  with no transactions — CM's own signal that layout changed after the fact. */
export interface FrameRecord {
  frame: number;
  updates: number;
  measureUpdates: number;
  transactions: number;
  docChanges: number;
  selectionSets: number;
  geometryChanges: number;
  heightChanges: number;
  viewportChanges: number;
  widgetEvents: number;
}

export interface LensTotals {
  frames: number;
  updates: number;
  measureUpdates: number;
  transactions: number;
  docChanges: number;
  constructs: number;
  toDom: number;
  domUpdates: number;
  destroys: number;
  eqHits: number;
  eqMisses: number;
}

/** The three `requestMeasure` origins that exist in `packages/editor`. */
/** Per-spec rollup of the widget ledger (see `specs.ts`). */
export interface SpecSummary {
  specId: string;
  constructs: number;
  toDom: number;
  domUpdates: number;
  destroys: number;
  eqHits: number;
  eqMisses: number;
  /** Widgets still holding DOM: positive means built but never destroyed. */
  domBalance: number;
  /** Total wall time spent building widget DOM for this spec. */
  toDomMs: number;
  /** Total wall time spent adopting an existing DOM (`updateDOM`). */
  updateDomMs: number;
  /** Total wall time spent tearing a widget down. */
  destroyMs: number;
  /** Mean `toDOM` cost for this spec, rounded to 3 decimals. */
  avgToDomMs: number;
}

export type MeasureSite = "block-controller" | "embed-media" | "capabilities";

export type LensPhase =
  | "preview-build"
  | "preview-window"
  | "widget-dom"
  | "measure";

/** Wall time at one owned seam. Labelled a diagnostic because it is neither a
 *  benchmark sample nor comparable across machines. */
export interface LensPhaseSpan {
  phase: LensPhase;
  label: string;
  /** Sampled frame, so spans from one reproduced keystroke stay together. */
  frame: number;
  ms: number;
  /** The measure phase is counted by site and carries no clock reading. */
  site?: MeasureSite;
  count?: number;
}

/** Private-state readings that have no public CM surface (see internals.ts);
 *  absent when the snapshot was taken without a view. */
export interface LensInternals {
  heightSamples: number;
  crashedPlugins: number;
  decorationRanges: number;
}

/** Window-scoped work counters, read from the canonical rebuild stats.
 *  Reductions are null when their denominator is zero — no fabricated rate. */
export interface LensRebuild {
  builds: number;
  nodesVisited: number;
  docBytesVisited: number;
  ranges: number;
  widgetRanges: number;
  domReuse: number | null;
  eqHitRate: number | null;
}

export interface LensSnapshot {
  attached: boolean;
  totals: LensTotals;
  frames: readonly FrameRecord[];
  widgetEvents: readonly WidgetEvent[];
  measures: Record<MeasureSite, number>;
  /** Per-spec ledger rollup, so consumers never re-derive it. */
  specSummary: readonly SpecSummary[];
  rebuild: LensRebuild;
  phaseSpans: readonly LensPhaseSpan[];
  internals: LensInternals | null;
  flags: readonly string[];
}
