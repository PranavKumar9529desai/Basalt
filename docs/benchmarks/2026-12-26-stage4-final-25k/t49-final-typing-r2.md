# Editor deep benchmark — full extension stack

- timestamp: 2026-12-25T22:56:38.820Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 5.40 | 6.70 | 6.70 | 16.60 | 20.70 | 20.70 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 5.70 | 45.30 | 45.30 | 255.50 | 295.60 | 295.60 | 10 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 6.30 | 10.40 | 10.40 | 256.60 | 260.70 | 260.70 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 4.20 | 6.40 | 6.40 | 253.90 | 256.60 | 256.60 | 12 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 6.30 | 8.60 | 8.60 | 255.60 | 258.30 | 258.30 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 5.50 | 8.10 | 8.10 | 255.90 | 258.40 | 258.40 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 6.40 | 10.20 | 10.20 | 256.30 | 260.40 | 260.40 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 6.60 | 8.60 | 8.60 | 256.80 | 259.00 | 259.00 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 11.00 | 21.70 | 21.70 | 259.90 | 270.00 | 270.00 | 12 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.20 | 139.5 | 25.93 | 127.4 | 14628 | 14.13 | 0.00 | 18.80 | 0.00 | 1.000 | 6.33 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.33 | 146.7 | 30.67 | 149.3 | 14997 | 14.67 | 0.00 | 17.33 | 0.00 | 1.000 | 7.33 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.33 | 145.3 | 29.33 | 146.5 | 15043 | 14.67 | 0.00 | 18.67 | 0.00 | 1.000 | 5.67 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.40 | 175.0 | 32.20 | 166.6 | 19592 | 15.40 | 0.00 | 21.00 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.40 | 121.8 | 25.20 | 103.6 | 14226 | 14.00 | 0.00 | 21.00 | 0.00 | 1.000 | 5.93 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 2.40 | 227.6 | 45.33 | 217.9 | 40067 | 23.73 | 7.47 | 26.27 | 5.60 | 0.685 | 16.60 (0/0/0) |
| heavy-mixed | prose-type | 1024 | 1.33 | 118.7 | 22.67 | 97.3 | 13829 | 12.00 | 0.00 | 18.67 | 0.00 | 1.000 | 5.87 (0/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 2.47 | 236.3 | 44.67 | 248.6 | 26937 | 21.93 | 0.00 | 20.87 | 0.00 | 1.000 | 9.27 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.40 | 138.6 | 26.60 | 119.0 | 16423 | 15.40 | 0.00 | 23.80 | 0.00 | 1.000 | 5.60 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | -8313.0 | 48 | 93.2 |
| heavy-mixed | widget-adjacent | 10 | 12091.2 | -82 | 21.7 |
| heavy-mixed | delete-burst | 10 | 13060.5 | 90 | 25.6 |
| heavy-mixed | prose-type | 100 | 18523.8 | -339 | 49.9 |
| heavy-mixed | widget-adjacent | 100 | -5099.8 | -2 | 50.9 |
| heavy-mixed | delete-burst | 100 | 24919.9 | -277 | 48.2 |
| heavy-mixed | prose-type | 1024 | 40092.8 | 150 | 57.4 |
| heavy-mixed | widget-adjacent | 1024 | 32405.0 | -163 | 62.7 |
| heavy-mixed | delete-burst | 1024 | -17536.3 | 32 | 56.3 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | dql | 47 | 17 | 0 | 48 | 1 | 2.20 | 0.129 |
| heavy-mixed | delete-burst | 100 | tasks | 28 | 9 | 0 | 0 | 1 | 1.90 | 0.211 |
| heavy-mixed | delete-burst | 100 | mermaid | 28 | 9 | 0 | 0 | 1 | 0.60 | 0.067 |
| heavy-mixed | prose-type | 10 | math-block | 36 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| heavy-mixed | prose-type | 10 | media | 36 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@1024KB: median = 259.90ms; p95 = max (nearest-rank at n=15); raw max = 270.00ms
  - heavy-mixed/widget-adjacent@1024KB: median = 256.80ms; p95 = max (nearest-rank at n=15); raw max = 259.00ms
  - heavy-mixed/delete-burst@10KB: median = 256.60ms; p95 = max (nearest-rank at n=15); raw max = 260.70ms
  - heavy-mixed/prose-type@1024KB: median = 256.30ms; p95 = max (nearest-rank at n=15); raw max = 260.40ms
  - heavy-mixed/delete-burst@100KB: median = 255.90ms; p95 = max (nearest-rank at n=15); raw max = 258.40ms
  - heavy-mixed/widget-adjacent@100KB: median = 255.60ms; p95 = max (nearest-rank at n=15); raw max = 258.30ms
  - heavy-mixed/widget-adjacent@10KB: median = 255.50ms; p95 = max (nearest-rank at n=15); raw max = 295.60ms
  - heavy-mixed/prose-type@100KB: median = 253.90ms; p95 = max (nearest-rank at n=15); raw max = 256.60ms
  - heavy-mixed/prose-type@10KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 20.70ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-25T22:56:38.820Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 16.60 | 16.60 | 20.70 | 20.70 | dispatch p95=6.70ms, frame p95=20.70ms, builds/key=1.20, ranges/key=139.5, docBytes/key=14628, measures/key=6.33 |
| heavy-mixed:10KB | widget-adjacent | 15 | 255.50 | 255.50 | 295.60 | 295.60 | dispatch p95=45.30ms, frame p95=295.60ms, builds/key=1.33, ranges/key=146.7, docBytes/key=14997, measures/key=7.33 |
| heavy-mixed:10KB | delete-burst | 15 | 256.60 | 256.60 | 260.70 | 260.70 | dispatch p95=10.40ms, frame p95=260.70ms, builds/key=1.33, ranges/key=145.3, docBytes/key=15043, measures/key=5.67 |
| heavy-mixed:100KB | prose-type | 15 | 253.90 | 253.90 | 256.60 | 256.60 | dispatch p95=6.40ms, frame p95=256.60ms, builds/key=1.40, ranges/key=175.0, docBytes/key=19592, measures/key=6.00 |
| heavy-mixed:100KB | widget-adjacent | 15 | 255.60 | 255.60 | 258.30 | 258.30 | dispatch p95=8.60ms, frame p95=258.30ms, builds/key=1.40, ranges/key=121.8, docBytes/key=14226, measures/key=5.93 |
| heavy-mixed:100KB | delete-burst | 15 | 255.90 | 255.90 | 258.40 | 258.40 | dispatch p95=8.10ms, frame p95=258.40ms, builds/key=2.40, ranges/key=227.6, docBytes/key=40067, measures/key=16.60 |
| heavy-mixed:1MB | prose-type | 15 | 256.30 | 256.30 | 260.40 | 260.40 | dispatch p95=10.20ms, frame p95=260.40ms, builds/key=1.33, ranges/key=118.7, docBytes/key=13829, measures/key=5.87 |
| heavy-mixed:1MB | widget-adjacent | 15 | 256.80 | 256.80 | 259.00 | 259.00 | dispatch p95=8.60ms, frame p95=259.00ms, builds/key=2.47, ranges/key=236.3, docBytes/key=26937, measures/key=9.27 |
| heavy-mixed:1MB | delete-burst | 15 | 259.90 | 259.90 | 270.00 | 270.00 | dispatch p95=21.70ms, frame p95=270.00ms, builds/key=1.40, ranges/key=138.6, docBytes/key=16423, measures/key=5.60 |
