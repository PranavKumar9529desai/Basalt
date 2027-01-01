# Boot / TTI report

- timestamp: 2027-01-01T16:43:03.696Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.7 ms, jitter 0.1 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 27.9 MiB used / 46.5 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 519.9 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| nav: responseEnd → js_entry (scripts fetch+eval) | 159.6 | WATCH | Monitor under larger vaults or cold cache |
| shell: boot resolved → mount effect | 147.0 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 176.6 |
| webview: inline script → js_entry (module graph eval) | 143.1 |
| nav: start → responseEnd (network to HTML) | 17.0 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 159.6 |
| nav: DCL → loadEvent | 13.3 |
| webview: js entry → loader start | 4.4 |
| loader: invoke(boot) round-trip | 27.6 |
| shell: boot resolved → mount effect | 147.0 |
| ws: mount effect → layout done (forced flush) | 53.8 |
| ws: layout done → frame1 start (vsync wait + sched) | 519.9 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 573.7 |
| window: inline script → painted | 895.8 |
| TTI (webview): nav start → painted | 929.3 |
| TTI (work): nav start → layout done | 409.4 |
| TTI (process, anchored): spawn → painted | 859.5 |
| main-thread: long-task time inside js_entry → painted | 397.0 |
| main-thread: long-task share of js_entry → painted (%) | 52.7 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -36.3 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 24.2 | workspace_db_open | rust |
| 24.9 | boot_total | rust |
| 106.8 | js_entry | js |
| 111.2 | loader_start | js |
| 135.2 | fonts_ready | js |
| 138.8 | boot_resolved | js |
| 285.8 | mount_effect | js |
| 285.8 | show_resolved | js |
| 339.6 | layout_done | js |
| 339.6 | doc_visible | js |
| 339.6 | doc_unfocused | js |
| 537.7 | frame1_task0 | js |
| 538.4 | frame1_task1 | js |
| 859.5 | raf_frame1 | js |
| 859.5 | frame1_start | js |
| 859.5 | workspace_painted | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 24.93 |
| cache_presence | 0.05 |
| load_config | 0.01 |
| watcher_setup | 0.10 |
| workspace_db_open | 24.22 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 135.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 3 · total 494 ms
- inside js_entry → painted: 2 tasks, 397 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +32.0 | 97.0 | window |
| task 2 | +260.0 | 333.0 | window |
| task 3 | +612.8 | 64.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 181 ms
- loadEventEnd: 195 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
