# Boot / TTI report

- timestamp: 2027-01-01T16:44:40.908Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 0.8 ms, jitter 0.3 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 24.0 MiB used / 40.5 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 204.1 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| nav: responseEnd → js_entry (scripts fetch+eval) | 174.4 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 105.3 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 190.0 |
| webview: inline script → js_entry (module graph eval) | 144.2 |
| nav: start → responseEnd (network to HTML) | 15.6 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 174.4 |
| nav: DCL → loadEvent | 19.9 |
| webview: js entry → loader start | 7.8 |
| loader: invoke(boot) round-trip | 42.5 |
| shell: boot resolved → mount effect | 105.3 |
| ws: mount effect → layout done (forced flush) | 41.6 |
| ws: layout done → frame1 start (vsync wait + sched) | 204.1 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 245.7 |
| window: inline script → painted | 545.5 |
| TTI (webview): nav start → painted | 591.3 |
| TTI (work): nav start → layout done | 387.2 |
| TTI (process, anchored): spawn → painted | 520.9 |
| main-thread: long-task time inside js_entry → painted | 290.0 |
| main-thread: long-task share of js_entry → painted (%) | 72.3 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -24.6 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 35.5 | workspace_db_open | rust |
| 36.5 | boot_total | rust |
| 119.6 | js_entry | js |
| 127.4 | loader_start | js |
| 167.5 | fonts_ready | js |
| 169.9 | boot_resolved | js |
| 275.2 | mount_effect | js |
| 275.2 | show_resolved | js |
| 316.8 | layout_done | js |
| 316.9 | doc_visible | js |
| 316.9 | doc_unfocused | js |
| 519.0 | frame1_task0 | js |
| 520.9 | raf_frame1 | js |
| 520.9 | frame1_start | js |
| 520.9 | workspace_painted | js |
| 527.1 | frame1_task1 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 36.50 |
| cache_presence | 0.04 |
| load_config | 0.01 |
| watcher_setup | 0.11 |
| workspace_db_open | 35.55 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 161.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 382 ms
- inside js_entry → painted: 1 tasks, 290 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +44.3 | 92.0 | window |
| task 2 | +286.3 | 290.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 198 ms
- loadEventEnd: 218 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
