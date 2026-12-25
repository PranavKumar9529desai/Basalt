# Boot / TTI report

- timestamp: 2026-12-25T22:53:33.912Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 2.2 ms, jitter 0.2 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 45.5 MiB used / 63.8 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| react: boot resolved → mount effect | 318.0 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |
| nav: responseEnd → js_entry (scripts fetch+eval) | 185.4 | WATCH | Monitor under larger vaults or cold cache |
| nav: start → responseEnd (network to HTML) | 68.4 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 253.8 |
| webview: inline script → js_entry (module graph eval) | 168.3 |
| nav: start → responseEnd (network to HTML) | 68.4 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 185.4 |
| nav: DCL → loadEvent | 13.2 |
| webview: js entry → loader start | 5.4 |
| loader: invoke(boot) round-trip | 46.6 |
| react: boot resolved → mount effect | 318.0 |
| ws: mount effect → layout done (forced flush) | 51.4 |
| ws: layout done → frame1 start (vsync wait + sched) | 13.7 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 65.1 |
| window: inline script → painted | 603.4 |
| TTI (webview): nav start → painted | 688.9 |
| TTI (work): nav start → layout done | 675.2 |
| TTI (process, anchored): spawn → painted | 614.6 |
| main-thread: long-task time inside js_entry → painted | 274.0 |
| main-thread: long-task share of js_entry → painted (%) | 63.0 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| 0.1 | cache_presence | rust |
| 0.1 | load_workspace | rust |
| 0.2 | watcher_setup | rust |
| 0.8 | load_config | rust |
| 11.2 | inline_script | js |
| 16.5 | workspace_db_open | rust |
| 18.9 | boot_total | rust |
| 179.5 | js_entry | js |
| 184.9 | loader_start | js |
| 206.8 | fonts_ready | js |
| 231.5 | boot_resolved | js |
| 549.5 | mount_effect | js |
| 549.5 | show_resolved | js |
| 600.9 | layout_done | js |
| 600.9 | doc_visible | js |
| 600.9 | doc_unfocused | js |
| 614.6 | raf_frame1 | js |
| 614.6 | frame1_start | js |
| 614.6 | workspace_painted | js |
| 789.5 | frame1_task0 | js |
| 817.2 | frame1_task1 | js |
| 834.1 | editor_chunk_loaded | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 18.89 |
| cache_presence | 0.08 |
| load_config | 0.78 |
| load_workspace | 0.11 |
| watcher_setup | 0.20 |
| workspace_db_open | 16.46 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 208.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 4 · total 532 ms
- inside js_entry → painted: 2 tasks, 274 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +84.5 | 94.0 | window |
| task 2 | +378.5 | 66.0 | window |
| task 3 | +472.0 | 208.0 | window |
| task 4 | +698.0 | 164.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 259 ms
- loadEventEnd: 272 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
