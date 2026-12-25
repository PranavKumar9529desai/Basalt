# Editor deep benchmark — full extension stack

- timestamp: 2026-12-25T22:55:35.132Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 4.80 | 8.60 | 8.60 | 16.50 | 17.30 | 17.30 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 6.60 | 8.10 | 8.10 | 255.20 | 258.50 | 258.50 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 5.60 | 8.20 | 8.20 | 255.90 | 258.50 | 258.50 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 2.70 | 5.30 | 5.30 | 252.80 | 255.50 | 255.50 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 5.70 | 7.20 | 7.20 | 256.10 | 257.60 | 257.60 | 12 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 10.90 | 17.10 | 17.10 | 261.30 | 267.50 | 267.50 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 5.50 | 6.80 | 6.80 | 255.80 | 257.00 | 257.00 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 7.40 | 9.60 | 9.60 | 256.70 | 259.80 | 259.80 | 11 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 8.50 | 23.00 | 23.00 | 257.70 | 270.60 | 270.60 | 12 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.07 | 125.9 | 23.47 | 114.1 | 13031 | 12.80 | 0.00 | 17.07 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.40 | 154.0 | 32.20 | 156.8 | 15746 | 15.40 | 0.00 | 18.20 | 0.00 | 1.000 | 7.20 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.40 | 137.1 | 26.60 | 120.3 | 14261 | 15.40 | 0.00 | 22.40 | 0.00 | 1.000 | 5.80 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.40 | 175.0 | 32.20 | 166.6 | 19631 | 15.40 | 0.00 | 21.00 | 0.00 | 1.000 | 5.93 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.53 | 133.4 | 27.60 | 113.5 | 15580 | 15.33 | 0.00 | 23.00 | 0.00 | 1.000 | 5.93 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 2.07 | 316.7 | 64.20 | 287.3 | 43810 | 35.27 | 7.73 | 39.47 | 7.87 | 0.781 | 18.87 (12/0/0) |
| heavy-mixed | prose-type | 1024 | 2.13 | 183.7 | 26.07 | 181.5 | 19065 | 12.47 | 0.00 | 17.00 | 0.00 | 1.000 | 7.80 (0/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.40 | 138.6 | 26.60 | 120.4 | 16690 | 15.40 | 0.00 | 23.80 | 0.00 | 1.000 | 5.87 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.53 | 149.1 | 27.73 | 131.3 | 16056 | 13.20 | 0.00 | 15.40 | 0.00 | 1.000 | 5.87 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | -8408.5 | 48 | 88.3 |
| heavy-mixed | widget-adjacent | 10 | 12950.4 | -82 | 21.6 |
| heavy-mixed | delete-burst | 10 | 6896.6 | 114 | 26.9 |
| heavy-mixed | prose-type | 100 | 3236.9 | -238 | 55.9 |
| heavy-mixed | widget-adjacent | 100 | 23191.9 | -2 | 52.4 |
| heavy-mixed | delete-burst | 100 | 4100.0 | -229 | 45.9 |
| heavy-mixed | prose-type | 1024 | 32481.2 | -377 | 63.9 |
| heavy-mixed | widget-adjacent | 1024 | -25178.0 | 332 | 49.8 |
| heavy-mixed | delete-burst | 1024 | -28892.3 | -126 | 51.3 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | delete-burst | 100 | dql | 35 | 8 | 0 | 36 | 0 | 1.70 | 0.212 |
| heavy-mixed | delete-burst | 100 | table-block | 35 | 3 | 0 | 0 | 0 | 1.30 | 0.433 |
| heavy-mixed | delete-burst | 100 | media | 27 | 3 | 0 | 3 | 0 | 1.10 | 0.367 |
| heavy-mixed | delete-burst | 100 | tasks | 40 | 3 | 0 | 0 | 0 | 0.60 | 0.200 |
| heavy-mixed | delete-burst | 100 | mermaid | 40 | 3 | 0 | 0 | 0 | 0.20 | 0.067 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@100KB: median = 261.30ms; p95 = max (nearest-rank at n=15); raw max = 267.50ms
  - heavy-mixed/delete-burst@1024KB: median = 257.70ms; p95 = max (nearest-rank at n=15); raw max = 270.60ms
  - heavy-mixed/widget-adjacent@1024KB: median = 256.70ms; p95 = max (nearest-rank at n=15); raw max = 259.80ms
  - heavy-mixed/widget-adjacent@100KB: median = 256.10ms; p95 = max (nearest-rank at n=15); raw max = 257.60ms
  - heavy-mixed/delete-burst@10KB: median = 255.90ms; p95 = max (nearest-rank at n=15); raw max = 258.50ms
  - heavy-mixed/prose-type@1024KB: median = 255.80ms; p95 = max (nearest-rank at n=15); raw max = 257.00ms
  - heavy-mixed/widget-adjacent@10KB: median = 255.20ms; p95 = max (nearest-rank at n=15); raw max = 258.50ms
  - heavy-mixed/prose-type@100KB: median = 252.80ms; p95 = max (nearest-rank at n=15); raw max = 255.50ms
  - heavy-mixed/prose-type@10KB: median = 16.50ms; p95 = max (nearest-rank at n=15); raw max = 17.30ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-12-25T22:55:35.133Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 16.50 | 16.50 | 17.30 | 17.30 | dispatch p95=8.60ms, frame p95=17.30ms, builds/key=1.07, ranges/key=125.9, docBytes/key=13031, measures/key=6.00 |
| heavy-mixed:10KB | widget-adjacent | 15 | 255.20 | 255.20 | 258.50 | 258.50 | dispatch p95=8.10ms, frame p95=258.50ms, builds/key=1.40, ranges/key=154.0, docBytes/key=15746, measures/key=7.20 |
| heavy-mixed:10KB | delete-burst | 15 | 255.90 | 255.90 | 258.50 | 258.50 | dispatch p95=8.20ms, frame p95=258.50ms, builds/key=1.40, ranges/key=137.1, docBytes/key=14261, measures/key=5.80 |
| heavy-mixed:100KB | prose-type | 15 | 252.80 | 252.80 | 255.50 | 255.50 | dispatch p95=5.30ms, frame p95=255.50ms, builds/key=1.40, ranges/key=175.0, docBytes/key=19631, measures/key=5.93 |
| heavy-mixed:100KB | widget-adjacent | 15 | 256.10 | 256.10 | 257.60 | 257.60 | dispatch p95=7.20ms, frame p95=257.60ms, builds/key=1.53, ranges/key=133.4, docBytes/key=15580, measures/key=5.93 |
| heavy-mixed:100KB | delete-burst | 15 | 261.30 | 261.30 | 267.50 | 267.50 | dispatch p95=17.10ms, frame p95=267.50ms, builds/key=2.07, ranges/key=316.7, docBytes/key=43810, measures/key=18.87 |
| heavy-mixed:1MB | prose-type | 15 | 255.80 | 255.80 | 257.00 | 257.00 | dispatch p95=6.80ms, frame p95=257.00ms, builds/key=2.13, ranges/key=183.7, docBytes/key=19065, measures/key=7.80 |
| heavy-mixed:1MB | widget-adjacent | 15 | 256.70 | 256.70 | 259.80 | 259.80 | dispatch p95=9.60ms, frame p95=259.80ms, builds/key=1.40, ranges/key=138.6, docBytes/key=16690, measures/key=5.87 |
| heavy-mixed:1MB | delete-burst | 15 | 257.70 | 257.70 | 270.60 | 270.60 | dispatch p95=23.00ms, frame p95=270.60ms, builds/key=1.53, ranges/key=149.1, docBytes/key=16056, measures/key=5.87 |
