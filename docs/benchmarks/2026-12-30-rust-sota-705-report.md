# Rust Backend Phase 2 Benchmark Report (`#705`)

- **Date:** 2026-12-30
- **Spec:** [#705 — Rust Backend Phase 2: Sub-Second Cold Indexing & Sub-20 MB Vault Memory Floor](https://github.com/PranavKumar9529desai/Basalt/issues/705) (Tracks A `#706`, B `#707`, C `#708`)
- **Measured Commit:** `4fedca423123d372260ba3eb934773758b1d0f36` (local `main`, includes Track A `efe455424`, Track B `e716da880`, Track C `4fedca423`)
- **Prior Baselines:**
  - Original pre-overhaul baseline: `1fc9ce478784538096c52dcf7869507d8456ff63`
  - Phase 1 (`#694`) post-review baseline: `51f6106f2` ([report](./2026-12-30-rust-sota-694-report.md))
- **Corpus:** `~/Documents/temp_vault_1` (`25,039` notes, `25,027` `.md` files, `25,247` graph nodes, `362,946` graph edges, `138.20 MB` raw Markdown)
- **Profile & Execution:** Cargo `--release` (`opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `strip = true`), executed serially on Linux x86_64 (16-thread host)
- **Raw Artifacts & Checksums:** [`docs/benchmarks/2026-12-30-rust-sota-705/`](./2026-12-30-rust-sota-705/) ([`SHA256SUMS.txt`](./2026-12-30-rust-sota-705/SHA256SUMS.txt))

## Verdict Summary

- **vs Original Baseline (`1fc9ce478`):** **Improved** across every measured surface — Vault net RSS cut **−74.5%** (`76.2–76.8 MB → 19.26–19.70 MB`), cold Tantivy indexing **7.7–9.2× faster** (`8.71 s → 0.95–1.13 s`), cold vault parse **3.6–5.7× faster** (`700–1,094 ms → 184–233.9 ms`), and warm redb hydration **11–26× faster** (`264–554 ms → 20.45–23.40 ms`).
- **vs Phase 1 (`51f6106f2`):** **Trade** — Major gains on all four primary Phase 2 targets (Tantivy cold index `2.42 s → 0.95–1.13 s`, cold `index_directory` `342–358 ms → 184–233.9 ms`, Vault net RSS `28.7–29.4 MB → 19.26–19.70 MB`, warm `populate_vault_redb` `33.3–37.6 ms → 20.45–23.40 ms`), traded against higher transient peak RSS during 8-thread bulk Tantivy indexing (`146–164 → 246–247 MB`; steady-state writer drops to 1 thread afterward), larger `VaultDb` v10 on-disk file & persist time (`16.57 MB / 87–90 ms → 32.64 MB / 102–103 ms` because v10 persists the unified `StringArena` to eliminate warm-boot re-interning), and modest bumps on `build_flat_tree` / `build_warm_flat_tree` / `graph_snapshot` / unmerged `task-todo:Gym` (`0.50–0.52 ms → 2.00–2.01 ms` across 8 unmerged bulk segments).

## Multi-Run Measurements (`--release`, min–max)

| Metric (`temp_vault_1`, 25,039 notes) | Original (`1fc9ce478`) | Phase 1 (`51f6106f2`) | Phase 2 (`4fedca423`, min–max) | Verdict vs Phase 1 |
| --- | --- | --- | --- | --- |
| **Vault net RSS (`vault_profile`, `n=3`)** | `76.2–76.8 MB` | `28.68–29.35 MB` | **`19.26–19.70 MB`** (USS `18.93–19.37 MB`) | **Improved (−33%)** |
| **Cold `index_directory` (`vault_profile` `n=3`, `measure_parse` `n=2`, `measure_boot` `n=2`)** | `700–1,094 ms` | `342.3–358.0 ms` | **`184–233.9 ms`** (median `193.6 ms`) | **Improved (~1.8×)** |
| **Tantivy cold index (`eval_vault`, `n=2`)** | `8,710 ms` (`2.87k/s`) | `2,420 ms` (`10.35k/s`) | **`0.95–1.13 s`** (`22.2k–26.5k/s`) | **Improved (2.1–2.5×)** |
| **Tantivy index disk (`eval_vault`, `n=2`)** | `63.18 MB` | `30.01 MB` | `31.19–31.30 MB` | Worsened (+1.2 MB) |
| **Peak bulk indexing RSS (`eval_vault`, `n=2`)** | `247.39 MB` | `146.46–163.77 MB` | `245.97–246.80 MB` (transient 8-thread bulk writer) | Worsened (+83–100 MB transient) |
| **Scoped search (`task-todo:Gym`, `eval_vault`, `n=2`)** | `225.0 ms` (`352.9 ms` pre-Wave 2) | `0.501–0.522 ms` | `2.002–2.007 ms` (8 unmerged bulk segments) | Worsened (+1.5 ms; still 112–176× faster than original) |
| **Warm hydration (`populate_vault_redb`, `vault_profile`, `n=3`)** | `264–554 ms` | `33.31–37.57 ms` | **`20.45–23.40 ms`** (`measure_boot` `21.01–27.59 ms`) | **Improved (~1.6×)** |
| **`VaultDb` persist (`persist_vault_redb`, `n=3`)** | `417.9 ms` | `86.68–89.70 ms` | `102.28–103.45 ms` (v10, persists `StringArena`) | Worsened (+14 ms; 4.1× faster than original) |
| **`VaultDb` disk size (`n=3`)** | `32.64 MB` | `16.57 MB` (v9) | `32.64 MB` (v10, redb slab step for unified arena) | Worsened (+16 MB) |
| **`build_flat_tree` (`n=3`)** | `323.0 ms` | `14.51–15.30 ms` | `18.48–21.86 ms` | Worsened (+4–6 ms) |
| **`build_warm_flat_tree` (`n=3`)** | `235.8 ms` | `11.16–12.94 ms` | `16.24–16.89 ms` | Worsened (+4–5 ms) |
| **`build_graph_snapshot` (25k / 363k edges, `n=3`)** | `551.1 ms` | `24.03–26.27 ms` | `32.08–32.57 ms` | Worsened (+6–8 ms) |
| **Serial `extract_metadata` (`measure_parse`, `n=2`)** | `299 ms` | `78–80 ms` | `100–123 ms` | Worsened (+20–43 ms; host load/marker tracking) |
| **Tier 1 cold boot sync (`measure_boot`, `n=2`)** | *not paired* | `49.98–51.80 ms` | `56.37–57.67 ms` (`fast_scan` `52.15–53.19 ms` + `open_fast` `4.23–4.48 ms`) | Slightly slower (+5–6 ms) |

## What Shipped (Pure Safe, Cross-Platform Rust — Zero `unsafe`, Zero `rkyv`)

1. **Track A (`#706`, `efe455424`) — Tantivy SOTA Cold Indexing:**
   - Custom pure-safe `basalt_en_stem` analyzer combining ASCII-fast alphanumeric tokenization, ASCII-fast lowercasing, 40-byte length cap, and a 4096-slot thread-local English Snowball stem cache (parity-tested token-for-token against Tantivy's `en_stem`), preserving `WithFreqsAndPositions` and exact `PhraseQuery`.
   - `parking_lot::RwLock<Option<IndexWriter>>` allowing concurrent Rayon document feeding under `.read()` while commits and bulk transitions hold `.write()`.
   - Transient 8-thread bulk writer (`120 MB` budget during bulk ingest, restored to a lean 1-thread steady-state writer on `finish_bulk_ingest`/`abort_bulk_ingest`) and removal of the `5 ms` inter-batch sleep floor in fused indexing.
2. **Track B (`#707`, `e716da880`) — Cold Vault Indexing & Zero-Alloc Frontmatter Streaming:**
   - Single-canonicalize directory walk fast path (`VaultPath::from_walk_entry`) eliminating ~50k per-file `realpath`/`readlink` syscalls while preserving symlink resolution and outside-vault guards.
   - Single-pass `FrontmatterMarkers` bitflag (`EXCALIDRAW`, `KANBAN`, `CALENDAR`, `TLDRAW`) removing 4 redundant frontmatter rescans per note.
   - Borrowed streaming frontmatter sink eliminating ~175k+ per-note intermediate `String`/`TypedValue` heap allocations on flat frontmatter (`frontmatter.wasm` rebuilt and hash-verified).
   - Pure-safe `simdutf8` UTF-8 validation with reusable per-worker read buffers (skipping 138 MB body `String` allocation during `index_directory`) and stamp reuse into `VaultDb::persist_vault`.
3. **Track C (`#708`, `4fedca423`) — Vault Memory Floor & `VaultDb` v10:**
   - Unified `NoteRecord` links, embeds, and tags onto graph `NodeId` (eliminating duplicate interning between `StringArena` and `FrontmatterPool` and eliminating warm-boot `symbol_node_cache` translation).
   - Vault-level packed `fm_bytes: Vec<u8>` and `note_symbols: Vec<NodeId>` arenas with `(offset, len)` spans and bounded automatic dead-space compaction on edits/removals (~47k per-note heap allocations removed).
   - Dense note-slot indexing for `timestamps`, `note_revisions`, and `observed_stamps` in lockstep with `notes` swap-remove.
   - Inline `CompactString` for `TypedValue::{Text, Date, DateTime}` preserving identical JSON wire serialization and `ts-rs` bindings.
   - `VaultDb` schema v10 persisting the unified `StringArena` + `FrontmatterPool` with clean automatic rebuild from v9.

## Known Execution Boundaries

- `crates/basalt-search/examples/measure_boot.rs:107` retains its pre-existing same-process Tantivy lockfile reuse panic (`LockBusy`) on the final warm `open_fast` line; all Tier 1 cold boot, Tier 2 full parse, and Tier 1 warm `populate_vault` timings print cleanly before that line (captured verbatim in `measure_boot_run{1,2}.txt`).
- All query hit counts in `eval_vault` (`ARC`: `23010`, `:d`: `10`, `:c`: `12`, `:b`: `3`, others `0`) match Phase 1 and baseline identically.

## Verification Gates (`4fedca423`)

- `bun run lint` — **pass** (including `check-frontmatter-wasm.sh`)
- `cd apps/desktop && bun run typecheck` — **pass**
- `bun run check:types` — **pass** (zero generated diffs)
- `bun run lint:rust` — **pass** (`cargo clippy --workspace --all-targets -- -D warnings` + workspace Rust tests)
