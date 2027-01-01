# Boot / TTI report

- timestamp: 2027-01-01T17:14:46.959Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.1 ms, jitter 0.1 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 17.1 MiB used / 25.3 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 120.5 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 98.9 | WATCH | Monitor under larger vaults or cold cache |
| loader: invoke(boot) round-trip | 65.8 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 68.9 |
| webview: inline script → js_entry (module graph eval) | 37.6 |
| nav: start → responseEnd (network to HTML) | 14.8 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 54.1 |
| nav: DCL → loadEvent | 9.7 |
| webview: js entry → loader start | 4.6 |
| loader: invoke(boot) round-trip | 65.8 |
| shell: boot resolved → mount effect | 98.9 |
| ws: mount effect → layout done (forced flush) | 22.3 |
| ws: layout done → frame1 start (vsync wait + sched) | 120.5 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 142.8 |
| window: inline script → painted | 349.7 |
| TTI (webview): nav start → painted | 381.0 |
| TTI (work): nav start → layout done | 260.5 |
| TTI (process, anchored): spawn → painted | 320.1 |
| main-thread: long-task time inside js_entry → painted | 188.0 |
| main-thread: long-task share of js_entry → painted (%) | 60.2 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -29.6 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 8.0 | js_entry | js |
| 12.6 | loader_start | js |
| 21.6 | workspace_db_open | rust |
| 22.4 | boot_total | rust |
| 29.9 | fonts_ready | js |
| 78.4 | boot_resolved | js |
| 177.3 | mount_effect | js |
| 177.3 | show_resolved | js |
| 199.6 | layout_done | js |
| 199.6 | doc_visible | js |
| 199.6 | doc_unfocused | js |
| 245.6 | frame1_task0 | js |
| 250.2 | frame1_task1 | js |
| 320.1 | raf_frame1 | js |
| 320.1 | frame1_start | js |
| 320.1 | workspace_painted | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 22.41 |
| cache_presence | 0.03 |
| load_config | 0.01 |
| watcher_setup | 0.09 |
| workspace_db_open | 21.57 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 68.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 188 ms
- inside js_entry → painted: 2 tasks, 188 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +160.2 | 124.0 | window |
| task 2 | +315.6 | 64.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 74 ms
- loadEventEnd: 83 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
