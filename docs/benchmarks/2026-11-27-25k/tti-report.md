# Boot / TTI report

- timestamp: 2026-11-27T06:38:29.220Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot (0 notes)
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.6 ms, jitter 0.6 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1.25
- gpu: ANGLE (Intel, Mesa Intel(R) Graphics (ADL GT2), OpenGL ES 3.2)
- js heap: 117.0 MiB used / 213.5 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| nav: responseEnd → js_entry (scripts fetch+eval) | 318.5 | ⚠ HIGH BOTTLENECK | Entry chunk bytes + what must parse/eval before mount |
| nav: start → responseEnd (network to HTML) | 58.3 | WATCH | Monitor under larger vaults or cold cache |
| window: Shell committed → fonts ready | 35.8 | OK | Within acceptable target |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 376.8 |
| webview: inline script → js_entry (module graph eval) | 298.8 |
| nav: start → responseEnd (network to HTML) | 58.3 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 318.5 |
| nav: DCL → loadEvent | 253.3 |
| webview: js entry → loader start | 47.3 |
| loader: invoke(boot) round-trip | 1.0 |
| react: boot resolved → Shell committed | 360.9 |
| react: boot resolved → mount effect | 371.6 |
| window: Shell committed → first painted frame | 284.4 |
| ws: Shell committed → next task (main-thread busy?) | 53.0 |
| ws: Shell committed → frame1 start (vsync wait + sched) | 284.4 |
| ws: frame1 style+layout (forced flush) | 0.0 |
| ws: frame1 layout → painted (paint+composite) | 0.0 |
| ws: rAF frame1→2 inter-arrival | 11.8 |
| ws: rAF frame2→3 inter-arrival | 20.1 |
| ws: rAF frame3→4 inter-arrival | 83.4 |
| ws: rAF frame4→5 inter-arrival | 755.4 |
| window: shown → first painted frame | 273.7 |
| react: Shell committed → editor chunk loaded | 63.7 |
| react: Shell committed → editor committed | 419.9 |
| window: Shell committed → fonts ready | 35.8 |
| react: workspace painted → editor committed | 135.5 |
| window: inline script → painted | 992.4 |
| TTI (webview): nav start → painted | 1070.4 |
| TTI (process, anchored): spawn → painted | 982.6 |
| main-thread: long-task time inside js_entry → painted | 545.0 |
| main-thread: long-task share of js_entry → painted (%) | 78.6 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -9.8 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_header_check | rust |
| 0.0 | load_workspace | rust |
| 0.1 | watcher_setup | rust |
| 21.7 | workspace_db_open | rust |
| 22.4 | boot_total | rust |
| 289.0 | js_entry | js |
| 336.3 | loader_start | js |
| 337.3 | boot_resolved | js |
| 698.2 | shell_committed | js |
| 708.9 | mount_effect | js |
| 708.9 | show_resolved | js |
| 734.0 | fonts_ready | js |
| 751.2 | frame1_task0 | js |
| 757.8 | frame1_task1 | js |
| 761.9 | editor_chunk_loaded | js |
| 982.6 | raf_frame1 | js |
| 982.6 | frame1_start | js |
| 982.6 | frame1_layout | js |
| 982.6 | workspace_painted | js |
| 994.4 | raf_frame2 | js |
| 1014.5 | raf_frame3 | js |
| 1097.9 | raf_frame4 | js |
| 1118.1 | editor_committed | js |
| 1853.3 | raf_frame5 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 22.39 |
| cache_header_check | 0.03 |
| load_config | 0.00 |
| load_workspace | 0.04 |
| watcher_setup | 0.08 |
| workspace_db_open | 21.66 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 65.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 6 · total 1422 ms
- inside js_entry → painted: 3 tasks, 545 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +76.7 | 75.0 | window |
| task 2 | +256.7 | 139.0 | window |
| task 3 | +409.9 | 233.0 | window |
| task 4 | +646.7 | 173.0 | window |
| task 5 | +1189.1 | 732.0 | window |
| task 6 | +1921.5 | 70.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 391 ms
- loadEventEnd: 644 ms
- resource timing entries: 230
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| Xiaolai-Regular-829615148e6357d826b9242eb7fbbd1e.woff2 | css | 0 | 0 |  | 0.1 |
| CascadiaCode-Regular.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-279a7b317d12eb88de06167bd672b4b4.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-fcb0fc02dcbee4c9846b3e2508668039.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-dc6a8806fa96795d7b3be5026f989a17.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-6e066e8de2ac57ea9283adb9c24d7f0c.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-a88b72a24fb54c9f94e3b5fdaa7481c9.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-be310b9bcd4f1a43f571c46df7809174.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-b9dcf9d2e50a1eaf42fc664b50a3fd0d.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-41b173a47b57366892116a575a43e2b6.woff2 | css | 0 | 0 |  | 0.0 |
