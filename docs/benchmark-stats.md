# Basalt Benchmark Statistics

Recorded run: `2026-10-23T13:44:37.289Z`
Binary: `bun run build:debug:quick:bench` (debug + `VITE_BENCH=1`)
Environment: Linux x86_64, Chromium 154 (pre-Electron host)
Vault: 900 notes, warm index
Reports: `/tmp/basalt-reports/` (`benchmarks-summary.md` + one file per surface).
Archived snapshots: [`docs/benchmarks/`](./benchmarks/README.md).

## How to read this file

- Numbers are **debug-build** figures. Compute-bound paths will be materially
  lower in a `bun run build:bench` release build. The previous record
  (2026-10-14, pre-Electron Chromium host 152) was not the same environment, so treat cross-run deltas
  as directional only.
- A paint measurement runs from dispatch to the **next painted frame**, so
  ~16.7 ms is the metric's floor: those rows mean "inside one frame", not
  "exactly 16.7 ms of work". Rows at the floor are listed separately and are
  not optimization targets.
- A run is only valid while the Basalt window is the **foreground/active
  window**. With another window in front, the pre-Electron Chromium host clamps frame production to ~1 fps
  while timers keep running, which reports ~1000 ms "latency" that measures the
  host. The harness probes frame cadence per phase and excludes contaminated
  rows; a `⚠ CONTAMINATED RUN` block in the summary voids the run.
- Rows with `n < 3` are listed but excluded from verdicts: their p95 is the max.
- Old per-row tables (2026-10-14) were produced by a formatter that shifted
  columns when a row had no `commitP50`; those cells are not reliable.

---

## 1. Headline metrics

| Surface | Phase | p50 (ms) | p95 (ms) | Target | Status |
|---|---|---|---|---|---|
| canvas | open-cold | **216.50** | **246.60** | none set | largest cost in the app |
| canvas | install | **122.10** | **129.80** | ≤ 50 | ⚠ over |
| drawing | open-cold | **117.20** | **137.50** | none set | second-largest open |
| graph | open-cold (900 notes) | **102.40** | **104.00** | none set | scales with vault size |
| theme-carousel | tap-storm | **166.90** | **217.60** | ≤ 183 (10 taps) | p50 inside, p95 ⚠ |
| search | nav-same-file (4KB) | 23.10 | **28.30** | ≤ 16 | ⚠ whole distribution over |
| note-open | open-cold (100KB) | **36.40** | **38.60** | ≤ 100 | OK (sub-40ms flat) |
| search | keystroke | 12.30 | 13.10 | ≤ 16 | OK |
| boot | TTI (webview) | 1906.30 | — | < 800 | debug build (prod: 650.10, §8) |

### At the one-frame floor — not measurable, not targets

graph pan 16.40 / zoom 16.40 / drag 17.30 · drawing install 16.70, pan 17.10,
zoom 16.50 · canvas drag 16.80 (p95 48.90 = one outlier rep) · canvas pan-zoom
30.90 (two frames).

`graph | layout-settle` has `n = 1` (single sample, a convergence wait, not a
percentile).

---

## 2. Note Open (`note-open`)

End-to-end: read IPC + parse + mount + CM setDoc + first paint. `n = 20` per tier.
Updated: `2026-10-29T05:39:58.711Z` (post-scheduling & CodeMirror DOM optimizations).

| Tier | Phase | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|---|---|
| 1KB | open-cold | 34.86 | 36.10 | 39.10 | 43.00 |
| 10KB | open-cold | 38.31 | 37.20 | 44.50 | 47.20 |
| 100KB | open-cold | 36.61 | 36.40 | 38.60 | 39.30 |

Cost is flat across all sizes (sub-40ms): 100 KB p50 is 36.40 ms (down from
56.30 ms, -35.3%) and p95 is 38.60 ms (down from 62.80 ms, -38.5%). Mount reflow
and React scheduling delays eliminated via `useLayoutEffect`, deferred
`setActiveNote`, explicit block widget `estimatedHeight`, and single-pass
`EditorState.create`.
---

## 3. Search Modal (`search`)

