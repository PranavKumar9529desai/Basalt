# Basalt Vault Crate Optimization & Hardening Plan

- **Target Crate:** `crates/basalt-vault`
- **Scope:** Storage, Flat Tree Construction, Asset Indexing, and Link Queries
- **Date:** 2026-10-20
- **Status:** Architecture Proposal & Empirical Audit

---

## 1. Executive Summary

Following memory and structural optimizations in `basalt-types` (ADR-079, ADR-080), this document defines the empirical performance audit and hardening plan for `crates/basalt-vault`.

Every claim, timing, and recommendation in this document is grounded in measured execution numbers across two real vaults:
- **Small/Personal Vault:** `/home/pranav/Documents/obsidian` (1,108 files, 881 markdown notes, 124 assets, 8 canvas files, 187 directories, max depth 6).
- **Large-Scale Benchmark Vault:** `/home/pranav/Documents/temp_vault_1` (25,042 files, 25,019 markdown notes, 1 asset, 10 canvas files, 8 directories, max depth 3).

---

## 2. Empirical Baselines (Real Vault Measurements)

Timings recorded under `release` profile on Linux x86_64:

### Small / Personal Vault (`/home/pranav/Documents/obsidian`)
- Note Count: 889 indexed documents (881 markdown, 8 canvas)
- Asset Count: 124 non-markdown assets
- Raw Markdown Size: 2.25 MB
- Cold Index (`index_directory`): 48 ms total
  - Walk directory (`WalkBuilder`): 12 ms
  - Parallel read & parse (`prepare_note_batch`): 18 ms
  - Sequential ingestion into `Vault`: 17 ms
- Flat Tree Build (`build_flat_tree`): 12 ms (1,167 nodes)
- Fast Tree Scan (`fast_scan_flat_tree`): 6 ms (1,170 nodes)
- Graph Snapshot (`build_graph_snapshot`): 2 ms (1,346 nodes, 1,580 edges)
- Tag Counts (`tag_counts`): <1 ms (180 unique tags)
- Backlink Sources (20 notes sampled): 3 ms (~0.15 ms per note query)
- Persistent Cache Save (`persist_vault`): 14 ms (database size: 1.52 MB)
- Persistent Cache Restore (`populate_vault`): 1 ms

### Large-Scale Vault (`/home/pranav/Documents/temp_vault_1`)
- Note Count: 25,029 indexed documents
- Asset Count: 1 non-markdown asset
- Raw Markdown Size: 137.41 MB
- Cold Index (`index_directory`): 572 ms total
  - Walk directory (`WalkBuilder`): 147 ms
  - Sort paths: 3 ms
  - Parallel read & parse (`prepare_note_batch` across Rayon threads): 192 ms
  - Sequential ingestion into `Vault`: 229 ms
  - Prune orphan tags: 1 ms
- Flat Tree Build (`build_flat_tree`): 227 ms (25,032 nodes)
- Fast Tree Scan (`fast_scan_flat_tree`): 79 ms (25,032 nodes)
- Graph Snapshot (`build_graph_snapshot`): 587 ms (25,238 nodes, 181,480 edges)
- Tag Counts (`tag_counts`): 5 ms (206 unique tags)
- Backlink Sources (20 notes sampled): 154 ms (~7.7 ms per note query)
- Persistent Cache Save (`persist_vault`): 1,956 ms (database size: 64.76 MB)
- Persistent Cache Restore (`populate_vault`): 125 ms

---

## 3. Critical Findings & Counter-Analysis

### Finding A: The Tree Timestamp Trap (`tree/build.rs`)

- **Observed Behavior:**
  `build_flat_tree` takes **227 ms** on 25k notes, whereas `fast_scan_flat_tree` (which reads from disk) takes only **79 ms**.
- **Root Cause:**
  Lines 97–105 of `tree/build.rs`:
  ```rust
  let (mtime, ctime) = path_timestamps(&vault_path.to_fs_path(vault_root));
  ```
  `build_flat_tree` runs 25,000 synchronous `std::fs::metadata` (`stat()`) syscalls serially on the thread, plus `insert_disk_dirs` (`read_dir` on every folder). This directly violates the zero-I/O warm boot contract established in ADR-038 and ADR-052.
- **The Naive Blind Spot (Disproven):**
  A naive optimization would simply strip timestamps from `build_flat_tree` or pass `None, None` like `fast_scan_flat_tree`.
  However, checking `apps/desktop/src/renderer/features/vault/lib/sortTree.ts`:
  - The frontend File Explorer supports 6 sorting modes: `name-asc`, `name-desc`, `mtime-desc`, `mtime-asc`, `ctime-desc`, `ctime-asc`.
  - Setting `mtime` and `ctime` to `None` causes date-based comparisons to evaluate as 0, **silently breaking user sorting by modified or created date.**
