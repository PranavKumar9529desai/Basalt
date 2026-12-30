# basalt-vault — Vault & Filesystem Domain

Owns the vault/filesystem half of Basalt's backend: the in-memory `Vault`
(string arena + note graph + asset index), fused parallel disk indexing
(`prepare_note_batch` is the shared kernel for full index, incremental
re-index, and boot sync), incremental mtime-based re-indexing, a persisted
incremental ACID cache (`VaultDb` over `redb`, ADR-052), a filtered
non-recursive debounced file watcher, vault-tree flattening, graph-snapshot
construction for the force simulation, and wiki-link backlink contexts.

The graph snapshot lives **here**, not in `basalt-graph`: it is a pure
projection of `Vault` state (arena strings, metadata cache, forward links, tag
nodes), and `basalt-graph` cannot depend on this crate.

Depends on `basalt-types`, `basalt-parser`, `basalt-graph`, `basalt-drawing`,
`basalt-canvas`, `basalt-kanban`, and `basalt-calendar`, plus `bincode`/`serde`
(per-note `redb` row encoding), `serde_json`, `thiserror`, `notify` (watcher),
`rayon` (parallel indexing), `redb` (cache engine, ADR-052), and `md5` (asset
hashing). The native filesystem dependency (`ignore`, via `WalkBuilder`) is
gated with `cfg(not(target_arch = "wasm32"))` — this is primarily a native
crate.

## Modules

| Module         | Provides                                                                   |
| -------------- | -------------------------------------------------------------------------- |
| `vault`        | `Vault { arena: StringArena, graph: NoteGraph, asset_index: AssetIndex }` — note repository |
| `indexer`      | `prepare_note_batch` (fused parallel read+extract kernel), `index_directory`, `incremental_reindex`, `PreparedNote` |
| `db`           | `VaultDb` (redb: note metadata, mtimes, frontmatter string pool and string arena) — `open_or_create`, `open_if_ready`, `populate_vault`, `persist_vault`, `apply_batch`, `sync_assets_and_empty_dirs` |
| `watcher`      | `VaultWatcher::watch(...)` — filtered non-recursive watches, debounced on 100ms of silence |
| `tree`         | `build_flat_tree`, `fast_scan_flat_tree`, `FlatTreeNode`, `NodeKind`       |
| `snapshot`     | `build_graph_snapshot`, `encode_graph_snapshot_binary`, `GraphSnapshot`, `GraphNodeMeta`, `GraphSnapshotError` |
| `links`        | `BacklinkContext`, `BacklinkMention` + Vault backlink queries for wikilinks and Markdown note links. Spellings come from `basalt_types::link_key::link_keys` — the one extension table |
| `leaf`         | `classify_document` — single document-surface classification authority (ADR-044) |
| `asset_index`  | `AssetIndex`, `AssetAuditReport`, `infer_file_type`/`infer_mime_type`/`compute_md5` — asset tracking. The `AssetInfo`/`FileType` *shape* lives in `basalt-types::asset` |

## Public API

- **`Vault`** — `new`, `add_note(path, content)`, `add_note_metadata`,
  `remove_note`, `notes()` (zero-copy `(NodeId, path, metadata)` iterator),
  `note_path(id)`, `note_paths()`, `paths_under(prefix)`, `note_count`,
  `metadata(path)`, `all_tags`, `tag_counts` (direct + subtree),
  `tag_suggestions(prefix, limit)`, `tag_notes(key)`, `link_suggestions(prefix)`,
  `prune_orphan_tags`. The arena + graph fields are `pub(crate)` — consumers go
  through the accessors so the graph representation can evolve.
- **`indexer`** — `prepare_note_batch(&[path]) -> Vec<PreparedNote>` (parallel
  disk reads + zero-AST metadata extraction; shared by full and incremental
  indexing), `index_directory(path) -> Vault` (full walk, canvas/drawing files
  get deterministic leaf kinds), `incremental_reindex(vault_path, vault,
  cached_stamps)` (re-parses only files whose mtime/size stamp changed, drops
  vanished documents, returns the updated `FileStamp` map).
- **`VaultDb`** — `is_valid_database(path)` / `open_if_ready(path)` /
  `open_or_create(path)`; an embedded ACID `redb` store keyed by path:
  `get_note_metadata`, `populate_vault` (boot hydration), `persist_vault`,
  `apply_batch` (note rows plus any unpersisted frontmatter-pool/string-arena
  suffix in one transaction), `sync_assets_and_empty_dirs`, `get_mtime` /
  `get_all_mtimes`, and stamp accessors. Persisted watermarks live inside
  `VaultDb`. Graph edges and tags are hydrated directly into in-memory `Vault`.
  Incompatible cache versions are discarded and rebuilt from vault files; note content is untouched.
  Batch updates and index syncing use `Durability::Eventual` to eliminate blocking `fsync` stalls on the caller thread.
- **`VaultWatcher::watch(path, Arc<RwLock<Vault>>, on_change, on_resync)`** —
  registers non-recursive watches on the root and each visible descendant
  directory (hidden folders and `node_modules` skipped, new directories
  registered dynamically); note-path create/modify/remove events are batched
  and applied after 100ms of silence, then `on_change` fires with the changed
  path. Notify backend errors fire `on_resync` (ADR-0140 §18) so the
  caller reconciles against disk instead of silently desyncing. Dropping the
  watcher shuts down its worker thread.
- **`build_flat_tree(vault, vault_root)` / `fast_scan_flat_tree(vault_root)`** —
  pre-order DFS flat tree (name/path/rel_path/kind/depth/child_count/leaf_kind)
  the frontend renders directly; the fast scan is a content-free `getdents64`
  walk.
- **`build_graph_snapshot(vault, vault_path)`** — nodes + dense edge pairs +
  per-node `cluster` id (union-find over the snapshot), tags and attachments
  flagged; **`encode_graph_snapshot_binary(snap)`** — compact `"BGRP"`
  binary IPC envelope (ADR-014). Lives here because the snapshot is a
  projection of `Vault` state.
- **`classify_document(path: &Path, content: Option<&str>) -> Option<DocumentKind>`** — content markers decide for
  `.md` (drawing → kanban → markdown); `None` for non-document paths. Extension decides for `.canvas` /
  `.excalidraw` (ADR-044).
- **`Vault::backlink_sources(path)` / `backlink_contexts(path)`** — raw
  `[[target]]` spellings resolved name/path/alias-side against the graph's
  interned absolute paths.
- **`AssetIndex`** — `upsert`, `remove`, `get`, `iter`, `all` (sorted by
  `rel_path`), `len`, `is_empty`, `register_embeds` / `register_links`,
  `clear_references`, `remove_note_references`, `rename_note_references`;
  non-`md5` assets indexed with deferred content hashing.

## Benchmarks

- `index_walk` — `index_directory` over synthetic vaults (50 / 500 / 5000 /
  25000 notes) or a real vault via `BENCH_VAULT_PATH`

```
cargo bench --bench index_walk -p basalt-vault
```

## Documentation

- ADR-007: [Rust Crate Restructure](../../docs/adr/vault-runtime/0007-crate-structure.md)
- ADR-052: [Vault Parallel Indexing](../../docs/adr/vault-runtime/0052-vault-storage.md)
- ADR-052: [Incremental ACID Vault Cache](../../docs/adr/vault-runtime/0052-vault-storage.md)
- ADR-014: [Graph View Layout and Wasm Simulation](../../docs/adr/spatial-views/0014-graph-view.md)
- ADR-044: [Leaf Kind Resolution](../../docs/adr/foundations/0044-leaf-kind-resolution.md)
