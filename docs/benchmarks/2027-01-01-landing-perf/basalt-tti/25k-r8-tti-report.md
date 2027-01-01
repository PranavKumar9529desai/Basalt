# Boot / TTI report

- timestamp: 2027-01-01T16:45:50.542Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 0.7 ms, jitter 0.7 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 27.8 MiB used / 46.0 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 270.3 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| nav: responseEnd → js_entry (scripts fetch+eval) | 138.3 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 120.7 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 154.7 |
| webview: inline script → js_entry (module graph eval) | 119.7 |
| nav: start → responseEnd (network to HTML) | 16.4 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 138.3 |
| nav: DCL → loadEvent | 15.2 |
| webview: js entry → loader start | 7.0 |
| loader: invoke(boot) round-trip | 28.8 |
| shell: boot resolved → mount effect | 120.7 |
| ws: mount effect → layout done (forced flush) | 29.2 |
| ws: layout done → frame1 start (vsync wait + sched) | 270.3 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 299.5 |
| window: inline script → painted | 575.7 |
| TTI (webview): nav start → painted | 610.7 |
| TTI (work): nav start → layout done | 340.4 |
| TTI (process, anchored): spawn → painted | 552.2 |
| main-thread: long-task time inside js_entry → painted | 318.0 |
| main-thread: long-task share of js_entry → painted (%) | 69.7 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -23.5 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 32.9 | workspace_db_open | rust |
| 33.9 | boot_total | rust |
| 96.2 | js_entry | js |
| 103.2 | loader_start | js |
| 130.5 | fonts_ready | js |
| 132.0 | boot_resolved | js |
| 252.7 | mount_effect | js |
| 252.7 | show_resolved | js |
| 281.9 | layout_done | js |
| 281.9 | doc_visible | js |
| 281.9 | doc_unfocused | js |
| 552.2 | raf_frame1 | js |
| 552.2 | frame1_start | js |
| 552.2 | workspace_painted | js |
| 564.5 | frame1_task0 | js |
| 572.9 | frame1_task1 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 33.87 |
| cache_presence | 0.03 |
| load_config | 0.01 |
| watcher_setup | 0.08 |
| workspace_db_open | 32.94 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 129.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 3 · total 453 ms
- inside js_entry → painted: 1 tasks, 318 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +33.7 | 80.0 | window |
| task 2 | +259.7 | 318.0 | window |
| task 3 | +651.6 | 55.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 162 ms
- loadEventEnd: 177 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
