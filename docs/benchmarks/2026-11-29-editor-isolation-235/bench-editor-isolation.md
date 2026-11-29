# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-29T07:54:12.151Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 7.20 | 26.20 | 66.70 | 17.40 | 51.70 | 604.30 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 26.60 | 28.90 | 29.50 | 39.20 | 133.10 | 141.80 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 8.30 | 10.70 | 13.60 | 20.60 | 43.10 | 62.00 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 25.00 | 35.40 | 51.60 | 36.20 | 134.60 | 136.50 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 7.20 | 9.20 | 9.50 | 17.60 | 22.80 | 39.10 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 31.50 | 79.10 | 83.60 | 42.60 | 136.80 | 194.00 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 7.10 | 14.40 | 16.70 | 23.20 | 51.30 | 57.30 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 27.70 | 37.40 | 84.40 | 40.90 | 201.30 | 227.90 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 5.20 | 6.70 | 8.20 | 16.60 | 19.00 | 26.80 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 29.60 | 81.90 | 86.60 | 38.10 | 155.30 | 173.30 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 4.70 | 6.90 | 8.20 | 16.20 | 20.00 | 31.20 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 28.10 | 51.10 | 54.90 | 36.10 | 134.60 | 152.10 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 6.20 | 8.40 | 9.60 | 17.20 | 19.80 | 42.40 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 28.70 | 63.50 | 71.00 | 37.50 | 128.90 | 151.80 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 8.60 | 18.80 | 66.80 | 29.50 | 80.60 | 98.20 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 26.10 | 86.30 | 119.40 | 40.90 | 200.40 | 312.60 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.03 | 0.6 | 0.07 | 0.6 | 18 | 0.03 | 0.00 | 0.07 | 0.00 | 1.000 | 6.17 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 1.07 | 133.3 | 9.42 | 94.0 | 6198 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 0.24 | 57.0 | 4.24 | 42.8 | 5007 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 8.08 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.18 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.18 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 1.18 | 105.0 | 18.82 | 89.3 | 10382 | 9.22 | 0.00 | 11.53 | 0.00 | 1.000 | 6.78 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.24 | 7.2 | 1.36 | 7.2 | 1182 | 0.72 | 0.32 | 0.56 | 0.00 | 0.556 | 7.12 (1/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 2666.3 | 2 | 50.0 |
| heavy-mixed | prose-type | 1024 | -4839.4 | 0 | 42.6 |
| heavy-mixed | prose-type | 100 | -9850.4 | 150 | 32.8 |
| heavy-mixed | prose-type | 1024 | 16700.7 | 70 | 53.1 |
| heavy-mixed | prose-type | 100 | 14163.2 | 21 | 36.4 |
| heavy-mixed | prose-type | 1024 | -11950.0 | 24 | 31.0 |
| heavy-mixed | prose-type | 100 | 22400.1 | 168 | 51.6 |
| heavy-mixed | prose-type | 1024 | -12036.9 | 22 | 64.7 |
| heavy-mixed | prose-type | 100 | 11782.7 | 2 | 24.7 |
| heavy-mixed | prose-type | 1024 | -12377.6 | -5 | 39.3 |
| heavy-mixed | prose-type | 100 | 10973.6 | 2 | 23.6 |
| heavy-mixed | prose-type | 1024 | -7354.8 | -5 | 28.6 |
| heavy-mixed | prose-type | 100 | 10677.5 | 0 | 23.3 |
| heavy-mixed | prose-type | 1024 | 24297.2 | -5 | 43.5 |
| heavy-mixed | prose-type | 100 | -97780.9 | 721 | 77.5 |
| heavy-mixed | prose-type | 1024 | -5676.6 | 775 | 79.4 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| full | heavy-mixed | prose-type | 1024 | table-block | 3 | 1 | 0 | 0 | 1 | 14.90 | 14.900 |
| full | heavy-mixed | prose-type | 1024 | tasks | 4 | 1 | 0 | 0 | 0 | 10.40 | 10.400 |
| full | heavy-mixed | prose-type | 1024 | dql | 4 | 1 | 0 | 0 | 0 | 3.90 | 3.900 |
| full | heavy-mixed | prose-type | 1024 | mermaid | 4 | 1 | 0 | 0 | 0 | 2.30 | 2.300 |
| full | heavy-mixed | prose-type | 1024 | math-block | 3 | 1 | 0 | 0 | 1 | 0.50 | 0.500 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - +live-preview heavy-mixed/prose-type@1024KB: median = 40.90ms; p95 = 201.30ms; raw max = 227.90ms
  - full heavy-mixed/prose-type@1024KB: median = 40.90ms; p95 = 200.40ms; raw max = 312.60ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 38.10ms; p95 = 155.30ms; raw max = 173.30ms
  - +input heavy-mixed/prose-type@1024KB: median = 42.60ms; p95 = 136.80ms; raw max = 194.00ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 36.20ms; p95 = 134.60ms; raw max = 136.50ms
  - +links heavy-mixed/prose-type@1024KB: median = 36.10ms; p95 = 134.60ms; raw max = 152.10ms
  - base heavy-mixed/prose-type@1024KB: median = 39.20ms; p95 = 133.10ms; raw max = 141.80ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 37.50ms; p95 = 128.90ms; raw max = 151.80ms
  - full heavy-mixed/prose-type@100KB: median = 29.50ms; p95 = 80.60ms; raw max = 98.20ms
  - base heavy-mixed/prose-type@100KB: median = 17.40ms; p95 = 51.70ms; raw max = 604.30ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 23.20ms; p95 = 51.30ms; raw max = 57.30ms
  - +syntax heavy-mixed/prose-type@100KB: median = 20.60ms; p95 = 43.10ms; raw max = 62.00ms
  - +input heavy-mixed/prose-type@100KB: median = 17.60ms; p95 = 22.80ms; raw max = 39.10ms
  - +links heavy-mixed/prose-type@100KB: median = 16.20ms; p95 = 20.00ms; raw max = 31.20ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 17.20ms; p95 = 19.80ms; raw max = 42.40ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 19.00ms; raw max = 26.80ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-29T07:54:12.154Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 17.40 | 17.40 | 51.70 | 604.30 | dispatch p95=26.20ms, frame p95=51.70ms, builds/key=0.03, ranges/key=0.6, docBytes/key=18, measures/key=6.17 |
