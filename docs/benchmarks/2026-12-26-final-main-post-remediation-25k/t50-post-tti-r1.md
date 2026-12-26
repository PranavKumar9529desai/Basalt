# Boot / TTI report

- timestamp: 2026-12-26T05:31:24.215Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.9 ms, jitter 0.2 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 25.4 MiB used / 39.8 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 474.0 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| shell: boot resolved → mount effect | 274.8 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |
| nav: responseEnd → js_entry (scripts fetch+eval) | 124.0 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 189.2 |
| webview: inline script → js_entry (module graph eval) | 107.1 |
| nav: start → responseEnd (network to HTML) | 65.2 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 124.0 |
| nav: DCL → loadEvent | 4.4 |
| webview: js entry → loader start | 4.2 |
| loader: invoke(boot) round-trip | 29.1 |
| shell: boot resolved → mount effect | 274.8 |
| ws: mount effect → layout done (forced flush) | 49.5 |
| ws: layout done → frame1 start (vsync wait + sched) | 474.0 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 523.5 |
| window: inline script → painted | 938.7 |
| TTI (webview): nav start → painted | 1020.8 |
| TTI (work): nav start → layout done | 546.8 |
| TTI (process, anchored): spawn → painted | 935.7 |
| main-thread: long-task time inside js_entry → painted | 382.0 |
| main-thread: long-task share of js_entry → painted (%) | 45.9 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -3.0 | inline_script | js |
| 0.0 | load_workspace | rust |
| 0.1 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 0.5 | load_config | rust |
| 10.0 | workspace_db_open | rust |
| 12.4 | boot_total | rust |
| 104.1 | js_entry | js |
| 108.3 | loader_start | js |
| 118.0 | fonts_ready | js |
| 137.4 | boot_resolved | js |
| 412.2 | mount_effect | js |
| 412.2 | show_resolved | js |
| 461.7 | layout_done | js |
| 461.8 | doc_visible | js |
| 461.8 | doc_unfocused | js |
| 616.8 | frame1_task0 | js |
| 620.9 | frame1_task1 | js |
| 935.7 | raf_frame1 | js |
| 935.7 | frame1_start | js |
| 935.7 | workspace_painted | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 12.39 |
| cache_presence | 0.05 |
| load_config | 0.51 |
| load_workspace | 0.01 |
| watcher_setup | 0.13 |
| workspace_db_open | 10.03 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 121.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 382 ms
- inside js_entry → painted: 2 tasks, 382 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +273.5 | 74.0 | window |
| task 2 | +381.3 | 308.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 194 ms
- loadEventEnd: 198 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
