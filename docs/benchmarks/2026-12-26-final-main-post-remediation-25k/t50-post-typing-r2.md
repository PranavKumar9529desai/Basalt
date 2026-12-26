# Editor deep benchmark — full extension stack

- timestamp: 2026-12-26T05:38:42.802Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 7.50 | 13.90 | 13.90 | 16.40 | 76.40 | 76.40 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 5.90 | 7.00 | 7.00 | 16.90 | 17.40 | 17.40 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 6.60 | 8.50 | 8.50 | 16.70 | 17.10 | 17.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 5.00 | 5.90 | 5.90 | 16.60 | 22.00 | 22.00 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 6.20 | 6.80 | 6.80 | 16.60 | 17.50 | 17.50 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 11.30 | 41.30 | 41.30 | 20.90 | 63.30 | 63.30 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 7.90 | 27.20 | 27.20 | 21.70 | 116.20 | 116.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 10.50 | 16.50 | 16.50 | 14.30 | 21.10 | 21.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 6.50 | 22.60 | 22.60 | 17.30 | 95.80 | 95.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.27 | 135.8 | 24.67 | 125.3 | 14498 | 13.07 | 0.00 | 20.13 | 0.00 | 1.000 | 6.60 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.13 | 111.1 | 22.67 | 98.6 | 12132 | 13.60 | 0.00 | 20.40 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.13 | 112.2 | 22.67 | 97.5 | 11936 | 13.60 | 0.00 | 20.40 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.13 | 141.7 | 26.07 | 134.9 | 15886 | 12.47 | 0.00 | 18.13 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.13 | 121.3 | 23.80 | 114.5 | 13446 | 12.47 | 0.00 | 19.27 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 1.20 | 147.1 | 29.40 | 130.6 | 21779 | 15.80 | 3.93 | 18.73 | 7.33 | 0.751 | 13.47 (1/0/0) |
| heavy-mixed | prose-type | 1024 | 1.20 | 119.9 | 23.13 | 116.8 | 14813 | 12.00 | 1.00 | 17.40 | 0.00 | 0.917 | 8.20 (1/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.20 | 130.3 | 25.53 | 128.5 | 15212 | 13.07 | 0.00 | 17.60 | 0.00 | 1.000 | 7.33 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.20 | 116.3 | 22.40 | 113.7 | 14587 | 11.60 | 0.87 | 15.33 | 0.00 | 0.925 | 7.53 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 18913.3 | 38 | 72.0 |
| heavy-mixed | widget-adjacent | 10 | 9597.7 | -2 | 29.8 |
| heavy-mixed | delete-burst | 10 | 10993.3 | 5 | 20.7 |
| heavy-mixed | prose-type | 100 | -8824.8 | -7 | 51.7 |
| heavy-mixed | widget-adjacent | 100 | -5406.1 | 40 | 49.3 |
| heavy-mixed | delete-burst | 100 | 19060.6 | -162 | 46.7 |
| heavy-mixed | prose-type | 1024 | -6522.2 | 868 | 67.6 |
| heavy-mixed | widget-adjacent | 1024 | 11217.0 | 1 | 58.5 |
| heavy-mixed | delete-burst | 1024 | 5843.2 | 588 | 52.1 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | dql | 33 | 12 | 0 | 72 | -1 | 3.20 | 0.267 |
| heavy-mixed | delete-burst | 100 | media | 22 | 2 | 0 | 0 | 0 | 0.80 | 0.400 |
| heavy-mixed | prose-type | 1024 | media | 17 | 1 | 0 | 0 | 0 | 0.50 | 0.500 |
| heavy-mixed | prose-type | 1024 | tasks | 30 | 2 | 0 | 0 | 1 | 0.40 | 0.200 |
| heavy-mixed | delete-burst | 1024 | tasks | 29 | 2 | 0 | 0 | 1 | 0.30 | 0.150 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/prose-type@1024KB: median = 21.70ms; p95 = max (nearest-rank at n=15); raw max = 116.20ms
  - heavy-mixed/delete-burst@100KB: median = 20.90ms; p95 = max (nearest-rank at n=15); raw max = 63.30ms
  - heavy-mixed/delete-burst@1024KB: median = 17.30ms; p95 = max (nearest-rank at n=15); raw max = 95.80ms
  - heavy-mixed/widget-adjacent@10KB: median = 16.90ms; p95 = max (nearest-rank at n=15); raw max = 17.40ms
  - heavy-mixed/delete-burst@10KB: median = 16.70ms; p95 = max (nearest-rank at n=15); raw max = 17.10ms
  - heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 22.00ms
  - heavy-mixed/widget-adjacent@100KB: median = 16.60ms; p95 = max (nearest-rank at n=15); raw max = 17.50ms
  - heavy-mixed/prose-type@10KB: median = 16.40ms; p95 = max (nearest-rank at n=15); raw max = 76.40ms
  - heavy-mixed/widget-adjacent@1024KB: median = 14.30ms; p95 = max (nearest-rank at n=15); raw max = 21.10ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-26T05:38:42.802Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = synchronous interaction commit only, before deferred effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 16.40 | 16.40 | 76.40 | 76.40 | dispatch p95=13.90ms, frame p95=76.40ms, builds/key=1.27, ranges/key=135.8, docBytes/key=14498, measures/key=6.60 |
| heavy-mixed:10KB | widget-adjacent | 15 | 16.90 | 16.90 | 17.40 | 17.40 | dispatch p95=7.00ms, frame p95=17.40ms, builds/key=1.13, ranges/key=111.1, docBytes/key=12132, measures/key=6.07 |
| heavy-mixed:10KB | delete-burst | 15 | 16.70 | 16.70 | 17.10 | 17.10 | dispatch p95=8.50ms, frame p95=17.10ms, builds/key=1.13, ranges/key=112.2, docBytes/key=11936, measures/key=6.13 |
| heavy-mixed:100KB | prose-type | 15 | 16.60 | 16.60 | 22.00 | 22.00 | dispatch p95=5.90ms, frame p95=22.00ms, builds/key=1.13, ranges/key=141.7, docBytes/key=15886, measures/key=6.13 |
| heavy-mixed:100KB | widget-adjacent | 15 | 16.60 | 16.60 | 17.50 | 17.50 | dispatch p95=6.80ms, frame p95=17.50ms, builds/key=1.13, ranges/key=121.3, docBytes/key=13446, measures/key=6.13 |
| heavy-mixed:100KB | delete-burst | 15 | 20.90 | 20.90 | 63.30 | 63.30 | dispatch p95=41.30ms, frame p95=63.30ms, builds/key=1.20, ranges/key=147.1, docBytes/key=21779, measures/key=13.47 |
| heavy-mixed:1MB | prose-type | 15 | 21.70 | 21.70 | 116.20 | 116.20 | dispatch p95=27.20ms, frame p95=116.20ms, builds/key=1.20, ranges/key=119.9, docBytes/key=14813, measures/key=8.20 |
| heavy-mixed:1MB | widget-adjacent | 15 | 14.30 | 14.30 | 21.10 | 21.10 | dispatch p95=16.50ms, frame p95=21.10ms, builds/key=1.20, ranges/key=130.3, docBytes/key=15212, measures/key=7.33 |
| heavy-mixed:1MB | delete-burst | 15 | 17.30 | 17.30 | 95.80 | 95.80 | dispatch p95=22.60ms, frame p95=95.80ms, builds/key=1.20, ranges/key=116.3, docBytes/key=14587, measures/key=7.53 |
