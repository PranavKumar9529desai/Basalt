# ADR-042: Vault Parallel Indexing

**Decision (TL;DR):** One Rayon `par_iter()` kernel (`prepare_note_batch`) reads and parses every note in parallel; a deterministic sequential reduce feeds the arena, graph, and redb rows. Asset hashing is decoupled from the walk; link edges are inline `SmallVec`s.

**Status:** Accepted (2026-09-09), **revised 2026-10-09** — the binary-cache half was deleted and is superseded by [ADR-060](060-incremental-acid-vault-cache-redb.md)
**Date:** 2026-09-09
**Extends:** ADR-017 (Benchmark Infrastructure), ADR-020 (Desktop-Tier Performance), ADR-030 (Rust Crates Quality Refactor)
**Superseded by:** [ADR-060](060-incremental-acid-vault-cache-redb.md) for all cache-persistence decisions (`BSLT` bincode dump, magic header, atomic rename)

---

## Context

Power users hold ≥25,000-note vaults. The original `indexer.rs` walked the vault in a single-threaded loop, leaving every core but one idle, and paid three avoidable costs on the way:

1. **No parallelism** — 25k reads + parses ran serially (≈1.2–2.5 s on the Rust walk alone).
2. **Synchronous asset hashing** — every non-markdown file was read in full during traversal to compute a content hash, so a vault with 2 GB of media stalled the index before any note was parsed.
3. **One heap set per note** — `HashMap<NodeId, HashSet<NodeId>>` for forward and back links meant 50k allocations on a 25k vault.

This ADR specifies the indexing half of the fix: parallel map, deterministic reduce, deferred hashing, compact edges. The persistence half (a monolithic `bincode` file) shipped here too and is now gone — see §5.

---

## Decision

### 1. One parallel kernel, `prepare_note_batch`

`crates/basalt-vault/src/indexer.rs:73`:

```rust
pub fn prepare_note_batch(paths: &[String]) -> Vec<PreparedNote>
```

`par_iter()` over the path slice; each worker does `read_to_string` + `extract_metadata` (ADR-041 scanner) and returns a `PreparedNote`. The kernel is pure with respect to shared state — it never touches the arena, the graph, or the database — so no mutex is contended and the output is a plain `Vec`.

The batch boundaries double as the cold-index batching unit (ADR-046 Mode 2) and the incremental-reindex unit (mtime diff).

### 2. Deterministic reduce

Three call sites consume `PreparedNote` sequentially, in the order the sorted input gave them:

| Caller | Role |
| --- | --- |
| `index_directory(path) -> Vault` (indexer.rs:156) | cold full index into an in-memory `Vault` |
| `incremental_reindex(...)` (indexer.rs:193) | mtime-diffed reindex of changed notes |
| `apply_incremental_updates` / `sync_incremental_updates_to_db` (indexer.rs:239, :290) | watcher-driven edits → `Vault` and the redb rows |

Because the input path list is sorted, `NodeId` assignment is identical across runs — a precondition for every cache structure built on top (and the reason ADR-060 can key rows by path safely).

Rayon's pool is bounded by core count and `read_to_string` closes each descriptor immediately, so at most N files are open at once — well under default `ulimit -n`.

### 3. Asset hashing decoupled from the walk

`build_asset_info` (indexer.rs:21) records `size_bytes` from `metadata()` and leaves `content_hash` empty:

```rust
size_bytes: meta.len(),
content_hash: String::new(),
```

Content hashing happens later, only when duplicate detection actually needs it. The walk never reads media bytes.

### 4. Compact edge vectors

`crates/basalt-graph/src/graph.rs:29` keeps the link graph as inline vectors rather than hash sets:

```rust
forward_links: HashMap<NodeId, SmallVec<[NodeId; 8]>>,
back_links: HashMap<NodeId, SmallVec<[NodeId; 8]>>,
```

with `insert_sorted` / `remove_sorted` maintaining sort order. Notes with ≤8 links (the overwhelming majority) allocate nothing; hub notes with thousands of links spill to the heap transparently, and containment checks are `binary_search` on a cache-local slice.

---

## Pipeline as it stands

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

## Consequences

- Cold indexing scales with cores, not the file count; the reduce is a few milliseconds of sequential work.
- Asset metadata never blocks the walk.
- The in-memory `Vault` built by `index_directory` is now a fallback path — normal boots hydrate from redb (ADR-060); only cold, cache-less boots run the full index.

---

## Superseded: what this ADR used to specify (2026-09-09 → 2026-10-06)

The original decision added a persistence layer on top of the indexing above:

- a `VaultCache` struct serializing the whole vault with `bincode` behind a `"BSLT"` magic + `CACHE_VERSION`, written to `cache.bincode.tmp` and renamed;
- the claim that this gave ≤15 ms warm-boot rehydration.

Every editor autosave rewrote the full ≈29 MB file; a warm boot deserialized it into >1.2M heap objects; concurrent writers raced the atomic rename (`ERROR_SHARING_VIOLATION` on Windows). [ADR-060](060-incremental-acid-vault-cache-redb.md) replaced the whole layer with `redb`, and commit `aa7c2dc4` deleted `cache.rs`, `VaultCache`, `CACHE_MAGIC`, and `CACHE_VERSION` outright.

**bincode still exists in this crate** — as the per-note row encoding inside the redb tables (`db.rs`), which is exactly ADR-060's design and unrelated to the deleted dump.

`crates/basalt-vault/README.md` and `crates/README.md` still described the `"BSLT"` cache until this revision; they now point at `db.rs`.