| Tier | Phase | Commit p50 (ms) | n | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|
| 4KB | open-cold | — | 8 | 27.99 | 27.10 | 33.80 | 33.80 |
| 4KB | install | 0.50 | 8 | 15.27 | 15.20 | 16.10 | 16.10 |
| 4KB | nav-same-file | 5.40 | 8 | 24.33 | 23.10 | 28.30 | 28.30 |
| 4KB | nav-cross-file | 3.00 | 8 | 15.55 | 15.40 | 16.90 | 16.90 |
| 4KB | keystroke | 0.10 | 8 | 12.41 | 12.30 | 13.10 | 13.10 |
| 40KB | open-cold | — | 8 | 25.57 | 24.00 | 30.10 | 30.10 |
| 40KB | install | 0.50 | 8 | 15.41 | 15.20 | 16.20 | 16.20 |
| 40KB | nav-same-file | 4.10 | 8 | 19.18 | 19.20 | 20.10 | 20.10 |
| 40KB | nav-cross-file | 1.40 | 8 | 16.46 | 14.40 | 22.10 | 22.10 |
| 40KB | keystroke | 0.10 | 8 | 11.89 | 12.10 | 12.60 | 12.60 |
| 100KB | open-cold | — | 8 | 25.51 | 24.20 | 31.20 | 31.20 |
| 100KB | install | 0.60 | 8 | 15.29 | 15.10 | 16.30 | 16.30 |
| 100KB | nav-same-file | 1.40 | 8 | 19.66 | 19.60 | 20.70 | 20.70 |
| 100KB | nav-cross-file | 1.40 | 8 | 16.19 | 18.20 | 21.80 | 21.80 |
| 100KB | keystroke | 0.00 | 8 | 12.70 | 12.40 | 16.50 | 16.50 |

`commitP50` is 0–5 ms everywhere: the modal's cost is paint/effects, not React
render. `nav-same-file` is the only phase above its 16 ms target, at every tier.

---

## 4. Graph View (`graph`)

| Tier | Phase | Commit p50 (ms) | n | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|
| vault | open-cold | — | 8 | 102.53 | 102.40 | 104.00 | 104.00 |
| vault | pan | 0.40 | 8 | 16.52 | 16.40 | 17.10 | 17.10 |
| vault | zoom | 0.20 | 8 | 16.70 | 16.40 | 17.20 | 17.20 |
| vault | drag | — | 8 | 17.35 | 17.30 | 18.20 | 18.20 |
| vault | layout-settle | — | 1 | 16.20 | 16.20 | 16.20 | 16.20 |

Open-cold spread is 2 ms (102.4–104.0), i.e. deterministic: worker boot +
snapshot reload + first painted frame. Measured on a **900-note** vault; this is
the surface that scales with vault size and must be re-measured at 25k before
being optimized.

The old `drag → ERROR: frame timeout` row did not reproduce in any clean run.

---

## 5. Infinite Canvas (`canvas`)

| Tier | Phase | Commit p50 (ms) | n | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|
| small-200 | open-cold | — | 8 | 216.64 | 216.50 | 246.60 | 246.60 |
| small-200 | install | 19.20 | 8 | 121.59 | 122.10 | 129.80 | 129.80 |
| small-200 | drag | 3.20 | 8 | 20.79 | 16.80 | 48.90 | 48.90 |
| small-200 | pan-zoom | 1.10 | 8 | 31.39 | 30.90 | 35.50 | 35.50 |

`install` commits in 19.20 ms but paints at 122 ms: ~103 ms is layout/paint after
the commit, not React. `drag`'s p95 48.90 comes from a single rep — the median
is at the frame floor.

---

## 6. Native Drawing (`drawing`)

| Tier | Phase | Commit p50 (ms) | n | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|
| small-200 | open-cold | — | 8 | 123.28 | 117.20 | 137.50 | 137.50 |
| small-200 | install | 1.90 | 8 | 16.71 | 16.70 | 17.40 | 17.40 |
| small-200 | pan | 0.80 | 8 | 17.21 | 17.10 | 17.80 | 17.80 |
| small-200 | zoom | 1.40 | 8 | 16.78 | 16.50 | 17.60 | 17.60 |

Open-cold is dominated by Excalidraw bootstrap; the ≤1.4 ms commit on the
interaction phases shows the scene work is already off the commit path.

---

## 7. Theme Carousel (`theme-carousel`)

`n = 20` for every phase.

