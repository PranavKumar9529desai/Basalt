# Boot / TTI report

- timestamp: 2027-01-01T16:43:23.092Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.5 ms, jitter 0.0 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 24.1 MiB used / 41.0 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| nav: responseEnd → js_entry (scripts fetch+eval) | 154.7 | WATCH | Monitor under larger vaults or cold cache |
| loader: invoke(boot) round-trip | 72.6 | WATCH | Monitor under larger vaults or cold cache |
| ws: mount effect → layout done (forced flush) | 49.9 | OK | Within acceptable target |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 165.8 |
| webview: inline script → js_entry (module graph eval) | 45.3 |
| nav: start → responseEnd (network to HTML) | 11.1 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 154.7 |
| nav: DCL → loadEvent | 14.3 |
| webview: js entry → loader start | 6.1 |
| loader: invoke(boot) round-trip | 72.6 |
| shell: boot resolved → mount effect | 49.5 |
| ws: mount effect → layout done (forced flush) | 49.9 |
| ws: layout done → frame1 start (vsync wait + sched) | 11.4 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 61.3 |
| window: inline script → painted | 234.8 |
| TTI (webview): nav start → painted | 355.3 |
| TTI (work): nav start → layout done | 343.9 |
| TTI (process, anchored): spawn → painted | 270.8 |
| main-thread: long-task time inside js_entry → painted | 87.0 |
| main-thread: long-task share of js_entry → painted (%) | 45.9 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| 0.0 | load_config | rust |
| 0.1 | cache_presence | rust |
| 0.2 | watcher_setup | rust |
| 19.8 | workspace_db_open | rust |
| 20.8 | boot_total | rust |
| 36.0 | inline_script | js |
| 81.3 | js_entry | js |
| 87.4 | loader_start | js |
| 112.5 | fonts_ready | js |
| 160.0 | boot_resolved | js |
| 209.5 | mount_effect | js |
| 209.5 | show_resolved | js |
| 259.4 | layout_done | js |
| 259.5 | doc_visible | js |
| 259.5 | doc_unfocused | js |
| 270.8 | raf_frame1 | js |
| 270.8 | frame1_start | js |
| 270.8 | workspace_painted | js |
| 662.5 | frame1_task0 | js |
| 671.2 | frame1_task1 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 20.80 |
| cache_presence | 0.10 |
| load_config | 0.01 |
| watcher_setup | 0.21 |
| workspace_db_open | 19.80 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 112.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 3 · total 534 ms
- inside js_entry → painted: 1 tasks, 87 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +257.6 | 87.0 | window |
| task 2 | +382.6 | 360.0 | window |
| task 3 | +770.8 | 87.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 172 ms
- loadEventEnd: 186 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
