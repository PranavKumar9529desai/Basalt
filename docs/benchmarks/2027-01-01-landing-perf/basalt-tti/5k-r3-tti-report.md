# Boot / TTI report

- timestamp: 2027-01-01T17:15:45.962Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.12.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.1 ms, jitter 0.8 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 18.4 MiB used / 26.0 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| nav: responseEnd → js_entry (scripts fetch+eval) | 205.6 | ⚠ HIGH BOTTLENECK | Entry chunk bytes + what must parse/eval before mount |
| shell: boot resolved → mount effect | 85.6 | WATCH | Monitor under larger vaults or cold cache |
| loader: invoke(boot) round-trip | 59.4 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 222.4 |
| webview: inline script → js_entry (module graph eval) | 184.6 |
| nav: start → responseEnd (network to HTML) | 16.8 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 205.6 |
| nav: DCL → loadEvent | 15.5 |
| webview: js entry → loader start | 6.8 |
| loader: invoke(boot) round-trip | 59.4 |
| shell: boot resolved → mount effect | 85.6 |
| ws: mount effect → layout done (forced flush) | 21.9 |
| ws: layout done → frame1 start (vsync wait + sched) | 40.0 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 62.0 |
| window: inline script → painted | 398.4 |
| TTI (webview): nav start → painted | 436.2 |
| TTI (work): nav start → layout done | 396.1 |
| TTI (process, anchored): spawn → painted | 366.8 |
| main-thread: long-task time inside js_entry → painted | 109.0 |
| main-thread: long-task share of js_entry → painted (%) | 51.0 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -31.6 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_presence | rust |
| 0.1 | watcher_setup | rust |
| 20.0 | workspace_db_open | rust |
| 20.9 | boot_total | rust |
| 153.0 | js_entry | js |
| 159.8 | loader_start | js |
| 188.1 | fonts_ready | js |
| 219.2 | boot_resolved | js |
| 304.8 | mount_effect | js |
| 304.8 | show_resolved | js |
| 326.7 | layout_done | js |
| 326.8 | doc_visible | js |
| 326.8 | doc_unfocused | js |
| 366.7 | raf_frame1 | js |
| 366.7 | frame1_start | js |
| 366.8 | workspace_painted | js |
| 377.5 | frame1_task0 | js |
| 381.5 | frame1_task1 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 20.89 |
| cache_presence | 0.04 |
| load_config | 0.01 |
| watcher_setup | 0.10 |
| workspace_db_open | 19.98 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 187.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 2 · total 219 ms
- inside js_entry → painted: 1 tasks, 109 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +36.5 | 110.0 | window |
| task 2 | +323.5 | 109.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 230 ms
- loadEventEnd: 245 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
