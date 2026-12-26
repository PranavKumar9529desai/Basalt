# Editor deep benchmark — full extension stack

- timestamp: 2026-12-26T03:52:21.794Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 12.90 | 20.40 | 20.40 | 20.50 | 152.20 | 152.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 15.10 | 25.30 | 25.30 | 18.60 | 27.80 | 27.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 13.50 | 32.80 | 32.80 | 16.70 | 37.60 | 37.60 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 22.80 | 98.00 | 98.00 | 46.30 | 261.70 | 261.70 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 13.60 | 32.10 | 32.10 | 27.90 | 49.10 | 49.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 16.10 | 25.40 | 25.40 | 27.40 | 110.90 | 110.90 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 24.30 | 52.90 | 52.90 | 40.60 | 204.20 | 204.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 10.80 | 43.80 | 43.80 | 26.70 | 164.80 | 164.80 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 18.80 | 44.50 | 44.50 | 47.30 | 142.20 | 142.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.27 | 135.5 | 24.87 | 124.9 | 14505 | 13.27 | 0.00 | 20.33 | 0.00 | 1.000 | 6.53 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.00 | 98.0 | 20.00 | 87.0 | 10704 | 12.00 | 0.00 | 18.00 | 0.00 | 1.000 | 5.93 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.00 | 99.0 | 20.00 | 86.0 | 10532 | 12.00 | 0.00 | 18.00 | 0.00 | 1.000 | 5.93 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.07 | 115.2 | 22.40 | 107.7 | 12657 | 11.73 | 0.00 | 17.07 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.07 | 114.1 | 22.40 | 107.7 | 12657 | 11.73 | 0.00 | 18.13 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 1.27 | 111.6 | 23.80 | 99.9 | 18005 | 13.40 | 3.53 | 17.47 | 6.07 | 0.736 | 12.13 (1/0/0) |
| heavy-mixed | prose-type | 1024 | 1.20 | 103.9 | 19.13 | 101.1 | 13072 | 9.73 | 1.20 | 12.33 | 0.00 | 0.877 | 8.67 (2/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.33 | 111.8 | 20.33 | 108.7 | 13324 | 10.27 | 1.07 | 12.13 | 0.00 | 0.896 | 8.13 (1/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.27 | 112.3 | 20.60 | 109.1 | 13890 | 10.47 | 1.07 | 12.40 | 0.00 | 0.898 | 8.20 (1/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 5808.8 | 42 | 120.8 |
| heavy-mixed | widget-adjacent | 10 | -4783.0 | -2 | 32.7 |
| heavy-mixed | delete-burst | 10 | -1535.9 | 5 | 43.8 |
| heavy-mixed | prose-type | 100 | -3789.9 | 0 | 68.5 |
| heavy-mixed | widget-adjacent | 100 | -1150.8 | -2 | 62.8 |
| heavy-mixed | delete-burst | 100 | 16722.6 | 134 | 58.2 |
| heavy-mixed | prose-type | 1024 | -2898.5 | 868 | 92.8 |
| heavy-mixed | widget-adjacent | 1024 | 18671.1 | 588 | 71.4 |
| heavy-mixed | delete-burst | 1024 | -47229.8 | 588 | 68.3 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | dql | 39 | 15 | 0 | 72 | 1 | 5.90 | 0.393 |
| heavy-mixed | delete-burst | 100 | table-block | 26 | 1 | 0 | 0 | 1 | 2.10 | 2.100 |
| heavy-mixed | prose-type | 1024 | table-block | 21 | 2 | 0 | 0 | 1 | 1.80 | 0.900 |
| heavy-mixed | delete-burst | 100 | tasks | 39 | 3 | 0 | 0 | 1 | 0.90 | 0.300 |
| heavy-mixed | delete-burst | 100 | media | 13 | 2 | 0 | 3 | 1 | 0.80 | 0.400 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@1024KB: median = 47.30ms; p95 = max (nearest-rank at n=15); raw max = 142.20ms
  - heavy-mixed/prose-type@100KB: median = 46.30ms; p95 = max (nearest-rank at n=15); raw max = 261.70ms
  - heavy-mixed/prose-type@1024KB: median = 40.60ms; p95 = max (nearest-rank at n=15); raw max = 204.20ms
  - heavy-mixed/widget-adjacent@100KB: median = 27.90ms; p95 = max (nearest-rank at n=15); raw max = 49.10ms
  - heavy-mixed/delete-burst@100KB: median = 27.40ms; p95 = max (nearest-rank at n=15); raw max = 110.90ms
  - heavy-mixed/widget-adjacent@1024KB: median = 26.70ms; p95 = max (nearest-rank at n=15); raw max = 164.80ms
  - heavy-mixed/prose-type@10KB: median = 20.50ms; p95 = max (nearest-rank at n=15); raw max = 152.20ms
  - heavy-mixed/widget-adjacent@10KB: median = 18.60ms; p95 = max (nearest-rank at n=15); raw max = 27.80ms
  - heavy-mixed/delete-burst@10KB: median = 16.70ms; p95 = max (nearest-rank at n=15); raw max = 37.60ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-26T03:52:21.795Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = synchronous interaction commit only, before deferred effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 20.50 | 20.50 | 152.20 | 152.20 | dispatch p95=20.40ms, frame p95=152.20ms, builds/key=1.27, ranges/key=135.5, docBytes/key=14505, measures/key=6.53 |
| heavy-mixed:10KB | widget-adjacent | 15 | 18.60 | 18.60 | 27.80 | 27.80 | dispatch p95=25.30ms, frame p95=27.80ms, builds/key=1.00, ranges/key=98.0, docBytes/key=10704, measures/key=5.93 |
| heavy-mixed:10KB | delete-burst | 15 | 16.70 | 16.70 | 37.60 | 37.60 | dispatch p95=32.80ms, frame p95=37.60ms, builds/key=1.00, ranges/key=99.0, docBytes/key=10532, measures/key=5.93 |
| heavy-mixed:100KB | prose-type | 15 | 46.30 | 46.30 | 261.70 | 261.70 | dispatch p95=98.00ms, frame p95=261.70ms, builds/key=1.07, ranges/key=115.2, docBytes/key=12657, measures/key=6.13 |
| heavy-mixed:100KB | widget-adjacent | 15 | 27.90 | 27.90 | 49.10 | 49.10 | dispatch p95=32.10ms, frame p95=49.10ms, builds/key=1.07, ranges/key=114.1, docBytes/key=12657, measures/key=6.00 |
| heavy-mixed:100KB | delete-burst | 15 | 27.40 | 27.40 | 110.90 | 110.90 | dispatch p95=25.40ms, frame p95=110.90ms, builds/key=1.27, ranges/key=111.6, docBytes/key=18005, measures/key=12.13 |
| heavy-mixed:1MB | prose-type | 15 | 40.60 | 40.60 | 204.20 | 204.20 | dispatch p95=52.90ms, frame p95=204.20ms, builds/key=1.20, ranges/key=103.9, docBytes/key=13072, measures/key=8.67 |
| heavy-mixed:1MB | widget-adjacent | 15 | 26.70 | 26.70 | 164.80 | 164.80 | dispatch p95=43.80ms, frame p95=164.80ms, builds/key=1.33, ranges/key=111.8, docBytes/key=13324, measures/key=8.13 |
| heavy-mixed:1MB | delete-burst | 15 | 47.30 | 47.30 | 142.20 | 142.20 | dispatch p95=44.50ms, frame p95=142.20ms, builds/key=1.27, ranges/key=112.3, docBytes/key=13890, measures/key=8.20 |
