# ADR-052: Leaf Kind Resolution — One Classifier, Indexed Truth

**Decision (TL;DR):** A single Rust classifier (`leaf_kind`) decides what document surface a file opens as. The result is materialized into `FileMetadata` at index time and consumed by every frontend surface; the frontend never derives leaf kind from extensions, and every `.md`-suffixed path falls back to backend content classification when no indexed kind exists.

**Status:** Accepted (2026-09-15)
**Date:** 2026-09-15
**Extends:** ADR-010 (instant note creation), ADR-022 (frontmatter engine), ADR-041 (zero-AST scanner), ADR-046 (two-tier boot)
**Supersedes:** the extension-authoritative short-circuit in `resolveLeafType.ts` for `.excalidraw.md` paths; the missing drawing arm of the vault indexer
**Sources:** Obsidian (extension core routing + plugin `file-open` hook overrides), VS Code (language registry, content detection only for ambiguous files), GitHub Linguist (single decision table, strict priority), JetBrains (FileTypeRegistry canonical, detector subordinate). Links in §9.

---

## 1. Context & Motivation

### 1.1 Two classification authorities, reconciled for everything except one class

Leaf-kind resolution (what opens a file: markdown / drawing / canvas / kanban) was split across two implementations:

1. **Frontend** (`apps/tauri/src/shared/resolveLeafType.ts` + `leafRegistry.leafTypeForPath`): longest-extension match (`.excalidraw.md` beats `.md`, `.canvas` → canvas), short-circuiting without consulting Rust for any non-`.md` result.
2. **Backend** (`resolve_note_kind` command): reads the file and applies marker classification — `is_drawing_content` (Excalidraw shell / raw JSON), `is_kanban_content` (`kanban-plugin:` frontmatter).

The two agreed on everything except one class: **`.md`-suffixed files with a drawing extension** (`.excalidraw.md`). A plain-markdown file named `foo.excalidraw.md` opened as a drawing by extension while the vault indexed it as markdown — and, worse, _saving it from the drawing view would rewrite the plain content into an Excalidraw shell_. The codebase's own doc comments stated the intended rule ("the marker is the judge; the extension is a fast path") — the FE short-circuit was the lone violator.

