# Editor deep benchmark — full extension stack

- timestamp: 2026-11-27T16:43:47.786Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 6.70 | 8.40 | 8.40 | 19.00 | 20.90 | 20.90 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 5.60 | 12.50 | 12.50 | 19.10 | 33.50 | 33.50 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 4.90 | 9.90 | 9.90 | 16.60 | 30.10 | 30.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 4.00 | 5.00 | 5.00 | 16.60 | 16.90 | 16.90 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 5.70 | 14.90 | 14.90 | 19.60 | 904.40 | 904.40 | 2 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 6.70 | 12.50 | 12.50 | 16.70 | 22.40 | 22.40 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 48.70 | 72.10 | 72.10 | 69.50 | 1044.30 | 1044.30 | 1 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 50.90 | 61.20 | 61.20 | 61.60 | 870.30 | 870.30 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 65.00 | 87.30 | 87.30 | 80.90 | 1023.90 | 1023.90 | 1 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.00 | 94.0 | 16.00 | 85.0 | 9227 | 9.00 | 0.00 | 12.00 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.00 | 157.0 | 28.00 | 155.0 | 18092 | 16.00 | 0.00 | 22.00 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.00 | 125.4 | 22.00 | 117.4 | 13803 | 13.00 | 0.00 | 16.00 | 0.00 | 1.000 | 6.47 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.00 | 124.0 | 22.00 | 117.0 | 13648 | 12.00 | 0.00 | 15.00 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.13 | 1068.7 | 187.00 | 1006.4 | 113743 | 103.13 | 0.33 | 107.73 | 0.13 | 0.997 | 7.67 (1/0/0) |
| heavy-mixed | delete-burst | 100 | 1.00 | 1139.8 | 198.00 | 1074.8 | 119920 | 109.00 | 0.00 | 113.00 | 0.00 | 1.000 | 6.33 (0/0/0) |
| heavy-mixed | prose-type | 1024 | 1.20 | 136.6 | 23.20 | 128.4 | 15770 | 12.47 | 1.00 | 15.33 | 0.00 | 0.920 | 8.27 (0/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.13 | 10736.0 | 1855.20 | 10118.3 | 1136644 | 1012.00 | 0.00 | 1014.27 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.07 | 11002.3 | 1900.80 | 10372.9 | 1162366 | 1036.80 | 0.00 | 1038.93 | 0.00 | 1.000 | 6.20 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 8800.7 | 0 | 30.8 |
| heavy-mixed | widget-adjacent | 10 | 7635.4 | -2 | 17.6 |
| heavy-mixed | delete-burst | 10 | 8202.4 | -71 | 13.6 |
| heavy-mixed | prose-type | 100 | 16787.4 | 0 | 27.8 |
| heavy-mixed | widget-adjacent | 100 | 187143.2 | 1650 | 23.3 |
| heavy-mixed | delete-burst | 100 | 6125.3 | -292 | 23.4 |
| heavy-mixed | prose-type | 1024 | 56642.8 | 2556 | 27.2 |
| heavy-mixed | widget-adjacent | 1024 | 61480.3 | -2 | 28.0 |
| heavy-mixed | delete-burst | 1024 | 147325.1 | -15 | 25.4 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 1024 | table-block | 32 | 2 | 0 | 0 | 1 | 3.50 | 1.750 |
| heavy-mixed | prose-type | 1024 | media | 17 | 1 | 0 | 0 | 0 | 0.50 | 0.500 |
| heavy-mixed | prose-type | 1024 | dql | 34 | 2 | 0 | 0 | 0 | 0.40 | 0.200 |
| heavy-mixed | prose-type | 1024 | tasks | 34 | 2 | 0 | 0 | 1 | 0.30 | 0.150 |
| heavy-mixed | prose-type | 1024 | mermaid | 23 | 2 | 0 | 0 | 1 | 0.30 | 0.150 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@1024KB: median = 80.90ms; p95 = max (nearest-rank at n=15); raw max = 1023.90ms
  - heavy-mixed/prose-type@1024KB: median = 69.50ms; p95 = max (nearest-rank at n=15); raw max = 1044.30ms
  - heavy-mixed/widget-adjacent@1024KB: median = 61.60ms; p95 = max (nearest-rank at n=15); raw max = 870.30ms
  - heavy-mixed/widget-adjacent@100KB: median = 19.60ms; p95 = max (nearest-rank at n=15); raw max = 904.40ms
  - heavy-mixed/widget-adjacent@10KB: median = 19.10ms; p95 = max (nearest-rank at n=15); raw max = 33.50ms
  - heavy-mixed/prose-type@10KB: median = 19.00ms; p95 = max (nearest-rank at n=15); raw max = 20.90ms
  - heavy-mixed/delete-burst@100KB: median = 16.70ms; p95 = max (nearest-rank at n=15); raw max = 22.40ms
  - heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 16.90ms
  - heavy-mixed/delete-burst@10KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 30.10ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-11-27T16:43:47.787Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 19.00 | 19.00 | 20.90 | 20.90 | dispatch p95=8.40ms, builds=1.00, measures=6.00 |
| heavy-mixed:10KB | widget-adjacent | 15 | 19.10 | 19.10 | 33.50 | 33.50 | dispatch p95=12.50ms, builds=1.00, measures=6.00 |
| heavy-mixed:10KB | delete-burst | 15 | 16.60 | 16.60 | 30.10 | 30.10 | dispatch p95=9.90ms, builds=1.00, measures=6.47 |
| heavy-mixed:100KB | prose-type | 15 | 16.60 | 16.60 | 16.90 | 16.90 | dispatch p95=5.00ms, builds=1.00, measures=6.00 |
| heavy-mixed:100KB | widget-adjacent | 15 | 19.60 | 19.60 | 904.40 | 904.40 | dispatch p95=14.90ms, builds=1.13, measures=7.67 |
| heavy-mixed:100KB | delete-burst | 15 | 16.70 | 16.70 | 22.40 | 22.40 | dispatch p95=12.50ms, builds=1.00, measures=6.33 |
| heavy-mixed:1MB | prose-type | 15 | 69.50 | 69.50 | 1044.30 | 1044.30 | dispatch p95=72.10ms, builds=1.20, measures=8.27 |
| heavy-mixed:1MB | widget-adjacent | 15 | 61.60 | 61.60 | 870.30 | 870.30 | dispatch p95=61.20ms, builds=1.13, measures=6.13 |
| heavy-mixed:1MB | delete-burst | 15 | 80.90 | 80.90 | 1023.90 | 1023.90 | dispatch p95=87.30ms, builds=1.07, measures=6.20 |
