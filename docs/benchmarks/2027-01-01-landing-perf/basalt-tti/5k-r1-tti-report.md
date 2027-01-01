# Boot / TTI report

- timestamp: 2027-01-01T17:15:08.422Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.4 ms, jitter 0.6 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 19.3 MiB used / 25.6 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| nav: responseEnd → js_entry (scripts fetch+eval) | 131.9 | WATCH | Monitor under larger vaults or cold cache |
| ws: layout done → frame1 start (vsync wait + sched) | 107.9 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 80.4 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 146.5 |
| webview: inline script → js_entry (module graph eval) | 38.4 |
| nav: start → responseEnd (network to HTML) | 14.6 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 131.9 |
| nav: DCL → loadEvent | 23.6 |
| webview: js entry → loader start | 4.9 |
| loader: invoke(boot) round-trip | 56.7 |
| shell: boot resolved → mount effect | 80.4 |
| ws: mount effect → layout done (forced flush) | 24.0 |
| ws: layout done → frame1 start (vsync wait + sched) | 107.9 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 131.8 |
| window: inline script → painted | 312.3 |
| TTI (webview): nav start → painted | 420.4 |
| TTI (work): nav start → layout done | 312.5 |
| TTI (process, anchored): spawn → painted | 339.4 |
| main-thread: long-task time inside js_entry → painted | 148.0 |
| main-thread: long-task share of js_entry → painted (%) | 54.0 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 16.1 | workspace_db_open | rust |
| 16.9 | boot_total | rust |
| 27.1 | inline_script | js |
| 65.5 | js_entry | js |
| 70.4 | loader_start | js |
| 115.2 | fonts_ready | js |
| 127.1 | boot_resolved | js |
| 207.5 | mount_effect | js |
| 207.6 | show_resolved | js |
| 231.5 | layout_done | js |
| 231.5 | doc_visible | js |
| 231.5 | doc_unfocused | js |
| 278.7 | frame1_task0 | js |
| 279.7 | frame1_task1 | js |
| 339.4 | raf_frame1 | js |
| 339.4 | frame1_start | js |
| 339.4 | workspace_painted | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 16.89 |
| cache_presence | 0.03 |
| load_config | 0.01 |
| watcher_setup | 0.09 |
| workspace_db_open | 16.06 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 110.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 148 ms
- inside js_entry → painted: 2 tasks, 148 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +250.6 | 93.0 | window |
| task 2 | +364.7 | 55.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 152 ms
- loadEventEnd: 175 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
