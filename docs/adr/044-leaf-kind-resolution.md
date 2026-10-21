# ADR-044: Leaf Kind Resolution — One Classifier, Indexed Truth

**Decision (TL;DR):** A single Rust classifier (`classify_leaf`) decides what document surface a file opens as. The result is materialized into `FileMetadata.leaf_kind` at index time and carried in the tree and graph payloads; the frontend consumes that value and never derives it from scratch when one is present.

**Status:** Accepted (2026-09-15), revised 2026-10-09 (calendar arm ADR-051, `Custom` arm ADR-049); §2.1 rule 5 and §2.3 step 4 overridden by ADR-082 (2026-10-21)
**Date:** 2026-09-15
**Extends:** ADR-008 (instant note creation), ADR-015 (frontmatter engine), ADR-034 (zero-AST scanner), ADR-038 (two-tier boot), ADR-051 (core calendar), ADR-049 (dynamic plugin leaf types)
**Supersedes:** the extension-authoritative short-circuit for `.md`-suffixed paths; the missing drawing arm of the vault indexer
**Sources:** Obsidian (extension core routing + plugin `file-open` hook overrides), VS Code (language registry, content detection only for ambiguous files), GitHub Linguist (single decision table, strict priority), JetBrains (`FileTypeRegistry` canonical, detector subordinate)

---

## 1. Context

Leaf-kind resolution was split across two authorities:

1. **Frontend** (`shared/resolveLeafType.ts` + `leafRegistry.leafTypeForPath`): longest-extension match, short-circuiting without consulting Rust for any non-`.md` result.
2. **Backend** (`resolve_note_kind` command): read the file and apply marker classification.

They agreed on everything except one class: **`.md`-suffixed files with a drawing extension** (`.excalidraw.md`). A plain-markdown file named `foo.excalidraw.md` opened as a drawing by extension while the vault indexed it as markdown — and saving it from the drawing view rewrote the plain content into an Excalidraw shell. A second drift of the same family: the indexer indexed `.md` and `.canvas` but not `.excalidraw`, so standalone drawings never entered the graph cache and silently disappeared from the indexed tree.

`FileMetadata` carried no kind at all — leaf type was a purely frontend runtime concept, re-derived at every open.

---

## 2. Decision

### 2.1 One classifier, one ordering rule, one place

`classify_leaf(path: &Path, content: Option<&str>) -> LeafKind` in `crates/basalt-vault/src/leaf.rs:23`. It composes the format crates' own markers, which stay in their owning crates: `is_drawing_content` (basalt-drawing), `is_kanban_content` (basalt-kanban), `is_calendar_content` (basalt-calendar).

Decision table, strictly in order:

1. **`.md`-suffixed path WITH content** — content is truth:
   `is_drawing_content` → `drawing`; else `is_kanban_content` → `kanban`; else `is_calendar_content` → `calendar`; else `markdown`.
   A plain `foo.excalidraw.md` is markdown; a renamed board `board.md` is kanban.
2. **`.md`-suffixed path WITHOUT content** (unindexed, fast scan) — provisional hint only:
   `.excalidraw.md` / `.drawing.md` → `drawing`; `.kanban.md` → `kanban`; `.calendar.md` → `calendar`; else `markdown`.
3. **`.canvas`** → `canvas`. The format is the extension contract (JSON Canvas); no content sniffing.
4. **`.excalidraw`** → `drawing`; **`.kanban`** → `kanban`. Same reasoning.
5. **Anything else** → no document surface (`None`). Attachments have no document leaf. *(Overridden by ADR-082: the markdown catch-all is removed.)*

`LeafKind` (in `basalt-types`, hand-written serde as a plain string) is:

```
Markdown | Drawing | Canvas | Kanban | Calendar | Custom(String)
```

`Custom(String)` is the ADR-049 arm: a plugin-registered leaf kind is data, not an error — `LeafKind::from_str` maps an unrecognised tag to `Custom` rather than failing. The wire form stays a plain string because `Custom` + `untagged` forces `deserialize_any`, which bincode rejects.

### 2.2 Index-time materialization