A second drift of the same family: **the indexer indexed `.md` and `.canvas` but not `.excalidraw`** (`prepare_note_batch` has only those two arms), while `is_note_path` already included drawing and the indexed tree (`build_flat_tree`) filters `note_paths()` by `is_note_path`. Standalone `.excalidraw` files therefore never entered the graph cache and silently disappeared from the _indexed_ tree (the fast-scan tree already included them — a deeper inconsistency between the two tree builders' file sets).

### 1.2 The vault had no leaf-kind concept at all

`FileMetadata` carried frontmatter, tags, links, embeds, aliases, spans, headings, block IDs, tasks — but no kind. Leaf type was a purely FE-runtime concept, re-derived at every open (extension) or re-read from disk (`resolve_note_kind`, one `read_to_string` per ambiguous open). Nothing in the index knew what a file was.

### 1.3 The surface audit

Every open path routes through `resolveLeafType` or a store fallback (`leafTypeForPath`):

| Surface                                                | Payload                               | Today                      | After ADR                                                                             |
| ------------------------------------------------------ | ------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------- |
| File tree (`useWorkspace.onFileOpen`)                  | fast-scan tree, no metadata           | extension + Rust for `.md` | same, plus `.excalidraw.md` now content-classified (`leafKind` consumed when present) |
| Search / wikilink / backlinks (`AppProvider.openNote`) | none                                  | extension + Rust for `.md` | same, `.excalidraw.md` content-classified                                             |
| Graph click (`Graph.tsx`)                              | `GraphNodeMeta`                       | extension + Rust           | **indexed `leaf_kind` consumed directly — zero IPC**                                  |
| Tab restore                                            | persisted `leafType` (workspace.json) | stored                     | stored (unchanged)                                                                    |
| Instant-create (`loadNote`)                            | new `.md`                             | markdown                   | markdown (correct by construction)                                                    |

The `resolve_note_kind` command is the backend authority, but it re-reads the file from disk on every ambiguous open. With leaf kind indexed, most of those reads disappear.

---

## 2. Decision

### 2.1 One classifier, one ordering rule, one place

New `classify_leaf(path: &Path, content: Option<&str>) -> LeafKind` in **basalt-vault** (a new `leaf` module). It composes the format crates' own markers — `is_drawing_content` (basalt-drawing), `is_kanban_content` (basalt-kanban) — which stay in their owning crates (CONVENTIONS §12.9: a type owns its operations). The vault gains dependencies on those two leaf crates (both depend only on basalt-types; the chain stays acyclic).

Decision table, in order:

1. `.md`-suffixed path **with content**: drawing marker → `drawing`; else kanban marker → `kanban`; else `markdown`. Content is truth — a plain `foo.excalidraw.md` is markdown, a renamed board `board.md` is kanban.
2. `.md`-suffixed path **without content** (unindexed): `.excalidraw.md` suffix → `drawing` (provisional hint), else `markdown`.
3. `.canvas`: `canvas` — the format _is_ the extension contract; no content sniffing (JSON Canvas).
4. `.excalidraw`: `drawing` — same, extension-deterministic.
5. Anything else: `markdown` (attachments have no document leaf).

### 2.2 Index-time materialization

`LeafKind` becomes a `#[serde(default)]` field on `FileMetadata`. `prepare_note_batch` computes it once per note — content is already in hand there — and every reduce path (`index_directory`, `incremental_reindex`, fused boot indexing) stores it. The vault watcher / mtime reindex keeps it fresh with zero new synchronization machinery.

**`.excalidraw` gap closed:** the indexer's third arm (`is_drawing_path`) is added everywhere the canvas arm exists — `prepare_note_batch`, `index_directory` walk, `incremental_reindex`, and both stale-cleanup passes. Standalone drawings enter the graph cache, so the indexed tree and fast-scan tree finally agree on the file set. `CACHE_VERSION` bumps (2 → 3) because the schema changed and old caches never tracked `.excalidraw`; the two-tier boot absorbs the one-time reindex.

### 2.3 Surfaces carry it; FE consumes, never derives

- `GraphNodeMeta` gains `leaf_kind` (`skip_serializing_if = Option::is_none` — the 25k-node JSON stays compact); sourced from `vault.metadata(path)`.
- `FlatTreeNode` gains `leaf_kind`. The indexed tree (`build_flat_tree`) sets the indexed truth; the fast-scan tree (`fast_scan_flat_tree`, zero content reads) sets it **only for non-`.md` paths** (canvas/drawing are deterministic) and leaves `.md` null — a null forces the FE to ask the backend rather than trust a markdown guess that would misroute renamed boards/drawings.
- `resolveLeafType(path, leafKind?)` in the FE: a provided kind is consumed and returned; otherwise the deterministic non-`.md` extensions short-circuit; **every `.md`-suffixed path consults `resolve_note_kind`** (this is the fix for the `.excalidraw.md` divergence).
- `resolve_note_kind` becomes: look up the indexed `leaf_kind` from the vault (no disk read); fall back to a file read + `classify_leaf` only for unindexed files (instant-create window). One authority in both answers.

### 2.4 What does NOT change

- The FE view registry (`registrations.ts`) still maps resolved kinds → components. It is rendering, not classification.
- Tabs keep persisting `leafType`; restore is untouched.
- Search results keep their wire shape; search opens route through `resolveLeafType`, which now content-classifies every `.md`-suffixed path — no payload change needed.
- `.canvas` and `.excalidraw` remain extension-truth everywhere (their formats are their extensions; no marker ambiguity class exists for them).

---

## 3. Migration & cutover

Rust: new `LeafKind` enum + `FileMetadata.leaf_kind` field + classifier + indexer arms land together with `CACHE_VERSION = 3` (old caches discarded once, background reindex). FE: `resolveLeafType` contract change + surface fields + call-site updates in the same commit — no shim, no deprecation window. `is_md_path`'s stale doc-comment flag (§1.1) is removed/rewritten; the classifier it pointed at now lives in basalt-vault.

---

## 4. Testing

- `classify_leaf` unit tests: plain `.md` → markdown; renamed drawing/board → drawing/kanban; plain `foo.excalidraw.md` → markdown; `.canvas`/`.excalidraw` → canvas/drawing; unindexed (no content) md → markdown.
- Indexer: `.excalidraw` files appear in `note_paths()` with `leaf_kind: drawing` after `index_directory`; `incremental_reindex` picks them up on mtime change and drops them on delete (stale-cleanup arms).
- Graph snapshot: `GraphNodeMeta.leaf_kind` sourced from metadata; absent for tag nodes.
- FE `resolveLeafType` tests: `leafKind` param wins; `.excalidraw.md` now invokes Rust (behavior change asserted); `.canvas`/`.excalidraw` still extension-short-circuit; `.md` invokes; errors fall back to markdown.
- Gates: `cargo clippy --workspace --all-targets -- -D warnings`, cargo test, `bun run lint`, `bunx tsc --noEmit`, FE vitest.

---

## 5. Consequences

- **Positive:** single classification authority — the ordering rule and marker precedence exist in exactly one Rust module; every surface consumes its output.
- **Positive:** the `.excalidraw.md` plain-note data-loss divergence is dead; renamed drawings/boards classify correctly on every surface.
- **Positive:** graph opens stop paying the per-open IPC (`resolve_note_kind` disk read) — indexed truth is in the payload.
- **Positive:** indexed ↔ fast-scan tree file-set inconsistency (drawings) is closed.
- **Negative:** one-time cache reindex after upgrade (absorbed by ADR-046 two-tier boot).
- **Negative:** `resolve_note_kind` answers from indexed metadata when present — a sub-second staleness window while the watcher catches an edited file's reindex. Acceptable: same model as Obsidian's metadata cache, and the disk-read fallback still exists for unindexed files.
- **Risk:** a future plugin leaf kind (ADR-036) needs a classifier entry in basalt-vault — the decision table is a small match, intentionally not over-abstracted until a second caller exists.

---

## 6. Sources

- Obsidian — working notes (extension core + plugin `file-open` hook overrides; metadata cache drives UI classification)
- VS Code — language id registry; content detection only for ambiguous/extensionless files
- GitHub Linguist — single `languages.yml` decision table with strict priority
- JetBrains — `FileTypeRegistry` canonical; `FileTypeDetector` subordinate
- Basalt code audit: `resolveLeafType.ts`, `leaf-registry.ts`, `commands/kanban.rs` (`resolve_note_kind`), `crates/basalt-vault/src/indexer.rs`, `crates/basalt-vault/src/tree/build.rs`, `crates/basalt-vault/src/snapshot.rs`, `crates/basalt-types/src/metadata.rs`
