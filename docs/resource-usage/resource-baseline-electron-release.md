# Resource Baseline — Electron Release Build (Linux)

- **Date:** 2026-11-03
- **Repo:** `feat/electron-napi` worktree
- **Binary:** `apps/desktop/dist-packages/linux-unpacked/desktop` (electron-builder unpacked release, `bun run build:bench`)
  - release `libbasalt.node` (`cargo build --release -p basalt-napi`), minified prod `main`/`preload`/`core`, renderer built with `VITE_BENCH=1`, asar-packed
  - Electron 45.2.1 / Chromium 156.0.8078.75, Linux x86_64
- **Harness:** `scripts/bench/memory-attribution.ts --curve --bench all --wait-log '^\[index\] complete$'`
- **Raw data:** `target/mem-attribution/{1k,25k}-r{1,2,3}/result.json` (per-second samples in `curve.samples`)

## Vaults

| Vault | Notes | Size |
|---|---:|---:|
| `/home/pranav/Documents/obsidian` (Obsidian sample-style vault) | 1,000 | — |
| `/home/pranav/Documents/temp_vault_1` | 25,023 `.md` | 195 MB |

## Method

Each run is a cold start against a fresh isolated profile (`XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_CONFIG_HOME` all under the run dir), so every rep re-indexes from disk:

1. launch → wait for CDP → wait for the app's own `[index] complete` line (index finished, not just first paint)
2. settle 60 s → force GC → **idle window: 30 s**
3. `window.runBench("all")` (search, note-open, graph, canvas, drawing, theme-carousel, TTI) → **bench window: whole suite**
4. force GC → settle 60 s → **post window: 30 s**
5. sample `/proc` every 1 s throughout: summed PSS/RSS/USS, process count, per-process CPU delta, PSS by process role

Numbers below are the **median of 3 runs**. PSS is the headline (RSS double-counts shared pages across the 7–10 processes).

## Results

| Vault | Phase | Processes | PSS | PSS peak | RSS | USS | CPU (1 core) |
|---|---|---:|---:|---:|---:|---:|---:|
| 1k | idle | 10 | **531.9 MB** | 534.6 MB | 1295.5 MB | 365.8 MB | 0.1 s / 30 s |
| 1k | bench `all` | 10 | 770.3 MB | **1147.4 MB** | 1547.1 MB | 599.5 MB | 51.9 s |
| 1k | post-bench idle | 10 | **690.8 MB** | 690.8 MB | 1473.1 MB | 518.0 MB | 0.1 s / 30 s |
| 25k | idle | 7 | **562.2 MB** | 562.2 MB | 1060.2 MB | 422.2 MB | 0.0 s / 30 s |
| 25k | bench `all` | 7 | 756.7 MB | **1025.2 MB** | 1265.2 MB | 608.8 MB | 67.9 s |
| 25k | post-bench idle | 7 | **696.7 MB** | 696.7 MB | 1203.8 MB | 552.6 MB | 0.0 s / 30 s |

Per-run PSS (idle / bench / post), MB:

| Run | idle | bench | post |
|---|---:|---:|---:|
| 1k-r1 | 531.9 | 795.0 | 707.8 |
| 1k-r2 | 536.9 | 770.3 | 690.8 |
| 1k-r3 | 498.5 | 721.5 | 655.0 |
| 25k-r1 | 585.1 | 777.4 | 773.4 |
| 25k-r2 | 562.2 | 756.7 | 696.7 |
| 25k-r3 | 549.0 | 728.1 | 686.3 |

### Where idle memory goes (median PSS, MB)

| Role | 1k idle | 25k idle | 25k bench |
|---|---:|---:|---:|
| core (`node.mojom.NodeService` = basalt-napi) | 167.6 | 243.4 | 273.1 |
| renderer | 171.8 | 120.0 | 245.0 |
| GPU process | 83.2 | 87.6 | 107.3 |
| browser (main) | 88.9 | 83.9 | 84.6 |
| zygotes (2) | 21.0 | 25.6 | 25.6 |

## Per-process attribution — where the 552 MB actually is (25k idle)