| Tier | Phase | Commit p50 (ms) | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|---|---|---|
| 76-themes | open | — | 34.38 | 33.40 | 34.20 | 50.70 |
| 76-themes | step | 3.40 | 19.40 | 19.10 | 21.80 | 22.10 |
| 76-themes | tap-storm | — | 177.50 | 166.90 | 217.60 | 261.70 |

`tap-storm` (10 taps, one per task, nothing settled) now has a p50 inside its
≈10-frame budget (183 ms); only the tail exceeds it.

---

## 8. Boot & TTI (`tti-report.md`)

Latest debug-build measurement (2026-10-23):

| Phase / Metric | Value |
|---|---|
| `invoke("boot")` IPC round-trip | 2.00 ms |
| Window: Shell committed → first painted frame | 1,481.90 ms |
| **TTI (webview): nav start → painted** | **1,906.30 ms** |
| **TTI (process, anchored): spawn → painted** | **2,751.40 ms** |

Debug assets (unbundled, unminified) dominate these figures; they are **not**
comparable to the release-build record below and must not be recorded as the
TTI headline. Re-measure on `bun run build:bench`.

Historical release-build record (2026-10-20, ADR-038 Zero-Leak Entry &
Early Zero-Wait IPC, pre-Electron Chromium host 152, 900 notes):

| Phase / Metric | Pre-Opt Baseline | Optimized (ADR-038) |
|---|---|---|
| Rust boot total | 76.90 ms | 347.05 ms |
| `invoke("boot")` IPC round-trip | 79.70 ms | **1.30 ms** (-98.4 %) |
| Webview nav → JS entry (fetch + eval) | 160.70 ms | 314.60 ms |
| React boot resolved → Shell committed | 131.50 ms | 143.50 ms |
| Window: Shell committed → first painted frame | 34.10 ms | 33.20 ms |
| Frame 1 → 2 inter-arrival | 45.00 ms | 15.60 ms |
| Frame 2 → 3 inter-arrival | 267.00 ms | 16.70 ms |
| **TTI (webview): nav start → painted** | **570.20 ms** | **650.10 ms** |
| **TTI (process est.): spawn → painted** | **1,096.30 ms** | **723.00 ms** (target met) |

---

## 9. Where to work next

Ordered by measured cost, not by guesswork. Each is above the frame floor, so
each is real work rather than measurement noise.

1. **Canvas open-cold — 216.50 ms p50 / 246.60 ms p95.** The single biggest cost
   in the app, and nothing else is close. Path: `open_canvas` parse +
   `mapToXYFlow` + `fitView`.
2. **Canvas install — 122.10 ms p50 / 129.80 ms p95, commit only 19.20 ms.**
   ~103 ms is layout/paint after the commit, so the win is in the commit's
   paint cost (node/DOM shape, transforms), not in React rendering.
3. **Drawing open-cold — 117.20 ms p50 / 137.50 ms p95.** Excalidraw bootstrap;
   probably a fixed cost, but it is the second-largest open and worth confirming
   how much is bootstrap vs `read_drawing` parse.
4. **Graph open-cold — 102.40 ms at 900 notes, 2 ms spread.** Deterministic:
   worker boot + snapshot reload + first frame. This is the scaling risk, not
   today's absolute — measure at 25k before changing anything.
5. **Theme tap-storm — p50 166.90 ms is inside the 183 ms budget, p95 217.60 ms
   is not (~1.2×).** A queueing tail under rapid taps, not a systemic cost:
   look at what one tap leaves running behind the next, not at the per-tap cost.
6. **Search nav-same-file — p95 28.30 ms vs the 16 ms target, p50 23.10 ms.**
   The whole distribution sits above target at every tier, so it is not an
   outlier problem. Cheapest to check against Obsidian's behaviour before
   optimizing.

Not targets: every 16.4–18.2 ms row (graph pan/zoom/drag, drawing
install/pan/zoom, canvas drag median) — that is the one-frame measurement floor.

---

## 10. Main-Thread Watchdog (`watchdog-report.md`)

Not re-run in the 2026-10-23 session (it is produced by the editor typing
benchmark, `dev:editor-benchmark`). Previous record (2026-10-14, threshold
100 ms):

