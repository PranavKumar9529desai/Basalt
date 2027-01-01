# Boot / TTI report

- timestamp: 2027-01-01T17:15:27.243Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.9 ms, jitter 0.3 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 18.4 MiB used / 25.7 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| nav: responseEnd → js_entry (scripts fetch+eval) | 118.6 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 74.0 | WATCH | Monitor under larger vaults or cold cache |
| ws: layout done → frame1 start (vsync wait + sched) | 62.1 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 135.1 |
| webview: inline script → js_entry (module graph eval) | 36.8 |
| nav: start → responseEnd (network to HTML) | 16.5 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 118.6 |
| nav: DCL → loadEvent | 23.8 |
| webview: js entry → loader start | 5.4 |
| loader: invoke(boot) round-trip | 49.7 |
| shell: boot resolved → mount effect | 74.0 |
| ws: mount effect → layout done (forced flush) | 22.3 |
| ws: layout done → frame1 start (vsync wait + sched) | 62.1 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 84.4 |
| window: inline script → painted | 250.3 |
| TTI (webview): nav start → painted | 348.6 |
| TTI (work): nav start → layout done | 286.5 |
| TTI (process, anchored): spawn → painted | 288.6 |
| main-thread: long-task time inside js_entry → painted | 104.0 |
| main-thread: long-task share of js_entry → painted (%) | 48.7 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 16.4 | workspace_db_open | rust |
| 17.0 | boot_total | rust |
| 38.3 | inline_script | js |
| 75.1 | js_entry | js |
| 80.5 | loader_start | js |
| 121.3 | fonts_ready | js |
| 130.2 | boot_resolved | js |
| 204.2 | mount_effect | js |
| 204.2 | show_resolved | js |
| 226.5 | layout_done | js |
| 226.5 | doc_visible | js |
| 226.5 | doc_unfocused | js |
| 287.9 | frame1_task0 | js |
| 288.6 | raf_frame1 | js |
| 288.6 | frame1_start | js |
| 288.6 | workspace_painted | js |
| 291.9 | frame1_task1 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 17.01 |
| cache_presence | 0.03 |
| load_config | 0.01 |
| watcher_setup | 0.09 |
| workspace_db_open | 16.36 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 119.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 1 · total 104 ms
- inside js_entry → painted: 1 tasks, 104 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +228.1 | 104.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 141 ms
- loadEventEnd: 164 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
