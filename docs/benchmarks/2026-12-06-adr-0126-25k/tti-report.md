# Boot / TTI report

- timestamp: 2026-12-06T10:54:37.622Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot (0 notes)
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.2 ms, jitter 0.3 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 48.1 MiB used / 55.3 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| nav: responseEnd → js_entry (scripts fetch+eval) | 350.8 | ⚠ HIGH BOTTLENECK | Entry chunk bytes + what must parse/eval before mount |
| nav: start → responseEnd (network to HTML) | 70.3 | WATCH | Monitor under larger vaults or cold cache |
| loader: invoke(boot) round-trip | 0.8 | OK | Within acceptable target |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 421.1 |
| webview: inline script → js_entry (module graph eval) | 333.1 |
| nav: start → responseEnd (network to HTML) | 70.3 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 350.8 |
| nav: DCL → loadEvent | 0.2 |
| webview: js entry → loader start | 21.6 |
| loader: invoke(boot) round-trip | 0.8 |
| react: boot resolved → Shell committed | 130.9 |
| react: boot resolved → mount effect | 151.2 |
| window: Shell committed → first painted frame | 37.2 |
| ws: Shell committed → next task (main-thread busy?) | 45.5 |
| ws: Shell committed → frame1 start (vsync wait + sched) | 36.6 |
| ws: frame1 style+layout (forced flush) | 0.6 |
| ws: frame1 layout → painted (paint+composite) | 0.0 |
| window: shown → first painted frame | 16.9 |
| window: inline script → painted | 523.6 |
| TTI (webview): nav start → painted | 611.6 |
| TTI (process, anchored): spawn → painted | 539.7 |
| main-thread: long-task time inside js_entry → painted | 249.0 |
| main-thread: long-task share of js_entry → painted (%) | 130.7 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| 0.0 | load_config | rust |
| 0.0 | cache_header_check | rust |
| 0.1 | load_workspace | rust |
| 0.1 | watcher_setup | rust |
| 16.1 | inline_script | js |
| 35.2 | workspace_db_open | rust |
| 36.1 | boot_total | rust |
| 349.2 | js_entry | js |
| 370.8 | loader_start | js |
| 371.6 | boot_resolved | js |
| 379.9 | fonts_ready | js |
| 502.5 | shell_committed | js |
| 522.8 | mount_effect | js |
| 522.8 | show_resolved | js |
| 539.1 | raf_frame1 | js |
| 539.1 | frame1_start | js |
| 539.7 | frame1_layout | js |
| 539.7 | workspace_painted | js |
| 548.0 | frame1_task0 | js |
| 561.0 | frame1_task1 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 36.15 |
| cache_header_check | 0.04 |
| load_config | 0.01 |
| load_workspace | 0.06 |
| watcher_setup | 0.11 |
| workspace_db_open | 35.23 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 267.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 3 · total 325 ms
- inside js_entry → painted: 2 tasks, 249 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +87.1 | 76.0 | window |
| task 2 | +337.8 | 91.0 | window |
| task 3 | +452.7 | 158.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 429 ms
- loadEventEnd: 430 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