| Metric | Value |
|---|---|
| Total blocks (>100 ms) | 26 |
| Maximum block duration | 666.90 ms |
| Total blocked time | 5,336.30 ms |
| Average frame gap | 19.20 ms |
| Max frame gap | 666.90 ms |
| Total frame samples | 6,469 |

---

## 11. Editor preview windowing (2026-10-23, ADR-012)

Engine-level measurement of the live-preview build before/after moving the
decoration walk from a whole-document `StateField` pass to a window
(viewport + 30-line overscan + selection). Harness: `packages/editor`,
jsdom, real grammar + all `commonBlockWidgetExtensions`, synthetic docs from
`generateShapedDoc`, median of 5–10 builds. Editing surfaces are windowed;
`buildPreviewState` (document mode) remains only for the PDF/print snapshot.

"Window" = 61 lines anchored at 40% of the note. It contains the same content
at every size, so the counts prove independence from document length.

| shape | size | before: doc build | before nodes | before widgets | before sanitize | after: window build | after nodes | after widgets | after sanitize |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| prose | 4 KB | 0.13 ms | 26 | 0 | 0 | 0.161 ms | 25 | 0 | 0 |
| prose | 100 KB | 0.47 ms | 560 | 0 | 0 | 0.051 ms | 31 | 0 | 0 |
| prose | 500 KB | 12.33 ms | 1,665 | 0 | 0 | 0.127 ms | 31 | 0 | 0 |
| mixed | 100 KB | 3.74 ms | 1,278 | 795 | 159 | 0.092 ms | 19 | 13 | 0 |
| mixed | 500 KB | 150.27 ms | 3,784 | 2,362 | 472 | 0.074 ms | 18 | 12 | 0 |
| blocks | 4 KB | 0.12 ms | 46 | 43 | 10 | 0.031 ms | 14 | 14 | 0 |
| blocks | 100 KB | 44.70 ms | 1,042 | 1,039 | 259 | 0.057 ms | 15 | 15 | 0 |
| blocks | 500 KB | 237.39 ms | 4,110 | 4,107 | 1,026 | 0.058 ms | 14 | 14 | 0 |
| dql | 100 KB | 4.37 ms | 1,629 | 1,626 | 0 | 0.053 ms | 11 | 11 | 0 |
| dql | 500 KB | 32.86 ms | 8,130 | 8,127 | 0 | 0.100 ms | 11 | 11 | 0 |

Document mode still scales (it must): at 500 KB, prose 2.63 ms, mixed
26.72 ms, blocks 27.18 ms, dql 56.38 ms — but it is reachable only from
`previewBuildModeFacet.of("document")` (PDF export/print).

Notes and limits:

- **Typing above 4 KB moved no widgets before** — the old field mapped
  decorations and the idle scheduler paid the document walk on the next tick
  (0.48 ms dispatch at 100 KB, 2.08 ms at 500 KB). Those numbers excluded the
  work this ADR removes, so the win is in selection moves, clicks, open-cold,
  and the deleted idle rebuild — not in typing dispatch above 4 KB.
- **`sanitizeHtml` is now 0 per build** because it runs in `toDOM` (visible
  widgets only). Before, a 100 KB blocks note ran 259 DOMPurify passes per
  build and the 256-entry content cache thrashed at 259 distinct blocks
  (259 misses).
- **jsdom has no layout**, so an `EditorView`'s `visibleRanges` covers the
  whole document there; jsdom typing numbers are not representative of a
  browser viewport. The per-window numbers are measured directly against
  `buildPreviewWindow`, which is what the field runs against the real
  viewport.
- The app-level `dev:bench:all` / `dev:editor-benchmark` run still needs a
  `build:debug:quick:bench` pass in the pre-Electron shell; this section records the
  engine measurement only.

---

## 12. Electron 25k baseline (2026-11-02, ADR-091)

First measurement of the **Electron + `napi-rs`** build at the target vault size.
Everything above this section was measured on the pre-Electron shell and stays
historical — do not compare across shells.

- Runtime: Electron `45.2.1`, Chromium in-process Node main, release addon
  (`cargo build -p basalt-napi --release`, `mimalloc`, `local_dynamic_tls`).
- Renderer: production bundle (`apps/desktop` `vite build`) served over HTTP — no
  HMR, no dev-server overhead.
