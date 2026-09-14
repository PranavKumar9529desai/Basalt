/**
 * Live Preview — thresholds / parse budgets shared by the collector walk,
 * the field update path (live-preview.ts), and the scheduler.
 */

/**
 * Docs at or below this size rebuild their preview synchronously per
 * keystroke (measured ~1–2ms there — cheaper than bookkeeping). Larger docs
 * map decorations lazily through the change and defer full structure rebuilds
 * to an idle tick (see `PreviewScheduler`). Shared by the collector, the field
 * update path, and the scheduler.
 */
export const LAZY_DOC_THRESHOLD = 48 * 1024;

/**
 * Hysteresis window (ADR-040) preventing keystroke jitter near the 48KB threshold.
 * A document above LAZY_DOC_THRESHOLD remains in lazy mode until it drops below
 * (LAZY_DOC_THRESHOLD - LAZY_DOC_HYSTERESIS).
 */
export const LAZY_DOC_HYSTERESIS = 4 * 1024;

/**
 * Forced-parse budget for `ensureSyntaxTree`, doc-size adaptive (see
 * `buildPreviewState`): small docs (≤ LAZY_DOC_THRESHOLD) get enough headroom
 * to finish in one synchronous pass on the keystroke path; huge docs — where
 * typing already takes the lazy path and full rebuilds only happen on
 * selection moves / idle catch-up — are capped to ~1 frame so opening a
 * 25k-note-scale document never blocks the main thread for hundreds of ms.
 * The idle `PreviewScheduler` + CM's own background parse worker grow the
 * tree to full coverage between interactions.
 */
export const PARSE_BUDGET_MS = 16;
export const FULL_PARSE_BUDGET_MS = 300;
