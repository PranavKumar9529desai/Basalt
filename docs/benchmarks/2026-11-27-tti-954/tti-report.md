# Boot / TTI report

- timestamp: 2026-11-27T07:17:56.750Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: loaded_cache (954 notes)
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 3.6 ms, jitter 0.1 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1.25
- gpu: ANGLE (Intel, Mesa Intel(R) Graphics (ADL GT2), OpenGL ES 3.2)
- js heap: 32.9 MiB used / 42.2 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| nav: responseEnd → js_entry (scripts fetch+eval) | 299.0 | ⚠ HIGH BOTTLENECK | Entry chunk bytes + what must parse/eval before mount |
| react: boot resolved → Shell committed | 147.0 | WATCH | Monitor under larger vaults or cold cache |
| ws: Shell committed → next task (main-thread busy?) | 123.6 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 362.8 |
| webview: inline script → js_entry (module graph eval) | 275.3 |
| nav: start → responseEnd (network to HTML) | 63.8 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 299.0 |
| nav: DCL → loadEvent | 21.1 |
| webview: js entry → loader start | 30.7 |
| loader: invoke(boot) round-trip | 58.0 |
| react: boot resolved → Shell committed | 147.0 |
| react: boot resolved → mount effect | 156.4 |
| window: Shell committed → first painted frame | 612.4 |
| ws: Shell committed → next task (main-thread busy?) | 123.6 |
| ws: Shell committed → frame1 start (vsync wait + sched) | 612.3 |
| ws: frame1 style+layout (forced flush) | 0.1 |
| ws: frame1 layout → painted (paint+composite) | 0.0 |
| ws: rAF frame1→2 inter-arrival | 24.5 |
| ws: rAF frame2→3 inter-arrival | 4.8 |
| ws: rAF frame3→4 inter-arrival | 108.2 |
| ws: rAF frame4→5 inter-arrival | 6.3 |
| window: shown → first painted frame | 603.0 |
| react: Shell committed → editor chunk loaded | 139.2 |
| react: Shell committed → editor committed | 342.4 |
| window: inline script → painted | 1123.4 |
| TTI (webview): nav start → painted | 1210.9 |
| TTI (process, anchored): spawn → painted | 1099.6 |
| main-thread: long-task time inside js_entry → painted | 442.0 |
| main-thread: long-task share of js_entry → painted (%) | 52.1 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -23.8 | inline_script | js |
| 0.0 | load_config | rust |
| 0.1 | watcher_setup | rust |
| 0.2 | load_workspace | rust |
| 79.0 | cache_header_check | rust |
| 210.9 | workspace_db_open | rust |
| 251.5 | js_entry | js |
| 282.2 | loader_start | js |
| 289.1 | fonts_ready | js |
| 292.8 | boot_total | rust |
| 340.2 | boot_resolved | js |
| 487.2 | shell_committed | js |
| 496.6 | mount_effect | js |
| 496.6 | show_resolved | js |
| 610.8 | frame1_task0 | js |
| 623.0 | frame1_task1 | js |
| 626.4 | editor_chunk_loaded | js |
| 829.6 | editor_committed | js |
| 1099.5 | raf_frame1 | js |
| 1099.5 | frame1_start | js |
| 1099.6 | frame1_layout | js |
| 1099.6 | workspace_painted | js |
| 1124.0 | raf_frame2 | js |
| 1128.8 | raf_frame3 | js |
| 1237.0 | raf_frame4 | js |
| 1243.3 | raf_frame5 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 292.83 |
| cache_header_check | 78.95 |
| load_config | 0.01 |
| load_workspace | 0.21 |
| watcher_setup | 0.11 |
| workspace_db_open | 210.86 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 45.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 5 · total 516 ms
- inside js_entry → painted: 4 tasks, 442 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +82.0 | 74.0 | window |
| task 2 | +265.7 | 110.0 | window |
| task 3 | +450.9 | 193.0 | window |
| task 4 | +644.4 | 67.0 | window |
| task 5 | +927.1 | 72.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 374 ms
- loadEventEnd: 395 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
