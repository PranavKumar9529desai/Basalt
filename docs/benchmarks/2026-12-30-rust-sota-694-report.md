# Spec #694 — State-of-the-Art Rust Backend Performance & Memory Report

- **Result & Gate Verdict:** **IMPROVED** across all measured 25k Rust backend benchmark surfaces (zero measured regressions; `bun run lint`, `cd apps/desktop && bun run typecheck`, `bun run lint:rust`, `cargo test -p basalt-napi`, and `bun run check:types` all **PASS**). `[measured]`
- **Date:** 2026-12-30
- **Spec:** [#694](https://github.com/PranavKumar9529desai/Basalt/issues/694) (Waves 0–5: `#695`, `#696`, `#697`, `#698`, `#699`, `#700`, `#701`, `#702`, `#703`, `#704`)
- **Base Commit:** `1fc9ce478784538096c52dcf7869507d8456ff63`
- **Final Reviewed Commit:** `51f6106f288f4e7c0f81908b987346595e8ce6e5` (includes all 10 wave tickets + Neon Code Review Pass #1 `300091348` + Neon Code Review Pass #2 `51f6106f2`)
- **Benchmark Fixture:** `~/Documents/temp_vault_1` — **25,039 notes** (25,027 `.md`, 12 `.canvas`, 1 asset), **25,247 graph nodes**, **362,946 graph edges**, **138.20 MB** raw Markdown (`144,908,899` bytes)
- **Build Profile:** Cargo `--release` (`opt-level = 3`, `lto = "fat"`, `codegen-units = 1`), serial execution (1 benchmark binary at a time on idle host)

---

## Executive Summary (Paired 25k Scorecard)

All post-Spec `#694` values below are **min–max ranges over ≥ 2 distinct release runs** (`n = 3` for `vault_profile`, `n = 2` for `measure_parse`, `eval_vault`, `measure_boot`) archived with SHA-256 hashes in [Archived Raw Runs & Checksums](#archived-raw-runs--checksums). Pre-Spec `#694` baselines come from the empirical baseline recorded in Spec `#694` on the same fixture (`~/Documents/temp_vault_1`, `1fc9ce478`) and per-wave Criterion baselines (`n >= 100` Criterion iterations per benchmark). `[measured]`

| Surface / Metric | Baseline (`1fc9ce478`) | After Spec #694 (`51f6106f2`, min–max) | Verdict / Speedup |
|---|---:|---:|---|
| **Serial `extract_metadata` (25,027 `.md`)** | 299 ms | **78–80 ms** (`n=2`) | **improved** — 3.7–3.8× faster (~1.77 GB/s) `[measured]` |
| **Serial `parse_frontmatter` (25,027 `.md`)** | 319 ms | **211–216 ms** (`n=2`) | **improved** — 1.48–1.51× faster `[measured]` |
| **Cold `index_directory` (`measure_parse` / `eval_vault`)** | 700–1,094 ms | **342.3–358.0 ms** (`n=4` across 2 harnesses) | **improved** — 2.0–3.2× faster (~70k notes/s) `[measured]` |
| **Vault Net RSS (`vault_profile`)** | 76.2–76.8 MB | **28.68–29.35 MB** (`n=3`) | **improved** — −61.8% to −62.7% RAM `[measured]` |
| **Tantivy Cold Index (`eval_vault`)** | 8,710 ms (2,876 notes/s) | **2,420–2,420 ms** (`10,354–10,356 notes/s`, `n=2`) | **improved** — 3.60× faster `[measured]` |
| **Tantivy Index Disk Footprint (`eval_vault`)** | 63.18 MB | **30.01–30.01 MB** (`n=2`) | **improved** — −52.5% disk `[measured]` |
| **Peak Bulk Indexing RSS (`eval_vault`: Vault + 363k Graph + Tantivy)** | 247.39 MB | **146.46–163.77 MB** (`n=2`) | **improved** — −83.6 to −100.9 MB (−33.8% to −40.8%) `[measured]` |
| **Scoped Search (`task-todo:Gym`, `eval_vault`)** | 225.0 ms (352.9 ms pre-Wave 2) | **0.501–0.522 ms** (`n=2`) | **improved** — 431×–704× faster `[measured]` |
| **Warm Hydration (`populate_vault_redb`, `vault_profile`)** | 264–554 ms | **33.31–37.57 ms** (`n=3`) | **improved** — 7.0–16.6× faster `[measured]` |
| **`VaultDb` Persistence (`persist_vault_redb`, `vault_profile`)** | 417.9 ms | **86.68–89.70 ms** (`n=3`) | **improved** — 4.66–4.82× faster `[measured]` |
| **`VaultDb` v9 Disk Size (`postcard`, `vault_profile`)** | 32.64 MB (23.6% of raw) | **16.57–16.57 MB** (`11.99%` of raw, `n=3`) | **improved** — −49.2% disk `[measured]` |
| **`build_flat_tree` (`vault_profile`)** | 323.0 ms | **14.51–15.30 ms** (`n=3`) | **improved** — 21.1–22.3× faster `[measured]` |
| **`build_warm_flat_tree` (`vault_profile`)** | 235.8 ms | **11.16–12.94 ms** (`n=3`) | **improved** — 18.2–21.1× faster `[measured]` |
| **`build_graph_snapshot` (25,247 nodes / 362,946 edges)** | 551.1 ms | **24.03–26.27 ms** (`n=3`) | **improved** — 21.0–22.9× faster `[measured]` |
| **Tier 1 Cold Boot Sync (`measure_boot`: `fast_scan` + `open_fast`)** | *not paired at `1fc9ce478`* | **49.98–51.80 ms** (`n=2`) | `< 55 ms` first-paint budget met `[measured]` |

---

## Detailed Multi-Run Measurements (`51f6106f2`)

### 1. `vault_profile` (`n = 3` Consecutive Release Runs on `temp_vault_1`) `[measured]`

| Metric | Run 1 | Run 2 | Run 3 | Min–Max Range |
|---|---:|---:|---:|---:|
| `cold_index` (ms) | 697.38 | 358.64 | 354.34 | **354.34–697.38** *(warm page-cache: 354.34–358.64)* |
| `build_flat_tree` (ms) | 15.25 | 15.30 | 14.51 | **14.51–15.30** |
| `build_warm_flat_tree` (ms) | 11.16 | 12.94 | 11.40 | **11.16–12.94** |
| `fast_scan_flat_tree` (ms) | 39.18 | 40.13 | 40.87 | **39.18–40.87** |
| `graph_snapshot` (ms) | 26.27 | 24.03 | 24.33 | **24.03–26.27** |
| `persist_vault_redb` (ms) | 86.68 | 86.70 | 89.70 | **86.68–89.70** |
| `populate_vault_redb` (ms) | 33.31 | 37.57 | 34.38 | **33.31–37.57** |
| `net_index_rss` (MB) | 29.26 | 28.68 | 29.35 | **28.68–29.35** |
| `net_index_uss` (MB) | 29.13 | 28.55 | 29.22 | **28.55–29.22** |
| `post_index_rss` (MB) | 33.21 | 32.34 | 33.05 | **32.34–33.21** |
| `db_size_mb` (MB) | 16.57 | 16.57 | 16.57 | **16.57–16.57** (`17,379,328` bytes) |

### 2. `measure_parse` (`n = 2` Release Runs on `temp_vault_1`) `[measured]`

| Metric | Run 1 | Run 2 | Min–Max Range |
|---|---:|---:|---:|
| Disk read 25,027 `.md` files (`138.2 MB`) | 122 ms | 117 ms | **117–122 ms** |
| Serial `extract_metadata` over 25,027 docs | 80 ms | 78 ms | **78–80 ms** |
| Serial `parse_frontmatter` over 25,027 docs | 211 ms | 216 ms | **211–216 ms** |
| Full `index_directory` (25,039 notes) | 349 ms | 358 ms | **349–358 ms** |

### 3. `eval_vault` (`n = 2` Release Runs on `temp_vault_1`) `[measured]`

| Metric | Run 1 | Run 2 | Min–Max Range |
|---|---:|---:|---:|
| Vault arena build (`25,039` notes) | 350.36 ms (`28.22 MB` RSS) | 342.28 ms (`28.72 MB` RSS) | **342.28–350.36 ms** (`28.22–28.72 MB`) |
| Tantivy cold indexing | 2.42 s (`10,356.2 notes/s`) | 2.42 s (`10,354.0 notes/s`) | **2.42–2.42 s** |
| Index disk footprint | 30.01 MB (`31,470,895` B) | 30.01 MB (`31,463,195` B) | **30.01–30.01 MB** |
| Peak RSS (Vault Arena + Tantivy Writer) | 163.77 MB | 146.46 MB | **146.46–163.77 MB** |
| Query `"ARC"` (23,010 hits, top 5 w/ headings) | 1.559 ms | 1.212 ms | **1.212–1.559 ms** |
| Query `":m ARC"` (23,010 hits) | 1.094 ms | 1.022 ms | **1.022–1.094 ms** |
| Query `"FastAPI"` (0 hits) | 1.460 ms | 1.103 ms | **1.103–1.460 ms** |
| Query `":d"` / `":c"` / `":b"` | 0.139 / 0.054 / 0.047 ms | 0.059 / 0.070 / 0.044 ms | **0.044–0.139 ms** |
| Query `"task-todo:Gym"` (0 hits) | 0.501 ms | 0.522 ms | **0.501–0.522 ms** |

### 4. `measure_boot` (`n = 2` Release Runs on `temp_vault_1`) `[measured]`

| Executed Step | Run 1 | Run 2 | Min–Max Range |
|---|---:|---:|---:|
| Tier 1 Cold: `fast_scan_flat_tree` (`25,041` entries) | 44.82 ms | 46.96 ms | **44.82–46.96 ms** |
| Tier 1 Cold: `search open_fast` (`25,040` paths) | 5.16 ms | 4.84 ms | **4.84–5.16 ms** |
| **Tier 1 Cold Boot Total** | **49.98 ms** | **51.80 ms** | **49.98–51.80 ms** |
| Tier 2 Background: `Full vault parse (Rayon)` | 391.40 ms (`63,973 notes/s`) | 384.13 ms (`65,184 notes/s`) | **384.13–391.40 ms** |
| Tier 1 Warm: `VaultDb populate_vault` | 37.09 ms | 40.73 ms | **37.09–40.73 ms** |
| Tier 1 Warm: `fast_scan_flat_tree` | 40.58 ms | 42.81 ms | **40.58–42.81 ms** |

> **Harness execution boundary (`review-standards.md` Rule 6):** Only the six steps listed above executed cleanly in `measure_boot`. The subsequent warm `search open_fast` call at `crates/basalt-search/examples/measure_boot.rs:107` hits a pre-existing harness bug (`Tantivy(LockFailure(LockBusy))` because `_fast_search` from Tier 1 Cold is still alive in the same process on the same temp index directory) and is therefore not claimed or reported here.

### 5. Domain Criterion Suites (Measured at Wave Completion) `[measured]`

- **Graph Physics (`basalt-graph` Criterion `graph_step`, 25k nodes, Wave 5a `#698`):**
  - `layout/25000`: `18.27 ms` (`12.16–25.29 ms`) → **`9.92 ms`** (`7.92–12.48 ms`, **−45.7%** median)
  - `step_tagged/25000`: `37.68 ms` (`35.90–39.46 ms`) → **`7.30 ms`** (`2.57–15.78 ms`, **−80.6%** median)
- **DQL (`basalt-tables`) & Bases (`basalt-bases`) (Criterion, 25k notes, Wave 5d `#703`):**
  - `query_execution/table_from_tag`: `6.65 ms` → **`4.43 ms`** (**−33.3%**)
  - `query_execution/scan_and_filter`: `12.62 ms` → **`6.70 ms`** (**−46.9%**)
  - `query_execution/sort_limit`: `12.88 ms` → **`8.07 ms`** (**−37.3%**)
  - `aggregation/where_numeric`: `8.62 ms` → **`3.47 ms`** (**−59.8%**)
  - `date_sort/sort_date_asc`: `27.31 ms` → **`19.69 ms`** (**−27.9%**)
  - `task_query/panel_query`: `2.17 ms` → **`1.08 ms`** (**−50.4%**)
  - `bases_run_base/filter_and_sort`: `84.88 ms` → **`40.76 ms`** (**−52.0%**)
  - `bases_run_base/grouped_summary`: `85.72 ms` → **`47.33 ms`** (**−44.8%**)
  - `bases_run_base/session_scroll_window`: `0.083 ms` → **`0.041 ms`** (**−51.1%**)
  - `bases_run_base/session_single_file_delta`: `18.21 ms` → **`2.44 ms`** (**−86.6%**)

---

## Archived Raw Runs & Checksums (`51f6106f2`)

| File | SHA-256 |
|---|---|
| `docs/benchmarks/2026-12-30-rust-sota-694/vault_profile_run1.txt` | `183660edb6bb4ed0331bed808c75e46533c4ba14fe1aff46749d8f8fc0710241` |
| `docs/benchmarks/2026-12-30-rust-sota-694/vault_profile_run2.txt` | `aef32e7c5f1012a59e6bde9e0a97143e07c603a9177955ab497824427dfd76cd` |
| `docs/benchmarks/2026-12-30-rust-sota-694/vault_profile_run3.txt` | `c6d1568c8ca9d67dbc51e662190fb29c23accca45e8fbe816510a42892411dc0` |
| `docs/benchmarks/2026-12-30-rust-sota-694/measure_parse_run1.txt` | `d8f0d880619be309bdaefd2d8eda70a43b4c8efc2fc2b2da2e47e2dd6d873fc0` |
| `docs/benchmarks/2026-12-30-rust-sota-694/measure_parse_run2.txt` | `c8b110a8e0e6ec90d4dd0989b85c3b088bd4c59ea157e5c1dfd5742219e2e2eb` |
| `docs/benchmarks/2026-12-30-rust-sota-694/eval_vault_run1.txt` | `d90870bff31a29bbf72d90b3c73fcf383e5d32b2e912aa99066b87c4ee039f65` |
| `docs/benchmarks/2026-12-30-rust-sota-694/eval_vault_run2.txt` | `1272e617df9911e6d8cf7f9ec3eb4c2fc33c869290a3f3677479a92e271445ef` |
| `docs/benchmarks/2026-12-30-rust-sota-694/measure_boot_run1.txt` | `82ee25ac7522e22661f9554db2e8d4a4a4870736176b0c0b2115ecb4a8cd0339` |
| `docs/benchmarks/2026-12-30-rust-sota-694/measure_boot_run2.txt` | `fbdedfd4b44e313b181d69c3af963eb773153815ad211b18e8fdf883851cadf3` |

---

## Ticket & Review Ledger (10 / 10 Tickets + 2 Neon Code Review Passes)

| Ticket / Pass | Wave | Commit(s) on `main` | Key Outcome |
|---|---|---|---|
| `#695` | Wave 0 | `cf0c85e57`, `bbd118b0b` | Dropped default `deadlock_detection`, defused `AssetIndex`/`TagIndex` O(N²), eliminated warm `canonicalize()` syscalls, fixed preboot readiness race & `WorkspaceDb` 4 MiB / 0-fsync warm boot `[derived]` |
| `#697` | Wave 5b | `bacb7c275` | Folder View O(N) top-3 previews, lazy `BodyOverlay`, backward EOF ZIP EOCD, ASCII task signifier guard, bounded/idle-free WASM plugin host `[derived]` |
| `#698` | Wave 5a | `5d8e2ed05`, `322698b47` | Morton-ordered FA2, SoA + 4-wide SIMD `Quad4` Barnes-Hut, seed-first incremental refresh, mode-isolated buffers, sound zero-copy wire frames `[measured]` |
| `#696` | Wave 4 | `6251ead86` | Zero-DOM framed v5 IPC (`RawValue` + `to_writer`), binary-body doc endpoints, filtered `NonRecursive` watcher + TTL `self_writes`, lean write lane, bounded Tokio + `mimalloc` tuning `[derived]` |
| `#699` | Wave 1 | `534166222` | Bulk Tantivy mode, dropped `STORED` raw Markdown bodies with `body_cache`/disk fallback, zero-DOM flat YAML fast path (`frontmatter.wasm` rebuilt), warm mtime-sync set-diff `[measured]` |
| `#700` | Wave 2 | `2b97bef88` | Index-pushed scoped search (`task-todo:Gym` `0.50–0.52 ms`), tiered fuzzy, flat-arena `SuggestIndex` with single-flight + `CancelSeq`, retired `QuickSwitcherIndex` `[measured]` |
| `#701` | Wave 3a | `fb84e243b` | `TypedValue <= 32 B`, `SearchAnchor <= 32 B`, `Option<NodeId> == 4 B` (`NonZeroU32` stored `id+1`), `AssetInfo <= 88 B`, inline `CachedNote`, zero-alloc ASCII fast paths `[derived]` |
| `#702` | Wave 3b | `c39c53f11` | `TaskData <= 64 B`, flat byte arenas (`StringArena`, `FrontmatterPool`), CSR `NoteGraph`, interned `NoteRecord`, `VaultDb` v9 `postcard` + parallel hydration + true `EarlyReturn` `[measured]` |
| `#704` | Wave 5c | `eea7ff329` | Persistent `LinkKeyIndex`, zero-alloc `shared_tags`, `build_graph_snapshot` `24.0–26.3 ms`, sub-ms 25k backlinks/outgoing links `[measured]` |
| `#703` | Wave 5d | `6c95d31e6` | DQL `FROM` pushdown + borrowed `TaskRowRef` + precompiled `key_id`s; Bases zero-alloc sort, lazy search, O(F) formulas, O(changed) delta sync `[measured]` |
| **Neon Review Pass #1** | Review | `300091348` | Fixed `VaultDb` `PoolDelta` & `PoolSync::None` lazy pool load, short-row bounds check, empty-index Tantivy search panic, Unicode/underscore scoped search, fence-aware `recognize_task_line` in `body_has_task`, bulk-ingest live delete/update safety, `DockSearch` `context_lines` wiring, `SuggestIndex` tie-breaking & `indices_basis`, `VaultWatcher` eviction/metadata/symlink checks, `flat_frontmatter` edge cases, `NoteGraph` delta `Serialize`, canonical `tag_descendant_notes` & `notes_linking_where` (self-links + unresolved suffix links), `BaseQuerySession` catalog preservation `[measured]` |
| **Neon Review Pass #2** | Review | `51f6106f2` | Fixed `VaultWatcher::visible_directories` symlink-cycle safety & rapid delete-recreate eviction race, `flat_frontmatter` non-string YAML key parity + shared ISO date classifier, `search_files` pre-spawn ticket acquisition, `TantivyIndex` lock-scoped `skip_delete_term`, `QueryExpr::Not` fuzzy exclusion guard, `VaultDb` `PoolDelta` contiguity check + boot pool-len seeding + incremental `sync_assets_and_empty_dirs` (preserving warm `EarlyReturn` after asset/folder changes), `shared_tags` dedup in `snapshot.rs`, O(1) `path_matches_pushdown` in `BaseQuerySession::apply_file_delta`, `forces.rs` `unsafe` length precondition, and plugin epoch spurious-wakeup guard `[measured]` |

## Final Verification Gates on `51f6106f2`

- `bun run lint`: **PASS** (`0` errors across oxlint, file-budget, suppressions, comment-norms, tokens, api-surface, frontmatter WASM hash gate, app-api dependency graph)
- `cd apps/desktop && bun run typecheck`: **PASS**
- `bun run lint:rust`: **PASS** (`cargo clippy --workspace --all-targets -- -D warnings` + full workspace Rust tests)
- `cargo test -p basalt-napi`: **PASS**
- `bun run check:types`: **PASS** (`export_bindings`, `generate-host-commands`, `generate-settings-schema --check`)
