# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-28T06:09:41.571Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 1.60 | 2.00 | 2.40 | 16.70 | 17.20 | 38.20 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 3.40 | 23.50 | 25.90 | 16.70 | 27.30 | 28.30 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 1.60 | 1.90 | 2.40 | 16.60 | 17.10 | 17.50 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 3.00 | 21.80 | 22.70 | 16.80 | 25.10 | 27.10 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 1.60 | 1.80 | 2.10 | 16.70 | 17.10 | 17.60 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 3.10 | 12.70 | 21.70 | 16.70 | 17.30 | 23.60 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 1.50 | 1.70 | 2.00 | 16.70 | 17.20 | 19.10 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 8.00 | 15.70 | 16.30 | 57.80 | 75.50 | 77.60 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 1.50 | 1.70 | 1.80 | 16.70 | 17.00 | 17.10 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 3.30 | 3.60 | 3.70 | 16.60 | 17.10 | 17.20 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 1.40 | 1.70 | 1.80 | 16.70 | 17.20 | 17.50 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 2.90 | 22.20 | 22.70 | 16.80 | 24.00 | 24.70 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 1.40 | 5.50 | 6.60 | 16.70 | 18.40 | 20.10 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 25.30 | 159.30 | 224.30 | 40.30 | 291.30 | 336.40 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 28.00 | 73.00 | 89.90 | 79.90 | 193.50 | 216.00 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 32.00 | 58.10 | 73.20 | 65.20 | 208.50 | 482.00 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.13 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 0.13 | 23.1 | 1.60 | 17.7 | 1171 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.43 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 0.36 | 418.4 | 31.20 | 314.3 | 24124 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 23.28 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.24 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 1.08 | 119.6 | 20.72 | 111.5 | 13433 | 9.52 | 0.00 | 11.90 | 0.00 | 1.000 | 6.37 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.12 | 17.8 | 3.12 | 17.4 | 2221 | 1.40 | 0.88 | 0.36 | 0.00 | 0.371 | 9.24 (2/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 10859.7 | 0 | 24.7 |
| heavy-mixed | prose-type | 1024 | 12539.3 | -4 | 25.3 |
| heavy-mixed | prose-type | 100 | 4346.1 | 36 | 26.0 |
| heavy-mixed | prose-type | 1024 | -190.4 | 124 | 23.8 |
| heavy-mixed | prose-type | 100 | 10635.1 | 0 | 22.3 |
| heavy-mixed | prose-type | 1024 | 21942.2 | 35 | 24.4 |
| heavy-mixed | prose-type | 100 | 14585.9 | 0 | 21.7 |
| heavy-mixed | prose-type | 1024 | -72127.2 | 252 | 24.1 |
| heavy-mixed | prose-type | 100 | 1718.6 | 0 | 22.7 |
| heavy-mixed | prose-type | 1024 | 11199.7 | -4 | 23.4 |
| heavy-mixed | prose-type | 100 | 3054.1 | 0 | 21.7 |
| heavy-mixed | prose-type | 1024 | 1579.3 | -4 | 23.5 |
| heavy-mixed | prose-type | 100 | 6282.2 | 0 | 21.6 |
| heavy-mixed | prose-type | 1024 | -13695.0 | -4 | 37.9 |
| heavy-mixed | prose-type | 100 | 1331.1 | 851 | 286.7 |
| heavy-mixed | prose-type | 1024 | 19043.1 | 1070 | 44.7 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| full | heavy-mixed | prose-type | 1024 | table-block | 6 | 3 | 0 | 0 | 1 | 22.30 | 7.433 |
| full | heavy-mixed | prose-type | 1024 | tasks | 7 | 3 | 0 | 0 | 1 | 6.50 | 2.167 |
| full | heavy-mixed | prose-type | 1024 | mermaid | 7 | 3 | 0 | 0 | 1 | 4.10 | 1.367 |
| full | heavy-mixed | prose-type | 1024 | dql | 8 | 3 | 0 | 0 | 1 | 3.20 | 1.067 |
| full | heavy-mixed | prose-type | 1024 | math-block | 7 | 1 | 0 | 0 | 1 | 1.40 | 1.400 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 40.30ms; p95 = 291.30ms; raw max = 336.40ms
  - full heavy-mixed/prose-type@1024KB: median = 65.20ms; p95 = 208.50ms; raw max = 482.00ms
  - full heavy-mixed/prose-type@100KB: median = 79.90ms; p95 = 193.50ms; raw max = 216.00ms
  - +live-preview heavy-mixed/prose-type@1024KB: median = 57.80ms; p95 = 75.50ms; raw max = 77.60ms
  - base heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 27.30ms; raw max = 28.30ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 16.80ms; p95 = 25.10ms; raw max = 27.10ms
  - +links heavy-mixed/prose-type@1024KB: median = 16.80ms; p95 = 24.00ms; raw max = 24.70ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 18.40ms; raw max = 20.10ms
  - +input heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.30ms; raw max = 23.60ms
  - base heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.20ms; raw max = 38.20ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.20ms; raw max = 19.10ms
  - +links heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.20ms; raw max = 17.50ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.50ms
  - +input heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.10ms; raw max = 17.60ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.20ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.00ms; raw max = 17.10ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-28T06:09:41.578Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 38.20 | dispatch p95=2.00ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.13 |
