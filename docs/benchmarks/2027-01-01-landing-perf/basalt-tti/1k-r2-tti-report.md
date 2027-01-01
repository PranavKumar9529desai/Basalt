# Boot / TTI report

- timestamp: 2027-01-01T17:14:28.069Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 0.7 ms, jitter 0.9 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 17.7 MiB used / 25.3 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| nav: responseEnd → js_entry (scripts fetch+eval) | 180.0 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 58.9 | WATCH | Monitor under larger vaults or cold cache |
| loader: invoke(boot) round-trip | 32.5 | OK | Within acceptable target |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 193.4 |
| webview: inline script → js_entry (module graph eval) | 159.6 |
| nav: start → responseEnd (network to HTML) | 13.4 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 180.0 |
| nav: DCL → loadEvent | 17.3 |
| webview: js entry → loader start | 5.2 |
| loader: invoke(boot) round-trip | 32.5 |
| shell: boot resolved → mount effect | 58.9 |
| ws: mount effect → layout done (forced flush) | 21.1 |
| ws: layout done → frame1 start (vsync wait + sched) | 28.7 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 49.8 |
| window: inline script → painted | 306.0 |
| TTI (webview): nav start → painted | 339.8 |
| TTI (work): nav start → layout done | 311.1 |
| TTI (process, anchored): spawn → painted | 281.5 |
| main-thread: long-task time inside js_entry → painted | 71.0 |
| main-thread: long-task share of js_entry → painted (%) | 48.5 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -24.5 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 21.0 | workspace_db_open | rust |
| 21.6 | boot_total | rust |
| 135.1 | js_entry | js |
| 140.3 | loader_start | js |
| 169.4 | fonts_ready | js |
| 172.8 | boot_resolved | js |
| 231.7 | mount_effect | js |
| 231.7 | show_resolved | js |
| 252.8 | layout_done | js |
| 252.8 | doc_visible | js |
| 252.8 | doc_unfocused | js |
| 281.5 | raf_frame1 | js |
| 281.5 | frame1_start | js |
| 281.5 | workspace_painted | js |
| 311.9 | frame1_task0 | js |
| 318.7 | frame1_task1 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 21.61 |
| cache_presence | 0.03 |
| load_config | 0.01 |
| watcher_setup | 0.09 |
| workspace_db_open | 21.00 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 169.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 156 ms
- inside js_entry → painted: 1 tasks, 71 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +32.8 | 85.0 | window |
| task 2 | +262.5 | 71.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 199 ms
- loadEventEnd: 216 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
