# Boot / TTI report

- timestamp: 2026-11-27T12:05:10.463Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- build: bench (VITE_BENCH=1, prod-minified)
- vault status: cold_boot (0 notes)
- target: <800 ms (AGENTS §6) — BOTH clocks are reported: webview
  nav→paint (JS only) and process spawn→paint (what launch feels like)
- single launch, not a distribution — a p95 needs N cold starts
- clock: residual 1.9 ms, jitter 0.2 ms → cross-domain rows valid
- exec → run(): n/a
- machine: 16 threads, dpr 1.25
- gpu: ANGLE (Intel, Mesa Intel(R) Graphics (ADL GT2), OpenGL ES 3.2)
- js heap: 82.4 MiB used / 164.9 MiB allocated (limit: 4192 MiB)

## Critical Path & Actionable Bottlenecks

Single-segment webview rows only — composite rows that contain another
row are excluded, because they re-label work counted below.

| Critical Phase | Duration (ms) | Status | Guidance |
|---|---|---|---|
| react: boot resolved → Shell committed | 1119.6 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |
| nav: responseEnd → js_entry (scripts fetch+eval) | 918.3 | ⚠ HIGH BOTTLENECK | Entry chunk bytes + what must parse/eval before mount |
| window: Shell committed → fonts ready | 491.0 | ⚠ HIGH BOTTLENECK | Review CPU overhead in this critical window |

## End-to-end breakdown

| phase | ms |
|---|---|
| webview: nav → js_entry (fetch + eval) | 1358.4 |
| webview: inline script → js_entry (module graph eval) | 883.2 |
| nav: start → responseEnd (network to HTML) | 440.1 |
| nav: responseEnd → js_entry (scripts fetch+eval) | 918.3 |
| nav: DCL → loadEvent | 627.0 |
| webview: js entry → loader start | 59.5 |
| loader: invoke(boot) round-trip | 1.9 |
| react: boot resolved → Shell committed | 1119.6 |
| react: boot resolved → mount effect | 1151.1 |
| window: Shell committed → first painted frame | 861.8 |
| ws: Shell committed → next task (main-thread busy?) | 963.7 |
| ws: Shell committed → frame1 start (vsync wait + sched) | 861.2 |
| ws: frame1 style+layout (forced flush) | 0.5 |
| ws: frame1 layout → painted (paint+composite) | 0.1 |
| ws: rAF frame1→2 inter-arrival | 162.5 |
| ws: rAF frame2→3 inter-arrival | 193.8 |
| ws: rAF frame3→4 inter-arrival | 682.6 |
| ws: rAF frame4→5 inter-arrival | 283.9 |
| window: shown → first painted frame | 830.3 |
| window: Shell committed → fonts ready | 491.0 |
| window: inline script → painted | 2926.0 |
| TTI (webview): nav start → painted | 3401.2 |
| TTI (process, anchored): spawn → painted | 2931.3 |
| main-thread: long-task time inside js_entry → painted | 2082.0 |
| main-thread: long-task share of js_entry → painted (%) | 101.9 |

## Spawn timeline (one clock, both domains)

Anchored with `get_clock_anchor`; `spawn` = ms since exec-side process
start (`PROCESS_START` + procfs exec gap). Overlaps are real here.

| spawn ms | mark | source |
|---|---|---|
| 0.0 | load_config | rust |
| 0.0 | load_workspace | rust |
| 0.1 | cache_header_check | rust |
| 0.2 | watcher_setup | rust |
| 5.3 | inline_script | js |
| 22.3 | workspace_db_open | rust |
| 24.5 | boot_total | rust |
| 888.5 | js_entry | js |
| 948.0 | loader_start | js |
| 949.9 | boot_resolved | js |
| 2069.5 | shell_committed | js |
| 2101.0 | mount_effect | js |
| 2101.0 | show_resolved | js |
| 2560.5 | fonts_ready | js |
| 2930.5 | raf_frame1 | js |
| 2930.7 | frame1_start | js |
| 2931.2 | frame1_layout | js |
| 2931.3 | workspace_painted | js |
| 3033.2 | frame1_task0 | js |
| 3093.0 | raf_frame2 | js |
| 3202.0 | frame1_task1 | js |
| 3286.8 | raf_frame3 | js |
| 3969.4 | raf_frame4 | js |
| 4253.3 | raf_frame5 | js |

## Rust boot phases (from BootResult.timings)

`setup_*` / `page_load_*` / `window_*` are spawn-relative (since PROCESS_START);
other `rust:*` rows are phase durations. Gaps in End-to-end are the actionable split.

| phase | ms |
|---|---|
| boot_total | 24.49 |
| cache_header_check | 0.07 |
| load_config | 0.01 |
| load_workspace | 0.02 |
| watcher_setup | 0.19 |
| workspace_db_open | 22.28 |

| process_to_invoke (spawn→boot invoke) | ms |
|---|---|
| process_to_invoke | 278.00 |
| tree_rows_omitted (slim boot) | 0 rows |

## Main-Thread Long Tasks during Boot (>50ms)

- tasks: 8 · total 2654 ms
- inside js_entry → painted: 4 tasks, 2082 ms

| task # | start offset (ms) | duration (ms) | attribution |
|---|---|---|---|
| task 1 | +473.4 | 268.0 | window |
| task 2 | +1102.9 | 276.0 | window |
| task 3 | +1393.7 | 606.0 | window |
| task 4 | +2008.0 | 1008.0 | window |
| task 5 | +3255.1 | 192.0 | window |
| task 6 | +3552.6 | 54.0 | window |
| task 7 | +4009.4 | 138.0 | window |
| task 8 | +4234.2 | 112.0 | window |

## Navigation & top resources

- domContentLoadedEventEnd: 1375 ms
- loadEventEnd: 2002 ms
- resource timing entries: 230
- script bytes before paint: 0 KiB decoded
- delivery: cache 0 · network 0 · unknown 0

| resource | type | decoded KiB | transfer KiB | delivery | duration ms |
|---|---|---|---|---|---|
| CascadiaCode-Regular.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-279a7b317d12eb88de06167bd672b4b4.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-fcb0fc02dcbee4c9846b3e2508668039.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-dc6a8806fa96795d7b3be5026f989a17.woff2 | css | 0 | 0 |  | 0.0 |
| ComicShanns-Regular-6e066e8de2ac57ea9283adb9c24d7f0c.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-a88b72a24fb54c9f94e3b5fdaa7481c9.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-be310b9bcd4f1a43f571c46df7809174.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-b9dcf9d2e50a1eaf42fc664b50a3fd0d.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-41b173a47b57366892116a575a43e2b6.woff2 | css | 0 | 0 |  | 0.0 |
| Excalifont-Regular-3f2c5db56cc93c5a6873b1361d730c16.woff2 | css | 0 | 0 |  | 0.0 |
