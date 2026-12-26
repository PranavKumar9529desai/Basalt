# Editor deep benchmark — full extension stack

- timestamp: 2026-12-26T03:51:49.189Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 11.50 | 25.10 | 25.10 | 18.20 | 40.60 | 40.60 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 7.80 | 10.70 | 10.70 | 16.80 | 17.10 | 17.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 8.50 | 10.80 | 10.80 | 16.40 | 17.70 | 17.70 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 6.60 | 10.60 | 10.60 | 16.40 | 17.80 | 17.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 10.70 | 46.60 | 46.60 | 17.30 | 71.60 | 71.60 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 11.80 | 26.20 | 26.20 | 23.90 | 62.80 | 62.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 9.00 | 32.90 | 32.90 | 25.20 | 73.20 | 73.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 8.00 | 24.70 | 24.70 | 19.20 | 61.50 | 61.50 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 10.30 | 19.50 | 19.50 | 27.80 | 190.70 | 190.70 | 0 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.20 | 136.5 | 25.33 | 124.9 | 14518 | 13.60 | 0.00 | 20.60 | 0.00 | 1.000 | 6.40 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.13 | 111.1 | 22.67 | 98.6 | 12132 | 13.60 | 0.00 | 20.40 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.13 | 112.2 | 22.67 | 97.5 | 11936 | 13.60 | 0.00 | 20.40 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.13 | 141.7 | 26.07 | 134.9 | 15887 | 12.47 | 0.00 | 18.13 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.00 | 107.0 | 21.00 | 101.0 | 11865 | 11.00 | 0.00 | 17.00 | 0.00 | 1.000 | 5.93 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 1.27 | 138.4 | 27.40 | 121.1 | 21286 | 15.13 | 3.60 | 17.33 | 7.07 | 0.762 | 13.07 (2/0/0) |
| heavy-mixed | prose-type | 1024 | 1.27 | 123.9 | 24.40 | 118.7 | 14518 | 12.27 | 0.00 | 15.87 | 0.00 | 1.000 | 6.73 (0/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.00 | 113.0 | 23.00 | 111.0 | 13692 | 12.00 | 0.00 | 16.00 | 0.00 | 1.000 | 6.27 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.40 | 83.3 | 14.67 | 84.6 | 12968 | 8.00 | 2.53 | 8.53 | 6.20 | 0.683 | 15.07 (5/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1663.5 | 38 | 93.6 |
| heavy-mixed | widget-adjacent | 10 | 9584.6 | -2 | 28.0 |
| heavy-mixed | delete-burst | 10 | 10987.7 | 5 | 29.7 |
| heavy-mixed | prose-type | 100 | 643.7 | -7 | 55.9 |
| heavy-mixed | widget-adjacent | 100 | 2400.0 | -2 | 52.9 |
| heavy-mixed | delete-burst | 100 | 19442.4 | -110 | 45.3 |
| heavy-mixed | prose-type | 1024 | 24906.1 | 548 | 73.8 |
| heavy-mixed | widget-adjacent | 1024 | 19539.6 | 588 | 69.9 |
| heavy-mixed | delete-burst | 1024 | 16440.3 | 221 | 63.2 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 1024 | table-block | 20 | 15 | 0 | 93 | 0 | 16.60 | 1.107 |
| heavy-mixed | delete-burst | 100 | dql | 30 | 13 | 0 | 78 | 1 | 3.80 | 0.292 |
| heavy-mixed | delete-burst | 100 | table-block | 30 | 4 | 0 | 0 | 1 | 2.60 | 0.650 |
| heavy-mixed | delete-burst | 100 | media | 20 | 5 | 0 | 1 | 1 | 1.80 | 0.360 |
| heavy-mixed | delete-burst | 1024 | media | 17 | 7 | 0 | 0 | 1 | 1.70 | 0.243 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@1024KB: median = 27.80ms; p95 = max (nearest-rank at n=15); raw max = 190.70ms
  - heavy-mixed/prose-type@1024KB: median = 25.20ms; p95 = max (nearest-rank at n=15); raw max = 73.20ms
  - heavy-mixed/delete-burst@100KB: median = 23.90ms; p95 = max (nearest-rank at n=15); raw max = 62.80ms
  - heavy-mixed/widget-adjacent@1024KB: median = 19.20ms; p95 = max (nearest-rank at n=15); raw max = 61.50ms
  - heavy-mixed/prose-type@10KB: median = 18.20ms; p95 = max (nearest-rank at n=15); raw max = 40.60ms
  - heavy-mixed/widget-adjacent@100KB: median = 17.30ms; p95 = max (nearest-rank at n=15); raw max = 71.60ms
  - heavy-mixed/widget-adjacent@10KB: median = 16.80ms; p95 = max (nearest-rank at n=15); raw max = 17.10ms
  - heavy-mixed/delete-burst@10KB: median = 16.40ms; p95 = max (nearest-rank at n=15); raw max = 17.70ms
  - heavy-mixed/prose-type@100KB: median = 16.40ms; p95 = max (nearest-rank at n=15); raw max = 17.80ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-26T03:51:49.190Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = synchronous interaction commit only, before deferred effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 18.20 | 18.20 | 40.60 | 40.60 | dispatch p95=25.10ms, frame p95=40.60ms, builds/key=1.20, ranges/key=136.5, docBytes/key=14518, measures/key=6.40 |
| heavy-mixed:10KB | widget-adjacent | 15 | 16.80 | 16.80 | 17.10 | 17.10 | dispatch p95=10.70ms, frame p95=17.10ms, builds/key=1.13, ranges/key=111.1, docBytes/key=12132, measures/key=6.07 |
| heavy-mixed:10KB | delete-burst | 15 | 16.40 | 16.40 | 17.70 | 17.70 | dispatch p95=10.80ms, frame p95=17.70ms, builds/key=1.13, ranges/key=112.2, docBytes/key=11936, measures/key=6.13 |
| heavy-mixed:100KB | prose-type | 15 | 16.40 | 16.40 | 17.80 | 17.80 | dispatch p95=10.60ms, frame p95=17.80ms, builds/key=1.13, ranges/key=141.7, docBytes/key=15887, measures/key=6.13 |
| heavy-mixed:100KB | widget-adjacent | 15 | 17.30 | 17.30 | 71.60 | 71.60 | dispatch p95=46.60ms, frame p95=71.60ms, builds/key=1.00, ranges/key=107.0, docBytes/key=11865, measures/key=5.93 |
| heavy-mixed:100KB | delete-burst | 15 | 23.90 | 23.90 | 62.80 | 62.80 | dispatch p95=26.20ms, frame p95=62.80ms, builds/key=1.27, ranges/key=138.4, docBytes/key=21286, measures/key=13.07 |
| heavy-mixed:1MB | prose-type | 15 | 25.20 | 25.20 | 73.20 | 73.20 | dispatch p95=32.90ms, frame p95=73.20ms, builds/key=1.27, ranges/key=123.9, docBytes/key=14518, measures/key=6.73 |
| heavy-mixed:1MB | widget-adjacent | 15 | 19.20 | 19.20 | 61.50 | 61.50 | dispatch p95=24.70ms, frame p95=61.50ms, builds/key=1.00, ranges/key=113.0, docBytes/key=13692, measures/key=6.27 |
| heavy-mixed:1MB | delete-burst | 15 | 27.80 | 27.80 | 190.70 | 190.70 | dispatch p95=19.50ms, frame p95=190.70ms, builds/key=1.40, ranges/key=83.3, docBytes/key=12968, measures/key=15.07 |
