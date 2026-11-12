# ADR-098: Block Widget Host — Host-Owned Lifecycle, One Capability Bundle, No Registries

**Decision (TL;DR):** A block widget is declared by two methods (`claim`, `mount`) over one injected capability bundle. The kernel owns the entire CodeMirror widget contract — identity, DOM reuse, height, event policy, data lifecycle, teardown — and no widget instance is ever reachable from module scope.

## Status

Accepted (2026-11-11). Supersedes ADR-015 rule 14 as implemented. Extends ADR-012 (single-pass walk), ADR-085 (window-scoped presentation), ADR-090 (lifecycle primitives).

## Context

The `BlockWidgetSpec` builder API handed callers CodeMirror's job: seven optional callbacks plus a `WidgetType` subclass each caller wrote by hand. Measured across the nine widget modules, **589 of 2,250 code lines (26%) were kernel scaffolding or the same policy re-implemented** — the caret-reveal rule appeared six times in two spellings, four widgets re-derived the same span arithmetic, and three widgets each kept a module-global `Set` of live instances.

Four defects made the old shape untenable rather than merely verbose:

1. **Instance-keyed state is wrong under CodeMirror reuse.** CM binds the *new* widget instance to the *old* DOM (`@codemirror/view` dist `index.js:2547`) and never destroys a `Reused.DOM` tile (`:3442-3449`, `if (r == null) tile.destroy()`). Widgets registered themselves in `toDOM` and unregistered in `destroy`, so the entry that survived was never the entry that was added: the live-instance sets grew without bound and every refresh walked disconnected widgets.
2. **`eq()` was impure.** To keep DOM across rebuilds, two widgets wrote `this.from = other.from` inside the comparison predicate — a side effect on CM's decoration-comparison path.
3. **A dead mode facet.** `blockWidgetModeFacet` had no provider anywhere, so `"dim"`/`"none"` were unreachable and `decorateDim` never ran, while ADR-015 rules 11/14 described the capability as shipped.
4. **Capability plumbing was duplicated three ways** — `EditorConfig` (~20 callbacks), 15 exported facets, and per-widget constructor parameters.

Two facts bound the design. `view.posAtDOM(root)` returns the block start for a widget tile (`posFromDOM` falls through to `return start` for widget tiles, `index.js:3164-3166`), so a widget's position never needs caching. And CodeMirror ignores mutations inside widget DOM (`DOMObserver.readMutation` returns `null` for `tile.isWidget()`, `:7329-7332`), so a widget may own its subtree — but cannot expect CM to notice its height.

## Decision

### 1. Two methods, one bundle

```ts
interface BlockWidgetSpec<T> {
  id: string;
  precedence?: number;                                   // default 0; ordering only
  claim(probe: BlockProbe): boolean;                     // O(1), allocation-free
  span?(source: BlockSource): { from: number; to: number } | null;
  fetch?(source: BlockSource, host: BlockHost): DataRequest<T> | null;
  mount(source: BlockSource, ui: BlockUi<T>): Mounted<T>;
  height(source: BlockSource): number;                   // required; -1 = unknown
  reveal?: "caret" | "never";                            // default "caret"
  events: "own" | "editor";                              // required, no default
  theme?: Extension;
}
```

`BlockProbe` is flat (`node`, `info`, `bodyLength`, `raw`). `BlockSource` is text plus positions plus `mode` and `raw`. **A widget never receives `EditorState`, `EditorView`, or a `SyntaxNodeRef`.** Structure, when a widget wants it, is re-parsed from text by the widget itself — the callout renderer already does exactly this with its own cached parser.

`BlockHost` is the single capability bundle (`frontmatter`, `runQuery`, `runTasksQuery`, `openLink`, `onToggleTask`, `onEditTask`, `resolveAsset`, `getDrawingSvg`, `linkTargetKind`, `isIndexing`). Raw-mode state is **not** in the bundle: `BlockSource.raw` is its only source. `BlockHost` replaces five widget facets; `openLinkFacet` survives because `preview/links.ts` and `preview/wiki-navigation.ts` consume it, and those are not widget consumers.

First-party specs do not set `precedence`; it exists for ordering when several specs legitimately claim the same node. Built-in renderers are protected from plugin shadowing by the reserved-tag rule (ADR-100 §3), not by a precedence tier — a tier would have made load order the tiebreak, which is the failure mode this design exists to avoid.

### 2. The kernel owns the CodeMirror contract

Exactly one internal `WidgetType` subclass. It owns `eq`, `updateDOM`, `estimatedHeight`, `ignoreEvent`, `destroy`, and the per-DOM controller.

**Per-DOM state lives in `WeakMap<Element, Controller>`, keyed by the element.** This is the only store that is correct under both CM reuse paths: the element is stable across reuse, so the controller is always found, and `destroy(dom)` disposes the controller the DOM actually belongs to.

**`updateDOM` must validate the descriptor stored for that DOM and return `false` on mismatch.** With a single shared widget class, CM's reuse pass can offer any widget's DOM in the same line bucket (`:2527-2541` matches on `constructor ==` then `updateDOM`); without the check the wrong content is adopted. Distinct per-widget classes used to fail that check by accident.

