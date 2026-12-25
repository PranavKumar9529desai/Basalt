# Boot / TTI report

- timestamp: 2026-12-25T22:53:15.039Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 2.1 ms, jitter 0.8 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 46.5 MiB used / 64.4 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| react: boot resolved → mount effect | 283.0 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |
| nav: responseEnd → js_entry (scripts fetch+eval) | 167.8 | WATCH | Monitor under larger vaults or cold cache |
| nav: start → responseEnd (network to HTML) | 52.8 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 220.6 |
| webview: inline script → js_entry (module graph eval) | 150.2 |
| nav: start → responseEnd (network to HTML) | 52.8 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 167.8 |
| nav: DCL → loadEvent | 19.3 |
| webview: js entry → loader start | 4.9 |
| loader: invoke(boot) round-trip | 36.9 |
| react: boot resolved → mount effect | 283.0 |
| ws: mount effect → layout done (forced flush) | 48.1 |
| ws: layout done → frame1 start (vsync wait + sched) | 9.3 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 57.4 |
| window: inline script → painted | 532.4 |
| TTI (webview): nav start → painted | 602.8 |
| TTI (work): nav start → layout done | 593.5 |
| TTI (process, anchored): spawn → painted | 527.1 |
| main-thread: long-task time inside js_entry → painted | 249.0 |
| main-thread: long-task share of js_entry → painted (%) | 65.1 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -5.3 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.0 | load_workspace | rust |
| 0.1 | watcher_setup | rust |
| 10.0 | workspace_db_open | rust |
| 11.4 | boot_total | rust |
| 144.9 | js_entry | js |
| 149.8 | loader_start | js |
| 169.7 | fonts_ready | js |
| 186.7 | boot_resolved | js |
| 469.7 | mount_effect | js |
| 469.7 | show_resolved | js |
| 517.8 | layout_done | js |
| 517.8 | doc_visible | js |
| 517.8 | doc_unfocused | js |
| 527.1 | raf_frame1 | js |
| 527.1 | frame1_start | js |
| 527.1 | workspace_painted | js |
| 676.6 | frame1_task0 | js |
| 696.8 | frame1_task1 | js |
| 711.5 | editor_chunk_loaded | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 11.45 |
| cache_presence | 0.03 |
| load_config | 0.01 |
| load_workspace | 0.04 |
| watcher_setup | 0.09 |
| workspace_db_open | 9.97 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 172.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 4 · total 452 ms
- inside js_entry → painted: 2 tasks, 249 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +69.3 | 60.0 | window |
| task 2 | +332.5 | 56.0 | window |
| task 3 | +404.6 | 193.0 | window |
| task 4 | +608.0 | 143.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 226 ms
- loadEventEnd: 245 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