- Host: Linux x86_64, 16 cores (Rayon pool = 15 threads, niceness 10).
- Vault: `/home/pranav/Documents/temp_vault_1` — **25,034 notes**, 194 MB,
  warm (`.redb` + Tantivy index present).
- Harness: `scripts/bench/resource-report.ts` (process tree PSS/PSS-per-type,
  CDP counter deltas), `scripts/bench/core-report.mjs` (core-only boot/index/
  search/RSS), 10 s sampling windows.

### 12.1 Idle footprint — 25k notes, warm cache

| Metric | Value |
|---|---|
| **PSS total** | **435.8 MB** (RSS 843.6 MB) |
| **Processes** | **7** (main, renderer, GPU, network service, 3 Chromium helpers) |
| CPU during the 10 s window | 0.16 s (1.6 % of one core) |
| Renderer JS heap | ~74 MB used / ~90 MB total |
| Renderer DOM nodes | 1,510 |

| Process type | PSS | Share |
|---|---:|---:|
| browser (main, incl. Rust core) | 196.1 MB | 45 % |
| renderer | 112.7 MB | 26 % |
| GPU | 68.0 MB | 16 % |
| network service | 28.2 MB | 6 % |
| Chromium helpers (3) | 31.0 MB | 7 % |

ADR-091 §6 targeted ~280–350 MB idle with **3** processes. Reality at 25k:
435.8 MB across 7 — Chromium always brings helpers (GPU + network + zygote
children) regardless of what the app asks for, so the ADR's process count and
idle target need correcting rather than the app being "over budget".

`GPU` PSS ranged 68–104 MB between runs in the same session; treat that row as
±20 % unless a run pins the graph view open.

### 12.2 Boot

| Phase | Value |
|---|---|
| Rust `boot_total` (warm cache) | 84.7 ms |
| — `cache_header_check` | 33.1 ms |
| — `workspace_db_open` | 51.1 ms |
| Background cache load | 191.4 ms for 25,034 notes |
| `set_vault` return (warm cache) | 428 ms; tree readable 755 ms later |
| `set_vault` return (cold, no cache) | 133 ms (indexing runs detached) |
| **Cold index, 25,034 notes** (cache deleted, release, 15 Rayon threads) | **15.85 s** — measured from `set_vault` return to the indexer's own `vault://indexing-complete` |

**Measurement note (retracted number).** An earlier draft of this section
reported `7.42 s` for the cold index. That figure was wrong twice over: the
harness waited for six 1 s "stable tree" samples (~6 s of padding), and its
`--cold` flag deleted the cache from `~/.cache/com.basalt.desktop` instead of
the addon's real cache dir `~/.cache/basalt/`, so the run was warm anyway. The
tree snapshot is also not a completion signal — a cold index mutates it
batch-by-batch, so a plateau does not mean finished, and searches issued at
that point measured CPU contention (p95 ≈ 880 ms) rather than the index. The
only honest signal is the indexer's `vault://indexing-complete` event; it is
what produced the 15.85 s figure above.

### 12.3 Search — `search_content`, core round-trip (200 queries)

| p50 | p95 | p99 | max |
|---:|---:|---:|---:|
| **5.81 ms** | **9.08 ms** | **11.65 ms** | 89.74 ms |

Against ADR-091's `< 15 ms` target and the search section above (the pre-Electron shell,
4–100 KB notes, 23–28 ms for `nav-same-file`): the Rust path is not the
bottleneck at 25k. The single 89.74 ms outlier is the first query after the
index commit; steady state stays under 12 ms at p99.

### 12.4 Core memory across the phases

| Phase | Warm cache | Cold (full index) |
|---|---:|---:|
| after `initApp` | 68.7 MB | 73.4 MB |
| after index/load (25,034 notes) | 162.9 MB | 253.7 MB |
| after 200 searches | 190.9 MB | 277.3 MB |
| after `trim_memory()` (`mi_collect`) | 190.7 MB | 277.2 MB |

`trim_memory()` is a no-op once the allocator has already returned the indexer's
scratch pages; the gap that matters is index-scratch (cold 253.7 MB) vs loaded
state (warm 162.9 MB), i.e. ~90 MB of transient allocation during a full parse
that is released when the indexer thread exits.

