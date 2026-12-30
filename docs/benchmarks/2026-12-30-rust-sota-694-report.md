# Spec #694 — State-of-the-Art Rust Backend Performance & Memory Report

- **Date:** 2026-12-30
- **Spec:** [#694](https://github.com/PranavKumar9529desai/Basalt/issues/694) (Waves 0–5: `#695`, `#696`, `#697`, `#698`, `#699`, `#700`, `#701`, `#702`, `#703`, `#704`)
- **Base Commit:** `1fc9ce478784538096c52dcf7869507d8456ff63`
- **Final Integrated Commit (pre-review):** `6c95d31e656588c931ad2bae9b2ea85781a4cfb3`
- **Benchmark Fixture:** `~/Documents/temp_vault_1` — **25,039 notes** (25,027 `.md`, 12 `.canvas`, 1 asset), **25,247 graph nodes**, **362,946 graph edges**, **138.20 MB** raw Markdown (`144,908,899` bytes)
- **Build Profile:** Cargo `--release` (`opt-level = 3`, `lto = "fat"`, `codegen-units = 1`)

---

## Executive Summary (25k Heavily-Linked Vault)

| Metric | Baseline (`1fc9ce478`) | After Spec #694 (`6c95d31e6`) | Delta / Speedup |
|---|---:|---:|---:|
| **Serial `extract_metadata` (25,027 `.md`)** | 299 ms | **97 ms** | **3.08× faster** (1.42 GB/s) |
| **Cold `index_directory` (`measure_parse` / `vault_profile` median)** | 700–1,094 ms | **382–436 ms** (`396 ms` best) | **2.5–2.9× faster** (~65k notes/s) |
| **Vault Net RSS (`vault_profile` median, 3 runs)** | 76.2–76.8 MB | **30.43 MB** (range `28.53–30.50 MB`) | **−60.2% RAM** (2.5× smaller) |
| **Tantivy Cold Index (`eval_vault`)** | 8,710 ms (2,876 notes/s) | **3,090 ms** (8,093 notes/s; `2.45 s` solo) | **2.8–3.6× faster** |
| **Tantivy Index Disk Footprint** | 63.18 MB | **30.06 MB** | **−52.4% disk** |
| **Peak Bulk Indexing RSS (Vault + 363k Graph + Tantivy Writer)** | 247.39 MB | **147.62 MB** | **−99.77 MB (−40.3%)** |
| **Scoped Search (`task-todo:Gym`)** | 225.0 ms (352.9 ms pre-Wave 2) | **1.036 ms** | **217×–340× faster** |
| **Warm Hydration (`populate_vault_redb` median)** | 264–554 ms | **37.90 ms** (range `37.55–45.49 ms`) | **7.0–14.6× faster** |
| **`VaultDb` Persistence (`persist_vault_redb` median)** | 417.9 ms | **113.93 ms** (`109.03 ms` best) | **3.7–3.8× faster** |
| **`VaultDb` v9 Disk Size (`postcard`)** | 32.64 MB (23.6% of raw) | **16.57 MB** (12.0% of raw) | **−49.2% disk** |
| **`build_flat_tree` (median)** | 323.0 ms | **19.10 ms** (`15.49 ms` best) | **16.9× faster** |
| **`build_warm_flat_tree` (median)** | 235.8 ms | **15.70 ms** (`15.21 ms` best) | **15.0× faster** |
| **`build_graph_snapshot` (25,247 nodes / 362,946 edges, median)** | 551.1 ms | **34.11 ms** (`30.72 ms` best) | **16.2× faster** |
| **25k Link Queries (`prepare_outgoing_links` / `backlink_sources`)** | full-vault `LinkClaims` scan | **0.002 ms / 0.636 ms** | **sub-millisecond** |
| **Tier 1 Cold Boot Sync (`measure_boot`)** | — | **68.04 ms** (`fast_scan` 62.39 ms + `open_fast` 5.65 ms) | **< 70 ms paint** |

---

## Detailed Measurements

### 1. `vault_profile` (3 Consecutive Release Runs on `temp_vault_1`)

| Metric | Run 1 | Run 2 | Run 3 | Median |
|---|---:|---:|---:|---:|
| `cold_index` (ms) | 642.91 | 436.09 | 396.18 | **436.09** |
| `build_flat_tree` (ms) | 15.49 | 20.91 | 19.10 | **19.10** |
| `build_warm_flat_tree` (ms) | 20.02 | 15.70 | 15.21 | **15.70** |
| `fast_scan_flat_tree` (ms) | 91.10 | 48.15 | 42.95 | **48.15** |
| `graph_snapshot` (ms) | 56.74 | 30.72 | 34.11 | **34.11** |
| `persist_vault_redb` (ms) | 166.10 | 113.93 | 109.03 | **113.93** |
| `populate_vault_redb` (ms) | 45.49 | 37.55 | 37.90 | **37.90** |
| `net_index_rss` (MB) | 28.53 | 30.50 | 30.43 | **30.43** |
| `net_index_uss` (MB) | 28.39 | 30.36 | 30.29 | **30.29** |
| `post_index_rss` (MB) | 31.75 | 33.71 | 33.86 | **33.71** |
| `db_size_mb` (MB) | 16.57 | 16.57 | 16.57 | **16.57** |

### 2. `measure_parse` (Release on `temp_vault_1`)

- Disk read 25,027 `.md` files (`138.2 MB`): **137 ms** (baseline: `175 ms`)
- Serial `extract_metadata` over 25,027 docs: **97 ms** (baseline: `299 ms`, **3.08× faster**)
- Serial `parse_frontmatter` over 25,027 docs: **257 ms** (baseline: `319 ms`, **1.24× faster**)
- Full `index_directory` (25,039 notes): **382 ms** (baseline: `700–1,094 ms`)

### 3. `eval_vault` (Release on `temp_vault_1`)

- Vault arena build: **402.28 ms** (`Vault Graph Arena RSS: 30.11 MB`)
- Tantivy cold indexing: **3.09 s** (`8,093.3 notes/sec`; baseline `8.71 s` / `2,876 notes/sec`)
- Index disk footprint: **30.06 MB** (`31,515,688` bytes; baseline `63.18 MB`)
- Peak RSS (Vault Arena + Tantivy Writer): **147.62 MB** (baseline `247.39 MB`)
- Query timings:
  - `"ARC"` (23,010 hits, top 5 with enclosing headings via body cache/disk fallback): **2.354 ms**
  - `":m ARC"` (23,010 hits): **2.151 ms**
  - `"FastAPI"` (0 hits): **2.475 ms**
  - `":d"` / `":c"` / `":b"`: **0.153 ms** / **0.128 ms** / **0.119 ms**
  - **`"task-todo:Gym"` (0 hits): `1.036 ms`** (baseline: `225.0 ms` / pre-Wave 2: `352.9 ms`)

### 4. `measure_boot` (Release on `temp_vault_1`)

- Tier 1 Cold Boot Sync: **68.04 ms** (`fast_scan_flat_tree: 62.39 ms` + `search open_fast: 5.65 ms`)
- Tier 2 Background Full Vault Parse (Rayon): **467.64 ms** (`53,543 notes/sec`)
- Tier 1 Warm Boot: `VaultDb populate_vault: 41.79 ms` + `fast_scan_flat_tree: 43.66 ms`
  *(Pre-existing harness note: `measure_boot.rs:107` reopens the same Tantivy directory while `_fast_search` is still alive in the same process.)*

### 5. Graph Physics (`basalt-graph` Criterion `graph_step`, 25k Nodes, Wave 5a `#698`)

| Benchmark | Before | After | Delta |
|---|---:|---:|---:|
| `layout/25000` | 18.27 ms | **9.92 ms** | **−45.7%** |
| `step_tagged/25000` | 37.68 ms | **7.30 ms** | **−80.6%** |

### 6. DQL (`basalt-tables`) & Bases (`basalt-bases`) (Criterion, 25k Notes, Wave 5d `#703`)

| Benchmark | Before | After | Delta |
|---|---:|---:|---:|
| `query_execution/table_from_tag` | 6.65 ms | **4.43 ms** | **−33.3%** |
| `query_execution/scan_and_filter` | 12.62 ms | **6.70 ms** | **−46.9%** |
| `query_execution/sort_limit` | 12.88 ms | **8.07 ms** | **−37.3%** |
| `aggregation/where_numeric` | 8.62 ms | **3.47 ms** | **−59.8%** |
| `date_sort/sort_date_asc` | 27.31 ms | **19.69 ms** | **−27.9%** |
| `task_query/panel_query` | 2.17 ms | **1.08 ms** | **−50.4%** |
| `bases_run_base/filter_and_sort` | 84.88 ms | **40.76 ms** | **−52.0%** |
| `bases_run_base/grouped_summary` | 85.72 ms | **47.33 ms** | **−44.8%** |
| `bases_run_base/session_scroll_window` | 0.083 ms | **0.041 ms** | **−51.1%** |
| `bases_run_base/session_single_file_delta` | 18.21 ms | **2.44 ms** | **−86.6%** |

---

## Ticket Ledger (10 / 10 Complete)

| Ticket | Wave | Commit(s) on `main` | Key Outcome |
|---|---|---|---|
| `#695` | Wave 0 | `cf0c85e57`, `bbd118b0b` | Dropped default `deadlock_detection`, defused `AssetIndex`/`TagIndex` O(N²), eliminated warm `canonicalize()` syscalls, fixed preboot race & `WorkspaceDb` 4 MiB / 0-fsync warm boot |
| `#697` | Wave 5b | `bacb7c275` | Folder View O(N) top-3 previews, lazy `BodyOverlay`, backward EOF ZIP EOCD, ASCII task signifier guard, bounded/idle-free WASM plugin host |
| `#698` | Wave 5a | `5d8e2ed05`, `322698b47` | Morton-ordered FA2, SoA + 4-wide SIMD `Quad4` Barnes-Hut, seed-first incremental refresh, mode-isolated buffers, sound zero-copy wire frames |
| `#696` | Wave 4 | `6251ead86` | Zero-DOM framed v5 IPC (`RawValue` + `to_writer`), binary-body doc endpoints, filtered `NonRecursive` watcher + TTL `self_writes`, lean write lane, bounded Tokio + `mimalloc` tuning |
| `#699` | Wave 1 | `534166222` | Bulk Tantivy mode, dropped `STORED` raw Markdown bodies with `body_cache`/disk fallback, zero-DOM flat YAML fast path, warm mtime-sync set-diff |
| `#700` | Wave 2 | `2b97bef88` | Index-pushed scoped search (`task-todo:Gym` 353 ms → 1.04 ms), tiered fuzzy, flat-arena `SuggestIndex` with single-flight + `CancelSeq`, retired `QuickSwitcherIndex` |
| `#701` | Wave 3a | `fb84e243b` | `TypedValue <= 32 B`, `SearchAnchor <= 32 B`, `Option<NodeId> == 4 B` (`NonMaxU32`), `AssetInfo <= 88 B`, inline `CachedNote`, zero-alloc ASCII fast paths |
| `#702` | Wave 3b | `c39c53f11` | `TaskData <= 64 B`, flat byte arenas (`StringArena`, `FrontmatterPool`), CSR `NoteGraph`, interned `NoteRecord`, `VaultDb` v9 `postcard` + parallel hydration + true `EarlyReturn` |
| `#704` | Wave 5c | `eea7ff329` | Persistent `LinkKeyIndex`, zero-alloc `shared_tags`, `build_graph_snapshot` 551 ms → 34 ms, sub-ms 25k backlinks/outgoing links |
| `#703` | Wave 5d | `6c95d31e6` | DQL `FROM` pushdown + borrowed `TaskRowRef` + precompiled `key_id`s; Bases zero-alloc sort, lazy search, O(F) formulas, O(changed) delta sync |

## Verification Gates on Integrated `main`

- `bun run lint`: **pass** (`0` errors across oxlint, file-budget, suppressions, comment-norms, tokens, api-surface, frontmatter WASM hash gate, app-api dependency graph)
- `cd apps/desktop && bun run typecheck`: **pass**
- `bun run lint:rust`: **pass** (`cargo clippy --workspace --all-targets -- -D warnings` + workspace Rust test suite)
