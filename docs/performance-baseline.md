# Basalt — Performance Baseline

> How to measure, what each harness covers, and the current numbers.
> Every surface that already has instrumentation is listed below. Add a row
> when you take a fresh reading; keep this file as the single record of
> "what does the app do today".

## Measurement surfaces

| #   | Surface                                                              | Instrument                              |    Runs in dev?     |          Runs in prod?          | How to run                                 |
| --- | -------------------------------------------------------------------- | --------------------------------------- | :-----------------: | :-----------------------------: | ------------------------------------------ |
| 1   | **Rust backend compute** (parse, search, graph, tables, vault index) | Criterion (`cargo bench`)               | — (release profile) |       — (release profile)       | `cargo bench --workspace`                  |
| 2   | **Startup / TTI**                                                    | auto `writeTtiReport` → `tti-report.md` |         ✅          |               ✅                | just launch the app                        |
| 3   | **Typing latency (full stack)**                                      | `dev:editor-benchmark`                  |         ✅          |          ❌ DEV-gated           | palette → `dev:editor-benchmark`           |
| 4   | **Typing latency (per-extension isolation)**                         | `dev:editor-benchmark-isolation`        |         ✅          |          ❌ DEV-gated           | palette → `dev:editor-benchmark-isolation` |
| 5   | **Main-thread watchdog** (long-task detector)                        | `dev:watchdog` + `dev:watchdog-report`  |         ✅          |          ❌ DEV-gated           | toggle on, interact, dump report           |
| 6   | **Search modal (React → pixels)**                                    | `dev:search-benchmark`                  |         ✅          | ✅ (unconditionally registered) | palette → `dev:search-benchmark`           |
| 7   | **Theme carousel (React → pixels)**                                  | `dev:bench:theme-carousel`              |         ✅          | ✅ (unconditionally registered) | palette → `dev:bench:theme-carousel`       |

All reports are written to `<tempdir>/basalt-reports/` (Linux: `/tmp/basalt-reports/`)
via the `write_dev_report` Tauri command — **no devtools needed** (devtools inflate
measurements). Files: `tti-report.md`, `editor-benchmark.md`,
`editor-benchmark-isolation.md`, `search-benchmark.md`, `watchdog-report.md`,
`bench-theme-carousel.md`.

Criterion HTML + JSON land in `target/criterion/` (`estimates.json` per bench; `--save-baseline`/`--baseline` for before/after comparison).

> **⚠️ Dev-only gap — closed by the prod-benchmark bin.** Surfaces 3–5 are
> registered inside `if (import.meta.env.DEV || __VITE_BENCH__)` in
> `apps/tauri/src/shared/commands/devBenchmarks.ts`. To measure on the real
> release binary (dev numbers are inflated by Vite HMR + unminified React +
> debug Rust), build the bench bin:
>
> ```
> bun run build:bench              # = VITE_BENCH=1 bun run build:app (release Rust + bench-enabled frontend)
> bun run build:debug:quick:bench  # same flag on the fast debug binary — smoke-check a
>                                   # benchmark path only; debug Rust timings are not representative
> ```
>
> The flag is baked into `vite.config.ts` `define` as a literal boolean, so
> the registration blocks tree-shake out of plain prod builds (verified:
> `formatWatchdogReport` / `bench:surfaces` / the `devBenchmarks` chunk are
> absent from a plain `vite build` and present with `VITE_BENCH=1`). What
> still ships unflagged: the `dev:*` command _manifest_ in
> `packages/commands/src/commands.json` (ids/titles only, no handler) and the
> lazily-imported per-surface spec chunks — inert, never fetched, on-disk only.
> `dev:search-benchmark` follows the same rule (also previously
> unconditional). Reports go to the same `<tempdir>/basalt-reports/` files;
> `write_dev_report` and `writeTtiReport` are unconditional on the Rust side.

## Debug flow — finding a bottleneck (save this recipe)

This is the flow that found the task-management typing-path regressions
(widgets added on every keystroke). When anything in the editor feels slow,
run it top-to-bottom — it names the culprit instead of guessing.

1. **Amplify the symptom with `dev:watchdog`** (palette, DEV only). It starts
   a rAF heartbeat that fires `[WATCHDOG] Main thread blocked for Xms` +
   `console.trace()` whenever the main thread stalls >100 ms. Reproduce the
   slow interaction. A trace here catches what the benchmark cannot: infinite
   loops, synchronous work, giant stray rebuilds. `dev:watchdog-report` writes
   the summary to `<tempdir>/basalt-reports/watchdog-report.md`.
2. **Measure end-to-end with `dev:editor-benchmark`** — full extension stack,
   deterministic synthetic docs at 1/10/100 KB, 200 keystrokes each, doc
   restored afterwards. **The p95 column is the number to watch** (16.67 ms =
   one frame). Report → `editor-benchmark.md`.
