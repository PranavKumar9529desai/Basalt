# Boot / TTI report

- timestamp: 2027-01-01T16:45:28.671Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 0.4 ms, jitter 0.6 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 32.8 MiB used / 50.0 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 434.8 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| nav: responseEnd → js_entry (scripts fetch+eval) | 135.6 | WATCH | Monitor under larger vaults or cold cache |
| loader: invoke(boot) round-trip | 96.8 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 146.3 |
| webview: inline script → js_entry (module graph eval) | 110.0 |
| nav: start → responseEnd (network to HTML) | 10.7 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 135.6 |
| nav: DCL → loadEvent | 18.8 |
| webview: js entry → loader start | 6.6 |
| loader: invoke(boot) round-trip | 96.8 |
| shell: boot resolved → mount effect | 34.3 |
| ws: mount effect → layout done (forced flush) | 20.5 |
| ws: layout done → frame1 start (vsync wait + sched) | 434.8 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 455.3 |
| window: inline script → painted | 703.0 |
| TTI (webview): nav start → painted | 739.3 |
| TTI (work): nav start → layout done | 304.5 |
| TTI (process, anchored): spawn → painted | 676.7 |
| main-thread: long-task time inside js_entry → painted | 182.0 |
| main-thread: long-task share of js_entry → painted (%) | 30.7 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -26.3 | inline_script | js |
| 0.0 | load_config | rust |
| 0.1 | cache_presence | rust |
| 0.2 | watcher_setup | rust |
| 54.8 | workspace_db_open | rust |
| 55.9 | boot_total | rust |
| 83.7 | js_entry | js |
| 90.3 | loader_start | js |
| 125.6 | fonts_ready | js |
| 187.1 | boot_resolved | js |
| 221.4 | mount_effect | js |
| 221.4 | show_resolved | js |
| 241.9 | layout_done | js |
| 241.9 | doc_visible | js |
| 242.0 | doc_unfocused | js |
| 381.8 | frame1_task0 | js |
| 382.3 | frame1_task1 | js |
| 676.7 | raf_frame1 | js |
| 676.7 | frame1_start | js |
| 676.7 | workspace_painted | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 55.87 |
| cache_presence | 0.07 |
| load_config | 0.01 |
| watcher_setup | 0.22 |
| workspace_db_open | 54.80 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 125.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 182 ms
- inside js_entry → painted: 2 tasks, 182 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +253.1 | 52.0 | window |
| task 2 | +310.3 | 130.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 153 ms
- loadEventEnd: 172 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
