# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-28T06:32:52.206Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 1.70 | 2.80 | 3.50 | 16.60 | 17.10 | 48.10 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 4.70 | 26.80 | 37.80 | 16.70 | 49.70 | 60.50 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 1.60 | 2.40 | 2.50 | 16.70 | 16.90 | 17.20 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 4.10 | 16.60 | 23.50 | 16.70 | 20.20 | 30.30 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 4.00 | 5.40 | 6.30 | 16.70 | 17.30 | 22.50 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 8.10 | 36.50 | 47.30 | 16.70 | 54.90 | 95.80 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 2.70 | 5.20 | 5.70 | 16.60 | 24.70 | 62.10 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 52.50 | 107.20 | 195.60 | 222.10 | 362.40 | 481.20 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 3.60 | 4.60 | 4.80 | 16.60 | 17.40 | 17.80 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 14.40 | 27.50 | 31.70 | 23.10 | 35.70 | 76.90 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 3.10 | 4.00 | 4.30 | 16.70 | 17.40 | 19.30 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 26.90 | 37.70 | 46.40 | 32.80 | 127.40 | 139.90 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 3.20 | 4.20 | 4.40 | 16.70 | 17.60 | 18.50 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 4.50 | 23.90 | 24.30 | 16.80 | 26.50 | 29.30 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 7.60 | 12.60 | 14.10 | 19.00 | 30.60 | 80.40 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 18.60 | 42.80 | 266.80 | 46.80 | 337.50 | 654.50 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.13 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 0.13 | 387.1 | 28.67 | 286.3 | 19167 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 7.55 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 1.04 | 12416.3 | 923.04 | 9234.7 | 1255142 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 37.92 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 0.05 | 113.8 | 19.75 | 107.3 | 11994 | 9.00 | 0.00 | 9.25 | 0.00 | 1.000 | 7.35 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.08 | 753.2 | 130.28 | 710.2 | 128294 | 59.28 | 0.96 | 31.48 | 0.00 | 0.984 | 8.56 (3/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 4324.5 | 2 | 29.6 |
| heavy-mixed | prose-type | 1024 | 22497.8 | -4 | 35.7 |
| heavy-mixed | prose-type | 100 | 13743.8 | 36 | 24.3 |
| heavy-mixed | prose-type | 1024 | 17985.7 | 124 | 26.6 |
| heavy-mixed | prose-type | 100 | 181.3 | 0 | 24.2 |
| heavy-mixed | prose-type | 1024 | 3673.8 | 35 | 27.3 |
| heavy-mixed | prose-type | 100 | -4007.5 | 0 | 51.4 |
| heavy-mixed | prose-type | 1024 | -39499.9 | 162 | 44.9 |
| heavy-mixed | prose-type | 100 | -17089.8 | 0 | 26.0 |
| heavy-mixed | prose-type | 1024 | 2435.2 | -4 | 34.7 |
| heavy-mixed | prose-type | 100 | -6042.5 | 0 | 22.4 |
| heavy-mixed | prose-type | 1024 | 15026.8 | -4 | 33.2 |
| heavy-mixed | prose-type | 100 | 17910.3 | 0 | 22.2 |
| heavy-mixed | prose-type | 1024 | -13804.8 | -4 | 26.2 |
| heavy-mixed | prose-type | 100 | 17166.9 | 0 | 56.1 |
| heavy-mixed | prose-type | 1024 | 10163.4 | 753 | 59.1 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| full | heavy-mixed | prose-type | 100 | mermaid | 36 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | tasks | 36 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | math-block | 36 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | table-block | 36 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | dql | 35 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - +live-preview heavy-mixed/prose-type@1024KB: median = 222.10ms; p95 = 362.40ms; raw max = 481.20ms
  - full heavy-mixed/prose-type@1024KB: median = 46.80ms; p95 = 337.50ms; raw max = 654.50ms
  - +links heavy-mixed/prose-type@1024KB: median = 32.80ms; p95 = 127.40ms; raw max = 139.90ms
  - +input heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 54.90ms; raw max = 95.80ms
  - base heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 49.70ms; raw max = 60.50ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 23.10ms; p95 = 35.70ms; raw max = 76.90ms
  - full heavy-mixed/prose-type@100KB: median = 19.00ms; p95 = 30.60ms; raw max = 80.40ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 16.80ms; p95 = 26.50ms; raw max = 29.30ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 24.70ms; raw max = 62.10ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 20.20ms; raw max = 30.30ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.60ms; raw max = 18.50ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.40ms; raw max = 17.80ms
  - +links heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.40ms; raw max = 19.30ms
  - +input heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.30ms; raw max = 22.50ms
  - base heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 48.10ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 16.90ms; raw max = 17.20ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-28T06:32:52.210Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 48.10 | dispatch p95=2.80ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.13 |
| base:1MB | prose-type | 25 | 16.70 | 16.70 | 49.70 | 60.50 | dispatch p95=26.80ms, frame p95=49.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +syntax:100KB | prose-type | 60 | 16.70 | 16.70 | 16.90 | 17.20 | dispatch p95=2.40ms, frame p95=16.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +syntax:1MB | prose-type | 25 | 16.70 | 16.70 | 20.20 | 30.30 | dispatch p95=16.60ms, frame p95=20.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.30 | 22.50 | dispatch p95=5.40ms, frame p95=17.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +input:1MB | prose-type | 25 | 16.70 | 16.70 | 54.90 | 95.80 | dispatch p95=36.50ms, frame p95=54.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +live-preview:100KB | prose-type | 60 | 16.60 | 16.60 | 24.70 | 62.10 | dispatch p95=5.20ms, frame p95=24.70ms, builds/key=0.13, ranges/key=387.1, docBytes/key=19167, measures/key=7.55 |
| +live-preview:1MB | prose-type | 25 | 222.10 | 222.10 | 362.40 | 481.20 | dispatch p95=107.20ms, frame p95=362.40ms, builds/key=1.04, ranges/key=12416.3, docBytes/key=1255142, measures/key=37.92 |
| +suggestions:100KB | prose-type | 60 | 16.60 | 16.60 | 17.40 | 17.80 | dispatch p95=4.60ms, frame p95=17.40ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +suggestions:1MB | prose-type | 25 | 23.10 | 23.10 | 35.70 | 76.90 | dispatch p95=27.50ms, frame p95=35.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.16 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 17.40 | 19.30 | dispatch p95=4.00ms, frame p95=17.40ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +links:1MB | prose-type | 25 | 32.80 | 32.80 | 127.40 | 139.90 | dispatch p95=37.70ms, frame p95=127.40ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +block-widgets:100KB | prose-type | 60 | 16.70 | 16.70 | 17.60 | 18.50 | dispatch p95=4.20ms, frame p95=17.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +block-widgets:1MB | prose-type | 25 | 16.80 | 16.80 | 26.50 | 29.30 | dispatch p95=23.90ms, frame p95=26.50ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| full:100KB | prose-type | 60 | 19.00 | 19.00 | 30.60 | 80.40 | dispatch p95=12.60ms, frame p95=30.60ms, builds/key=0.05, ranges/key=113.8, docBytes/key=11994, measures/key=7.35 |
| full:1MB | prose-type | 25 | 46.80 | 46.80 | 337.50 | 654.50 | dispatch p95=42.80ms, frame p95=337.50ms, builds/key=0.08, ranges/key=753.2, docBytes/key=128294, measures/key=8.56 |
