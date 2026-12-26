# Leaf kind resolution

- Status: accepted — amended by [ADR-0139](../ui-layout/0139-unified-imperative-workspace-and-app-hub.md) §2.3: `ViewDescriptor` resolution moves onto `app.views`; classifier order, index-time materialization and the wire contract below stand unchanged.

A single Rust classifier (`classify_leaf`) decides what document surface a file opens as. Its result is materialized into `FileMetadata.leaf_kind` at index time and rides in the tree and graph payloads; the frontend consumes that value and never re-derives it when one is present. The two former authorities (frontend longest-extension short-circuit and backend `resolve_note_kind`) are merged — the `.excalidraw.md` data-loss divergence (a plain markdown file opened as a drawing and rewritten into an Excalidraw shell) is dead, and renamed drawings/boards/calendar notes classify correctly everywhere. Graph and tree opens pay zero classification IPC when the kind is indexed.

## §2.1 (One classifier, one ordering rule, one place)
`classify_leaf(path: &Path, content: Option<&str>) -> LeafKind` composes the format crates' own markers, which stay in their owning crates: `is_drawing_content`, `is_kanban_content`, `is_calendar_content`. Strict decision order:
1. `.md` path **with content** — content is truth: drawing → kanban → calendar → markdown. A plain `foo.excalidraw.md` is markdown; a renamed `board.md` is kanban.
2. `.md` path **without content** (unindexed fast scan, dataless placeholder) — no kind (`None`). The tree leaves `.md` nodes null until indexed metadata supplies the content-classified kind; a filename suffix is never used as a markdown/drawing/kanban/calendar guess for `.md`.
3. `.canvas` → canvas (extension contract, no content sniffing).
4. `.excalidraw` → drawing; `.kanban` → kanban.
5. Anything else → no document surface; attachments have no leaf. *(Rule 5 overridden by ADR-062: the markdown catch-all is removed.)*

`LeafKind` (`basalt-types`, hand-written serde as a plain string) is `Markdown | Drawing | Canvas | Kanban | Calendar | Custom(String)`. `Custom(String)` is the plugin-registration arm: an unrecognised tag maps to `Custom`, not an error. The wire form stays a plain string because `Custom` + `untagged` forces `deserialize_any`, which bincode rejects.

## §2.2 Index-time materialization
`LeafKind` is a `#[serde(default)]` field on `FileMetadata`. `prepare_note_batch` computes it once per note with content already in hand; every reduce path stores it (`index_directory`, `incremental_reindex`, incremental update sync). The watcher/mtime reindex keeps it fresh with no extra synchronization. The indexer's drawing arm exists everywhere the canvas arm exists (batch, walk, reindex, both stale-cleanup passes), so standalone drawings enter the cache and indexed/fast-scan trees agree on the file set.

## §2.3 Surfaces carry it; the frontend consumes
`GraphNodeMeta.leaf_kind` comes from `vault.metadata(path)` (absent for tag nodes). `FlatTreeNode.leaf_kind` is truth from the indexed tree; the fast scan sets it only for deterministic non-`.md` paths and leaves `.md` null, forcing the frontend to ask the backend rather than trust a markdown guess. The tree codec encodes the kind (including `Custom` names). `resolveLeafType(path, leafKind?)` is removed by ADR-062 in favor of `classify_entry` facts + `viewRegistry.resolve`; its former order was (1) provided `leafKind` as-is (common case, no IPC), (2) deterministic non-`.md` extension contracts, (3) plugin-registered extensions, (4) *(removed by ADR-062: backend markdown default — unmatched files route to the OS)*. Step 4 is overridden; the pure-extension short-circuit runs only when no indexed kind is present.

**Resolved link targets carry the same truth.** The tree's link-resolution result (and the block-widget link-target capability it feeds) includes the indexed `leaf_kind`; embed claims branch on that kind instead of parsing the link spelling or path extension. No second classifier or cache is introduced.

**Unchanged:** the view registry maps resolved kinds to components (rendering, not classification); tabs keep persisting `leafType`; search results keep their wire shape. `resolve_note_kind` answers from indexed metadata when present, so a sub-second staleness window exists while the watcher catches an edit — acceptable, with a disk-read fallback for unindexed files. The match in `classify_leaf` stays an intentional match, not an abstraction, until a fourth caller needs one. Tests: plain `.md`, renamed drawing/board, plain `foo.excalidraw.md`, `.canvas`/raw drawing JSON, unindexed `.md` (no kind until indexed), marker calendar `.md`, indexer leaf kinds, and fast-scan/warm-tree hydration parity.
