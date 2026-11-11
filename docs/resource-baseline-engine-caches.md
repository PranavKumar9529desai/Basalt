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

## Renderer: lazy diagram runtime (2026-11-11)

The renderer's 100 MB of anonymous memory was not Chromium machinery. A
deterministic memory-infra dump split it as `partition_alloc` 52.0, `v8` 42.5,
`blink_gc` **5.0** — the DOM, CSS and layout of the whole UI is 5 MB. A V8 heap
snapshot then showed **22.1 MB of external string data**, and **18.9 MB of that
in ten strings larger than 64 KB**, sized exactly like the 3.77 MB vendor chunk
retained twice (Blink resource string + V8 script source).

That chunk is labelled `mermaid-vendor` by `apps/desktop/vite/manualChunks.ts`,
but it is **Pele**: removing the `mermaid` dependency and its unreachable
fallback changed it by 208 bytes. The 582 `pele-` symbols and 70 `mermaid` ones
say which library is inside.

It loaded at boot because the editor barrel statically re-exported the diagram
widget, and shell components import that barrel for `useActiveNoteStore` and
`prefetchNote`. Pele is now imported on first diagram mount (`loadPele()`), so
no import graph can pull it at boot.

| Run | Total PSS | Renderer PSS |
|---|---:|---:|
| before (4 runs, median) | 494.9 MB | 154.2 MB |
| after, r1 | 466.8 MB | 123.5 MB |
| after, r2 | 475.5 MB | 124.2 MB |

**Renderer −30.3 MB (−20 %), total ≈ −24 MB.** The engine line was unchanged by
this edit; its 134→143 MB difference between the two after-runs is the known
run-to-run variance of that component.

Remaining renderer after this change: V8 heap ≈42 MB (old_space 27), the rest of
`partition_alloc` ≈33 MB, `blink_gc` 5 MB, and ~53 MB of file-backed Chromium
code and ICU data that no application change removes.

## Renderer after lazy Pele — where the remaining 124 MB sits

Deterministic memory-infra dump and V8 heap snapshot on the rebuilt package,
25k vault, same protocol:

| Component | Before | After |
|---|---:|---:|
| `partition_alloc` (Blink native heap) | 52.0 MB | **20.2 MB** |
| `v8` | 42.5 MB | **36.0 MB** |
| `blink_gc` (DOM, CSS, layout) | 5.0 MB | 6.8 MB |
| heap-snapshot self size | 64.9 MB | **44.6 MB** |
| external string data | 22.1 MB | **7.08 MB** |
| — of which in strings >64 KB | 18.9 MB (10 strings) | 3.84 MB (7 strings) |

The 32 MB that left `partition_alloc` is the diagram runtime's script source and
its string data. What remains is the application:

| Item | Size | Owner |
|---|---:|---|
| V8 old space | ~27 MB | tree nodes, stores, React |
| 51,095 small external strings | ~3.2 MB | one path + one link key per note |
| 227,747 plain objects / 99,588 arrays | ~10.3 MB | `FlatTreeNode`, `linkKeys`, index maps |
| Chromium binary + ICU (file-backed) | ~53 MB | not removable |

Empty-vault floor on the same build: **renderer 87.8 MB, total 368.7 MB**
(engine 69.7). That separates the renderer into:

| Part | Size |
|---|---:|
| application shell, no notes | 87.8 MB |
| vault-dependent (25k over floor) | **36.1 MB** |

So the tree is the largest application-owned block left: ~36 MB, split between
`FlatTreeNode` objects, one `LinkKeyEntry` per link key, the `byLinkKey`
candidate lists, the lowercase `byPathLower` keys, and the decoded strings.
The next renderer work is a compact or lazy tree representation, not the engine.

## The tree, measured — and the compaction that was not worth it

Empty vault vs 25k, same build, allocator delta for the renderer:

| Allocator | Empty | 25k | Δ |
|---|---:|---:|---:|
| `v8` | 13.6 MB | 36.0 MB | **+22.3 MB** |
| `partition_alloc` | 10.3 MB | 20.2 MB | **+9.9 MB** |
| `blink_gc` | 2.7 MB | 6.8 MB | **+4.1 MB** |

Those three sum to 36.3 MB, which is the renderer's whole vault-dependent cost.

A heap snapshot diff attributes the V8 half: **+4.33 MB in plain objects**
(166,535 of them), **+3.87 MB in object elements** (84,572 arrays), and
**+2.87 MB of external string data** (50,436 strings). The rest of the V8 delta
is bookkeeping — Maps, code, committed slack — not live objects.

Most of those objects are link-key machinery: one `{key, rank}` entry per
spelling, one `{node, rank}` candidate per spelling, plus an array per node and
per key. Replacing all of it with one CSR (`rank << 24 | nodeIndex` in a single
`Uint32Array`, offsets per spelling, per-node lists dropped once the index owns
them) measured:

| Build | Renderer PSS |
|---|---:|
| control, same window | 133.3 MB |
| CSR link candidates | 131.1 MB |

**2.2 MB, inside this machine's noise band.** Reverted — a new representation on
the critical link path is not worth 2 MB. The only part kept is the deletion of
`vault/lib/links.ts`, a wrapper with no importers whose array overload rebuilt
the whole index per call (`1f7d50f0`).

Conclusion: the tree's bytes are string data and V8 bookkeeping, not object
headers. A data-shape change recovers ~2–5 MB. Recovering more means addressing
nodes by offset into the 4 MB BTRE payload and materializing only visible rows —
an extension of virtualization from rows to data, worth an estimated 5–8 MB and
paid for on the link path.

## Measurement caveat for anything below 10 MB

The same packaged build measured 471.2 MB total in one window and 487.2 MB in a
later one, renderer 123.9 → 133.3, with the engine moving 134→142 across the
same runs. Paired runs in one window are the only way to attribute a delta under
~10 MB; unpaired before/after numbers from different hours are not evidence.

## Verification of the engine change (2026-11-11)

- **Cold index, 25k:** 15,746 ms (`core-report --cold`, packaged addon) against
  the 15,850 ms baseline. The 8 MiB redb cache and the path-sorted bulk persist
  did not regress indexing; a second run measured 15,342 ms.
- **`trim_memory()` reclaims 55.7 MB now:** the same bare-process run went from
  RSS 245.0 MB after indexing to 189.3 MB after the call. The number recorded in
  this document before the broadcast was 1.5 MB — that is the per-thread
  `mi_collect` scope the change fixes.
- **Engine at 25k idle, packaged app:** `[anon:mimalloc]` 90.6 MB inside a
  141.7 MB PSS engine (155–163 MB before the cache and trim work).
- **Diagram path:** in the packaged build, a note with a ```mermaid block renders
  a real replacement after trusting the vault — `.cm-mermaid-svg svg` present,
  zero error boxes, zero loaders — so the lazy Pele chunk resolves through the
  packaged `file://` module loader.

### Rejected: `shrink_to_fit` on the vault structures

Shrinking the metadata/timestamp maps, the graph maps, the string arena and the
asset index before the completion event measured **200.2 MB after trim against
189.3 MB without it**. Reverted. The ~22 MB above the live-byte count is not
retained capacity, it is mimalloc fragmentation across the 15 indexing threads;
the next attempt has to change how the index allocates (a confined arena freed
wholesale, or indexing in a process that exits), not how much it keeps.
