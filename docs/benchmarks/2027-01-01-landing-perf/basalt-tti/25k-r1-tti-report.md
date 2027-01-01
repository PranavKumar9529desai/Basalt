# Boot / TTI report

- timestamp: 2027-01-01T16:39:11.814Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.4 ms, jitter 0.2 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 23.8 MiB used / 42.5 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 1027.9 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| nav: responseEnd → js_entry (scripts fetch+eval) | 181.7 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 156.0 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 197.2 |
| webview: inline script → js_entry (module graph eval) | 66.5 |
| nav: start → responseEnd (network to HTML) | 15.5 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 181.7 |
| nav: DCL → loadEvent | 18.4 |
| webview: js entry → loader start | 7.5 |
| loader: invoke(boot) round-trip | 41.2 |
| shell: boot resolved → mount effect | 156.0 |
| ws: mount effect → layout done (forced flush) | 36.0 |
| ws: layout done → frame1 start (vsync wait + sched) | 1027.9 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 1063.9 |
| window: inline script → painted | 1335.1 |
| TTI (webview): nav start → painted | 1465.8 |
| TTI (work): nav start → layout done | 437.9 |
| TTI (process, anchored): spawn → painted | 1365.7 |
| main-thread: long-task time inside js_entry → painted | 760.0 |
| main-thread: long-task share of js_entry → painted (%) | 59.9 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 29.3 | workspace_db_open | rust |
| 30.6 | inline_script | js |
| 32.4 | boot_total | rust |
| 97.1 | js_entry | js |
| 104.6 | loader_start | js |
| 141.2 | fonts_ready | js |
| 145.8 | boot_resolved | js |
| 301.8 | mount_effect | js |
| 301.8 | show_resolved | js |
| 337.8 | layout_done | js |
| 337.8 | doc_visible | js |
| 337.8 | doc_unfocused | js |
| 714.2 | frame1_task0 | js |
| 722.8 | frame1_task1 | js |
| 1365.7 | raf_frame1 | js |
| 1365.7 | frame1_start | js |
| 1365.7 | workspace_painted | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 32.41 |
| cache_presence | 0.04 |
| load_config | 0.01 |
| watcher_setup | 0.09 |
| workspace_db_open | 29.33 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 142.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 4 · total 760 ms
- inside js_entry → painted: 4 tasks, 760 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +151.2 | 57.0 | window |
| task 2 | +310.1 | 469.0 | window |
| task 3 | +853.0 | 177.0 | window |
| task 4 | +1066.3 | 57.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 205 ms
- loadEventEnd: 223 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