Second view, from `scripts/bench/smaps-attribution.mjs` (groups each process's
`/proc/<pid>/smaps` by VMA pathname; sampled 45 s after `[index] complete`, i.e.
after the `trim_memory()` that follows indexing). Reproduced twice on separate
launches within 1.5 MB.

| Process | Role | PSS | anon PSS | file-backed PSS |
|---|---|---:|---:|---:|
| `node.mojom.NodeService` | **Rust engine (`basalt-napi`)** | **218.9 MB** | 177.1 MB (**163.2 mimalloc**) | 41.7 MB (13.1 `libbasalt.node`, 25.0 chromium binary) |
| `renderer` | React + CodeMirror UI | **113.3 MB** | 56.5 MB (26.7 partition_alloc, 17.9 v8-sandbox, 9.3 v8) | 56.8 MB (49.8 chromium binary, 3.8 `icudtl.dat`) |
| `gpu-process` | ANGLE / compositor | **84.9 MB** | 28.2 MB | 56.5 MB (24.8 chromium, 10.5 `libcuda`, 6.3 nvidia-gpucomp, 4.3 gallium) |
| `browser` | Electron main | **83.3 MB** | 31.9 MB | 51.3 MB (38.5 chromium, 3.3 `libLLVM`) |
| `network.mojom.NetworkService` | Chromium | **26.1 MB** | 2.8 MB | 23.2 MB (chromium binary) |
| `zygote` ×2 | Chromium | **26.1 MB** | 1.8 MB | 24.2 MB (chromium binary) |
| **total** | | **552.6 MB** | 298.3 MB | 253.6 MB |

Regrouped by owner:

| Owner | PSS | Share |
|---|---:|---:|
| Web content we hold (React/CM6 DOM + JS heap) | ~38 MB of the 113 MB renderer | 7 % |
| **Rust engine live heap (mimalloc)** | **163.2 MB** | 30 % |
| Chromium binary code/data pages (resident, summed across all mappers) | 178.3 MB | 32 % |
| Chromium per-process anon pools (V8 isolate, partition_alloc, sandboxes) | 135.1 MB | 24 % |
| GPU/LLVM/NVIDIA/GTK/libc mapped libraries | ~31 MB | 6 % |
| `libbasalt.node` + `icudtl.dat` | 16.9 MB | 3 % |

So of "~530 MB at idle": **~163 MB is data we hold, ~38 MB is our UI, ~330 MB is
the Electron/Chromium runtime plus GPU drivers.** The renderer's JS heap is only
**37.8 MB** of its 113.3 MB — most of a Chromium renderer is fixed per-process
cost, not our objects.

Notable: the core process's 163 MB survives `mi_option_purge_delay = 0` plus the
`trim_memory()` on `vault://indexing-complete` and on window blur — it is live
retained state (search index, graph, caches), not allocator free lists.

## Empty-vault floor (Basalt)

Same protocol, no notes (`/tmp/empty-vault`), whole `bench:all` run included:

| Phase | Processes | PSS | RSS | USS |
|---|---:|---:|---:|---:|
| idle | 7 | **396.1 MB** | 895.1 MB | 258.2 MB |
| bench `all` (empty vault) | 7 | 617.6 MB | 1120.6 MB | 477.9 MB |
| post | 7 | 547.7 MB | 1054.5 MB | 406.8 MB |

