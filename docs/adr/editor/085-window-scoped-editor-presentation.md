# ADR-085: Window-Scoped Editor Presentation

**Decision (TL;DR):** Live-preview decorations are built for a window (viewport + overscan + selection), never for the document.

## Status

Accepted (2026-10-23)

**Supersedes:** ADR-012 rule 3 ("Viewport-independence for StateField-owned decorations"), ADR-033's 4 KB lazy threshold / hysteresis / idle-scheduler rows, and ADR-019 rules 1 & 3 as implemented (sanitize ran in `parse`, and "CM6 builds widgets lazily" was false for models).

**Extends:** ADR-012 (single-pass walk), ADR-022 (single renderer), ADR-061 (pointer-gated reveal).

## Context

The engine built `PreviewState` for the whole document in a `StateField` (`preview/live-preview.ts`), then relied on a 4 KB threshold + idle `PreviewScheduler` to keep typing dispatch cheap. Measured against the real extension stack (jsdom, 100 KB/500 KB synthetic notes):

| build | 100 KB | 500 KB | scaling |
|---|---:|---:|---|
| `buildPreviewState` prose | 0.47 ms | 12.33 ms | linear |
| `buildPreviewState` blocks | 44.70 ms | 237.39 ms | linear |
| `buildPreviewState` dql | 4.37 ms | 32.86 ms | linear |
| typing dispatch (lazy path) | 0.48 ms | 2.08 ms | mapping only |

Three facts drove the decision:

1. **Typing above 4 KB already did no walk** — it mapped decorations and the scheduler paid the full-document walk on the next idle tick. The measured dispatch number excluded the work it deferred.
2. **The walk was the bug, not the widget count.** Every block widget implements content-keyed `eq` (CM reuses DOM); the cost is model construction, `spec.parse`, and — for HTML — `sanitizeHtml` (259 DOMPurify runs per full build of a 100 KB note, and a 256-entry cache thrashes at 259 distinct blocks).
3. **CM6 itself forbids the obvious workaround.** `block: true` / line-spanning replacements supplied by a ViewPlugin throw `"Block decorations may not be specified via plugins"` (`@codemirror/view` `DocView.dynamicDecorationMap`). Obsidian ships the same split (`entry.js:185516-185628`): inline/line decorations in ViewPlugins over `visibleRanges`, multi-line block widgets in a `StateField` gated on a viewport parse check. A StateField is the sanctioned place for block decorations — it just must not be document-scoped.

## Decision

### 1. The unit of work is a window

`buildPreviewWindow(state, {from, to}, opts)` performs the one fused pre-order walk over the syntax-tree nodes *intersecting* the window. The window is:

```
viewport.visibleRanges ∪ (overscan ±30 lines) ∪ every selection range
```

`iterateWindow` (`preview/collector/window.ts`) starts at the first top-level node ending after `from` (`TreeCursor.childAfter`) and walks forward, stopping when a node starts after `to`. A plain `tree.iterate({from, to})` is **not** acceptable: it still visits every sibling in the document and only gates `enter` (`@lezer/common` `Tree.iterate`).

Nodes that start before the window but overlap it are entered whole, so block-widget spans are never clipped.

### 2. StateField stays, but it is window-scoped

- The `StateField` holds only the window's decorations. It is the CM6-sanctioned provider for `block: true` replacements and atomic ranges.
- A `ViewPlugin` (`WindowSyncPlugin`) computes the window from the view and dispatches `setPreviewWindow` when it changes. A StateField cannot read a view; the effect is the only bridge. It is deferred (`setTimeout 0`) because CM forbids dispatch during an update.
- Field update triggers: `docChanged`, explicit selection, `setPreviewWindow`, foreground effect, syntax-tree identity change (background parse growth), pointer hold. **No idle scheduler, no thresholds, no mapping-and-converge.** Every doc change rebuilds the window.
- `create` builds the document head (or the whole document in `"document"` mode) so a state created without a view still paints; the sync plugin replaces it with the real viewport one tick later.

### 3. Tag marks are folded into the same walk

The separate `tagMarksPlugin` read another plugin's `codeBlockRanges` and could see last frame's value depending on plugin order. Tag scanning is a regex over the same window lines and now runs inside `buildPreviewWindow`.

