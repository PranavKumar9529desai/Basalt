# Editor deep benchmark — full extension stack

- timestamp: 2026-12-25T17:29:39.802Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 6.90 | 9.30 | 9.30 | 16.50 | 58.80 | 58.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 6.40 | 7.80 | 7.80 | 16.70 | 17.40 | 17.40 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 7.40 | 10.00 | 10.00 | 16.50 | 60.50 | 60.50 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 4.90 | 6.20 | 6.20 | 16.60 | 17.00 | 17.00 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 5.10 | 6.40 | 6.40 | 16.60 | 17.40 | 17.40 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 6.10 | 17.10 | 17.10 | 18.50 | 35.80 | 35.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 3.80 | 54.50 | 54.50 | 19.20 | 144.80 | 144.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 17.30 | 18.80 | 18.80 | 26.20 | 95.00 | 95.00 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 3.30 | 4.30 | 4.30 | 17.60 | 40.10 | 40.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.20 | 139.2 | 25.60 | 127.6 | 14617 | 13.87 | 0.00 | 18.53 | 0.00 | 1.000 | 6.47 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.13 | 124.7 | 26.07 | 126.9 | 12747 | 12.47 | 0.00 | 14.73 | 0.00 | 1.000 | 7.07 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.13 | 123.5 | 24.93 | 124.5 | 12782 | 12.47 | 0.00 | 14.73 | 0.00 | 1.000 | 6.60 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.13 | 141.7 | 26.07 | 134.9 | 15861 | 12.47 | 0.00 | 17.00 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.13 | 140.5 | 26.07 | 134.9 | 15873 | 12.47 | 0.00 | 17.00 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 1.40 | 109.8 | 21.93 | 101.3 | 21399 | 11.67 | 3.87 | 12.47 | 6.40 | 0.669 | 12.87 (2/0/0) |
| heavy-mixed | prose-type | 1024 | 1.27 | 92.4 | 18.33 | 97.0 | 13533 | 10.33 | 0.80 | 9.80 | 0.00 | 0.923 | 10.80 (2/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.33 | 1536.9 | 288.33 | 1449.0 | 161343 | 144.13 | 0.93 | 143.20 | 0.00 | 0.994 | 8.47 (1/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.20 | 89.4 | 18.47 | 95.4 | 13449 | 10.33 | 0.00 | 9.60 | 0.00 | 1.000 | 9.60 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 10664.1 | 48 | 93.0 |
| heavy-mixed | widget-adjacent | 10 | 9892.0 | -82 | 30.8 |
| heavy-mixed | delete-burst | 10 | -9121.0 | -93 | 22.4 |
| heavy-mixed | prose-type | 100 | -10344.1 | 0 | 50.9 |
| heavy-mixed | widget-adjacent | 100 | 13741.1 | -7 | 59.5 |
| heavy-mixed | delete-burst | 100 | 14049.1 | 388 | 53.2 |
| heavy-mixed | prose-type | 1024 | -17144.7 | 879 | 58.0 |
| heavy-mixed | widget-adjacent | 1024 | 14895.1 | 673 | 63.8 |
| heavy-mixed | delete-burst | 1024 | 18668.7 | 891 | 44.5 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | dql | 31 | 18 | 0 | 91 | 1 | 4.30 | 0.239 |
| heavy-mixed | delete-burst | 100 | table-block | 28 | 2 | 0 | 1 | 1 | 1.60 | 0.800 |
| heavy-mixed | prose-type | 1024 | table-block | 24 | 2 | 0 | 0 | 1 | 1.40 | 0.700 |
| heavy-mixed | delete-burst | 100 | tasks | 32 | 4 | 0 | 1 | 0 | 1.00 | 0.250 |
| heavy-mixed | delete-burst | 100 | media | 8 | 2 | 0 | 1 | 1 | 0.50 | 0.250 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/widget-adjacent@1024KB: median = 26.20ms; p95 = max (nearest-rank at n=15); raw max = 95.00ms
  - heavy-mixed/prose-type@1024KB: median = 19.20ms; p95 = max (nearest-rank at n=15); raw max = 144.80ms
  - heavy-mixed/delete-burst@100KB: median = 18.50ms; p95 = max (nearest-rank at n=15); raw max = 35.80ms
  - heavy-mixed/delete-burst@1024KB: median = 17.60ms; p95 = max (nearest-rank at n=15); raw max = 40.10ms
  - heavy-mixed/widget-adjacent@10KB: median = 16.70ms; p95 = max (nearest-rank at n=15); raw max = 17.40ms
  - heavy-mixed/widget-adjacent@100KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 17.40ms
  - heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 17.00ms
  - heavy-mixed/prose-type@10KB: median = 16.50ms; p95 = max (nearest-rank at n=15); raw max = 58.80ms
  - heavy-mixed/delete-burst@10KB: median = 16.50ms; p95 = max (nearest-rank at n=15); raw max = 60.50ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-25T17:29:39.802Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 16.50 | 16.50 | 58.80 | 58.80 | dispatch p95=9.30ms, frame p95=58.80ms, builds/key=1.20, ranges/key=139.2, docBytes/key=14617, measures/key=6.47 |
| heavy-mixed:10KB | widget-adjacent | 15 | 16.70 | 16.70 | 17.40 | 17.40 | dispatch p95=7.80ms, frame p95=17.40ms, builds/key=1.13, ranges/key=124.7, docBytes/key=12747, measures/key=7.07 |
| heavy-mixed:10KB | delete-burst | 15 | 16.50 | 16.50 | 60.50 | 60.50 | dispatch p95=10.00ms, frame p95=60.50ms, builds/key=1.13, ranges/key=123.5, docBytes/key=12782, measures/key=6.60 |
| heavy-mixed:100KB | prose-type | 15 | 16.60 | 16.60 | 17.00 | 17.00 | dispatch p95=6.20ms, frame p95=17.00ms, builds/key=1.13, ranges/key=141.7, docBytes/key=15861, measures/key=6.13 |
| heavy-mixed:100KB | widget-adjacent | 15 | 16.60 | 16.60 | 17.40 | 17.40 | dispatch p95=6.40ms, frame p95=17.40ms, builds/key=1.13, ranges/key=140.5, docBytes/key=15873, measures/key=6.13 |
| heavy-mixed:100KB | delete-burst | 15 | 18.50 | 18.50 | 35.80 | 35.80 | dispatch p95=17.10ms, frame p95=35.80ms, builds/key=1.40, ranges/key=109.8, docBytes/key=21399, measures/key=12.87 |
| heavy-mixed:1MB | prose-type | 15 | 19.20 | 19.20 | 144.80 | 144.80 | dispatch p95=54.50ms, frame p95=144.80ms, builds/key=1.27, ranges/key=92.4, docBytes/key=13533, measures/key=10.80 |
| heavy-mixed:1MB | widget-adjacent | 15 | 26.20 | 26.20 | 95.00 | 95.00 | dispatch p95=18.80ms, frame p95=95.00ms, builds/key=1.33, ranges/key=1536.9, docBytes/key=161343, measures/key=8.47 |
| heavy-mixed:1MB | delete-burst | 15 | 17.60 | 17.60 | 40.10 | 40.10 | dispatch p95=4.30ms, frame p95=40.10ms, builds/key=1.20, ranges/key=89.4, docBytes/key=13449, measures/key=9.60 |
