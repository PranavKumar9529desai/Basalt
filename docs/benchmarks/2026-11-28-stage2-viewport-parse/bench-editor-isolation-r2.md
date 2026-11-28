# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-28T04:53:27.688Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 2.30 | 3.20 | 3.90 | 16.70 | 17.50 | 106.10 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 4.00 | 4.80 | 10.00 | 16.80 | 17.30 | 17.40 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 2.30 | 2.70 | 3.60 | 16.60 | 17.10 | 17.70 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 3.80 | 13.50 | 22.10 | 16.70 | 17.20 | 23.20 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 2.10 | 2.60 | 3.40 | 16.70 | 17.10 | 17.30 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 3.80 | 4.30 | 5.00 | 16.70 | 17.10 | 17.20 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 2.40 | 2.90 | 3.90 | 16.70 | 17.20 | 18.40 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 4.00 | 5.70 | 15.50 | 16.70 | 21.40 | 40.40 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 2.10 | 2.60 | 3.00 | 16.70 | 17.20 | 17.60 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 3.70 | 6.30 | 8.10 | 16.70 | 17.70 | 20.80 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 2.10 | 2.80 | 3.50 | 16.70 | 17.10 | 17.30 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 3.70 | 4.20 | 4.40 | 16.60 | 17.10 | 17.50 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 1.90 | 2.20 | 2.30 | 16.70 | 17.10 | 17.40 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 3.50 | 3.90 | 3.90 | 16.60 | 17.30 | 17.50 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 3.20 | 4.20 | 5.60 | 16.70 | 17.40 | 17.60 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 5.40 | 7.30 | 7.30 | 16.60 | 20.10 | 25.20 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.03 | 0.5 | 0.03 | 0.7 | 133 | 0.03 | 0.00 | 0.07 | 0.00 | 1.000 | 6.18 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 0.13 | 21.6 | 1.60 | 16.5 | 1142 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.43 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 0.20 | 235.3 | 17.48 | 175.6 | 13505 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 7.48 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.24 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.15 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.15 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 0.13 | 16.9 | 3.07 | 16.1 | 1875 | 1.47 | 0.00 | 2.00 | 0.00 | 1.000 | 6.43 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.12 | 15.4 | 2.64 | 14.4 | 1718 | 1.20 | 0.00 | 1.56 | 0.00 | 1.000 | 7.12 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | -8780.0 | 0 | 30.3 |
| heavy-mixed | prose-type | 1024 | -3838.9 | -4 | 28.0 |
| heavy-mixed | prose-type | 100 | 7980.6 | 0 | 26.4 |
| heavy-mixed | prose-type | 1024 | 20646.5 | 162 | 26.4 |
| heavy-mixed | prose-type | 100 | 11274.3 | 0 | 25.7 |
| heavy-mixed | prose-type | 1024 | 16837.6 | 32 | 25.9 |
| heavy-mixed | prose-type | 100 | -1500.7 | 0 | 23.9 |
| heavy-mixed | prose-type | 1024 | 1132.9 | 178 | 25.7 |
| heavy-mixed | prose-type | 100 | 3702.7 | 0 | 27.1 |
| heavy-mixed | prose-type | 1024 | -78637.2 | -4 | 25.5 |
| heavy-mixed | prose-type | 100 | 151.1 | 0 | 24.3 |
| heavy-mixed | prose-type | 1024 | -1330.1 | 0 | 25.8 |
| heavy-mixed | prose-type | 100 | 5584.9 | 0 | 22.4 |
| heavy-mixed | prose-type | 1024 | -601.2 | 0 | 26.1 |
| heavy-mixed | prose-type | 100 | 16984.4 | 42 | 41.3 |
| heavy-mixed | prose-type | 1024 | 14708.4 | 623 | 31.6 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | table-block | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | dql | 24 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | math-block | 16 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | table-block | 16 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | mermaid | 16 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - +live-preview heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 21.40ms; raw max = 40.40ms
  - full heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 20.10ms; raw max = 25.20ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.70ms; raw max = 20.80ms
  - base heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.50ms; raw max = 106.10ms
  - full heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.40ms; raw max = 17.60ms
  - base heavy-mixed/prose-type@1024KB: median = 16.80ms; p95 = 17.30ms; raw max = 17.40ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.30ms; raw max = 17.50ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.20ms; raw max = 18.40ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.20ms; raw max = 23.20ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.20ms; raw max = 17.60ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.70ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.10ms; raw max = 17.40ms
  - +input heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.10ms; raw max = 17.30ms
  - +input heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.10ms; raw max = 17.20ms
  - +links heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.10ms; raw max = 17.30ms
  - +links heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.50ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-28T04:53:27.688Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.70 | 16.70 | 17.50 | 106.10 | dispatch p95=3.20ms, frame p95=17.50ms, builds/key=0.03, ranges/key=0.5, docBytes/key=133, measures/key=6.18 |
| base:1MB | prose-type | 25 | 16.80 | 16.80 | 17.30 | 17.40 | dispatch p95=4.80ms, frame p95=17.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +syntax:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 17.70 | dispatch p95=2.70ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +syntax:1MB | prose-type | 25 | 16.70 | 16.70 | 17.20 | 23.20 | dispatch p95=13.50ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.10 | 17.30 | dispatch p95=2.60ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +input:1MB | prose-type | 25 | 16.70 | 16.70 | 17.10 | 17.20 | dispatch p95=4.30ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +live-preview:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 18.40 | dispatch p95=2.90ms, frame p95=17.20ms, builds/key=0.13, ranges/key=21.6, docBytes/key=1142, measures/key=6.43 |
| +live-preview:1MB | prose-type | 25 | 16.70 | 16.70 | 21.40 | 40.40 | dispatch p95=5.70ms, frame p95=21.40ms, builds/key=0.20, ranges/key=235.3, docBytes/key=13505, measures/key=7.48 |
| +suggestions:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 17.60 | dispatch p95=2.60ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +suggestions:1MB | prose-type | 25 | 16.70 | 16.70 | 17.70 | 20.80 | dispatch p95=6.30ms, frame p95=17.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.24 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 17.10 | 17.30 | dispatch p95=2.80ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.15 |
| +links:1MB | prose-type | 25 | 16.60 | 16.60 | 17.10 | 17.50 | dispatch p95=4.20ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +block-widgets:100KB | prose-type | 60 | 16.70 | 16.70 | 17.10 | 17.40 | dispatch p95=2.20ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.15 |
| +block-widgets:1MB | prose-type | 25 | 16.60 | 16.60 | 17.30 | 17.50 | dispatch p95=3.90ms, frame p95=17.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.16 |
| full:100KB | prose-type | 60 | 16.70 | 16.70 | 17.40 | 17.60 | dispatch p95=4.20ms, frame p95=17.40ms, builds/key=0.13, ranges/key=16.9, docBytes/key=1875, measures/key=6.43 |
| full:1MB | prose-type | 25 | 16.60 | 16.60 | 20.10 | 25.20 | dispatch p95=7.30ms, frame p95=20.10ms, builds/key=0.12, ranges/key=15.4, docBytes/key=1718, measures/key=7.12 |
