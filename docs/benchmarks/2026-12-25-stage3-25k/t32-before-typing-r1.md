# Editor deep benchmark — full extension stack

- timestamp: 2026-12-25T17:29:15.702Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 5.80 | 8.30 | 8.30 | 255.80 | 258.50 | 258.50 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 5.00 | 6.60 | 6.60 | 255.00 | 256.90 | 256.90 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 5.70 | 11.30 | 11.30 | 255.40 | 257.50 | 257.50 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 3.60 | 6.80 | 6.80 | 253.90 | 255.40 | 255.40 | 12 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 5.10 | 7.30 | 7.30 | 255.30 | 257.50 | 257.50 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 11.70 | 35.00 | 35.00 | 259.70 | 285.20 | 285.20 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 6.40 | 9.10 | 9.10 | 256.30 | 259.50 | 259.50 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 7.10 | 11.70 | 11.70 | 257.50 | 262.00 | 262.00 | 12 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 8.40 | 18.50 | 18.50 | 258.60 | 268.80 | 268.80 | 11 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.40 | 165.2 | 30.80 | 149.8 | 17104 | 16.80 | 0.00 | 22.40 | 0.00 | 1.000 | 6.27 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.40 | 162.4 | 30.80 | 148.4 | 16234 | 15.40 | 0.00 | 22.40 | 0.00 | 1.000 | 7.07 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.33 | 145.3 | 29.33 | 146.5 | 15043 | 14.67 | 0.00 | 18.67 | 0.00 | 1.000 | 5.67 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.53 | 191.7 | 35.27 | 182.5 | 21459 | 16.87 | 0.00 | 23.00 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.33 | 116.0 | 24.00 | 98.7 | 13548 | 13.33 | 0.00 | 20.00 | 0.00 | 1.000 | 5.87 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 2.07 | 323.3 | 64.87 | 295.3 | 43750 | 35.13 | 9.47 | 38.67 | 8.93 | 0.731 | 20.67 (15/0/0) |
| heavy-mixed | prose-type | 1024 | 1.33 | 134.7 | 26.67 | 118.7 | 15413 | 13.33 | 0.00 | 18.67 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.40 | 137.2 | 26.60 | 120.4 | 16685 | 15.40 | 0.00 | 23.80 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 2.20 | 211.1 | 39.07 | 212.1 | 24761 | 21.07 | 0.00 | 20.73 | 0.00 | 1.000 | 6.40 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 22453.4 | 90 | 95.6 |
| heavy-mixed | widget-adjacent | 10 | -16746.4 | 131 | 25.1 |
| heavy-mixed | delete-burst | 10 | 12661.0 | 90 | 20.5 |
| heavy-mixed | prose-type | 100 | -4884.7 | -339 | 56.1 |
| heavy-mixed | widget-adjacent | 100 | -11894.8 | -2 | 45.7 |
| heavy-mixed | delete-burst | 100 | 6751.1 | -36 | 39.2 |
| heavy-mixed | prose-type | 1024 | 41273.6 | 143 | 67.2 |
| heavy-mixed | widget-adjacent | 1024 | 30414.4 | 25 | 60.7 |
| heavy-mixed | delete-burst | 1024 | 33253.4 | 5 | 52.3 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | table-block | 31 | 8 | 0 | 0 | 0 | 4.60 | 0.575 |
| heavy-mixed | delete-burst | 100 | dql | 31 | 9 | 0 | 44 | 0 | 2.40 | 0.267 |
| heavy-mixed | delete-burst | 100 | media | 24 | 6 | 0 | 3 | 1 | 2.10 | 0.350 |
| heavy-mixed | delete-burst | 100 | tasks | 35 | 4 | 0 | 0 | 0 | 1.00 | 0.250 |
| heavy-mixed | delete-burst | 100 | mermaid | 35 | 5 | 0 | 6 | -1 | 0.30 | 0.060 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@100KB: median = 259.70ms; p95 = max (nearest-rank at n=15); raw max = 285.20ms
  - heavy-mixed/delete-burst@1024KB: median = 258.60ms; p95 = max (nearest-rank at n=15); raw max = 268.80ms
  - heavy-mixed/widget-adjacent@1024KB: median = 257.50ms; p95 = max (nearest-rank at n=15); raw max = 262.00ms
  - heavy-mixed/prose-type@1024KB: median = 256.30ms; p95 = max (nearest-rank at n=15); raw max = 259.50ms
  - heavy-mixed/prose-type@10KB: median = 255.80ms; p95 = max (nearest-rank at n=15); raw max = 258.50ms
  - heavy-mixed/delete-burst@10KB: median = 255.40ms; p95 = max (nearest-rank at n=15); raw max = 257.50ms
  - heavy-mixed/widget-adjacent@100KB: median = 255.30ms; p95 = max (nearest-rank at n=15); raw max = 257.50ms
  - heavy-mixed/widget-adjacent@10KB: median = 255.00ms; p95 = max (nearest-rank at n=15); raw max = 256.90ms
  - heavy-mixed/prose-type@100KB: median = 253.90ms; p95 = max (nearest-rank at n=15); raw max = 255.40ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-25T17:29:15.703Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 255.80 | 255.80 | 258.50 | 258.50 | dispatch p95=8.30ms, frame p95=258.50ms, builds/key=1.40, ranges/key=165.2, docBytes/key=17104, measures/key=6.27 |
| heavy-mixed:10KB | widget-adjacent | 15 | 255.00 | 255.00 | 256.90 | 256.90 | dispatch p95=6.60ms, frame p95=256.90ms, builds/key=1.40, ranges/key=162.4, docBytes/key=16234, measures/key=7.07 |
| heavy-mixed:10KB | delete-burst | 15 | 255.40 | 255.40 | 257.50 | 257.50 | dispatch p95=11.30ms, frame p95=257.50ms, builds/key=1.33, ranges/key=145.3, docBytes/key=15043, measures/key=5.67 |
| heavy-mixed:100KB | prose-type | 15 | 253.90 | 253.90 | 255.40 | 255.40 | dispatch p95=6.80ms, frame p95=255.40ms, builds/key=1.53, ranges/key=191.7, docBytes/key=21459, measures/key=6.00 |
| heavy-mixed:100KB | widget-adjacent | 15 | 255.30 | 255.30 | 257.50 | 257.50 | dispatch p95=7.30ms, frame p95=257.50ms, builds/key=1.33, ranges/key=116.0, docBytes/key=13548, measures/key=5.87 |
| heavy-mixed:100KB | delete-burst | 15 | 259.70 | 259.70 | 285.20 | 285.20 | dispatch p95=35.00ms, frame p95=285.20ms, builds/key=2.07, ranges/key=323.3, docBytes/key=43750, measures/key=20.67 |
| heavy-mixed:1MB | prose-type | 15 | 256.30 | 256.30 | 259.50 | 259.50 | dispatch p95=9.10ms, frame p95=259.50ms, builds/key=1.33, ranges/key=134.7, docBytes/key=15413, measures/key=6.07 |
| heavy-mixed:1MB | widget-adjacent | 15 | 257.50 | 257.50 | 262.00 | 262.00 | dispatch p95=11.70ms, frame p95=262.00ms, builds/key=1.40, ranges/key=137.2, docBytes/key=16685, measures/key=6.13 |
| heavy-mixed:1MB | delete-burst | 15 | 258.60 | 258.60 | 268.80 | 268.80 | dispatch p95=18.50ms, frame p95=268.80ms, builds/key=2.20, ranges/key=211.1, docBytes/key=24761, measures/key=6.40 |
