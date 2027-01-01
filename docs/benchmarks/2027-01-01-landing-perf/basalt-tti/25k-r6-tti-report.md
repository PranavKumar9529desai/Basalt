# Boot / TTI report

- timestamp: 2027-01-01T16:45:02.113Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.6 ms, jitter 0.7 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 23.8 MiB used / 39.5 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 259.2 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| nav: responseEnd → js_entry (scripts fetch+eval) | 120.7 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 62.8 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 134.0 |
| webview: inline script → js_entry (module graph eval) | 91.1 |
| nav: start → responseEnd (network to HTML) | 13.3 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 120.7 |
| nav: DCL → loadEvent | 11.4 |
| webview: js entry → loader start | 4.2 |
| loader: invoke(boot) round-trip | 54.3 |
| shell: boot resolved → mount effect | 62.8 |
| ws: mount effect → layout done (forced flush) | 36.6 |
| ws: layout done → frame1 start (vsync wait + sched) | 259.2 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 295.8 |
| window: inline script → painted | 508.2 |
| TTI (webview): nav start → painted | 551.1 |
| TTI (work): nav start → layout done | 291.9 |
| TTI (process, anchored): spawn → painted | 491.8 |
| main-thread: long-task time inside js_entry → painted | 318.0 |
| main-thread: long-task share of js_entry → painted (%) | 76.2 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -16.4 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 28.0 | workspace_db_open | rust |
| 28.8 | boot_total | rust |
| 74.7 | js_entry | js |
| 78.9 | loader_start | js |
| 101.3 | fonts_ready | js |
| 133.2 | boot_resolved | js |
| 196.0 | mount_effect | js |
| 196.0 | show_resolved | js |
| 232.6 | layout_done | js |
| 232.7 | doc_visible | js |
| 232.7 | doc_unfocused | js |
| 488.7 | frame1_task0 | js |
| 491.7 | raf_frame1 | js |
| 491.8 | frame1_start | js |
| 491.8 | workspace_painted | js |
| 495.8 | frame1_task1 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 28.82 |
| cache_presence | 0.04 |
| load_config | 0.01 |
| watcher_setup | 0.08 |
| workspace_db_open | 27.96 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 101.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 318 ms
- inside js_entry → painted: 2 tasks, 318 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +210.0 | 82.0 | window |
| task 2 | +310.5 | 236.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 138 ms
- loadEventEnd: 150 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