- **The Valid Architecture Fix:**
  `build_flat_tree` must not issue filesystem `stat` calls. `VaultDb` already maintains `MTIMES_TABLE`. Timestamps should be sourced from the in-memory/cache table without issuing 25,000 disk syscalls.

---

### Finding B: Dead Multimap Tables in `VaultDb` (`db.rs`)

- **Observed Behavior:**
  Saving the 25k vault to redb via `persist_vault` takes **1,956 ms** and produces a **64.76 MB** database file.
- **Root Cause:**
  In `apply_batch_changes` (`db.rs`), every note upsert writes to:
  - `EDGES_FORWARD_TABLE`
  - `EDGES_BACK_TABLE`
  - `TAGS_DOCS_TABLE`
  and executes `clear_multimap_pair` and `clear_note_tags` on every row.
- **Codebase Consumer Audit:**
  A comprehensive search across `apps/desktop`, `plugins/`, and `crates/` confirms:
  - `get_forward_links`, `get_backlinks`, `get_local_graph`, and `get_notes_with_tag` on `VaultDb` have **0 callers in the entire application runtime**.
  - `populate_vault` never touches these 3 tables; it reconstructs the graph in memory directly from deserialized `FileMetadata` (`links`, `embeds`, `tags`).
  - Graph views and local graph queries are served entirely from in-memory `Vault` state.
- **Empirical Proof:**
  Benchmarking redb with `NOTES_METADATA_TABLE` and `MTIMES_TABLE` only:
  - Persist time drops from **1,956 ms → 205 ms** (9.5x speedup).
  - Database file size drops from **64.76 MB → 16.57 MB** (4x disk footprint reduction).
- **Migration Protocol:**
  Bumping `DB_VERSION` from 6 to 7 cleanly drops and recreates the redb cache file on startup (`open_or_create`). Because `VaultDb` is an ACID read cache derived from markdown files on disk and not user source-of-truth notes, no user data is lost.

---

### Finding C: Context-Sensitive Asset Resolution (`asset_index/`)

- **Observed Behavior:**
  `AssetIndex::resolve_asset` executes three consecutive linear scans over `self.assets.values()` on every wikilink/embed target:
  1. Exact path match (case-insensitive)
  2. Bare filename match
  3. Stem match
- **Measured Degradation:**
  Tested across 10,000 embed registrations:
  - 10 assets: 2 ms
  - 100 assets: 9 ms
  - 1,000 assets: 105 ms
  - 5,000 assets: **733 ms**
- **The Naive Blind Spot (Disproven):**
  Replacing this with a naive global hash map by stem/name breaks Obsidian compatibility.
  Inspecting Obsidian’s metadata cache contract (`obsidian.d.ts`):
  ```ts
  metadataCache.getFirstLinkpathDest(linkpath: string, sourcePath: string): TFile | null;
  ```
  Obsidian's link resolution is **context-sensitive to `sourcePath`**. If `folder_a/note.md` links to `[[diagram.png]]`, Obsidian resolves to `folder_a/diagram.png` first before falling back to vault root or shortest path. A naive global stem map produces non-deterministic collisions when multiple folders contain an asset with the same name.
- **The Valid Architecture Fix:**
  Replace the $O(N)$ linear scans with a folder-aware index:
  1. Relative match in the source note's directory.
  2. Vault root match.
  3. Pre-indexed stem map with collision arrays for shortest-path disambiguation.

---

### Finding D: Micro-Optimization Traps (Non-Bottlenecks to Avoid)

The audit identified three proposals that yield impressive micro-benchmarks in isolation but are counterproductive in the actual application runtime:

1. **`Vault.metadata` Dense `Vec` vs `HashMap`:**
   - *Measurement:* Saves ~30 nanoseconds per single note lookup (0.9 ms across 25,000 lookups).
   - *Trade-off Risk:* `StringArena` is an append-only interner that never recycles `NodeId`s. When notes are renamed or deleted in long sessions, a dense `Vec` leaves sparse `None` holes and grows monotonically.
   - *Verdict:* **Reject.** A standard `HashMap` (or `nohash_hasher` since key is `u32`) maintains clean deletions without unbounded sparse vector growth.
