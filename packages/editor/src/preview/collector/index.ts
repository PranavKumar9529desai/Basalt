/**
 * Live Preview — DOM walk / widget collection (ADR-031 split of
 * live-preview.ts).
 *
 * Public API of the collector module: the single fused pre-order walk scoped
 * to a window (`buildPreviewWindow`), the whole-document variant used only by
 * export/print (`buildPreviewState`), the `PreviewBuild` shape it produces,
 * the intersecting traversal, and the collector factory. See live-preview.ts
 * for the pipeline invariants.
 */
export { FULL_PARSE_BUDGET_MS, PARSE_BUDGET_MS } from "./constants";
export { HR_THEME } from "./hr-widget";
export { makeCollector } from "./range-collector";
export { clampWindow, iterateWindow } from "./window";
export type { PreviewWindow } from "./window";
export type { PreviewBuild } from "./preview-state";
export { buildPreviewState, buildPreviewWindow } from "./walk";