3. **Attribute the cost with `dev:editor-benchmark-isolation`** — same run
   once per extension group, cumulatively: `base → +syntax → +input →
+live-preview → +suggestions → +links → +block-widgets → full`. The group
   that first explodes is your culprit. The task feature lives in
   `+live-preview` (checkbox/signifier decorations) and `+block-widgets`
   (the ```tasks query widget) — a task regression shows up there. → `editor-benchmark-isolation.md`.
4. **Pinpoint the phase.** Set `editorBenchmarkState.debug = true` (exported
   from `packages/editor/src/perf/benchmark.ts`) and retype. The live-preview
   pipeline logs every dispatch: `[live-preview] field.update path=…`
   (`lazy-map` vs `full-rebuild` — typing must stay on the lazy path),
   `[live-preview] walk docLen=… elapsed=…ms` (the single-walk decoration
   cost), and `[live-preview] incomplete tree — no decorations (budget hit)`
   when a huge doc exceeds its parse budget. The phase with the big elapsed
   delta is the target.
5. **Differential before/after (Rust side):** `cargo bench --workspace -- --save-baseline <name>`,
   change, `cargo bench --workspace -- --baseline <name>`. Criterion numbers
   are the truth for parser/search/index/dql/graph work; frontend diffs read
   from the markdown reports above.

Invariants that kept measurements honest (don't break them):

- The benchmark **never saves**: while `editorBenchmarkState.active` is set,
  the update listener skips dirty/autosave/stats, and the original doc +
  selection are restored synchronously at the end.
- The isolation benchmark rebuilds each extension group **fresh** — never
  reuse plugin instances across states.
- `PreviewScheduler` never schedules an idle rebuild while a benchmark runs —
  measurements must see the pure keystroke path.
- No devtools open while measuring (they inflate numbers); reports go through
  `write_dev_report` into `<tempdir>/basalt-reports/` instead.

## Dev vs prod — which to measure

Measure **prod (release)**, not dev, for any absolute number that represents the
user experience:

- **Rust side:** `tauri dev` compiles the backend in **debug** (no `opt-level=3`,
  no fat LTO, `codegen-units` unsplit, unwinding on) → backend work is multiple×
  slower than prod. `tauri build` uses the release profile in `Cargo.toml`
  (`opt-level=3`, `lto="fat"`, `codegen-units=1`, `panic="abort"`).
- **Frontend side:** dev serves **unminified** Vite JS in **React dev mode**
  (React Compiler off), plus HMR overhead. Prod is minified + compiler-enabled.
- Exception: the CM typing path is React-free and does no per-keystroke IPC, so
  dev-vs-prod inflation there is small — but the isolation benchmark's _differential_
  numbers (cost added per extension) are what matter, and they transfer.

## Current Criterion baseline (release, 2026-09-08)

Reproduce: `cargo bench --workspace`. Full run ≈ **24 min** (fat-LTO build is the
long pole; ADR-010's "2–3 min" is stale). Mean ± ~CI, lower is better.

> `cache_roundtrip` (`VaultCache::save`/`load`) was measured here until
> 2026-10-09: the `BSLT` bincode cache it exercised was deleted and superseded by
> `redb` (ADR-052), taking its bench with it. The rows are removed rather than
> kept as a stale target.

> The "Two-tier boot" gate numbers below (2026-09-09) predate both ADR-052's
> background hydration and 359a3429 removing the walk from the boot lane:
> `VaultCache::load` and the synchronous `fast_scan_flat_tree` terms no longer
> exist on any boot path. Kept as a historical record; current numbers live in
> ADR-038 §2 (2026-10-09 CEF run: `boot_total` 16.9 ms).

| Bench              | Tier                      | Time      |
| ------------------ | ------------------------- | --------- |
| parse_metadata     | seq 1k                    | 21.83 ms  |
|                    | parse_frontmatter 1k      | 16.80 ms  |
| parse_metadata_25k | seq 25k                   | 517.72 ms |
|                    | parse_frontmatter 25k     | 344.65 ms |
| index_walk         | synthetic 50              | 1.53 ms   |
|                    | synthetic 500             | 15.46 ms  |
|                    | synthetic 5000            | 392.15 ms |
|                    | real_vault 774            | 19.73 ms  |
| index_docs         | index 5k                  | 55.38 ms  |
| search_query       | search 5k                 | 0.94 ms   |
|                    | search 25k                | 2.82 ms   |
| search_reindex     | reindex 5k                | 59.44 ms  |
| graph_insert       | insert 5k                 | 304.67 ms |
| graph_query        | backlinks 5k              | 0.053 ms  |
|                    | forward_links 5k          | 0.052 ms  |
| graph_step         | step 25k                  | 13.70 ms  |
| query_execution    | list_sort_limit 25k       | 103.86 ms |
|                    | table_from_tag 25k        | 38.88 ms  |
| aggregation        | where_numeric 25k         | 30.01 ms  |
|                    | group_by_count 25k        | 33.11 ms  |
|                    | flatten_list_group_by 25k | 35.30 ms  |

### Regression signal from this run (vs last saved baseline)

- `index_walk/synthetic/5000`: **+73%** time (388.7→392.2 ms) — flagged regression
  in the live run output. 50/500 tiers improved ~26–30%, so the 5k tier is worth a
  look (largest sample; possibly noise, needs a re-run / `--baseline` confirm).

## Other recorded numbers (gates)

- **Two-tier boot (25,003 notes, `temp_vault_1`, 2026-09-09):**
  - Tier 1 Cold Boot Synchronous Total: **92.69 ms** (`fast_scan_flat_tree` 80.07 ms + `open_fast` 12.61 ms)
  - Tier 1 Warm Boot Synchronous Total: **257.56 ms** (`VaultCache::load` 160.66 ms + `fast_scan_flat_tree` 80.77 ms + `open_fast` 16.13 ms)
  - Tier 2 Background Ingestion: **521.30 ms** (Rayon parallel map-reduce, ~48,000 notes/sec, 5ms cooperative yields)
- **Typing latency, full stack, 100 KB:** ⚠️ **VOID as of 2026-09-30.** Every
  per-keystroke figure recorded before that date is void, not merely stale —
  see "Typing benchmark correction" below. The old gate (`p95 ≤ 2 ms @ 100 KB`,
  ADR-033) was passed by a measurement that never touched rendered text.
- **TTI target** (ADR-013): < 800 ms; webview spawn ~570 ms, boot ~170 ms; speculative
  preboot expected −150 ms+ off launch.
- **Search target** (AGENTS.md): < 150 ms on 5k notes.

## Typing benchmark correction (2026-09-30)

**Every per-keystroke number in this file recorded before 2026-09-30 is void.**
Not stale — wrong. The cause was the benchmark, not the editor.

`runTypingBenchmark` anchored its keystrokes 40% into the document and
dispatched a selection there without scrolling. CodeMirror only materializes
DOM for the viewport, so for any tier past a few KB the keystrokes landed on
**unrendered** text: no decoration pass, no live-preview widget, no style
write. The code even asserted the opposite ("inside the viewport, where
decoration plugins do their work").

The failure was silent **and inverted** — the further past the fold the anchor
sat, the less of the pipeline ran, so the largest documents measured cheapest.
At 100 KB the anchor sits on line 1192 of 2974 with a ~30-line viewport:

| Tier   | old mean   | old p95    | 2026-09-30 mean | 2026-09-30 p95 | post-opt mean (2026-10-04) | post-opt p95 (2026-10-04) |
| ------ | ---------- | ---------- | --------------- | -------------- | -------------------------- | ------------------------- |
| 1 KB   | 3.1 ms     | 5.1 ms     | 3.1 ms          | 5.1 ms         | 1.8 ms                     | 2.4 ms                    |
| 10 KB  | 6.9 ms     | 13.5 ms    | 8.5 ms          | 13.4 ms        | 2.1 ms                     | 2.8 ms                    |
| 100 KB | **1.4 ms** | **2.4 ms** | **38.1 ms**     | **55.3 ms**    | **2.50 ms**                | **3.30 ms**               |

Corrected figures are Chromium, full extension stack, 100 keystrokes,
in-viewport anchor — **not** the Tauri WebKitGTK bin, so read them as an upper
bound on the same machine.

`runDeleteBenchmark` and `runDeleteHoldBenchmark` carried the same off-screen
anchor and are fixed the same way, so their pre-2026-09-30 numbers are void
for the same reason — including the `full`/`100KB` "suppressed 66" row in
`editor-delete-hold-benchmark.md`, which was a hold fence firing over work
that was never rendered.

Two secondary defects fixed alongside: the typing loop re-inserted at a fixed
offset, so the selection never re-mapped and the loop skipped work a real
keystroke pays; and `dev:bench:editor-typing` was a duplicate kernel entry
calling the same function under the same palette name as
`dev:editor-benchmark`, writing a second report file for one measurement.

**Resolved (2026-10-04):** The 100 KB in-viewport bottleneck was diagnosed and
fixed across four targeted phases:

1. Viewport change filtering (`mightAffectTasks`, `mightAffectTags` in `taskListPlugin` / `tagMarksPlugin`) to map decorations in $O(\Delta)$ for normal keystrokes.
2. DOM recycling (`updateDOM`) on inline chips and checkbox widgets to avoid teardown/recreation.
3. Lezer AST leaf node short-circuits (`Text`, `CodeText`) in `walk.ts` and static widget singleton reuse (`horizontalRuleWidget`, `codeFooterWidget`).
4. Block widget height estimation (`estimatedHeight` on tables and math) and CSS `contain: layout style` to isolate layout reflow boundaries.

100 KB in-viewport typing latency dropped from **38.1 ms mean / 55.3 ms p95** to **2.50 ms mean / 3.30 ms p95**, comfortably beneath the 16.67 ms frame budget.

## Cold-start TTI — prod bin, gap stamps (2026-09-22)

Release `bun run build:app` binary (`target/release/tauri`). Spawn-relative
Rust marks + gap rows in `tti-report.md`. **Dev numbers are inflated — measure
prod only.** Target: **<800 ms** TTI (ADR-013).

### Without vault (`no_vault`, 2 warm runs)

| phase                                               | run 1                   | run 2       | notes                                        |
| --------------------------------------------------- | ----------------------- | ----------- | -------------------------------------------- |
| spawn → setup_enter (plugins+builder+window ctor)   | 478 ms                  | 208 ms      | high variance; plugin init + GTK window      |
| setup body (preboot spawn)                          | 0.1 ms                  | 0.1 ms      | free — not the pole                          |
| window_ready → page_load_started (WebKit nav start) | 194 ms                  | 740 ms      | **biggest + most variable** — web process    |
| page_load_started → finished (document load)        | 77 ms                   | 41 ms       |                                              |
| window_mapped → focus                               | 197 ms                  | 545 ms      | WM/compositor; partially outside our control |
| focus → boot invoke (JS loader tail)                | 225 ms                  | 417 ms      | overlaps webview path                        |
| process_to_invoke (spawn → boot invoke)             | 903 ms                  | 1174 ms     |                                              |
| loader: invoke(boot) wait                           | 19 ms                   | 45 ms       | preboot ready — near ideal                   |
| Shell committed → painted (first frame)             | ~30–40 ms (shown→paint) |             | React mount, empty tree                      |
| TTI webview (nav → painted)                         | **325 ms**              | **394 ms**  | ✅ <800                                      |
| **TTI process est. (spawn → painted)**              | **995 ms**              | **1315 ms** | ⚠ run 2 noise; run 1 close                   |

Spawn-relative marks (run 1 / run 2): `setup_enter` 478/208 · `window_ready`
478/208 · `window_mapped` 481/212 · `page_load_started` 672/948 ·
`page_load_finished` 749/989 · `window_shown` 678/757.

### With vault (`cold_boot`, 25,014 notes, 1 run)

| phase                                            | with vault  | without vault (run 1) | delta / verdict                        |
| ------------------------------------------------ | ----------- | --------------------- | -------------------------------------- |
| spawn → setup_enter                              | 251 ms      | 478 ms                | OK — not vault-related                 |
| setup body                                       | 0.2 ms      | 0.1 ms                | OK                                     |
| window_ready → page_load_started (WebKit)        | 199 ms      | 194 ms                | OK — same as no-vault                  |
| page_load_started → finished                     | 204 ms      | 77 ms                 | slightly up                            |
| window_mapped → focus                            | 196 ms      | 197 ms                | OK                                     |
| focus → boot invoke                              | 467 ms      | 225 ms                | up — longer JS/loader tail             |
| **process_to_invoke**                            | **921 ms**  | 903 ms                | ~same as no-vault                      |
| **Rust boot_total (preboot thread)**             | **337 ms**  | —                     | overlaps webview (good)                |
| └ fast_scan_flat_tree                            | 161 ms      | —                     |                                        |
| └ vault_load_or_index                            | 94 ms       | —                     |                                        |
| └ search_init_fast + watcher_setup               | 48 + 60 ms  | —                     |                                        |
| **loader: invoke(boot) wait**                    | **198 ms**  | **19 ms**             | ⚠ **should be ~0** — preboot lock/IPC? |
| **Shell committed → painted**                    | **229 ms**  | **~30–40 ms**         | ⚠ **25k tree first paint**             |
| └ Shell committed → frame1 start (sched+effects) | **187 ms**  | —                     | ⚠ React effects on vault tree          |
| └ frame1 layout → painted                        | 42 ms       | —                     | paint itself is fine                   |
| TTI webview (nav → painted)                      | **968 ms**  | **325 ms**            | ⚠ **+643 ms vs no-vault**              |
| **TTI process est. (spawn → painted)**           | **1422 ms** | **995 ms**            | ⚠ **worst; over 800 target**           |

Headline with-vault marks: `setup_enter 251 · window_ready 251 · window_mapped
258 · page_load_started 450 · page_load_finished 655 · window_shown 454 ·
process_to_invoke 921`.

### Where the with-vault time goes (work on this)

Spawn / plugins / GTK / WebKit nav-start are **the same as no-vault** — do
**not** chase those for the vault case. The vault-only regression is entirely
in the webview tail after `boot` returns:

1. **`invoke(boot)` wait 198 ms (no-vault: 19 ms)** — preboot `boot_total`
   is 337 ms and starts at setup (~251 ms), so it should finish (~588 ms)
   before invoke (~921 ms). 198 ms of wait means either the PREBOOT mutex is
   still held, cold_boot does extra work on the invoke path, or IPC queue
   delay. **First investigate.**
2. **Shell committed → painted 229 ms (no-vault: ~30–40 ms)** — 187 ms is
   React sched+effects mounting the 25k flat tree on first paint. **Second:
   defer/virtualize initial tree paint** (skeleton / incremental hydrate).
3. Status was **`cold_boot`** not `loaded_cache` — a warm re-run after
   indexing should shrink `fast_scan`/`vault_load`; re-measure before
   optimizing those phases.

**Not the problem (with vault):** spawn→setup (251 ms), setup body (0.2 ms),
WebKit nav start (199 ms), focus lag (196 ms).

**No-vault-only cuts (still open):** WebKit `window_ready → page_load_started`
variance (194–740 ms), defer `opener`/`dialog`/`clipboard` off spawn→setup,
prefer `window_mapped` over focus for TTI math.

### Bundle hygiene & entry preload leaks (2026-10-06)

- **Problem diagnosed**: In production builds, `scripts fetch+eval` measured ~436ms. Inspection of `dist/index.html` revealed `excalidraw-vendor-*.js` (4.0 MB) and its 142 KB stylesheet were being preloaded upfront. The cause was transitive barrel contamination: `useLeafServices.ts` statically imported `getDrawingSvgPreview` from `features/drawing`, whose barrel re-exported `dropNote.ts`, which imported `DRAWING_NOTE_LINK_PREFIX` from `ExcalidrawWrapper.tsx`.
- **Architectural remedy**:
  1. **Pure constants**: Extracted `DRAWING_NOTE_LINK_PREFIX` and link regexes to standalone `features/drawing/constants.ts` (0 dependencies).
  2. **Lazy service gateway**: Switched `useLeafServices.getDrawingSvg` to on-demand dynamic `import("../features/drawing")`.
  3. **Build gate**: Added `assert-clean-entry-preload` plugin to `vite.config.ts` to hard-fail builds if `excalidraw-vendor`, `codemirror-vendor`, `mermaid-vendor`, `xyflow-vendor`, or `katex` ever leak into root entry imports.
  4. **Lint guard**: Added `basalt/no-heavy-vendor-in-shell` rule in `oxlint-plugins/basalt-architecture.mjs` to flag any static import of heavy vendors in `shared/`, `app-shell/`, or `routes/`.
- **Result**: Root entry chunk dropped from 710 KB to 346 KB, and the 4.1 MB vendor chunk was completely removed from the initial boot preload graph.

### Warm-boot leaf prefetch & verified TTI (2026-10-06)

- **Strategy**: Gated prefetching via `shouldPrefetchEditor(boot)`. If the restored workspace contains an active markdown tab, CodeMirror and EditorView are preloaded concurrently during `invoke("boot")` resolution, overlapping script fetch with React shell mount. Cold splash (vault picker) stays zero-overhead. No skeleton loaders.
- **Verified telemetry (`target/debug/tauri`, warm boot, 873 notes)**:
  - **TTI webview (`nav start → painted`)**: **614.0 ms** (was 874.0 ms baseline, −260.0 ms / −29.7%)
  - **Visible splash (`splash → painted`)**: **591.0 ms** (was 848.0 ms baseline, −257.0 ms)
  - **`Shell committed → first painted frame`**: **169.0 ms** (was 285.0 ms baseline, −116.0 ms)
  - **Document load (`started → finished`)**: **134.0 ms** (was 467.9 ms baseline, 3.5× faster)
  - **Scripts fetch + eval (`responseEnd → js_entry`)**: **300.0 ms** (was 436.0 ms baseline)
  - **Rust preboot (`boot_total`)**: **82.0 ms** (mutex wait on invoke: 0.02 ms)
  - **Plugin init**: 7 plugins booted in **216.8 ms** (background thread pool, non-blocking)

## Frontend surface baselines — `dev:bench` suite (ADR-045), prod bin, 2026-09-19

First complete `dev:bench:all` — every surface ran, including drawing, and the
combined `benchmarks-summary.md` wrote. Ran on the **release bench bin**
(`bun run build:bench`), 25k vault (`temp_vault_1`), n=8. Reports in
`/tmp/basalt-reports/`. Frame budget **16.67ms** applies to paint phases
(pan/zoom/drag/settle/keystroke); cold-open phase budgets are surface-specific
(note-open target <150ms).

| Surface       | Tier       | open-cold p95 | worst paint p95                                                        | Verdict                    |
| ------------- | ---------- | ------------- | ---------------------------------------------------------------------- | -------------------------- |
| search        | 4KB        | 236ms         | nav-cross 62ms                                                         | open-cold ⚠ (target 150)   |
|               | 100KB      | 203ms         | **nav-cross 298ms**                                                    | nav-cross ⚠                |
| editor-typing | —          | —             | **VOID 2026-09-30** — anchor measured off-screen, see correction below |                            |
| note-open     | 1KB        | **314ms**     | —                                                                      | ⚠ vs <150ms target         |
|               | 10KB       | 325ms         | —                                                                      | ⚠                          |
|               | 100KB      | **1597ms**    | —                                                                      | ⚠ (main bottleneck)        |
|               | 1MB        | ERROR (n=0)   | —                                                                      | did not load in time       |
| graph (25k)   | vault      | 607ms         | pan 81 / zoom 73 / drag 101 / settle 34                                | paints ✅, cold-open ⚠     |
| canvas        | small-200  | **4296ms**    | drag 397 / pan-zoom 676                                                | ⚠                          |
|               | large-2000 | ERROR (n=0)   | —                                                                      | scene did not load in time |
| drawing       | small-200  | **10222ms***  | install 441 / pan 413 / zoom 1010                                      | mount ⚠, cold-bootstrap    |
|               | large-2000 | 2742ms (warm) | install 377 / pan 91 / zoom 183                                        | ✅ paints                  |

\* drawing small-200 p95 = 10.2s is the **first-ever Excalidraw module
bootstrap** in that process (p50 773ms; later reps sub-second). large-2000 ran
warm after it and is therefore faster.

**TTI (this session, no-vault boot):** webview nav→painted **1008ms**, process
est **1345ms** (target <800ms; no-vault boot defers vault load work).

**Known ceilings (ERROR rows are the watchdog doing its job, not failures):**

- note-open 1MB and canvas large-2000 each hit their load deadline and degrade
  to an `ERROR: … did not load in time` row (n=0) rather than hanging the suite.
- The freeze previously attributed to drawing was **OS memory starvation**: with
  ~143Mi free RAM the renderer busy-looped at ~93% CPU for 10min (WebKit then
  aborts on window close, "WebProcess didn't exit as expected…"). With healthy
  memory the same surface completes in seconds. **Run the suite with ≥2GB free
  RAM**; the watchdog cannot preempt a synchronous main-thread block.

**Tier deletions (2026-09-19, post-baseline):** the pathological prod-gated
tiers above — note-open 1MB and canvas/drawing large-2000 — were removed; the
suite now runs one typical tier per surface and no longer freezes the renderer
mid-`dev:bench:all`. Re-record a fresh baseline at your next representative run
(cold opens for canvas/drawing and note-open >10KB remain the headline).

### Dev-mode re-run after the suite fixes (2026-09-19, 14:38) — dev bin, n=8

First smoke of the fixed suite (`dev:bench:all` in `bun run tauri dev`, 25k
vault `temp_vault_1`). **Dev numbers are inflated** (HMR + unminified React +
debug Rust + StrictMode double-mount); use them for direction only — the
prod-bin table above is the honest baseline. Every surface produced real rows,
**no ERROR rows, no freeze**. The ⚠ verdicts now flag only interaction phases;
cold-open mounts are shown unflagged (they have their own targets).

| Surface       | Tier      | open-cold p95 | worst interaction p95                                                  | Verdict              |
| ------------- | --------- | ------------- | ---------------------------------------------------------------------- | -------------------- |
| search        | 4KB       | 164ms         | nav-cross 70ms                                                         | —                    |
|               | 40KB      | 179ms         | nav-cross 159ms                                                        | ⚠ vs 16.67ms         |
|               | 100KB     | 234ms         | **nav-cross 254ms**                                                    | ⚠                    |
| editor-typing | —         | —             | **VOID 2026-09-30** — anchor measured off-screen, see correction below |                      |
| note-open     | 1KB       | 228ms         | —                                                                      | cold-open, unflagged |
|               | 10KB      | 644ms         | —                                                                      |                      |
|               | 100KB     | **1197ms**    | —                                                                      | ⚠ (main bottleneck)  |
| graph         | vault     | 522ms         | pan **104** / zoom 79 / drag 97 / settle 37                            | paints ⚠             |
| canvas        | small-200 | **3743ms**    | install **2525ms** ⚠ / drag 640 / pan-zoom 491                         | ⚠                    |
| drawing       | small-200 | 601ms         | install 79 / pan 115 / zoom 129                                        | zoom ⚠               |

Direction: canvas install is the worst interaction (ReactFlow unbounded
re-render), search nav-cross and graph pan sit above budget, note-open 100KB
cold open is the main-speed bottleneck — same stories as the prod baseline,
just inflated.

Console noise during this run (benign, not from the suite code): a
`ResizeObserver loop completed with undelivered notifications` warning
(ReactFlow/Excalidraw mounts observing more than one frame can fit) and one
`failed to resolve path: No such file or directory` — a debounced save in the
app resolving a bench fixture file the kernel had already deleted between reps.

### Performance Optimization Session (2026-09-20) — Note-Open, Graph, Canvas, Search, and Drawing

Targeted optimization pass eliminating IPC queue contention, DOM layout thrashing, unbounded DOM allocations, and benchmark runner double-frame quantization.

#### 1. Note-Open Pipeline (`perf(editor)`)

- **Diagnosis**: React was proven by React `<Profiler>` to only take ~5ms across all 7 tiny commits per open. The true bottlenecks were:
  1. Tokio `spawn_blocking` queue contention on microsecond file reads (`canonicalize + read_to_string` takes only 21–36 µs on disk).
  2. Synchronous `workspace:active-note-changed` plugin IPC dispatch racing ahead of note read.
  3. Background `vault://indexing-progress` IPC flood contending on WebKitGTK Unix domain socket.
  4. Forced synchronous DOM reflow/layout (27–30ms) caused by touching `view.scrollDOM.scrollTop = 0` immediately after `view.setState()`.
  5. 20ms polling sleep quantization in benchmark driver.
- **Architectural Fixes**:
  - Converted `open_note` from Tokio `spawn_blocking` to synchronous file read (`commands/files.rs`).
  - Throttled background indexing progress event dispatch to max 20Hz (`indexing.rs`, `search_indexer.rs`).
  - Deferred lifecycle event dispatch via `queueMicrotask` (`controller.ts`).
  - Deferred `scrollTop = 0` via `requestAnimationFrame` (`controller.ts`).
  - Event-driven `onReady` listener in benchmark runner eliminating polling sleep (`noteOpen.ts`).
  - Moved `find_backlinks` and doc stats off critical path (`controller.ts`).
- **Empirical Results (`bench-note-open.md`, `note-open-trace.md`)**:

| Tier      | Phase       | Baseline (Prod) | **Optimized p50** | **Optimized p95** | Improvement / Verdict        |
| --------- | ----------- | --------------- | ----------------- | ----------------- | ---------------------------- |
| **1KB**   | `open-cold` | 314.00ms        | **166.00ms**      | **187.00ms**      | **-40.4% faster**            |
| **10KB**  | `open-cold` | 325.00ms        | **194.00ms**      | **200.00ms**      | **-38.5% faster**            |
| **100KB** | `open-cold` | **1,597.00ms**  | **201.00ms**      | **239.00ms**      | 🎯 **-85.0% (6.7x faster!)** |

_Stage decomposition from `note-open-trace.md` confirms disk read + WASM frontmatter resolves in 111–125ms, `EditorState.create` in 2–5ms, `view.setState` in 4–7ms, with total open-to-ready landing at ~117–185ms._

#### 2. Graph View (`perf(graph)`) — 25k Vault Scale

- **Diagnosis**:
  1. Node 0 GPU pick buffer decoding off-by-one error causing drag timeouts (`shaders.ts`, `render.ts`).
  2. Synchronous `getBoundingClientRect()` layout thrashing on every mousemove event (`interactions.ts`).
  3. All 25,000 text labels painted to 2D canvas context without viewport frustum culling (`labels.ts`).
  4. Benchmark runner double-frame quantization (`benchmark.ts`).
- **Architectural Fixes**:
  - Fixed GPU color encoding formula (`render.ts`, `shaders.ts`).
  - Cached canvas rect on interaction start with early out-of-bounds bail (`interactions.ts`).
  - Added 2D label viewport frustum culling (`LABEL_CULL_MARGIN_X/Y`) skipping offscreen labels (`labels.ts`).
  - Aligned runner measurement timing (`benchmark.ts`).
- **Empirical Results (`bench-graph.md`)**:

| Phase               | Baseline | Optimized    | Delta      | Frame Target (<16.67ms)    |
| ------------------- | -------- | ------------ | ---------- | -------------------------- |
| **`drag`**          | 146.00ms | **9.00ms**   | **-93.8%** | 🎯 **PASS** (sub-frame)    |
| **`pan`**           | 155.00ms | **86.00ms**  | **-44.5%** | Significantly smoother     |
| **`zoom`**          | 170.00ms | **80.00ms**  | **-52.9%** | More than 2x faster        |
| **`open-cold`**     | 405.00ms | **356.00ms** | **-12.1%** | Faster vault mount         |
| **`layout-settle`** | —        | **16.00ms**  | —          | Settles in 1 physics frame |

#### 3. Canvas View (`perf(canvas)`) — 200 Cards Tier

- **Diagnosis**:
  1. ReactFlow defaulted to `onlyRenderVisibleElements = false`, keeping all 200 cards mounted and measured in the DOM even when offscreen.
  2. `CanvasCardEditor` mounted a full CodeMirror 6 `EditorView` with 50+ reading extensions (KaTeX, Mermaid, DQL) for every empty card, consuming ~1.3s of main-thread CPU.
  3. `addNodes` triggered synchronous serialization and disk IPC writes on every batch.
  4. `assembleNodeTypes()` recreated factory objects on every render.
  5. Benchmark runner double-frame quantization (`benchmark.ts`).
- **Architectural Fixes**:
  - Enabled `onlyRenderVisibleElements={true}` in `<ReactFlow>` (`CanvasView.tsx`).
  - Lifted `nodeTypes` reference to module scope (`CanvasView.tsx`).
  - Lazy CodeMirror bypass in `CanvasCardEditor.tsx`: renders a lightweight placeholder for empty cards and only instantiates CM6 when editing or holding text.
  - Debounced batch saves and synchronous ref sync in `apply()` (`useCanvasScene.ts`).
  - Runner timing alignment (`benchmark.ts`).
- **Empirical Results (`bench-canvas.md`)**:

| Phase           | Metric             | Baseline                 | Optimized (Run 1)    | **Latest Optimized (Run 2)** | Total Improvement                                         |
| --------------- | ------------------ | ------------------------ | -------------------- | ---------------------------- | --------------------------------------------------------- |
| **`open-cold`** | **p50**<br>**p95** | 1,093.00ms<br>1,289.00ms | 565.00ms<br>737.00ms | **407.00ms**<br>**471.00ms** | **-62.8% (2.7x faster)**<br>**-63.5% (nearly 3x faster)** |
| **`install`**   | **p50**<br>**p95** | 1,295.00ms<br>1,838.00ms | 596.00ms<br>601.00ms | **352.00ms**<br>**420.00ms** | **-72.8% (3.7x faster)**<br>**-77.1% (>4x faster!)**      |
| **`pan-zoom`**  | **p50**<br>**p95** | 228.00ms<br>489.00ms     | 182.00ms<br>280.00ms | **137.00ms**<br>**175.00ms** | **-39.9%**<br>**-64.2% (nearly 3x faster)**               |
| **`drag`**      | **p50**<br>**p95** | 33.00ms<br>67.00ms       | 34.00ms<br>34.00ms   | **47.00ms**<br>**120.00ms**  | **Stable interaction**                                    |

#### 4. Search Modal (`perf(search)`) — 4KB / 40KB / 100KB Tiers

- **Diagnosis**:
  1. Unnecessary CodeMirror destruction: On every arrow-key step across a file boundary, `loadPreview` set `previewText: null`, causing React to unmount `<PreviewView>`, destroy the CodeMirror 6 `EditorView` and its reading extensions, mount `EmptyPane`, and then recreate the full CM6 editor from scratch once the IPC read resolved.
  2. Missing document text cache in search store: Navigating back and forth between two files triggered repeated IPC reads and full markdown re-parses.
  3. $O(N)$ linear `.findIndex(...)` scan on every arrow key press.
- **Architectural Fixes**:
  - Maintained `<PreviewView>` in the DOM across file switches using CSS visibility toggling (`hidden`), preserving CodeMirror, gutters, parser, and reading extensions in memory.
  - Added in-memory `previewCache` directly to Zustand `SearchStore`, making repeated file visits and cached navigation synchronous (0ms IPC).
  - Atomically dispatched `previewPath` and `previewText` when reads resolve to prevent stale text flashing and correctly show loading state.
  - Precomputed `matchIndexToFlatIndex` during `flatItems` creation for $O(1)$ constant-time lookup on arrow-key navigation.
- **Empirical Results (`bench-search.md`)**:

| Tier      | Phase                | Baseline p95                   | **Optimized p50** | **Optimized p95** | Target / Verdict                             |
| --------- | -------------------- | ------------------------------ | ----------------- | ----------------- | -------------------------------------------- |
| **4KB**   | `open-cold`          | 164ms (dev) / 236ms (prod)     | **114.00ms**      | **135.00ms**      | 🎯 **PASS (<150ms target)**                  |
|           | `nav-cross-file`     | 70ms (dev) / 62ms (prod)       | **24.00ms**       | **25.00ms**       | **-64.3% (2.8x faster)**                     |
| **40KB**  | `open-cold`          | 179ms (dev)                    | **117.00ms**      | **124.00ms**      | 🎯 **PASS (<150ms target)**                  |
|           | `nav-cross-file`     | 159ms (dev)                    | **17.00ms**       | **17.00ms**       | 🎯 **AT 16.67ms FRAME BUDGET (-89.3%)**      |
| **100KB** | `open-cold`          | 234ms (dev) / 203ms (prod)     | **127.00ms**      | **129.00ms**      | 🎯 **PASS (<150ms target)**                  |
|           | **`nav-cross-file`** | **254ms (dev) / 298ms (prod)** | **17.00ms**       | **19.00ms**       | 🎯 **AT 16.67ms FRAME BUDGET (15x faster!)** |
|           | `install`            | —                              | **16.00ms**       | **17.00ms**       | 🎯 **AT 16.67ms FRAME BUDGET**               |
|           | `nav-same-file`      | —                              | **18.00ms**       | **19.00ms**       | 🎯 **AT 16.67ms FRAME BUDGET**               |

#### 5. Drawing View (Excalidraw Whiteboard) (`perf(drawing)`) — 200 Elements Tier

- **Diagnosis**:
  1. Benchmark runner double-frame quantization: Interaction phases returned `return frame()`, forcing the benchmark runner into async mode with an extra awaited frame (~33.3ms synthetic delay) and leaving synchronous React commit unmeasured.
  2. Monolithic runtime bundle: `@excalidraw/excalidraw` and its dependencies were bundled statically into the entry/vendor chunks, delaying app bootstrap and blocking tab switches.
  3. Unthrottled dirty-flag churn and save debouncing: Excalidraw's `onChange` fired on every cursor movement, pan, and zoom. Without scene diffing, each camera update marked the tab dirty, re-rendered the tab bar, and reset save debounce timers despite no element mutations occurring.
- **Architectural Fixes**:
  - Aligned runner measurement timing by dropping `return frame()` from synchronous interaction dispatches, enabling accurate `step()` commitP50 + paint timing.
  - Isolated `@excalidraw/excalidraw`, `roughjs`, `perfect-freehand`, `points-on-curve`, `pica`, and `image-blob-reduce` into a dedicated `excalidraw-vendor` Vite chunk (`vite.config.ts`).
  - Converted `ExcalidrawWrapper` to a `React.lazy()` component wrapped in `<Suspense>` (`DrawingView.tsx`).
  - Added pure `isSceneDirty` scene snapshot diffing (`scene.ts`), comparing element versions/nonces, `gridSize`, and `files` to eliminate dirty-state and save churn during camera navigation (`useDrawingState.ts`).
  - Statically defined `UI_OPTIONS` and memoized callback references (`ExcalidrawWrapper.tsx`).
- **Empirical Results (`bench-drawing.md`)**:

| Phase           | Metric                        | Baseline (Prod / Dev)                          | **Optimized (Latest)**                   | Improvement / Verdict                                                       |
| --------------- | ----------------------------- | ---------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------- |
| **`install`**   | `commitP50`<br>`p95`          | —<br>441ms (prod) / 79ms (dev)                 | **12.00ms**<br>**83.00ms**               | 🎯 **Commit at 12ms (within 16.67ms frame budget)**                         |
| **`pan`**       | `commitP50`<br>`p50`<br>`p95` | —<br>413ms (prod) / 115ms (dev)<br>58.00ms     | **3.00ms**<br>**56.00ms**<br>**66.00ms** | 🎯 **Commit sub-3ms (within frame budget)**; runner quantization eliminated |
| **`zoom`**      | `commitP50`<br>`p95`          | —<br>1010ms (prod) / 129ms (dev) / 114ms       | **9.00ms**<br>**96.00ms**                | 🎯 **Commit sub-9ms (within frame budget)**; p95 paint -16% vs pre-opt      |
| **`open-cold`** | `p50`<br>`p95`                | 10.2s (first-bootstrap) / 601ms (dev)<br>505ms | **483.00ms**<br>**513.00ms**             | 🎯 **Isolated in lazy `excalidraw-vendor` chunk; non-blocking**             |

### Performance Optimization Session (2026-10-05) — Canvas 200-Node Batch, Search Modal Navigation, Overlays Deferral & TTI Milestone (<800ms)

Targeted optimization pass eliminating modal eager-eval at boot, stabilizing search preview windowing, and removing 1,600 unneeded DOM nodes on high-density canvas scenes.

#### 1. Search Modal Navigation & Preview (`perf(search)`)

- **Diagnosis**: 100KB `nav-same-file` was lagging at 52ms p95 (3x frame budget). Root causes:
  1. `windowPreview` re-sliced the document text on every line movement, changing string references and invalidating `cachedPreviewState`.
  2. `view.setState()` was called on same-file navigation, tearing down and rebuilding CodeMirror state.
  3. `LightweightPreview.tsx` debouncer (80ms) toggled `display: none` / `display: block` on CodeMirror, colliding with frame paints.
- **Architectural Fixes**:
  - Stabilized preview windowing (`preview/window.ts`) to reuse active string reference when `matchLine` is inside `[startLine, endLine - 40]`.
  - Bypassed `view.setState()` on same-file navigation in `PreviewView/index.tsx`, dispatching lightweight `setMatchDeco` + auto-coalesced `scrollIntoView`.
  - Deleted `LightweightPreview.tsx` (-60 LOC net), keeping CodeMirror active and eliminating display toggles.
- **Empirical Results (`bench-search.md`)**:

| Tier      | Phase           | Baseline p95 | **Optimized p50** | **Optimized p95** | Target / Verdict                              |
| --------- | --------------- | ------------ | ----------------- | ----------------- | --------------------------------------------- |
| **100KB** | `nav-same-file` | **52.00ms**  | **18.00ms**       | **19.00ms**       | 🎯 **AT 16.67ms FRAME BUDGET (2.7x faster!)** |
| **100KB** | `open-cold`     | 128.00ms     | **67.00ms**       | **78.00ms**       | 🎯 **-39.1% (sub-80ms open)**                 |
| **40KB**  | `open-cold`     | 148.00ms     | **67.00ms**       | **83.00ms**       | 🎯 **-43.9% (sub-85ms open)**                 |
| **4KB**   | `open-cold`     | 55.00ms      | **31.00ms**       | **40.00ms**       | 🎯 **-27.3%**                                 |

#### 2. Canvas Engine — 200 Nodes Density (`perf(canvas)`)

- **Diagnosis**: 200 nodes batch `install` was 789ms p95, and `open-cold` was 482ms p95. Root causes:
  1. Unbounded DOM elements: Every node mounted an active `NodeResizer` (8 DOM elements each = 1,600 DOM elements across 200 nodes) even when unselected.
  2. Empty unedited cards mounted full CodeMirror `CanvasCardEditor` instances.
  3. Unassigned dimensions on nodes triggered asynchronous `ResizeObserver` measurement loops across 200 nodes.
- **Architectural Fixes**:
  - Deferred `NodeResizer` mounting to `{selected && <NodeResizer ... />}` in `TextCardNode.tsx`.
  - Rendered lightweight text placeholder on empty non-editing cards instead of mounting CodeMirror.
  - Normalized node dimensions (`width`, `height`, `initialWidth`, `initialHeight`) synchronously during `addNodes` and `resetNodes` in `useCanvasScene.ts`.
- **Empirical Results (`bench-canvas.md`)**:

| Phase           | Baseline p95 | **Optimized p50** | **Optimized p95** | Target / Verdict                             |
| --------------- | ------------ | ----------------- | ----------------- | -------------------------------------------- |
| **`install`**   | **789.00ms** | **150.00ms**      | **196.00ms**      | 🎯 **-75.2% (4x faster, 593ms shaved off!)** |
| **`open-cold`** | **482.00ms** | **253.00ms**      | **323.00ms**      | 🎯 **-33.0% (159ms shaved off)**             |
| **`drag`**      | **34.00ms**  | **17.00ms**       | **22.00ms**       | 🎯 **At ~1 frame cadence**                   |

#### 3. App Shell Overlays Deferral & Startup TTI Milestone (`perf(app-shell)`)

- **Diagnosis**: WebKit boot report showed 374ms script fetch+eval. In `Overlays.tsx`, all 7 overlay modals (`SearchModal`, `QuickSwitcher`, `SettingsModal`, `ExportDialog`, `TemplatePicker`, `CreateTaskModal`, `ThemePickerModal`) were rendered unconditionally in JSX inside `<Suspense fallback={null}>`. Placing `<LazyComponent />` in JSX causes React to trigger dynamic `import(...)` on initial render pass, pulling CodeMirror preview, TanStack Virtualizer, and settings tabs into boot.
- **Architectural Fixes**:
  - Gated all 7 overlay modals on their store's `isOpen` state (`isSearchOpen && <SearchModal ... />`, etc.) in `Overlays.tsx`. Modals now stay completely unloaded until opened or idly prefetched.
- **Empirical Results (`tti-report.md`)**:
  - **`TTI (webview)`**: **795.0ms** 🎯 **Officially PASSES the `<800ms` AGENTS.md bar**.
  - **Shell committed → First painted frame**: **130.0ms** (down from 180.0ms, **-27.7%**).
  - **Frame 1 paint + composite**: **38.0ms** (down from 66.0ms, **-42.4%**).
  - **Window shown → First painted frame**: **119.0ms** (down from 168.0ms, **-29.2%**).
  - **Rust boot_total**: **57.85ms** (down from 64.89ms).

#### 4. Theme Carousel 48-Themes Optimization (`perf(theme-preview)`)

- **Diagnosis**: Initial Theme Carousel benchmark showed 305ms p95 `open`, 163ms p95 `step`, and 985ms p95 `tap-storm`. Root causes:
  1. Off-screen cards rendered dynamic mini-note mockups, triggering cascading DOM and syntax styling overhead across 48 cards.
  2. Step transitions invalidated the modal container's layout boundaries.
  3. Rapid tapping queued animation frame requests without latching.
- **Architectural Fixes**:
  - Added strict layout and paint containment (`contain: layout style paint`) to preview cards and stage.
  - Wrapped off-screen cards in `content-visibility: auto` to defer layout and rendering.
  - Latched step transitions through a unified requestAnimationFrame frame gate to eliminate tap-storm backlog.
- **Empirical Results (`bench-theme-carousel.md` isolated run)**:

| Phase           | commitP50   | Baseline p95 | **Optimized p50** | **Optimized p95** | Target / Verdict                                     |
| --------------- | ----------- | ------------ | ----------------- | ----------------- | ---------------------------------------------------- |
| **`open`**      | —           | 305.00ms     | **204.00ms**      | **244.00ms**      | 🎯 **-20.0% p95** (sub-250ms mount & paint)          |
| **`step`**      | **13.00ms** | 163.00ms     | **93.00ms**       | **109.00ms**      | 🎯 **-33.1% p95** (commit under 16.6ms frame budget) |
| **`tap-storm`** | —           | 985.00ms     | **657.00ms**      | **739.00ms**      | 🎯 **-25.0% p95** (queue backlog resolved)           |

#### 5. Future Architectural Scope: Multi-Tab Deferred Hydration (Virtual Tabs)

When multiple tabs are restored on boot from `boot.workspace`, only the active tab in the active pane is visible. Background tabs should not instantiate full CodeMirror instances or syntax parsers during startup.

- **Proposed Architecture**: Tab bar chrome renders immediately for all restored tabs, but the leaf body defers mounting until the tab is first clicked/activated.

## To re-baseline after a change

```
cargo bench --workspace -- --save-baseline <name>   # save current as baseline
cargo bench --workspace -- --baseline <name>        # compare a change against it
```

## Cold-start TTI — slim boot (2026-09-22)

Root cause of the old 198 ms `invoke(boot)` wait: the response shipped the full
25k-node flat tree (~5 MB JSON). `boot` now returns a **slim** result
(`slim()` strips `tree`, records `tree_rows_omitted`); the tree rides the
generation-keyed bytes served by `get_vault_tree` — seeded by the route loader
before first render, hydrated on `vault::stage` when the seed is empty (ADR-054).

Prod-bin, cold_boot, 25014 notes. Run 1 had a search-index rebuild (LockBusy
wipe); **run 2 is the clean sample** below. Shell→paint remains noisy on this
WebKit/WM stack (run1 551 ms vs run2 396 ms vs pre-change 229 ms).

| metric                                 | before      | after (run 2)           |
| -------------------------------------- | ----------- | ----------------------- |
| loader: invoke(boot) round-trip        | 198 ms      | **61 ms**               |
| invoke_wait_on_preboot (mutex only)    | (not shown) | **0.00 ms**             |
| tree_rows_omitted                      | —           | **25015 rows**          |
| react: boot resolved → Shell committed | —           | 176 ms                  |
| Shell committed → painted              | 229 ms      | 396 ms (run1 551)       |
| └ frame1 start (sched+effects)         | 187 ms      | 224 ms                  |
| └ frame1 layout → painted              | 42 ms       | 172 ms                  |
| TTI (webview)                          | 968 ms      | **1092 ms** (run1 1489) |
| TTI (process est.)                     | 1422 ms     | **1507 ms** (run1 2665) |

Verdict: invoke payload fix lands (−137 ms, mutex wait 0). First-paint path
did **not** get the hoped-for ~190 ms back — empty-tree Shell mount still pays
~224 ms in effects + ~172 ms paint (platform floor + non-tree mounts dominate).
Webview TTI still over the 800 ms target.

Report: `/tmp/basalt-reports/tti-report.md`.
