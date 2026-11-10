# Engine cache policy — measured effect (25k vault)

- **Date:** 2026-11-10
- **Scope:** Rust engine (`utilityProcess`: `basalt-napi` + `basalt-search` + `basalt-vault`)
- **Metric:** summed PSS over the process tree (`/proc/<pid>/smaps_rollup`), `scripts/bench/memory-attribution.ts`
- **Vault:** `/home/pranav/Documents/temp_vault_1` — 25,024 `.md`
- **Protocol:** fresh isolated profile per run (cold index), `--ozone-platform=wayland`,
  `--settle 60 --seconds 30 --post 10`, gated on the app's `[index] complete` log line,
  GC forced before the idle window
- **Binary:** both arms are the same packaged Electron build and renderer bundle; only
  `resources/native/libbasalt.node` differs, so the comparison isolates the engine

## Why

The 2026-11-03 baseline (`docs/resource-baseline-electron-release.md`) put 25k idle at
562 MB and closed the allocator question with "`mi_collect` reclaims 1.5 MB". Reading the
code found four owners that baseline never named:

| Owner | Bound before | Why it stayed resident |
|---|---:|---|
| redb page cache | **1 GiB** (default) | `Database::open` never set a cache size; the 25k database is ~33 MB, so nothing bounded residency |
| body cache | 64 MiB | Moka byte cap, not an idle policy; 0 entries only in a benchmark that never opens a note |
| Rayon worker heaps | 15 threads | `mi_collect` is **per-thread** and the engine only ever collected the JS thread's; cross-thread frees wait on the owner's page lists |
| bulk persist order | — | `persist_vault` wrote ~33 MB in `HashMap` order; with the write cache now bounded, random order re-reads evicted b-tree leaves |

## Changes

1. `crates/basalt-vault/src/db.rs` — `DB_CACHE_BYTES = 8 MiB` via one `db_builder()` used by
   both `open` and `create`; `persist_vault` sorts its batch by path so the bulk write fills
   leaves in key order.
2. `crates/basalt-napi/src/lib.rs` — `trim_memory()` broadcasts `mi_collect(true)` to every
   Rayon worker before collecting locally.
3. `crates/basalt-napi/src/core/session.rs` — `BODY_CACHE_MAX_BYTES` 64 → 16 MiB.

## Results — 25k vault, idle

| Run | Arm | Total PSS | Engine PSS | Renderer PSS |
|---|---|---:|---:|---:|
| r1 | before | 563.3 MB | 218.7 MB | 141.8 MB |
| r2 | before | 555.1 MB | 208.2 MB | 142.6 MB |
| r3 | after (pre-sort) | 495.0 MB | 135.9 MB | 154.3 MB |
| r4 | after (pre-sort) | 494.8 MB | 132.7 MB | 154.0 MB |
| r5 | after (sorted) | 480.4 MB | 131.7 MB | 154.1 MB |
| r6 | after (sorted) | 507.4 MB | 146.6 MB | 154.7 MB |
| | **median** | **559.2 → 494.9** | **213.5 → 134.3** | 142.2 → 154.3 |

- **Total PSS: 559.2 → 494.9 MB (−64.3 MB, −11.5 %).** Complete separation between arms:
  the worst after run (507.4) is 47 MB below the best before run (555.1).
- **Engine PSS: 213.5 → 134.3 MB (−79.2 MB, −37 %).** Also fully separated: worst after
  (146.6) is 62 MB below best before (208.2). This is the change's own signal.
- **Renderer: +12 MB in all four after runs**, while its JS heap *fell* (73.1 → 64.8 MB used)
  and restored tabs stayed 0. Its USS also rises (~120 → ~132 MB), so it is private memory,
  not shared-page accounting. No mechanism identified; reported, not explained.

Sample sizes differ: before N=2, after N=4. The separation is large enough that this does
not depend on the medians, but a future claim should use N≥3 per arm.

## Results — empty-vault floor

| Run | Arm | Total PSS | Engine PSS |
|---|---|---:|---:|
| f1 | before | 368.4 MB | 65.1 MB |
| f2 | after | 382.6 MB | 69.9 MB |
| f3 | after | 391.4 MB | 73.8 MB |

The floor did **not** improve: +14 to +23 MB total, +5 to +9 MB engine, on two after runs
against one before run. That is inside this vault's recorded session-to-session spread
(the 2026-11-03 baseline recorded both 396.1 MB and 392.0 MB for the same empty vault), so
it is neither a proven regression nor a win. Do not quote a floor number from one run; the
floor needs its own N≥3 measurement before any claim.

## Per-note cost

Vault state is the engine's growth over its own empty-vault cost, same session:

| Arm | engine @25k | engine @0 | Vault state | Per note |
|---|---:|---:|---:|---:|
| before | 213.5 MB | 65.1 MB | 148.4 MB | **5.93 KB** |
| after | 134.3 MB | 71.9 MB | 62.4 MB | **2.50 KB** |

**−58 % per note (5.9 → 2.5 KB).** Using total PSS and the same-run floors instead:
7.6 → 4.3 KB (−43 %). The engine-side pair is the portable claim: it is one process, one
allocator, and it does not move when Chromium's shared pages are redistributed.

## What this does not show

- It does not separate the three changes from each other, except that the redb cap and the
  worker-heap collection are the only mechanisms large enough to explain 79 MB.
- It says nothing about the 137–325 MB core-PSS bimodality recorded on 2026-11-03. Both arms
  here are stable across repeats (208–219 before, 132–147 after), which suggests that
  bimodality belonged to the earlier build, not to the measurement.
- The +12 MB renderer delta needs its own investigation before any renderer work is planned.
- The batch-order sort landed after the pre-sort runs and is included in r5/r6 only; it is
  the only code difference between those runs and r3/r4.
