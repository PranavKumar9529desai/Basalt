# Editor deep benchmark — full extension stack

- timestamp: 2026-12-26T05:38:18.593Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 7.90 | 9.80 | 9.80 | 16.40 | 20.00 | 20.00 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 5.70 | 6.60 | 6.60 | 16.60 | 17.30 | 17.30 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 6.30 | 8.80 | 8.80 | 16.60 | 23.00 | 23.00 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 4.50 | 7.70 | 7.70 | 16.70 | 17.50 | 17.50 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 6.30 | 8.90 | 8.90 | 16.60 | 17.10 | 17.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 9.80 | 19.20 | 19.20 | 31.20 | 60.20 | 60.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 10.80 | 24.90 | 24.90 | 28.90 | 126.30 | 126.30 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 7.00 | 21.60 | 21.60 | 18.30 | 101.40 | 101.40 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 7.30 | 31.60 | 31.60 | 20.00 | 56.40 | 56.40 | 0 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.20 | 134.0 | 24.93 | 123.5 | 14482 | 13.40 | 0.00 | 20.40 | 0.00 | 1.000 | 6.47 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.13 | 111.1 | 22.67 | 98.6 | 12132 | 13.60 | 0.00 | 20.40 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.13 | 112.2 | 22.67 | 97.5 | 11936 | 13.60 | 0.00 | 20.40 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.13 | 141.7 | 26.07 | 134.9 | 15886 | 12.47 | 0.00 | 18.13 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.13 | 121.3 | 23.80 | 114.5 | 13447 | 12.47 | 0.00 | 19.27 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 1.53 | 266.6 | 54.13 | 242.3 | 35856 | 29.60 | 8.27 | 32.80 | 9.20 | 0.721 | 20.60 (16/0/0) |
| heavy-mixed | prose-type | 1024 | 1.33 | 128.6 | 24.00 | 125.7 | 15201 | 12.13 | 1.00 | 16.73 | 0.00 | 0.918 | 8.33 (1/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.33 | 139.1 | 26.20 | 135.9 | 15950 | 13.33 | 0.87 | 16.53 | 0.00 | 0.935 | 8.00 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.00 | 108.7 | 22.20 | 107.0 | 13414 | 11.60 | 0.40 | 14.80 | 0.00 | 0.966 | 6.73 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 11421.5 | 38 | 79.9 |
| heavy-mixed | widget-adjacent | 10 | -3065.4 | -2 | 24.1 |
| heavy-mixed | delete-burst | 10 | -1348.8 | 5 | 21.4 |
| heavy-mixed | prose-type | 100 | -994.8 | -5 | 62.5 |
| heavy-mixed | widget-adjacent | 100 | 11253.3 | 40 | 58.9 |
| heavy-mixed | delete-burst | 100 | 27660.9 | -42 | 43.8 |
| heavy-mixed | prose-type | 1024 | 9273.7 | 868 | 66.5 |
| heavy-mixed | widget-adjacent | 1024 | 34374.6 | 588 | 57.5 |
| heavy-mixed | delete-burst | 1024 | -37900.6 | 568 | 61.5 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | table-block | 32 | 5 | 0 | 1 | 1 | 2.70 | 0.540 |
| heavy-mixed | delete-burst | 100 | dql | 31 | 8 | 0 | 45 | 0 | 1.80 | 0.225 |
| heavy-mixed | delete-burst | 100 | media | 26 | 4 | 0 | 4 | -1 | 1.30 | 0.325 |
| heavy-mixed | delete-burst | 100 | tasks | 36 | 5 | 0 | 2 | 0 | 0.70 | 0.140 |
| heavy-mixed | delete-burst | 100 | mermaid | 36 | 5 | 0 | 0 | 0 | 0.60 | 0.120 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@100KB: median = 31.20ms; p95 = max (nearest-rank at n=15); raw max = 60.20ms
  - heavy-mixed/prose-type@1024KB: median = 28.90ms; p95 = max (nearest-rank at n=15); raw max = 126.30ms
  - heavy-mixed/delete-burst@1024KB: median = 20.00ms; p95 = max (nearest-rank at n=15); raw max = 56.40ms
  - heavy-mixed/widget-adjacent@1024KB: median = 18.30ms; p95 = max (nearest-rank at n=15); raw max = 101.40ms
  - heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = max (nearest-rank at n=15); raw max = 17.50ms
  - heavy-mixed/widget-adjacent@10KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 17.30ms
  - heavy-mixed/widget-adjacent@100KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 17.10ms
  - heavy-mixed/delete-burst@10KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 23.00ms
  - heavy-mixed/prose-type@10KB: median = 16.40ms; p95 = max (nearest-rank at n=15); raw max = 20.00ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-26T05:38:18.593Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = synchronous interaction commit only, before deferred effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 16.40 | 16.40 | 20.00 | 20.00 | dispatch p95=9.80ms, frame p95=20.00ms, builds/key=1.20, ranges/key=134.0, docBytes/key=14482, measures/key=6.47 |
| heavy-mixed:10KB | widget-adjacent | 15 | 16.60 | 16.60 | 17.30 | 17.30 | dispatch p95=6.60ms, frame p95=17.30ms, builds/key=1.13, ranges/key=111.1, docBytes/key=12132, measures/key=6.07 |
| heavy-mixed:10KB | delete-burst | 15 | 16.60 | 16.60 | 23.00 | 23.00 | dispatch p95=8.80ms, frame p95=23.00ms, builds/key=1.13, ranges/key=112.2, docBytes/key=11936, measures/key=6.13 |
| heavy-mixed:100KB | prose-type | 15 | 16.70 | 16.70 | 17.50 | 17.50 | dispatch p95=7.70ms, frame p95=17.50ms, builds/key=1.13, ranges/key=141.7, docBytes/key=15886, measures/key=6.13 |
| heavy-mixed:100KB | widget-adjacent | 15 | 16.60 | 16.60 | 17.10 | 17.10 | dispatch p95=8.90ms, frame p95=17.10ms, builds/key=1.13, ranges/key=121.3, docBytes/key=13447, measures/key=6.13 |
| heavy-mixed:100KB | delete-burst | 15 | 31.20 | 31.20 | 60.20 | 60.20 | dispatch p95=19.20ms, frame p95=60.20ms, builds/key=1.53, ranges/key=266.6, docBytes/key=35856, measures/key=20.60 |
| heavy-mixed:1MB | prose-type | 15 | 28.90 | 28.90 | 126.30 | 126.30 | dispatch p95=24.90ms, frame p95=126.30ms, builds/key=1.33, ranges/key=128.6, docBytes/key=15201, measures/key=8.33 |
| heavy-mixed:1MB | widget-adjacent | 15 | 18.30 | 18.30 | 101.40 | 101.40 | dispatch p95=21.60ms, frame p95=101.40ms, builds/key=1.33, ranges/key=139.1, docBytes/key=15950, measures/key=8.00 |
| heavy-mixed:1MB | delete-burst | 15 | 20.00 | 20.00 | 56.40 | 56.40 | dispatch p95=31.60ms, frame p95=56.40ms, builds/key=1.00, ranges/key=108.7, docBytes/key=13414, measures/key=6.73 |
