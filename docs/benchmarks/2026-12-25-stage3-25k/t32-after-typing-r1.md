# Editor deep benchmark — full extension stack

- timestamp: 2026-12-25T17:51:14.305Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 7.60 | 13.30 | 13.30 | 16.70 | 56.20 | 56.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 6.50 | 11.10 | 11.10 | 255.10 | 259.40 | 259.40 | 10 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 7.20 | 18.50 | 18.50 | 16.50 | 38.20 | 38.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 6.20 | 7.50 | 7.50 | 16.60 | 19.10 | 19.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 7.10 | 9.60 | 9.60 | 16.40 | 17.80 | 17.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 9.10 | 17.80 | 17.80 | 22.10 | 43.50 | 43.50 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 8.20 | 10.20 | 10.20 | 18.70 | 50.00 | 50.00 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 7.00 | 27.60 | 27.60 | 16.10 | 58.30 | 58.30 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 5.90 | 23.80 | 23.80 | 18.00 | 47.60 | 47.60 | 0 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.20 | 139.8 | 25.80 | 127.8 | 14627 | 14.00 | 0.00 | 18.67 | 0.00 | 1.000 | 6.47 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.40 | 162.4 | 30.80 | 148.4 | 16234 | 15.40 | 0.00 | 22.40 | 0.00 | 1.000 | 7.13 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.07 | 116.2 | 23.47 | 117.2 | 12030 | 11.73 | 0.00 | 14.93 | 0.00 | 1.000 | 6.33 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.13 | 141.7 | 26.07 | 134.9 | 15861 | 12.47 | 0.00 | 17.00 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.13 | 98.6 | 20.40 | 83.9 | 11516 | 11.33 | 0.00 | 15.87 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 1.40 | 161.3 | 33.00 | 146.3 | 25210 | 18.07 | 4.27 | 19.67 | 7.67 | 0.764 | 14.73 (10/0/0) |
| heavy-mixed | prose-type | 1024 | 1.13 | 116.0 | 23.40 | 120.5 | 14638 | 12.73 | 0.00 | 15.00 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.07 | 110.5 | 23.00 | 114.2 | 14234 | 12.60 | 0.00 | 17.73 | 0.00 | 1.000 | 6.60 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.13 | 102.6 | 21.80 | 104.5 | 13601 | 11.80 | 0.00 | 17.27 | 0.00 | 1.000 | 6.33 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 23027.6 | 48 | 91.5 |
| heavy-mixed | widget-adjacent | 10 | 12568.2 | -82 | 34.2 |
| heavy-mixed | delete-burst | 10 | -18471.5 | 90 | 20.7 |
| heavy-mixed | prose-type | 100 | -8808.5 | 0 | 55.4 |
| heavy-mixed | widget-adjacent | 100 | 12944.4 | -2 | 47.2 |
| heavy-mixed | delete-burst | 100 | 18420.8 | 84 | 39.8 |
| heavy-mixed | prose-type | 1024 | 11887.3 | 0 | 67.2 |
| heavy-mixed | widget-adjacent | 1024 | 28130.2 | 581 | 50.7 |
| heavy-mixed | delete-burst | 1024 | 16465.5 | 581 | 53.6 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | dql | 31 | 11 | 0 | 56 | 0 | 3.70 | 0.336 |
| heavy-mixed | delete-burst | 100 | table-block | 30 | 2 | 0 | 4 | 0 | 1.20 | 0.600 |
| heavy-mixed | delete-burst | 100 | tasks | 39 | 3 | 0 | 0 | -1 | 0.70 | 0.233 |
| heavy-mixed | delete-burst | 100 | media | 20 | 2 | 0 | 3 | 0 | 0.40 | 0.200 |
| heavy-mixed | delete-burst | 100 | math-block | 20 | 3 | 0 | 0 | 0 | 0.20 | 0.067 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/widget-adjacent@10KB: median = 255.10ms; p95 = max (nearest-rank at n=15); raw max = 259.40ms
  - heavy-mixed/delete-burst@100KB: median = 22.10ms; p95 = max (nearest-rank at n=15); raw max = 43.50ms
  - heavy-mixed/prose-type@1024KB: median = 18.70ms; p95 = max (nearest-rank at n=15); raw max = 50.00ms
  - heavy-mixed/delete-burst@1024KB: median = 18.00ms; p95 = max (nearest-rank at n=15); raw max = 47.60ms
  - heavy-mixed/prose-type@10KB: median = 16.70ms; p95 = max (nearest-rank at n=15); raw max = 56.20ms
  - heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 19.10ms
  - heavy-mixed/delete-burst@10KB: median = 16.50ms; p95 = max (nearest-rank at n=15); raw max = 38.20ms
  - heavy-mixed/widget-adjacent@100KB: median = 16.40ms; p95 = max (nearest-rank at n=15); raw max = 17.80ms
  - heavy-mixed/widget-adjacent@1024KB: median = 16.10ms; p95 = max (nearest-rank at n=15); raw max = 58.30ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-25T17:51:14.306Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 16.70 | 16.70 | 56.20 | 56.20 | dispatch p95=13.30ms, frame p95=56.20ms, builds/key=1.20, ranges/key=139.8, docBytes/key=14627, measures/key=6.47 |
| heavy-mixed:10KB | widget-adjacent | 15 | 255.10 | 255.10 | 259.40 | 259.40 | dispatch p95=11.10ms, frame p95=259.40ms, builds/key=1.40, ranges/key=162.4, docBytes/key=16234, measures/key=7.13 |
| heavy-mixed:10KB | delete-burst | 15 | 16.50 | 16.50 | 38.20 | 38.20 | dispatch p95=18.50ms, frame p95=38.20ms, builds/key=1.07, ranges/key=116.2, docBytes/key=12030, measures/key=6.33 |
| heavy-mixed:100KB | prose-type | 15 | 16.60 | 16.60 | 19.10 | 19.10 | dispatch p95=7.50ms, frame p95=19.10ms, builds/key=1.13, ranges/key=141.7, docBytes/key=15861, measures/key=6.13 |
| heavy-mixed:100KB | widget-adjacent | 15 | 16.40 | 16.40 | 17.80 | 17.80 | dispatch p95=9.60ms, frame p95=17.80ms, builds/key=1.13, ranges/key=98.6, docBytes/key=11516, measures/key=6.13 |
| heavy-mixed:100KB | delete-burst | 15 | 22.10 | 22.10 | 43.50 | 43.50 | dispatch p95=17.80ms, frame p95=43.50ms, builds/key=1.40, ranges/key=161.3, docBytes/key=25210, measures/key=14.73 |
| heavy-mixed:1MB | prose-type | 15 | 18.70 | 18.70 | 50.00 | 50.00 | dispatch p95=10.20ms, frame p95=50.00ms, builds/key=1.13, ranges/key=116.0, docBytes/key=14638, measures/key=6.00 |
| heavy-mixed:1MB | widget-adjacent | 15 | 16.10 | 16.10 | 58.30 | 58.30 | dispatch p95=27.60ms, frame p95=58.30ms, builds/key=1.07, ranges/key=110.5, docBytes/key=14234, measures/key=6.60 |
| heavy-mixed:1MB | delete-burst | 15 | 18.00 | 18.00 | 47.60 | 47.60 | dispatch p95=23.80ms, frame p95=47.60ms, builds/key=1.13, ranges/key=102.6, docBytes/key=13601, measures/key=6.33 |