The flat tree snapshot is 1,642,975 B and reads back in **1.86 ms**; event
transport reported `{"capacity":64,"dropped":0,"installed":true}` throughout.

### 12.5 Not measured in this run

- **Graph FPS at 25k** — needs the graph view foregrounded; the ADR's
  "60 FPS locked" claim is still unverified.
- **Webview TTI** (nav start → first painted frame) — the renderer-side
  `tti` marks exist, but this run only recorded the Rust half of boot.
- **Typing/editor latency** — see §11 (windowed preview) and the
  `dev:editor-benchmark` palette command; neither was run here.

### 12.6 Reproduce

```bash
# app-level PSS (needs a running instance; add --cdp if launched with
# --remote-debugging-port=9222)
bun scripts/bench/resource-report.ts --label 25k-idle --seconds 10 --cdp 9222

# core-only boot + index + search + RSS
# `--cold` deletes ~/.cache/basalt/<vault>_<hash>.redb and search_<hash>/
node scripts/bench/core-report.mjs --vault "$VAULT_25K" --cold
node scripts/bench/core-report.mjs --vault "$VAULT_25K"
```

`core-report.mjs` waits for `vault://indexing-complete`, not for the tree
snapshot to stop changing — see the measurement note in §12.2.

---

## 13. 25k Editor & Note-Open Baseline + Target Gates (`2026-11-27`)

Baseline captured from [`2026-11-27-lens-verify-25k/`](./benchmarks/2026-11-27-lens-verify-25k/README.md) (`VITE_BENCH=1` packaged Linux binary, 25,000 generated notes, Electron `45.2.1` / Chrome `156`) alongside the hard performance targets required to match and beat Obsidian on 100 KB–1 MB+ notes and ≥25k vaults.

### 13.1 Recorded Baseline vs. Target Gates

| Surface / Tier / Phase | Baseline p50 | Baseline p95 (max) | Target Gate | Stretch |
| --- | ---: | ---: | --- | --- |
| `editor-isolation` `base:1MB` `prose-type` | 32.00 ms frame (23.80 ms dispatch) | 72.20 ms frame (**34.10 ms** dispatch) | **dispatch p95 < 2.00 ms**, **frame p95 ≤ 16.67 ms** | dispatch p95 < 1.50 ms |
| `editor-isolation` `+live-preview:1MB` `prose-type` | 28.10 ms frame (14.40 ms dispatch) | 113.50 ms frame (**41.30 ms** dispatch) | **dispatch p95 < 2.00 ms**, **frame p95 ≤ 16.67 ms** | 0 decoration builds on off-widget edits |
| `editor-isolation` `full:1MB` `prose-type` | 20.50 ms frame (11.90 ms dispatch) | 104.60 ms frame (**48.20 ms** dispatch) | **dispatch p95 < 2.00 ms**, **frame p95 ≤ 16.67 ms** | frame p95 ≤ 16.67 ms @ 120Hz budget aware |
| `editor-typing` `heavy-mixed:1MB` `prose-type` | 166.00 ms frame (92.20 ms dispatch) | 1,417.20 ms frame (**386.00 ms** dispatch) | **dispatch p95 < 2.00 ms**, **frame p95 ≤ 16.67 ms** | `docBytes/key` bounded by visible ranges |
| `editor-typing` `heavy-mixed:100KB` `delete-burst` | 526.30 ms frame (22.90 ms dispatch) | 31,806.40 ms frame (**+475,533** DOM nodes) | **dispatch p95 < 4.00 ms**, **frame p95 ≤ 16.67 ms** | `domNodeΔ` bounded by row window (`≤ 100` rows) |
| `editor-typing` `heavy-mixed:1MB` `delete-burst` | 170.80 ms frame (50.10 ms dispatch) | 13,185.20 ms frame (**+475,987** DOM nodes) | **dispatch p95 < 4.00 ms**, **frame p95 ≤ 16.67 ms** | `measures/key ≤ 2.0` |
| `editor-layout` `100KB` `layout:blocks` | 16,947.80 ms frame (8.40 ms dispatch) | 49,298.70 ms frame (**17,764.20 ms** dispatch) | **dispatch p95 < 4.00 ms**, **frame p95 ≤ 16.67 ms** | `measures/key ≤ 2.0` |
| `editor-layout` `1MB` `layout:blocks` | 40.70 ms frame (26.70 ms dispatch) | 166.50 ms frame (**72.90 ms** dispatch) | **dispatch p95 < 4.00 ms**, **frame p95 ≤ 16.67 ms** | `measures/key ≤ 2.0` |
| `note-open` `1KB–1MB` `warm-switch` | 59.80–129.60 ms | 121.20–271.30 ms (18–34 LoAFs) | **p95 < 33.34 ms** (always faster than `open-cold`) | **p95 ≤ 16.67 ms**, 0 `dock` commits in open frame |
| `note-open` `1KB–1MB` `open-cold` | 57.70–98.20 ms | 76.70–352.60 ms | **p95 < 80.00 ms** across `1KB–1MB` | **p95 < 50.00 ms** |

