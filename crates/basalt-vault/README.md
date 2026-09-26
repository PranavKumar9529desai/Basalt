# basalt-vault — Vault & Filesystem Domain

Owns the vault/filesystem half of Basalt's backend: the in-memory `Vault`
(string arena + note graph + asset index), fused parallel disk indexing
(`prepare_note_batch` is the shared kernel for full index, incremental
re-index, and boot sync), incremental mtime-based re-indexing, a persisted
versioned binary cache, a recursive debounced file watcher, vault-tree
flattening, graph-snapshot construction for the force simulation, and wiki-link
backlink contexts.

The graph snapshot lives **here**, not in `basalt-graph`: it is a pure
projection of `Vault` state (arena strings, metadata cache, forward links, tag
nodes), and `basalt-graph` cannot depend on this crate.

Depends on `basalt-types`, `basalt-parser`, `basalt-graph`, `basalt-drawing`,
`basalt-canvas`, `basalt-kanban`, and `basalt-calendar`, plus `bincode`/`serde`
(cache), `serde_json`, `thiserror`, `notify` (watcher), `rayon` (parallel
indexing), and `md5` (asset hashing). The native filesystem
dependency (`ignore`, via `WalkBuilder`) is gated with
`cfg(not(target_arch = "wasm32"))` — this is primarily a native crate.

## Modules

| Module         | Provides                                                                   |
| -------------- | -------------------------------------------------------------------------- |
| `vault`        | `Vault { arena: StringArena, graph: NoteGraph, asset_index: AssetIndex }` — note repository |
| `indexer`      | `prepare_note_batch` (fused parallel read+extract kernel), `index_directory`, `incremental_reindex`, `PreparedNote` |
| `cache`        | `VaultCache` (build/save/load) + `CACHE_VERSION` + `CACHE_MAGIC` (`"BSLT"`) |
| `watcher`      | `VaultWatcher::watch(...)` — notify-based, debounced on 100ms of silence   |
| `tree`         | `build_flat_tree`, `fast_scan_flat_tree`, `FlatTreeNode`, `NodeKind`       |
| `snapshot`     | `build_graph_snapshot`, `encode_graph_snapshot_binary`, `GraphSnapshot`, `GraphNodeMeta`, `GraphSnapshotError` |
| `links`        | `BacklinkContext`, `BacklinkMention` + Vault backlink queries              |
| `leaf`         | `classify_leaf` — single leaf-kind classification authority (ADR-052)      |
| `asset_index`  | `AssetIndex`, `AssetInfo`, `AssetAuditReport`, `FileType` — asset tracking |

## Public API

- **`Vault`** — `new`, `add_note(path, content)`, `add_note_metadata`,
  `remove_note`, `notes()` (zero-copy `(NodeId, path, metadata)` iterator),
  `note_path(id)`, `note_paths()`, `paths_under(prefix)`, `note_count`,
  `metadata(path)`, `all_tags`, `tag_counts`, `link_suggestions(prefix)`,
  `prune_orphan_tags`. The arena + graph fields are `pub(crate)` — consumers go
  through the accessors so the graph representation can evolve.
- **`indexer`** — `prepare_note_batch(&[path]) -> Vec<PreparedNote>` (parallel
  disk reads + zero-AST metadata extraction; shared by full and incremental
  indexing), `index_directory(path) -> Vault` (full walk, canvas/drawing files
  get deterministic leaf kinds), `incremental_reindex(vault_path, vault,
  cached_mtimes)` (re-parses only mtime-changed files, drops vanished
  documents, returns the updated mtime map).
- **`VaultCache`** — `build(vault_path, vault)` / `save(cache_path)` /
  `load(cache_path)`; bincode-serialized vault + mtime map with a `"BSLT"`
  magic, versioned (`CACHE_VERSION = 7`) so stale caches auto-discard
  (ADR-042).
- **`VaultWatcher::watch(path, Arc<RwLock<Vault>>, on_change)`** — recursive
  watch; note-path create/modify/remove events are batched and applied after
  100ms of silence, then `on_change` fires with the changed path.
- **`build_flat_tree(vault, vault_root)` / `fast_scan_flat_tree(vault_root)`** —
  pre-order DFS flat tree (name/path/rel_path/kind/depth/child_count/leaf_kind)
  the frontend renders directly; the fast scan is a content-free `getdents64`
  walk.
- **`build_graph_snapshot(vault, vault_path)`** — nodes + dense edge pairs +
  per-node `cluster` id (union-find over the snapshot), tags and attachments
  flagged; **`encode_graph_snapshot_binary(snap)`** — compact `"BGRP"`
  binary IPC envelope (ADR-044). Lives here because the snapshot is a
  projection of `Vault` state.
- **`classify_leaf(path: &Path, content: Option<&str>) -> LeafKind`** — content markers decide for
  `.md` (drawing → kanban → markdown), extension decides for `.canvas` /
  `.excalidraw` (ADR-052).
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
- `cache_roundtrip` — `VaultCache::save` / `load` at 1000 / 5000 / 25000 notes

```
cargo bench --bench index_walk -p basalt-vault
cargo bench --bench cache_roundtrip -p basalt-vault
```

## Documentation

- ADR-009: [Rust Crate Restructure](../../docs/adr/009-rust-crate-restructure.md)
- ADR-042: [Vault Parallel Indexing and Binary Cache](../../docs/adr/042-vault-parallel-indexing-and-binary-cache.md)
- ADR-044: [Graph View Layout and Wasm Simulation](../../docs/adr/044-graph-view-layout-and-wasm-simulation.md)
- ADR-052: [Leaf Kind Resolution](../../docs/adr/052-leaf-kind-resolution.md)