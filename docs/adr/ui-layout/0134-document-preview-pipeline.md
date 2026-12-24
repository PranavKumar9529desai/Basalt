# ADR-0134: Unified Document Preview Pipeline and Renderer LRU

> **Superseded in part by [ADR-0151](0151-vanilla-ui-signals-basalt-view.md) and [ADR-0152](../cache-storage/0152-workspacedb-persistence-authority.md):**
> module-global `PreviewLruCache`, preview-trace caches, and the boot-time
> preview-adapter prefetch are deleted; reusable caching stays in Rust and only
> bounded view-local presentation state survives. Excalidraw `exportToSvg`,
> frame-yielding, and lazy vendor previews stand.

## Context

Folder Base cards (`compact` `preview variant`) and Search previews (`full` `preview variant`) share `DocumentPreview` and `previewRegistry` in `@workspace/views` (ADR-0125). Profiling on a real 25k-scale Obsidian vault (`VITE_BENCH=1`) showed:
- `drawing` (Excalidraw) warm-chunk `mount→ready` was dominated by a `60ms` debounce, unthrottled concurrent `exportToSvg` bursts, repeated `normalizePreviewSvg` work, and uncached `null` (empty drawing) results.
- `markdown` cold `mount→ready` (`383ms` median on 30 cards) was caused by synchronous CodeMirror `EditorState.create` + `EditorView` creation for all cards in a single frame.
- `canvas`, `kanban`, and `calendar` cold mounts hit a `~304ms` floor from on-demand `React.lazy` chunk fetching on first open.

## Decision

1. **Keep Excalidraw `exportToSvg` as the canonical drawing preview renderer**: Do not maintain a parallel custom Rust SVG renderer for Excalidraw scenes. Instead, eliminate pipeline overhead around `exportToSvg`:
   - `0ms` debounce for `compact` (`60ms` preserved for `full` search navigation).
   - 2-slot frame-yielding concurrency queue (`acquireSvgExportSlot` / `releaseSvgExportSlot`) so burst mounts paint progressively without blocking the main thread.
   - Normalized SVG + `null` (empty scene) sentinel caching.
2. **No Rust-side persisted preview cache**: Preview content changes frequently and already reads fast (`~3ms` for warm-chunk `canvas`); avoiding a `redb`/Moka preview cache prevents mutation-invalidation complexity.
3. **Single renderer-side `PreviewLruCache` tier in `@workspace/views`**:
   - `contentCache` (`200` entries), `parsedPreviewCache` (`200` entries, used by `useParsedPreview`), `PreviewLruCache`-backed `useCachedPreview` (`200` entries, used by `DrawingPreview`), and `editorStateCache` (`64` entries for CM6 thumbnails) all invalidate cleanly on vault/file changes and `resetAllPreviewCaches()`.
4. **Frame-budgeted CM6 mount staggering and idle adapter prefetch**:
   - Cold `mountMarkdownThumbnail` mounts yield across frames beyond an `8ms` per-frame budget while warm cached `EditorState` mounts remain synchronous.
   - `registrations.ts` idle-prefetches the tiny (`~41 KB` total) `preview adapter` chunks (`DrawingPreview`, `KanbanPreview`, `CanvasPreview`, `CalendarPreview`) via `requestIdleCallback` without eagerly loading heavy leaf runtimes (`excalidraw-vendor`, `xyflow`, `EventCalendarView`).

## Consequences

- Warm-chunk `drawing` `mount→ready` median improves from `124ms` to `58.2ms` (`min` `10.6ms`), warm-cache `drawing` `p95` improves from `127.7ms` to `10.7ms`, and cold `markdown` `mount→ready` median improves from `383.2ms` to `181.5ms` (`min` `53.5ms`), with full Excalidraw fidelity (hand-drawn fonts, bound text, embedded images, arrow masks).
- First-time folder opens for `canvas`, `kanban`, and `calendar` avoid the `~304ms` Suspense chunk-fetch stall once boot idle completes.
