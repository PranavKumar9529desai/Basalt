/**
 * Live Preview — DOM walk / widget collection (ADR-038 split of
 * live-preview.ts).
 *
 * Public API of the collector module: the single fused pre-order tree walk
 * that builds every live-preview decoration (`buildPreviewState`), the
 * `DecorationCollector` factory it writes into (`makeCollector`), the
 * `PreviewState` shape it produces, the shared lazy-mode thresholds, and the
 * horizontal-rule theme. Runs inside StateField create/update — no view
 * access. See live-preview.ts for the pipeline invariants (ADR-019).
 * Internal structure: `./walk` (walk skeleton), `./dispatch` (node-type
 * category dispatch), `./context` (context construction), `./collector`
 * (range-collector factory + decoration caches), `./constants` (thresholds /
 * parse budgets), `./preview-state` (state shape), `./hr-widget` (HR widget
 * + theme).
 */
export { LAZY_DOC_THRESHOLD, LAZY_DOC_HYSTERESIS } from "./constants";
export { HR_THEME } from "./hr-widget";
export { makeCollector } from "./range-collector";
export type { PreviewState } from "./preview-state";
export { buildPreviewState } from "./walk";
