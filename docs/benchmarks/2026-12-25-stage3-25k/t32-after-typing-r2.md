# Editor deep benchmark — full extension stack

- timestamp: 2026-12-25T17:52:09.970Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 6.10 | 20.60 | 20.60 | 17.20 | 263.40 | 263.40 | 2 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 7.70 | 12.10 | 12.10 | 256.90 | 262.30 | 262.30 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 6.70 | 8.90 | 8.90 | 257.00 | 259.40 | 259.40 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 3.80 | 5.90 | 5.90 | 253.90 | 256.10 | 256.10 | 12 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 4.10 | 6.50 | 6.50 | 253.80 | 255.20 | 255.20 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 12.10 | 17.70 | 17.70 | 260.80 | 268.00 | 268.00 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 8.30 | 11.00 | 11.00 | 256.90 | 261.00 | 261.00 | 9 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 5.90 | 21.80 | 21.80 | 16.60 | 69.70 | 69.70 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 8.50 | 25.90 | 25.90 | 17.30 | 64.20 | 64.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.33 | 153.7 | 28.13 | 141.5 | 16224 | 15.20 | 0.00 | 20.40 | 0.00 | 1.000 | 6.53 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.40 | 138.6 | 28.00 | 123.2 | 14211 | 15.40 | 0.00 | 22.40 | 0.00 | 1.000 | 7.13 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.33 | 145.3 | 29.33 | 146.5 | 15043 | 14.67 | 0.00 | 18.67 | 0.00 | 1.000 | 5.67 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.60 | 194.1 | 35.20 | 185.2 | 21643 | 16.80 | 0.00 | 22.00 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.47 | 183.3 | 35.20 | 176.0 | 20686 | 17.60 | 0.00 | 24.93 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 2.07 | 323.3 | 64.87 | 295.3 | 43750 | 35.13 | 9.47 | 38.67 | 8.93 | 0.731 | 20.73 (15/0/0) |
| heavy-mixed | prose-type | 1024 | 1.33 | 132.0 | 25.33 | 114.7 | 15896 | 14.67 | 0.00 | 22.67 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.20 | 118.7 | 23.93 | 122.1 | 14792 | 12.87 | 0.00 | 16.20 | 0.00 | 1.000 | 6.93 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.20 | 116.9 | 23.67 | 120.1 | 14646 | 12.73 | 0.00 | 16.07 | 0.00 | 1.000 | 6.73 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 32193.3 | 48 | 74.7 |
| heavy-mixed | widget-adjacent | 10 | 12519.2 | 125 | 36.7 |
| heavy-mixed | delete-burst | 10 | -14895.7 | 90 | 25.7 |
| heavy-mixed | prose-type | 100 | 16974.3 | -345 | 51.4 |
| heavy-mixed | widget-adjacent | 100 | 20198.1 | -2 | 48.3 |
| heavy-mixed | delete-burst | 100 | 8235.3 | -36 | 45.0 |
| heavy-mixed | prose-type | 1024 | 12325.3 | 163 | 61.0 |
| heavy-mixed | widget-adjacent | 1024 | 4104.0 | 556 | 60.5 |
| heavy-mixed | delete-burst | 1024 | 7997.1 | 550 | 56.3 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | table-block | 31 | 8 | 0 | 0 | 0 | 2.60 | 0.325 |
| heavy-mixed | delete-burst | 100 | media | 24 | 6 | 0 | 3 | 1 | 1.50 | 0.250 |
| heavy-mixed | delete-burst | 100 | dql | 31 | 9 | 0 | 44 | 0 | 1.20 | 0.133 |
| heavy-mixed | delete-burst | 100 | tasks | 35 | 4 | 0 | 0 | 0 | 0.70 | 0.175 |
| heavy-mixed | delete-burst | 100 | math-block | 24 | 3 | 0 | 0 | 0 | 0.40 | 0.133 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@100KB: median = 260.80ms; p95 = max (nearest-rank at n=15); raw max = 268.00ms
  - heavy-mixed/delete-burst@10KB: median = 257.00ms; p95 = max (nearest-rank at n=15); raw max = 259.40ms
  - heavy-mixed/prose-type@1024KB: median = 256.90ms; p95 = max (nearest-rank at n=15); raw max = 261.00ms
  - heavy-mixed/widget-adjacent@10KB: median = 256.90ms; p95 = max (nearest-rank at n=15); raw max = 262.30ms
  - heavy-mixed/prose-type@100KB: median = 253.90ms; p95 = max (nearest-rank at n=15); raw max = 256.10ms
  - heavy-mixed/widget-adjacent@100KB: median = 253.80ms; p95 = max (nearest-rank at n=15); raw max = 255.20ms
  - heavy-mixed/delete-burst@1024KB: median = 17.30ms; p95 = max (nearest-rank at n=15); raw max = 64.20ms
  - heavy-mixed/prose-type@10KB: median = 17.20ms; p95 = max (nearest-rank at n=15); raw max = 263.40ms
  - heavy-mixed/widget-adjacent@1024KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 69.70ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-25T17:52:09.971Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 17.20 | 17.20 | 263.40 | 263.40 | dispatch p95=20.60ms, frame p95=263.40ms, builds/key=1.33, ranges/key=153.7, docBytes/key=16224, measures/key=6.53 |
| heavy-mixed:10KB | widget-adjacent | 15 | 256.90 | 256.90 | 262.30 | 262.30 | dispatch p95=12.10ms, frame p95=262.30ms, builds/key=1.40, ranges/key=138.6, docBytes/key=14211, measures/key=7.13 |
| heavy-mixed:10KB | delete-burst | 15 | 257.00 | 257.00 | 259.40 | 259.40 | dispatch p95=8.90ms, frame p95=259.40ms, builds/key=1.33, ranges/key=145.3, docBytes/key=15043, measures/key=5.67 |
| heavy-mixed:100KB | prose-type | 15 | 253.90 | 253.90 | 256.10 | 256.10 | dispatch p95=5.90ms, frame p95=256.10ms, builds/key=1.60, ranges/key=194.1, docBytes/key=21643, measures/key=6.00 |
| heavy-mixed:100KB | widget-adjacent | 15 | 253.80 | 253.80 | 255.20 | 255.20 | dispatch p95=6.50ms, frame p95=255.20ms, builds/key=1.47, ranges/key=183.3, docBytes/key=20686, measures/key=6.13 |
| heavy-mixed:100KB | delete-burst | 15 | 260.80 | 260.80 | 268.00 | 268.00 | dispatch p95=17.70ms, frame p95=268.00ms, builds/key=2.07, ranges/key=323.3, docBytes/key=43750, measures/key=20.73 |
| heavy-mixed:1MB | prose-type | 15 | 256.90 | 256.90 | 261.00 | 261.00 | dispatch p95=11.00ms, frame p95=261.00ms, builds/key=1.33, ranges/key=132.0, docBytes/key=15896, measures/key=6.13 |
| heavy-mixed:1MB | widget-adjacent | 15 | 16.60 | 16.60 | 69.70 | 69.70 | dispatch p95=21.80ms, frame p95=69.70ms, builds/key=1.20, ranges/key=118.7, docBytes/key=14792, measures/key=6.93 |
| heavy-mixed:1MB | delete-burst | 15 | 17.30 | 17.30 | 64.20 | 64.20 | dispatch p95=25.90ms, frame p95=64.20ms, builds/key=1.20, ranges/key=116.9, docBytes/key=14646, measures/key=6.73 |