| base:1MB | prose-type | 25 | 16.70 | 16.70 | 27.30 | 28.30 | dispatch p95=23.50ms, frame p95=27.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +syntax:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 17.50 | dispatch p95=1.90ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +syntax:1MB | prose-type | 25 | 16.80 | 16.80 | 25.10 | 27.10 | dispatch p95=21.80ms, frame p95=25.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.10 | 17.60 | dispatch p95=1.80ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +input:1MB | prose-type | 25 | 16.70 | 16.70 | 17.30 | 23.60 | dispatch p95=12.70ms, frame p95=17.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +live-preview:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 19.10 | dispatch p95=1.70ms, frame p95=17.20ms, builds/key=0.13, ranges/key=23.1, docBytes/key=1171, measures/key=6.43 |
| +live-preview:1MB | prose-type | 25 | 57.80 | 57.80 | 75.50 | 77.60 | dispatch p95=15.70ms, frame p95=75.50ms, builds/key=0.36, ranges/key=418.4, docBytes/key=24124, measures/key=23.28 |
| +suggestions:100KB | prose-type | 60 | 16.70 | 16.70 | 17.00 | 17.10 | dispatch p95=1.70ms, frame p95=17.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +suggestions:1MB | prose-type | 25 | 16.60 | 16.60 | 17.10 | 17.20 | dispatch p95=3.60ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.24 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 17.50 | dispatch p95=1.70ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +links:1MB | prose-type | 25 | 16.80 | 16.80 | 24.00 | 24.70 | dispatch p95=22.20ms, frame p95=24.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +block-widgets:100KB | prose-type | 60 | 16.70 | 16.70 | 18.40 | 20.10 | dispatch p95=5.50ms, frame p95=18.40ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +block-widgets:1MB | prose-type | 25 | 40.30 | 40.30 | 291.30 | 336.40 | dispatch p95=159.30ms, frame p95=291.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| full:100KB | prose-type | 60 | 79.90 | 79.90 | 193.50 | 216.00 | dispatch p95=73.00ms, frame p95=193.50ms, builds/key=1.08, ranges/key=119.6, docBytes/key=13433, measures/key=6.37 |
| full:1MB | prose-type | 25 | 65.20 | 65.20 | 208.50 | 482.00 | dispatch p95=58.10ms, frame p95=208.50ms, builds/key=0.12, ranges/key=17.8, docBytes/key=2221, measures/key=9.24 |