`LeafKind` is a `#[serde(default)]` field on `FileMetadata` (`basalt-types/src/metadata.rs:43`). `prepare_note_batch` computes it once per note — content is already in hand there (`classify_leaf(path_ref, Some(&content))`, indexer.rs:124) — and every reduce path stores it: `index_directory`, `incremental_reindex`, `apply_incremental_updates` / `sync_incremental_updates_to_db`. The watcher / mtime reindex keeps it fresh with no extra synchronization machinery.

**`.excalidraw` gap closed:** the indexer's drawing arm exists everywhere the canvas arm exists — `prepare_note_batch`, `index_directory` walk, `incremental_reindex`, and both stale-cleanup passes. Standalone drawings now enter the cache, so the indexed tree and fast-scan tree agree on the file set. `CACHE_VERSION` bumped once for the schema change and the two-tier boot absorbed the one-time reindex (that counter no longer exists — ADR-052 replaced the whole versioned cache with redb).

### 2.3 Surfaces carry it; the frontend consumes

- `GraphNodeMeta.leaf_kind` (`snapshot.rs:50`) — sourced from `vault.metadata(path)`; absent for tag nodes.
- `FlatTreeNode.leaf_kind` — the indexed tree sets the truth; the fast scan (no content reads) sets it only for deterministic non-`.md` paths and leaves `.md` null, which forces the frontend to ask the backend rather than trust a markdown guess.
- The BTRE tree codec encodes the kind (including the `Custom` name) in `tree/binary.rs`.
- `resolveLeafType(path, leafKind?)` in the frontend, removed by ADR-082, which replaces it with `classify_entry` facts and `viewRegistry.resolve`. Former order:
  1. a provided `leafKind` is returned as-is — the common case, no IPC;
  2. deterministic non-`.md` extension contracts (`.canvas`, `.excalidraw*`, `.kanban*`, `.calendar*`);
  3. `leafRegistry.leafTypeForPath(path)` — plugin-registered extensions (ADR-049);
  4. *(Removed by ADR-082: the backend `resolve_note_kind` markdown default no longer exists; unmatched files route to the OS.)*

The divergence is gone because the indexed kind rides along in the tree/graph payloads; the pure-extension short-circuit in step 2 only runs when no indexed kind is present, and a plain `foo.excalidraw.md` opened from the indexed tree carries `leaf_kind: "markdown"`.

---

## 3. What does NOT change

- The view registry (`registrations.ts`) maps resolved kinds → components. Rendering, not classification.
- Tabs keep persisting `leafType`; restore is untouched.
- Search results keep their wire shape and route through `resolveLeafType`.

---

## 4. Consequences

- **Positive:** the ordering rule and marker precedence exist in exactly one Rust module; every surface consumes its output.
- **Positive:** the `.excalidraw.md` plain-note data-loss divergence is dead; renamed drawings/boards/calendar notes classify correctly everywhere.
- **Positive:** graph opens and tree opens pay zero classification IPC when the kind is indexed.
- **Negative:** one-time reindex on upgrade (absorbed by ADR-038's two-tier boot, and moot for cache resets under ADR-052).
- **Negative:** `resolve_note_kind` answers from indexed metadata when present, so a sub-second staleness window exists while the watcher catches an edit. Acceptable — the same model as Obsidian's metadata cache, and the disk-read fallback covers unindexed files.
- **Risk:** each new leaf crate adds an arm to the match in `classify_leaf`. Three so far (drawing, kanban, calendar); the table is intentionally a match, not an abstraction, until a fourth caller needs one.

---

## 5. Testing

- `classify_leaf` unit tests in `leaf.rs`: plain `.md` → markdown; renamed drawing/board → drawing/kanban; plain `foo.excalidraw.md` → markdown; `.canvas` / raw drawing JSON → canvas/drawing; unindexed `.md` → markdown; marker calendar `.md` → calendar.
- Indexer tests: `.canvas`, `.excalidraw`, and marker-embedded `.md` files land with the right `PreparedNote.leaf_kind`.
- Frontend `resolveLeafType.test.ts`: removed with `resolveLeafType` (ADR-082).
