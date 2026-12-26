# Boot / TTI report

- timestamp: 2026-12-26T03:50:11.572Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 2.3 ms, jitter 0.0 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 34.3 MiB used / 49.2 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| shell: boot resolved → mount effect | 303.6 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |
| nav: responseEnd → js_entry (scripts fetch+eval) | 202.9 | ⚠ HIGH BOTTLENECK | Entry chunk bytes + what must parse/eval before mount |
| ws: mount effect → layout done (forced flush) | 59.9 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 256.5 |
| webview: inline script → js_entry (module graph eval) | 186.2 |
| nav: start → responseEnd (network to HTML) | 53.6 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 202.9 |
| nav: DCL → loadEvent | 6.0 |
| webview: js entry → loader start | 6.1 |
| loader: invoke(boot) round-trip | 16.2 |
| shell: boot resolved → mount effect | 303.6 |
| ws: mount effect → layout done (forced flush) | 59.9 |
| ws: layout done → frame1 start (vsync wait + sched) | 10.5 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 70.4 |
| window: inline script → painted | 582.5 |
| TTI (webview): nav start → painted | 652.8 |
| TTI (work): nav start → layout done | 642.3 |
| TTI (process, anchored): spawn → painted | 578.9 |
| main-thread: long-task time inside js_entry → painted | 288.0 |
| main-thread: long-task share of js_entry → painted (%) | 72.7 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -3.6 | inline_script | js |
| 0.1 | cache_presence | rust |
| 0.1 | load_workspace | rust |
| 0.1 | watcher_setup | rust |
| 0.6 | load_config | rust |
| 6.3 | workspace_db_open | rust |
| 8.4 | boot_total | rust |
| 182.6 | js_entry | js |
| 188.7 | loader_start | js |
| 195.7 | fonts_ready | js |
| 204.9 | boot_resolved | js |
| 508.5 | mount_effect | js |
| 508.5 | show_resolved | js |
| 568.4 | layout_done | js |
| 568.4 | doc_visible | js |
| 568.4 | doc_unfocused | js |
| 578.9 | raf_frame1 | js |
| 578.9 | frame1_start | js |
| 578.9 | workspace_painted | js |
| 758.6 | frame1_task0 | js |
| 764.4 | frame1_task1 | js |
| 778.6 | editor_chunk_loaded | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 8.43 |
| cache_presence | 0.05 |
| load_config | 0.58 |
| load_workspace | 0.07 |
| watcher_setup | 0.14 |
| workspace_db_open | 6.29 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 192.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 4 · total 509 ms
- inside js_entry → painted: 2 tasks, 288 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +69.4 | 77.0 | window |
| task 2 | +357.0 | 62.0 | window |
| task 3 | +420.1 | 226.0 | window |
| task 4 | +668.5 | 144.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 263 ms
- loadEventEnd: 269 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
