# Boot / TTI report

- timestamp: 2026-11-27T16:43:29.532Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot (0 notes)
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.4 ms, jitter 0.4 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1.25
- gpu: ANGLE (Intel, Mesa Intel(R) Graphics (ADL GT2), OpenGL ES 3.2)
- js heap: 87.9 MiB used / 168.1 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| react: boot resolved → Shell committed | 597.0 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |
| nav: responseEnd → js_entry (scripts fetch+eval) | 473.2 | ⚠ HIGH BOTTLENECK | Entry chunk bytes + what must parse/eval before mount |
| nav: start → responseEnd (network to HTML) | 64.7 | WATCH | Monitor under larger vaults or cold cache |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 537.9 |
| webview: inline script → js_entry (module graph eval) | 455.3 |
| nav: start → responseEnd (network to HTML) | 64.7 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 473.2 |
| nav: DCL → loadEvent | 455.2 |
| webview: js entry → loader start | 55.0 |
| loader: invoke(boot) round-trip | 2.8 |
| react: boot resolved → Shell committed | 597.0 |
| react: boot resolved → mount effect | 611.6 |
| window: Shell committed → first painted frame | 148.0 |
| ws: Shell committed → next task (main-thread busy?) | 219.9 |
| ws: Shell committed → frame1 start (vsync wait + sched) | 147.9 |
| ws: frame1 style+layout (forced flush) | 0.1 |
| ws: frame1 layout → painted (paint+composite) | 0.0 |
| ws: rAF frame1→2 inter-arrival | 104.5 |
| ws: rAF frame2→3 inter-arrival | 34.6 |
| ws: rAF frame3→4 inter-arrival | 13.0 |
| ws: rAF frame4→5 inter-arrival | 369.5 |
| window: shown → first painted frame | 133.4 |
| react: Shell committed → editor chunk loaded | 303.7 |
| react: Shell committed → editor committed | 548.8 |
| window: Shell committed → fonts ready | 59.7 |
| react: workspace painted → editor committed | 400.8 |
| window: inline script → painted | 1258.1 |
| TTI (webview): nav start → painted | 1340.7 |
| TTI (process, anchored): spawn → painted | 1216.6 |
| main-thread: long-task time inside js_entry → painted | 868.0 |
| main-thread: long-task share of js_entry → painted (%) | 108.1 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| -41.5 | inline_script | js |
| 0.0 | load_config | rust |
| 0.0 | cache_header_check | rust |
| 0.1 | load_workspace | rust |
| 0.1 | watcher_setup | rust |
| 132.8 | workspace_db_open | rust |
| 133.8 | boot_total | rust |
| 413.8 | js_entry | js |
| 468.8 | loader_start | js |
| 471.6 | boot_resolved | js |
| 1068.6 | shell_committed | js |
| 1083.2 | mount_effect | js |
| 1083.2 | show_resolved | js |
| 1128.3 | fonts_ready | js |
| 1216.5 | raf_frame1 | js |
| 1216.5 | frame1_start | js |
| 1216.6 | frame1_layout | js |
| 1216.6 | workspace_painted | js |
| 1288.5 | frame1_task0 | js |
| 1321.0 | raf_frame2 | js |
| 1346.9 | frame1_task1 | js |
| 1355.6 | raf_frame3 | js |
| 1368.6 | raf_frame4 | js |
| 1372.3 | editor_chunk_loaded | js |
| 1617.4 | editor_committed | js |
| 1738.1 | raf_frame5 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 133.83 |
| cache_header_check | 0.04 |
| load_config | 0.01 |
| load_workspace | 0.07 |
| watcher_setup | 0.13 |
| workspace_db_open | 132.82 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 77.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 5 · total 1117 ms
- inside js_entry → painted: 3 tasks, 868 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +81.5 | 118.0 | window |
| task 2 | +360.2 | 190.0 | window |
| task 3 | +564.8 | 437.0 | window |
| task 4 | +1005.6 | 241.0 | window |
| task 5 | +1720.9 | 131.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 548 ms
- loadEventEnd: 1003 ms
- resource timing entries: 230
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| Xiaolai-Regular-52a84a22fd1369bffeaf21da2d6158dc.woff2 | css | 0 | 0 |  | 0.1 |
| Xiaolai-Regular-4ee10ae43505e2e0bc62656ced49c0fa.woff2 | css | 0 | 0 |  | 0.1 |
| CascadiaCode-Regular.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-279a7b317d12eb88de06167bd672b4b4.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-fcb0fc02dcbee4c9846b3e2508668039.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-dc6a8806fa96795d7b3be5026f989a17.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-6e066e8de2ac57ea9283adb9c24d7f0c.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-a88b72a24fb54c9f94e3b5fdaa7481c9.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-be310b9bcd4f1a43f571c46df7809174.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-b9dcf9d2e50a1eaf42fc664b50a3fd0d.woff2 | css | 0 | 0 |  | 0.0 |