**Identity is content, never position:** `specId + key + mode`, where `key` is the `DataRequest.key` for a data widget and `source.text` otherwise. `eq` is pure — no mutation, no allocation, no layout read.

**Edits are block-relative, and the controller remaps its span on every doc change.** A widget that stored an absolute offset would write into whatever text a later edit pushed over that number — the reused-DOM path never calls `updateDOM`, so there is no second chance to correct it. `ui.edit` / `ui.reveal` / `ui.lineAt` therefore take offsets from the block start, and `remap` maps `from` with association `+1` (text inserted at the block start is *before* it) and `to` with `-1` (text at the end is *after* it), then notifies the mounted widget so a spec's cached span cannot go stale. One deliberate allowance: `ui.edit` may replace up to the end of the line immediately following the block, because a table commit rewrites its `<!-- TBLFM: … -->` line together with the table.

**`height` is required, and `-1` is a legal value.** Requiring the field makes the omission a compile error; allowing `-1` avoids forcing async widgets to invent a number (CM substitutes one line height for an unknown block).

### 3. Arbitration is explicit

Specs sort by `precedence` descending, then registration order. The first spec whose `claim` returns true **consumes the node**; no other spec sees it. Previously every matching spec emitted a replace on the same span, so two plugin specs claiming one fence produced stacked widgets.

Reserved fence tags (`dql`, `tasks`, `mermaid`, `math`, `html`) are rejected for plugin specs at parse time, so arbitration between first-party and plugin is decided by rule rather than by load order.

### 4. The data plane is host-owned and registry-free

**`fetch` absent or returning `null` means "no data source", never "no widget".** The widget still mounts with `state: { status: "idle" }` in both `live` and `reading` mode, and the spec decides what idle looks like. A spec declines a node in exactly two ways: `claim` returns false, or `span` returns `null`. This rule is load-bearing: treating `null` as "skip" made DQL and task blocks render raw fences in reading mode and in PDF export, where no query capability is wired.

`fetch` returns `{key, load(signal)}`. The kernel keeps one **ref-counted flight map** keyed by `key`: the key is the dedupe identity, and the flight's `CancellationTokenSource` fires only when the last subscriber leaves. A second dedupe layer would be redundant — the map's existence check already guarantees one `load` per key — so `SingleFlight` is deliberately *not* used here (it is used where there is no ref count to maintain, e.g. note IO). A data arrival calls `mounted.update(source, ui)`; it never remounts.

**Shared loads are ref-counted by subscriber, not owned by a controller.** Two panes showing the same note share a `key` by design, so a load must outlive any single handle: aborting one controller removes only its subscription, and the underlying `load`'s signal fires only when the last subscriber goes away. Per-controller cancellation of a shared promise would flip a valid widget in one pane to `error` because the user closed a tab in another.

Invalidation is a **StateEffect dispatch**, `invalidateBlockWidgets(view)`, following the `requestPreviewRebuild(view)` precedent. There is no module-level registry of widget instances and no global `refreshBlockWidgets()`.

`fetch` does not run while `host.isIndexing()` is true: during tier-2 hydration a query returns a partial row set with no error (ADR-038), which is indistinguishable from truth.

### 5. Sanitization is a mount concern

`mount` sanitizes; the build never does. ADR-085 §5 already moved DOMPurify to `toDOM`; this ADR states the rule for every contributor.

## Consequences

- Deleted: `BlockWidgetMode`, `blockWidgetModeFacet`, `decorateDim`, `PreviewBuild.widgetModels` (zero production consumers), the `hasFrontmatter` id-inspection, three module-global widget `Set`s, `clearTaskQueryCache`/`clearQueryCache`, `refreshBlockWidgets` and the three `refresh*Widgets`, `notifyEditorOfSizeChange` as a caller-facing API, and six `eq` overrides with their span mutation.
- A widget author writes `claim` + `mount` (+ optional `height`, `span`, `fetch`) and learns no CodeMirror API. The four remaining CM facts are declarative scalars.
- Cost of a window rebuild is unchanged (0.03–0.10 ms, 11–15 nodes, flat to 500 KB per `docs/benchmark-stats.md` §11); the change removes per-widget lifecycle code, not walk work.
- **Re-derivable, or not stored.** Widget identity does not survive a window rotation by design, so anything a widget wants to keep must be expressed in its key or dropped. A widget that cannot re-render correctly from (block text, spec) alone is a design error, not a kernel limitation.
- Composers do not live here; see ADR-099.

## Known debt (recorded, not resolved)

- Resolved 2026-11-12: `FrontmatterEditFn` now takes `EditorCapabilities`, not `EditorView`, and `internalBlockView` is deleted. The table `</>` toggle consumes the same bundle (`scrollSnapshot()` + `dispatch`). `internalBlockCapabilities(ui)` remains the kernel's two-caller accessor to that bundle (frontmatter panel, table chrome); it is excluded from the package barrel and documented at its definition. A new caller needs a capability added to the one interface, never a second accessor.
- The drawing spec is registered only when `getDrawingSvg` is configured, because `claim` cannot see the host. Without the capability the block falls through to the embed chip.