| base:1MB | prose-type | 25 | 39.20 | 39.20 | 133.10 | 141.80 | dispatch p95=28.90ms, frame p95=133.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +syntax:100KB | prose-type | 60 | 20.60 | 20.60 | 43.10 | 62.00 | dispatch p95=10.70ms, frame p95=43.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +syntax:1MB | prose-type | 25 | 36.20 | 36.20 | 134.60 | 136.50 | dispatch p95=35.40ms, frame p95=134.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +input:100KB | prose-type | 60 | 17.60 | 17.60 | 22.80 | 39.10 | dispatch p95=9.20ms, frame p95=22.80ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +input:1MB | prose-type | 25 | 42.60 | 42.60 | 136.80 | 194.00 | dispatch p95=79.10ms, frame p95=136.80ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +live-preview:100KB | prose-type | 60 | 23.20 | 23.20 | 51.30 | 57.30 | dispatch p95=14.40ms, frame p95=51.30ms, builds/key=1.07, ranges/key=133.3, docBytes/key=6198, measures/key=6.17 |
| +live-preview:1MB | prose-type | 25 | 40.90 | 40.90 | 201.30 | 227.90 | dispatch p95=37.40ms, frame p95=201.30ms, builds/key=0.24, ranges/key=57.0, docBytes/key=5007, measures/key=8.08 |
| +suggestions:100KB | prose-type | 60 | 16.60 | 16.60 | 19.00 | 26.80 | dispatch p95=6.70ms, frame p95=19.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.18 |
| +suggestions:1MB | prose-type | 25 | 38.10 | 38.10 | 155.30 | 173.30 | dispatch p95=81.90ms, frame p95=155.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +links:100KB | prose-type | 60 | 16.20 | 16.20 | 20.00 | 31.20 | dispatch p95=6.90ms, frame p95=20.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.18 |
| +links:1MB | prose-type | 25 | 36.10 | 36.10 | 134.60 | 152.10 | dispatch p95=51.10ms, frame p95=134.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +block-widgets:100KB | prose-type | 60 | 17.20 | 17.20 | 19.80 | 42.40 | dispatch p95=8.40ms, frame p95=19.80ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +block-widgets:1MB | prose-type | 25 | 37.50 | 37.50 | 128.90 | 151.80 | dispatch p95=63.50ms, frame p95=128.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| full:100KB | prose-type | 60 | 29.50 | 29.50 | 80.60 | 98.20 | dispatch p95=18.80ms, frame p95=80.60ms, builds/key=1.18, ranges/key=105.0, docBytes/key=10382, measures/key=6.78 |
| full:1MB | prose-type | 25 | 40.90 | 40.90 | 200.40 | 312.60 | dispatch p95=86.30ms, frame p95=200.40ms, builds/key=0.24, ranges/key=7.2, docBytes/key=1182, measures/key=7.12 |
