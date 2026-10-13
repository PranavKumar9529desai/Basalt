# ADR-052: Vault Indexing & ACID Cache (`VaultDb` with `redb`)

- **Status:** Accepted & Implemented (2026-10-06); merged with the indexing half of ADR-042 (2026-10-09)
- **Extends / Replaces:** ADR-042 (2026-09-09 — its persistence half, the `BSLT` bincode dump, was deleted), [ADR-038](038-instant-two-tier-boot-and-decoupled-indexing.md) (two-tier boot)
- **Layer:** `crates/basalt-vault` (`indexer.rs`, `db.rs`, `leaf.rs`) + `crates/basalt-graph/src/graph.rs`, and `apps/tauri/src-tauri` (`core/cache.rs`, `core/indexing.rs`, `commands/boot.rs`)

---

## Context

Basalt persists and indexes a whole vault. Two decisions here were made one
month apart and are now one ADR, because the second replaced the first's
persistence half and the two share a subject: the vault's on-disk and in-memory
indexing.

The original (2026-09-09) shipped parallel indexing plus a monolithic `bincode`
dump of the entire `Vault`. At ≥25,000 notes that dump was wrong in three ways:

1. **Save Bottleneck** — every editor autosave or file write re-serialized and
   rewrote the whole ~29 MB structure through a `.tmp -> .bincode` rename.
2. **Concurrent write collisions** — simultaneous writers (agents, tasks)
   raced the rename: I/O churn on Linux/macOS, `ERROR_SHARING_VIOLATION` on
   Windows.
3. **Boot allocation overhead** — deserializing it allocated >1.2 million heap
   objects (`String`, `Vec`, map entry each), a ~1.7 s warm-boot delay.

The indexing half of that decision was always fine and is unchanged; only the
persistence layer was replaced.

### Evaluated alternatives for persistence

- **`rkyv` (zero-copy)** — rejected: `Archived*` type proliferation, lifetime
  contagion, API churn, and validation traversal costs (~300–600 ms) over 25 MB
  buffers unless unsafe.
- **`memmap2`** — rejected: `SIGBUS` on externally-truncated files (Unix) and
  kernel file locks blocking atomic replacement (Windows).

---

## Decision — A. Indexing kernel

### A1. One parallel kernel, `prepare_note_batch`

`crates/basalt-vault/src/indexer.rs:73`:

```rust
pub fn prepare_note_batch(paths: &[String]) -> Vec<PreparedNote>
```

`par_iter()` over the path slice; each worker does `read_to_string` +
`extract_metadata` (ADR-034 scanner) and returns a `PreparedNote`, which already
carries the indexed `leaf_kind` (ADR-044). The kernel touches no shared state —
no arena, no graph, no database — so no mutex is contended and the output is a
plain `Vec`. Batch boundaries double as the cold-index batching unit (ADR-038
Mode 2) and the incremental-reindex unit (mtime diff).

### A2. Deterministic reduce

Three call sites consume `PreparedNote` sequentially, in the order the sorted
input gave them:

| Caller | Role |
| --- | --- |
| `index_directory(path) -> Vault` (indexer.rs:156) | cold full index into an in-memory `Vault` |
| `incremental_reindex(...)` (indexer.rs:193) | mtime-diffed reindex of changed notes |
| `apply_incremental_updates` / `sync_incremental_updates_to_db` (indexer.rs:239, :290) | watcher-driven edits → `Vault` and the redb rows |

A sorted input list makes `NodeId` assignment identical across runs, which is
what lets the cache key rows by path safely. Rayon's pool is bounded by core
count and `read_to_string` closes each descriptor immediately, so at most N
files are open at once — well under default `ulimit -n`.

### A3. Asset hashing decoupled from the walk

`build_asset_info` (indexer.rs:21) records `size_bytes` from `metadata()` and
leaves `content_hash` empty. Content hashing happens later, only when duplicate
detection needs it. The walk never reads media bytes.

### A4. Compact edge vectors

`crates/basalt-graph/src/graph.rs:29` keeps links as inline vectors, not hash
sets:

```rust
forward_links: HashMap<NodeId, SmallVec<[NodeId; 8]>>,
back_links: HashMap<NodeId, SmallVec<[NodeId; 8]>>,
```