### 13.2 Memory & Commit Gates (25k Vault)

- **Process footprint baseline:** 711.5 MB PSS (1,103.2 MB RSS, 7 processes; renderer 313.3 MB PSS / 368.1 MB RSS, JS heap 82.4 / 84.3 MB).
- **Target invariants:**
  - Interactive `tasks` and `dql` block widgets render a bounded row window (`≤ 100` initial rows); full expansion applies only to `document` (PDF export) mode.
  - Per-pane hot `EditorState` cache holds at most 3 recent documents with stripped/viewport-bounded decoration state on sleep; older documents dehydrate to a 20-entry serialized undo history ring plus `≤ 64 KB` raw text cache.
  - Tab activation commits `≤ 2` pane React updates before paint; dock views (`Outline`, `Backlinks`, `FileExplorer` reveal) and document word counts execute strictly post-paint / off the renderer main thread.

### 13.3 Measured after the editor/note-open work (`1132aa14`)

Full snapshot: [`2026-11-27-editor-perf-after/`](./benchmarks/2026-11-27-editor-perf-after/). Same 25k vault and `VITE_BENCH=1` packaged binary as §13.1.

| Surface / Tier / Phase | Baseline p95 | After p95 | Change | Gate |
| --- | ---: | ---: | ---: | --- |
| `editor-isolation` `base:1MB` frame (dispatch) | 72.20 ms (34.10) | 31.10 ms (23.10) | −56.9% (−32.3%) | missed |
| `editor-isolation` `+live-preview:1MB` frame (dispatch) | 113.50 ms (41.30) | 65.10 ms (31.00) | −42.6% (−24.9%) | missed |
| `editor-isolation` `full:1MB` frame (dispatch) | 104.60 ms (48.20) | 51.50 ms (45.00) | −50.8% (−6.6%) | missed |
| `editor-typing` `heavy-mixed:1MB` prose frame (dispatch) | 1,417.20 ms (386.00) | 1,044.30 ms (72.10) | −26.3% (−81.3%) | missed |
| `editor-typing` `100KB` delete-burst frame (dispatch) | 31,806.40 ms (63.30) | 22.40 ms (12.50) | −99.9% (−80.3%) | near |
| `editor-typing` `1MB` delete-burst frame | 13,185.20 ms | 1,023.90 ms | −92.2% | missed |
| `editor-layout` `100KB` blocks frame (dispatch) | 49,298.70 ms (17,764.20) | 20.00 ms (4.40) | −100.0% | near |
| `editor-layout` `1MB` blocks frame (dispatch) | 166.50 ms (72.90) | 39.50 ms (11.10) | −76.3% (−84.8%) | missed |
| `note-open` `1KB` warm-switch | 192.60 ms | 59.10 ms | −69.3% | missed |
| `note-open` `1MB` warm-switch | 197.70 ms | 67.00 ms | −66.1% | missed |
| `note-open` `1MB` open-cold | 76.70 ms | 63.10 ms | −17.7% | **passed** |
| `note-open` `10KB` open-cold | 352.60 ms | 46.20 ms | −86.9% | **passed** |

Process footprint after the run rose to 841.9 MB PSS / 1,290.9 MB RSS
(baseline 711.5 / 1,103.2); renderer PSS 319.0 MB vs 313.3 MB. The 2 ms dispatch
and 33.34 ms warm-switch gates remain unmet; the remaining cost is live-preview
rebuilds (≈1.04 builds/key at 1 MB), parse and mount rather than unbounded DOM
or fold scans.
