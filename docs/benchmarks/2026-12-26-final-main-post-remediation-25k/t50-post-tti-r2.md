# Boot / TTI report

- timestamp: 2026-12-26T05:31:43.728Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.7 ms, jitter 0.0 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1
- gpu: ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2050/PCIe/SSE2, OpenGL 4.5.0)
- js heap: 36.3 MiB used / 48.8 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| shell: boot resolved → mount effect | 321.6 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |
| nav: responseEnd → js_entry (scripts fetch+eval) | 218.5 | ⚠ HIGH BOTTLENECK | Entry chunk bytes + what must parse/eval before mount |
| nav: start → responseEnd (network to HTML) | 62.2 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 280.7 |
| webview: inline script → js_entry (module graph eval) | 197.3 |
| nav: start → responseEnd (network to HTML) | 62.2 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 218.5 |
| nav: DCL → loadEvent | 6.3 |
| webview: js entry → loader start | 6.1 |
| loader: invoke(boot) round-trip | 18.7 |
| shell: boot resolved → mount effect | 321.6 |
| ws: mount effect → layout done (forced flush) | 41.2 |
| ws: layout done → frame1 start (vsync wait + sched) | 12.1 |
| ws: document unfocused at layout (1=yes) | 1.0 |
| window: shown → first painted frame | 53.3 |
| window: inline script → painted | 597.0 |
| TTI (webview): nav start → painted | 680.4 |
| TTI (work): nav start → layout done | 668.3 |
| TTI (process, anchored): spawn → painted | 602.7 |
| main-thread: long-task time inside js_entry → painted | 270.0 |
| main-thread: long-task share of js_entry → painted (%) | 67.6 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| 0.0 | load_config | rust |
| 0.1 | cache_presence | rust |
| 0.1 | load_workspace | rust |
| 0.1 | watcher_setup | rust |
| 5.7 | inline_script | js |
| 7.8 | workspace_db_open | rust |
| 8.7 | boot_total | rust |
| 203.0 | js_entry | js |
| 209.1 | loader_start | js |
| 216.0 | fonts_ready | js |
| 227.8 | boot_resolved | js |
| 549.4 | mount_effect | js |
| 549.4 | show_resolved | js |
| 590.6 | layout_done | js |
| 590.7 | doc_visible | js |
| 590.7 | doc_unfocused | js |
| 602.7 | raf_frame1 | js |
| 602.7 | frame1_start | js |
| 602.7 | workspace_painted | js |
| 611.7 | frame1_task0 | js |
| 779.1 | frame1_task1 | js |
| 801.9 | editor_chunk_loaded | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 8.75 |
| cache_presence | 0.07 |
| load_config | 0.03 |
| load_workspace | 0.10 |
| watcher_setup | 0.14 |
| workspace_db_open | 7.78 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 215.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 4 · total 533 ms
- inside js_entry → painted: 2 tasks, 270 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +81.2 | 115.0 | window |
| task 2 | +391.8 | 66.0 | window |
| task 3 | +468.9 | 204.0 | window |
| task 4 | +689.8 | 148.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 287 ms
- loadEventEnd: 293 ms
- resource timing entries: 0 (none — custom-protocol build omits resource timing; nav-timing rows above are authoritative)
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| _none_ | | | | | |
