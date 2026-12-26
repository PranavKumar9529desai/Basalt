# Boot / TTI report

- timestamp: 2026-12-26T03:49:52.146Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.6 ms, jitter 0.1 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 38.0 MiB used / 47.4 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| ws: layout done → frame1 start (vsync wait + sched) | 466.8 | ⚠ HIGH BOTTLENECK | No compositor frame: window hidden, off-workspace or occluded |
| shell: boot resolved → mount effect | 266.3 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |
| nav: responseEnd → js_entry (scripts fetch+eval) | 143.7 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 205.2 |
| webview: inline script → js_entry (module graph eval) | 128.9 |
| nav: start → responseEnd (network to HTML) | 61.5 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 143.7 |
| nav: DCL → loadEvent | 5.1 |
| webview: js entry → loader start | 3.1 |
| loader: invoke(boot) round-trip | 33.6 |
| shell: boot resolved → mount effect | 266.3 |
| ws: mount effect → layout done (forced flush) | 56.0 |
| ws: layout done → frame1 start (vsync wait + sched) | 466.8 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 522.8 |
| window: inline script → painted | 954.7 |
| TTI (webview): nav start → painted | 1031.0 |
| TTI (work): nav start → layout done | 564.2 |
| TTI (process, anchored): spawn → painted | 932.7 |
| main-thread: long-task time inside js_entry → painted | 354.0 |
| main-thread: long-task share of js_entry → painted (%) | 42.9 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -22.0 | inline_script | js |
| 0.0 | load_workspace | rust |
| 0.1 | cache_presence | rust |
| 0.2 | watcher_setup | rust |
| 0.5 | load_config | rust |
| 11.3 | workspace_db_open | rust |
| 13.6 | boot_total | rust |
| 106.9 | js_entry | js |
| 110.0 | loader_start | js |
| 121.8 | fonts_ready | js |
| 143.6 | boot_resolved | js |
| 409.9 | mount_effect | js |
| 409.9 | show_resolved | js |
| 465.9 | layout_done | js |
| 465.9 | doc_visible | js |
| 465.9 | doc_unfocused | js |
| 479.4 | frame1_task0 | js |
| 638.3 | frame1_task1 | js |
| 932.7 | raf_frame1 | js |
| 932.7 | frame1_start | js |
| 932.7 | workspace_painted | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 13.59 |
| cache_presence | 0.05 |
| load_config | 0.52 |
| load_workspace | 0.02 |
| watcher_setup | 0.16 |
| workspace_db_open | 11.29 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 126.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 354 ms
- inside js_entry → painted: 2 tasks, 354 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +370.3 | 199.0 | window |
| task 2 | +578.0 | 155.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 208 ms
- loadEventEnd: 214 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