with `insert_sorted` / `remove_sorted` keeping order. Notes with ≤8 links (the
overwhelming majority) allocate nothing; hub notes with thousands of links spill
to the heap; containment is `binary_search` on a cache-local slice.

```mermaid
flowchart LR
    A["sorted note paths"] --> B["prepare_note_batch<br/>Rayon par_iter"]
    B --> C["read_to_string<br/>+ extract_metadata"]
    C --> D["Vec PreparedNote<br/>incl. leaf_kind"]
    D --> E["reduce<br/>arena + NodeIds"]
    E --> F["NoteGraph<br/>SmallVec edges"]
    E --> G["VaultDb rows<br/>per note"]
    H["filesystem entries"] --> I["build_asset_info<br/>size + mtime only"]
```

---

## Decision — B. Persistent cache: `redb`

Adopt **`redb`** (embedded, pure-Rust, transactional KV store) as the cache
engine (`VaultDb`).

### B1. Storage location

Stored outside the vault to keep 100% Obsidian interoperability:

- Linux: `~/.cache/basalt/<vault-hash>.redb`
- macOS: `~/Library/Caches/com.basalt.app/<vault-hash>.redb`
- Windows: `%LOCALAPPDATA%\basalt\cache\<vault-hash>.redb`

### B2. Table schema

Six typed tables:

- `meta_version`: `&str -> u32` (schema changes trigger self-healing recreation)
- `mtimes`: `&str -> u64` (instant ~5 ms disk reconciliation without parsing bodies)
- `notes_metadata`: `&str -> &[u8]` (per-note bincode metadata, deserialized on demand)
- `edges_forward`: multimap `&str -> &str` (`src_path -> dst_path`)
- `edges_back`: multimap `&str -> &str` (`dst_path -> src_path`)
- `tags_docs`: multimap `&str -> &str` (`tag -> doc_path`)

### B3. Incremental single-note writes

`upsert_note` / `batch_upsert_notes` write only the modified note's row, its
forward edges, and its tags in one ACID transaction — `<0.2 ms` and `<1 KB`
(down from 29 MB), fully safe under concurrent editors.

### B4. Graph & boot queries

- `get_local_graph` — 1-hop and 2-hop neighborhoods via B-tree range scans in
  `<0.05 ms`, no 25k-note scan.
- `get_all_edges` — streamed, no intermediate graph structs.
- `populate_vault` — boot hydration, run on the `cache-loader` background thread
  (ADR-038 Mode 1); the command path only runs the cheap `cached_note_count`
  probe (one open plus a table `len()`, which returns the note count as a
  by-product), so warm-boot TTI stays under 100 ms.

### B5. AppState persistent handle retention & zero-syscall tree generation (2026-10-13)

- **Persistent `VaultDb` in `AppState`**: Rather than calling `VaultDb::open_or_create` on disk for every autosave flush in `save_note` (which incurred advisory file-lock acquisition, header verification, and page allocation), `AppState` holds `pub vault_db: Arc<RwLock<Option<VaultDb>>>`. Warm boot (`load_cached_vault`) and background indexing lanes populate this handle, reducing single-row autosave latency to `<0.1 ms`.
- **Zero-Syscall `build_flat_tree`**: Removed the synchronous `Path::exists()` check across `vault.note_paths()`. The in-memory note graph index is already the authoritative set of active notes, eliminating 25,000 redundant `stat` system calls per tree construction cycle.

---

## Consequences

- **Positive:** no 29 MB rewrites on autosave; sub-ms crash-safe saves; no
  platform locking hazards; cold indexing scales with cores; indexing never
  blocks on media bytes.
- **Positive:** the in-memory `Vault` from `index_directory` is now the fallback
  path — normal boots hydrate from redb, only cache-less boots run the full index.
- **Negative:** `redb` is a dependency of `crates/basalt-vault`.
- **Negative:** the cache is no longer a single human-readable artifact; a
  corrupted DB must be deleted wholesale rather than inspected.

## Superseded: the `BSLT` bincode dump (2026-09-09 → 2026-10-06)

The original ADR-052 specified `VaultCache` (arena + graph + asset index) behind
a `"BSLT"` magic + `CACHE_VERSION`, written to `cache.bincode.tmp` and renamed.
That module was deleted outright — no shim, no reader.

`bincode` survives in exactly one place: the per-note row encoding inside the
`notes_metadata` table (§B2), which is this ADR's design and unrelated to the
deleted dump.
