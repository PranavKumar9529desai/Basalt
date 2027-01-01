# Boot / TTI report

- timestamp: 2027-01-01T17:14:09.281Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 2.2 ms, jitter 1.0 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 18.5 MiB used / 25.2 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 599.4 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| loader: invoke(boot) round-trip | 176.4 | WATCH | Monitor under larger vaults or cold cache |
| nav: responseEnd → js_entry (scripts fetch+eval) | 110.1 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 125.8 |
| webview: inline script → js_entry (module graph eval) | 94.3 |
| nav: start → responseEnd (network to HTML) | 15.7 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 110.1 |
| nav: DCL → loadEvent | 9.9 |
| webview: js entry → loader start | 2.9 |
| loader: invoke(boot) round-trip | 176.4 |
| shell: boot resolved → mount effect | 25.8 |
| ws: mount effect → layout done (forced flush) | 20.4 |
| ws: layout done → frame1 start (vsync wait + sched) | 599.4 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 619.8 |
| window: inline script → painted | 919.2 |
| TTI (webview): nav start → painted | 950.7 |
| TTI (work): nav start → layout done | 351.3 |
| TTI (process, anchored): spawn → painted | 896.1 |
| main-thread: long-task time inside js_entry → painted | 58.0 |
| main-thread: long-task share of js_entry → painted (%) | 7.0 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -23.1 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 71.2 | js_entry | js |
| 74.1 | loader_start | js |
| 94.3 | fonts_ready | js |
| 201.5 | workspace_db_open | rust |
| 202.3 | boot_total | rust |
| 250.5 | boot_resolved | js |
| 276.3 | mount_effect | js |
| 276.3 | show_resolved | js |
| 296.7 | layout_done | js |
| 296.8 | doc_visible | js |
| 296.8 | doc_unfocused | js |
| 318.5 | frame1_task0 | js |
| 318.6 | frame1_task1 | js |
| 896.1 | raf_frame1 | js |
| 896.1 | frame1_start | js |
| 896.1 | workspace_painted | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 202.34 |
| cache_presence | 0.03 |
| load_config | 0.00 |
| watcher_setup | 0.10 |
| workspace_db_open | 201.54 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 93.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 127 ms
- inside js_entry → painted: 1 tasks, 58 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +30.6 | 69.0 | window |
| task 2 | +308.7 | 58.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 129 ms
- loadEventEnd: 139 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