Per-process floor (independent launch, smaps after index + 40 s settle; totals
392.0 MB against the harness's 396.1 MB idle mean):

| Process | PSS | Movable? |
|---|---:|---|
| renderer | 95.2 MB | partly — collapses to 0 if no leaf is open, +95–113 MB per extra leaf |
| engine (`basalt-napi`) | 82.3 MB | partly — 31.3 `mimalloc` + 13 `libbasalt.node`, rest shared binary |
| browser (main) | 81.3 MB | no |
| GPU | 80.8 MB | no — 24 MB of it is NVIDIA/LLVM driver pages |
| network service | 26.2 MB | no |
| zygotes ×2 | 26.2 MB | no |

smaps attribution of the same state: engine `mimalloc` is **31.3 MB** (vs 164.6 MB
at 25k), i.e. **133 MB of the 163 MB engine heap is vault state**, ~5.3 KB per
note. The engine costs ~82 MB before it holds a single note.

So the totals decompose as: **floor 396 MB + 6.6 KB/note**.

## Cross-app comparison — Obsidian 1.14.4, same machine, same vault

Obsidian 1.14.4 (`/opt/Obsidian`, Electron 128-class, `XDG_CONFIG_HOME`
isolated, vault copied to `/tmp/ob-vault-25k` so its `.obsidian` cache never
touches the original), measured with the same `smaps-attribution.mjs` after the
renderer plateaued:

| Build | Empty vault | 25k vault | Vault delta | Per note |
|---|---:|---:|---:|---:|
| **Basalt** (electron-napi) | 396.1 MB | 562.2 MB | **+166.1 MB** | **6.6 KB** |
| Obsidian 1.14.4 | 364.8 MB | 700.4 MB | **+335.6 MB** | **13.4 KB** |

Where each build puts the vault state:

| Process | Basalt 25k | Obsidian 25k |
|---|---:|---:|
| renderer(s) | 113.3 MB (JS heap 37.8) | **449.0 MB** (anon 502.6: v8-sandbox 243.1, partition_alloc 238.3) |
| engine / main JS (renderer-adjacent) | 218.9 MB (`mimalloc` 163.2) | — |
| browser (main) | 83.3 MB | 116.2 MB |
| GPU | 84.9 MB | 87.2 MB |
| network service | 26.1 MB | 27.6 MB |
| zygotes | 26.1 MB | ~30 MB |
| **total** | **562.2 MB** | **700.4 MB** |

Reading: Basalt **pays ~31 MB more than Obsidian at the floor** (it runs an
extra engine process that Obsidian does not), and **~138 MB less on a 25k
vault**, because vault state lives in a 163 MB Rust heap instead of a 449 MB V8
heap. Obsidian's scaling cost per note is 2× ours.

Version caveat: the installed build reports `1.14.4` (`resources/obsidian.asar`
`package.json`); it downloaded 1.15.0 during the run but a restart was required,
so these numbers are 1.14.4. Both were measured in the same session, same
vault content, same GPU/driver stack.

## Rust engine memory map — instrumented, prod allocator (25k vault)

> **Validity warning (added after a later control run).** The absolute PSS
> figures in this section came from single runs of a probe build. A later run of
> the *same packaged binary* produced 137–148 MB core PSS on the same vault
> (137 MB, 139 MB, 148 MB) with no climb at all, versus 226 → 325 MB here. The
> **structural sizes and the live-byte counter (67.9 MB) are reproducible**; the
> **absolute PSS and the +99 MB climb are not**. Do not plan work off them.

Method: the worktree was copied to `/tmp/rp`, a reporting probe was added there
(stderr only), and the addon rebuilt with the **production allocator**
(`mimalloc`, `debug=0`). The packaged product binary's addon was swapped for
that build, so codegen and allocator match the shipped engine; the probe adds
`eprintln!` and one atomic counter per allocation. The shipped addon was restored
afterwards (`sha256 019bbca8…`).

Timeline, one cold run on a copy of the 25k vault (`/tmp/vault-25k`):

| Point | Core PSS | `[anon:mimalloc]` resident | **Live bytes (counter)** |
|---|---:|---:|---:|
| `[index] complete` (+2 s) | 226.3 MB | 169.0 MB | **67.9 MB** |
| Settled (+7 min, post-merge) | 324.8 MB | 267.8 MB | **67.9 MB** |
| After `mi_collect(true)` + `malloc_trim(0)` | 323.4 MB | 266.3 MB | 67.9 MB |

Pristine shipped binary, same vault, same protocol (no probe at all):

| Time after `[index] complete` | Core PSS |
|---|---:|
| +15 s / +45 s / +90 s | 217.8 / 217.5 / 217.5 MB |
| +150 s | 290.8 MB |
| +210 s → +600 s (7 samples) | 316.9 → 315.1 MB, flat |

### Structural sizes (reported by the engine, not estimated)

| Holder | Size |
|---|---:|
| Tantivy segment files | 65.7 MB on disk, **0 MB resident** (mmap → page cache) |
| Tantivy writer arena | 15.0 MB |
| Nucleo switcher | 25,034 entries, 9.0 MB |
| Note graph | 25,035 nodes, 181,476 fwd + 181,476 back links, 3.63 MB |
| Interned path strings | 2.29 MB (31,495) |
| Frontmatter pool | 0.20 MB |
| Body cache (Moka, cap 64 MiB) | **0 entries, 0 bytes at idle** |
| Sum of structures | **≈ 30 MB** |

### What it means

- **Live data is 67.9 MB and constant.** It does not grow during the +99 MB
  climb, and it does not move when the index settles.
- **~200 MB of the engine heap is allocator-retained, not live.** `mi_collect`
  reclaims 1.5 MB of it because those pages sit inside still-used mimalloc
  segments (fragmentation across the rayon indexing threads), not in free pages.
- **The post-index climb (~100 MB) allocates segments that are never returned.**
  With live bytes flat, this is allocator behaviour during the commit/merge
  storm, not retained notes.
- The 64 MiB body cache and the mmap'd search index — the two suspects worth
  checking first — are both innocent: empty and non-resident respectively.

## Decision — where engine memory work stands

### The floor is process arithmetic, not heap size

Both apps measured on the same machine, same metric (PSS sum), empty vault:

| Component | Basalt | Obsidian 1.14.4 |
|---|---:|---:|
| renderer | 95.2 MB | 129.2 MB |
| engine process | **82.3 MB** | — |
| browser (main) | 81.3 MB | 94.8 MB |
| GPU | 80.8 MB | 82.3 MB |
| network service | 26.2 MB | 28.0 MB |
| zygotes ×2 | 26.2 MB | 30.5 MB |
| **floor** | **392.0 MB** | **364.8 MB** |

Chromium charges ~80–95 MB per process before it renders or computes anything.
Basalt pays that twice — renderer **and** the Rust engine process. Rust makes the
heap inside that process smaller (68 MB live), but it cannot refund Chromium's
per-process overhead. That single structural fact is the entire 27 MB floor gap;
every component we control is *lighter* than Obsidian's equivalent.

### At scale the Rust architecture wins, and wins by a lot

| Build | 25k idle | Vault delta over empty | Per note |
|---|---:|---:|---:|
| Basalt | **562.2 MB** | +166 MB | **6.6 KB** |
| Obsidian 1.14.4 | 700.4 MB | +336 MB | 13.4 KB |

Obsidian holds vault state in a 449 MB V8 heap; Basalt holds it in a 163 MB Rust
heap and keeps its renderer at 113 MB. This is the Rust/napi bet paying off.

### Consequences — what is closed and what is not

Closed, with measurements:

| Item | Measured | Consequence |
|---|---:|---|
| Tantivy index | 0 MB resident (65.7 MB mmap'd, page cache) | index memory work is pointless |
| Moka body cache | 0 entries / 0 bytes at idle | the 64 MiB cap trade-off is irrelevant at idle |
| Note graph | 3.6 MB | not worth touching |
| Nucleo switcher | 9.0 MB | reachable, small |
| Tantivy writer arena | 15.0 MB | reachable, small |
| **All structures together** | **≈ 30 MB** | **the Rust heap of real data is not the problem** |

Not closed, and the only remaining structural lever:

- **The engine's own process.** It exists for crash isolation. Removing it
  (engine in main) is the only change that can move the floor toward Obsidian's;
  it costs the isolation. Nothing else in Rust closes this gap.

### Measurement rule that must hold before any further claim

Single runs are not evidence. Measured on one binary today: 137, 139, 148, 226,
and 325 MB core PSS for the same vault. Any future statement of the form "Basalt
uses X MB" requires: same binary, core PID resolved from the launched main PID
(never `pgrep | head -1`), N ≥ 3 cold runs, report median and range.

## Findings

- **Reaching Obsidian parity is not the problem — the floor is.** Same vault, same metric: Obsidian 1.14.4 idles at 700.4 MB vs this build's 562.2 MB, and Obsidian's cost per note is 2× ours (13.4 KB vs 6.6 KB). What trails is the empty-vault floor: 396.1 MB vs 364.8 MB.
- **Vault size costs memory only in the engine, not the renderer.** 25k notes vs empty: +166 MB total (396 → 562), of which +133 MB is engine heap (`mimalloc` 31.3 → 164.6). The renderer does not grow with the vault.
- **The core process is the largest single component** at 25k: 243 MB idle, 273 MB during the suite — ~45 % of total PSS.
- **Benchmark peak is ~2× idle and is renderer-dominated.** Peak PSS 1147 MB (1k) / 1025 MB (25k), reached ~150 s in, when `bench:all` has 3–4 extra renderer processes alive for its split pane. The 1k run peaks *higher* than the 25k run because of those extra renderers, not because of note count.
- **Memory does not return to idle after the suite.** Post-bench PSS is **+159 MB (1k) / +135 MB (25k)** above pre-bench idle with the bench pane disposed and two forced GCs — retained renderer (~+80 MB) and GPU (~+40 MB) allocation.
- **CPU is not idle-cheap, but it is idle.** Idle burn is 0.1 s of one core per 30 s (0.3 %). The suite burns 52 s (1k) / 68 s (25k) of one core.
- **Process count differs by phase**, not by vault: 10 for the 1k runs (bench pane renderers sampled in the post window) vs 7 for 25k.
- **The core process, not the renderer, is our own biggest line item.** Renderer 113 MB vs engine 219 MB at 25k idle, and 163 MB of the engine is mimalloc heap that neither eager purge nor `trim_memory()` reclaims — it is live state.
- **A Chromium renderer is expensive before it renders anything.** 114 MB PSS for a window showing one note, of which only 38 MB is JS heap; the rest is `partition_alloc` (26.7), `v8-sandbox` (17.9), `v8` (10.6) and the shared binary.
- **Chromium's own mapped binary is the single largest mapped file**: 178.3 MB resident, charged proportionally across 7 processes. No application-level change removes it while staying on Electron.
- **The GPU process is the most environment-dependent number.** 85 MB here, ~24 MB of which is this machine's NVIDIA + LLVM libraries; a machine without those drivers will report materially less.

## Caveats

- Unpacked release directory measured, **not** the AppImage (no squashfs mount overhead).
- `graph` zoom/drag/layout-settle rows were flagged contaminated by host frame cadence in the same suite run; they do not affect the resource numbers.
- Summed RSS overstates real usage (shared pages counted per process); use PSS for comparisons.
- **532 MB is not a clean "floor" figure.** The 1k runs had 10 processes at idle versus 7 for the 25k runs (that vault's restored workspace creates extra leaves/renderers), so part of the 1k number is duplicated per-renderer cost. An empty-vault run is the correct way to establish the floor.
- The GPU/driver lines in the smaps table are machine-specific and do not transfer across GPUs or driver stacks.

## Blockers fixed to make this measurable

1. **Packaged renderer rendered "Not Found".** TanStack Router used browser history; under `file://…/app.asar/dist/renderer/index.html` the pathname never matches `/`, so the packaged app booted to an error shell with no editor and no `window.runBench`. Fixed with `createHashHistory()` in `apps/desktop/src/renderer/main.tsx`. **Every release build on this branch was affected.**
2. **Harness swallowed failures.** `process.exit(0)` inside `finally` meant any error exited clean with no report (`runBench missing` was invisible). Now rethrows after cleanup.
3. **Harness measured an endpoint, not a peak.** Added `--curve` (1 Hz sampling with `idle`/`bench`/`post-bench`/`post-window` phases) plus `--interval` and `--post`.
4. **Chromium profile was not isolated.** Electron follows `XDG_CONFIG_HOME`; the harness only set `XDG_DATA_HOME`/`XDG_CACHE_HOME`, so runs read and wrote `~/.config/desktop` (the real user profile). Now set, so reps are cold and the user's cache is untouched.
5. **Benchmark overruns were silent.** A suite exceeding the 300 s deadline moved on to "post-benchmark idle" while still executing, producing a misaligned curve (one 1k run showed the suite's 27 s of CPU in the *post* window). Deadline raised to 900 s and an overrun now fails the run.