2. **`backlink_sources` Inverted Index:**
   - *Measurement:* Takes 0.15 ms on 1.1k notes, 7.7 ms on 25k notes.
   - *Runtime Context:* It is only queried on-demand when the user opens the Backlinks sidebar pane. It is not on the typing, keystroke, or auto-save path.
   - *Trade-off Risk:* Maintaining a secondary inverted index on every single keystroke/auto-save adds write overhead to the critical path to speed up an already sub-frame (7.7 ms) sidebar click.
   - *Verdict:* **Reject.**
3. **`build_graph_snapshot` Allocations & Edge Hashing:**
   - *Measurement:* 587 ms on 25k notes across 181,480 edges.
   - *Allocation Bottleneck:* Lines 216–232 in `snapshot.rs` currently execute three separate heap allocations per edge lookup: `raw.to_lowercase()`, `raw.trim_end_matches(".md").to_lowercase()`, and `file_stem().to_lowercase()`. Across 181,480 edges, this burns ~300,000 temporary string allocations.
   - *Hasher Overhead:* Edge deduplication in `pair_counts: HashMap<u64, u32>` uses standard SipHash on 181,480 `u64` keys, adding ~60 ms of cryptographic hashing overhead to a temporary map discarded at the end of the build.
   - *Runtime Context:* In `crates/basalt-napi/src/commands/vault/graph.rs`, snapshot builds run in `spawn_blocking` (off the UI thread), are protected by a single-flight mutex, and are memoized in `session.current_cached_graph_snapshot()`.
   - *Verdict:* While not on the critical typing path, replacing heap string allocations with a reusable stack scratch buffer (`[u8; 256]` with in-place ASCII lowercasing) and using `FxHashMap` / `nohash_hasher` for `pair_counts` is a low-risk, self-contained win that eliminates unnecessary allocator pressure during graph opening.

---

## 4. Concrete Implementation Plan

### Step 1: Storage Clean Cutover (`db.rs`)
- Remove `EDGES_FORWARD_TABLE`, `EDGES_BACK_TABLE`, and `TAGS_DOCS_TABLE`.
- Remove dead query methods: `get_forward_links`, `get_backlinks`, `get_local_graph`, `get_notes_with_tag`.
- In `apply_batch_changes`, write only to `NOTES_METADATA_TABLE`, `MTIMES_TABLE`, and `FRONTMATTER_POOL_TABLE`.
- Bump `DB_VERSION` from 6 to 7.
- **Expected Outcome:** `persist_vault` drops from ~1.95s to ~0.20s; redb cache file shrinks from ~65 MB to ~16 MB.

### Step 2: Zero-I/O Tree Construction (`tree/build.rs`)
- Refactor `build_flat_tree` to take cached timestamps from memory / `VaultDb::MTIMES_TABLE` rather than invoking `path_timestamps` (`std::fs::metadata`) for every path.
- Remove `insert_disk_dirs` from the hot path when directory structure is already present in the vault path index.
- Ensure `FlatTreeNode.mtime` and `ctime` remain populated so that File Explorer date sorting in `sortTree.ts` functions identically.
- **Expected Outcome:** `build_flat_tree` latency on 25k notes drops from 227 ms to <15 ms.

### Step 3: Scoped Folder-Aware Asset Indexing (`asset_index/`)
- Introduce a two-tier lookup in `AssetIndex`:
  1. An exact-path map (`HashMap<String, AssetId>`).
  2. A stem-to-candidates map (`HashMap<String, SmallVec<[AssetId; 2]>>`).
- Update `resolve_asset` to accept an optional `source_dir: Option<&str>` parameter matching Obsidian's resolution precedence (same folder first, then shortest path).

### Step 4: Scratch Buffer Lowercasing & Fast Edge Hashing (`snapshot.rs`)
- In `build_graph_snapshot`, replace `raw.to_lowercase()` and derived stem allocations with a reusable scratch buffer (`SmallString` or stack slice) for case-insensitive resolver probes.
- Replace `pair_counts: std::collections::HashMap<u64, u32>` with `rustc_hash::FxHashMap<u64, u32>` or `nohash_hasher::IntMap<u64, u32>`.
- **Expected Outcome:** Eliminates ~300,000 temporary heap allocations during 25k graph builds and shaves ~80–100 ms off initial graph snapshot generation without any semantic changes.

---

## 5. Verification Invariants

- **Zero Data Loss:** `VaultDb` recreation on version bump must never affect disk markdown notes.
- **UI Parity:** File Explorer sorting by modified/created time in `sortTree.ts` must produce exact ordering before and after tree optimization.
- **Benchmark Target:** Cold vault index at 25k notes under 400 ms; warm boot tree construction under 15 ms; vault persist under 250 ms.