### 4. Widget parse is capability-limited

`BlockWidgetSpec.parse(node, env)` receives a `BlockWidgetEnv` — `renderMode`, `headPos`, `window`, `text(from,to)`, `lineAt`, the three facets a parse legitimately needs, and the raw-mode predicates. It does **not** receive `EditorState`, so a contribution cannot walk the document from the render path.

### 5. Sanitization is a render-boundary concern

`htmlBlockSpec.parse` no longer calls `sanitizeHtml`; `toDOM` does. A CM `WidgetType.toDOM` runs only for widgets CM materialises, so off-screen blocks never pay DOMPurify. This also makes the "sanitize when a block first enters a widget" rule (ADR-019 rule 1) true instead of aspirational.

### 6. Whole-document builds are explicit and off the keystroke path

`previewBuildModeFacet.of("document")` selects `buildPreviewState`'s whole-document walk. It exists for PDF export/print (`features/export/lib/pdf.ts`) and nowhere else. An editing surface never sets it.

## Consequences

- Cost of a preview build is a function of the window, not the note: 100 KB → 500 KB, same 60-line window, 14–15 entered nodes, 14–15 widgets, 0 sanitize calls, ~0.03–0.06 ms (measured).
- Selection/click/scroll no longer pay a full-document rebuild; typing above 4 KB no longer defers an O(document) idle walk. Open-cold at a mid-document position is bounded by `ensureSyntaxTree(window.to, 16 ms)` and converges as CM's parser grows the tree (the field rebuilds on tree identity).
- The properties panel no longer reads `getBlockWidgetModel` from a mounted widget; it parses the frontmatter text (`features/editor/lib/frontmatter.ts`), so it works when the block is outside the window.
- Scroll now costs one window rebuild per viewport change (±30 lines). That is the traded axis: O(window) on scroll instead of O(document) on every edit.
- A per-view decoration array (`widgetModels`) no longer exists as editor state; widget models are a build artifact of the window.

## Invariants (enforced)

| Test | Asserts |
|---|---|
| `packages/editor/tests/preview/window-scope.test.ts` | `iterateWindow` equals a filtered full walk for the same range; the same 60-line window does identical node/widget/decoration work at 4 KB, 10 KB, 100 KB, 500 KB; a 36-line window stays under 400 nodes on a 500 KB note; document mode still exceeds window mode. |
| Counters in `perf/rebuild-stats.ts` | `nodesVisited`, `docBytesVisited`, `sanitizeCalls`, `sanitizeMisses`, `widgets`, `toDom`, `builds`. `layout-probe` reports per-keystroke values and sets `editorBenchmarkState.active` while measuring with real `input.type` transactions. |

## Alternatives rejected

- **ViewPlugin-owned decorations (the first attempt).** Rejected by CM6 at runtime for block and line-spanning replacements; not a style choice.
- **Dirty-range invalidation instead of rebuilding the window.** Lezer exposes no tree diff; a markdown edit can restructure arbitrarily far away (fence/HTML open/close). Rebuilding the window is cheaper than proving locality.
- **Document-wide block decorations in a field (status quo).** Keeps O(document) widget construction — the exact metric this ADR removes.
- **Idle scheduler / 4 KB threshold.** Hides the work from the measured dispatch interval instead of removing it; deletes the deferred rebuild from the benchmark's own gate.

## References

- `packages/editor/src/preview/collector/window.ts` — intersecting traversal.
- `packages/editor/src/preview/collector/walk.ts` — `buildPreviewWindow` / `buildPreviewState`.
- `packages/editor/src/preview/live-preview.ts` — field, `setPreviewWindow` bridge, `previewBuildModeFacet`.
- `packages/editor/src/block-widgets/registry.ts` — `BlockWidgetEnv`.
- `apps/desktop/src/renderer/features/export/lib/pdf.ts` — the document-mode consumer.
- Obsidian 1.14.4 recovered bundle: `entry.js:184566-184570` (map when the viewport isn't parsed), `184852-184879` (visibleRanges walk for inline/line decorations), `185516-185628` (block widgets in a StateField with `EditorView.decorations.from`), `185866-185880` (atomic ranges derived from visible decorations).
