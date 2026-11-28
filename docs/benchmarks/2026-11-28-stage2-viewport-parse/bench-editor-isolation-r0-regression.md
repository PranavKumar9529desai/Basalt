# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-28T04:31:16.588Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 21.30 | 21.90 | 22.10 | 23.20 | 76.40 | 124.60 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 21.40 | 22.50 | 22.50 | 23.50 | 109.00 | 123.70 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 21.20 | 21.80 | 22.10 | 23.50 | 32.60 | 123.40 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 21.40 | 22.10 | 22.30 | 23.40 | 25.10 | 123.50 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 21.30 | 21.70 | 22.40 | 23.10 | 27.00 | 123.40 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 21.40 | 21.90 | 22.00 | 23.50 | 25.50 | 122.90 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 21.30 | 24.30 | 26.50 | 27.80 | 40.60 | 130.10 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 22.20 | 29.70 | 36.70 | 30.10 | 39.20 | 124.90 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 21.30 | 21.50 | 21.70 | 23.00 | 24.80 | 123.40 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 21.30 | 21.80 | 22.00 | 23.10 | 107.30 | 124.40 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 21.00 | 21.50 | 21.80 | 22.80 | 25.00 | 123.70 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 21.30 | 22.10 | 22.60 | 23.40 | 27.40 | 123.10 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 20.70 | 21.50 | 22.20 | 22.70 | 24.60 | 123.40 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 21.30 | 21.80 | 22.40 | 23.10 | 104.70 | 123.50 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 21.70 | 25.10 | 26.00 | 32.20 | 43.60 | 135.70 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 26.20 | 29.60 | 30.30 | 30.50 | 126.50 | 127.30 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.03 | 0.5 | 0.03 | 0.7 | 133 | 0.03 | 0.00 | 0.07 | 0.00 | 1.000 | 6.08 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.00 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.52 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.00 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.53 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.36 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 56067.5 | 0 | 25.8 |
| heavy-mixed | prose-type | 1024 | 1411.8 | 0 | 24.6 |
| heavy-mixed | prose-type | 100 | -38550.0 | 4 | 19.6 |
| heavy-mixed | prose-type | 1024 | 26534.2 | 91 | 24.2 |
| heavy-mixed | prose-type | 100 | 60051.2 | 5 | 18.7 |
| heavy-mixed | prose-type | 1024 | 43459.3 | 24 | 23.2 |
| heavy-mixed | prose-type | 100 | 50323.4 | 0 | 16.6 |
| heavy-mixed | prose-type | 1024 | 63367.0 | 204 | 22.9 |
| heavy-mixed | prose-type | 100 | 56664.4 | 5 | 16.4 |
| heavy-mixed | prose-type | 1024 | 29592.5 | -5 | 22.6 |
| heavy-mixed | prose-type | 100 | 38715.8 | 5 | 19.3 |
| heavy-mixed | prose-type | 1024 | 22654.1 | -5 | 24.2 |
| heavy-mixed | prose-type | 100 | 40635.7 | 5 | 16.4 |
| heavy-mixed | prose-type | 1024 | 30788.3 | 0 | 22.6 |
| heavy-mixed | prose-type | 100 | 345143.8 | 0 | 23.3 |
| heavy-mixed | prose-type | 1024 | -628861.4 | 509 | 23.7 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | table-block | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - full heavy-mixed/prose-type@1024KB: median = 30.50ms; p95 = 126.50ms; raw max = 127.30ms
  - base heavy-mixed/prose-type@1024KB: median = 23.50ms; p95 = 109.00ms; raw max = 123.70ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 23.10ms; p95 = 107.30ms; raw max = 124.40ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 23.10ms; p95 = 104.70ms; raw max = 123.50ms
  - base heavy-mixed/prose-type@100KB: median = 23.20ms; p95 = 76.40ms; raw max = 124.60ms
  - full heavy-mixed/prose-type@100KB: median = 32.20ms; p95 = 43.60ms; raw max = 135.70ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 27.80ms; p95 = 40.60ms; raw max = 130.10ms
  - +live-preview heavy-mixed/prose-type@1024KB: median = 30.10ms; p95 = 39.20ms; raw max = 124.90ms
  - +syntax heavy-mixed/prose-type@100KB: median = 23.50ms; p95 = 32.60ms; raw max = 123.40ms
  - +links heavy-mixed/prose-type@1024KB: median = 23.40ms; p95 = 27.40ms; raw max = 123.10ms
  - +input heavy-mixed/prose-type@100KB: median = 23.10ms; p95 = 27.00ms; raw max = 123.40ms
  - +input heavy-mixed/prose-type@1024KB: median = 23.50ms; p95 = 25.50ms; raw max = 122.90ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 23.40ms; p95 = 25.10ms; raw max = 123.50ms
  - +links heavy-mixed/prose-type@100KB: median = 22.80ms; p95 = 25.00ms; raw max = 123.70ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 23.00ms; p95 = 24.80ms; raw max = 123.40ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 22.70ms; p95 = 24.60ms; raw max = 123.40ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-28T04:31:16.589Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 23.20 | 23.20 | 76.40 | 124.60 | dispatch p95=21.90ms, frame p95=76.40ms, builds/key=0.03, ranges/key=0.5, docBytes/key=133, measures/key=6.08 |
| base:1MB | prose-type | 25 | 23.50 | 23.50 | 109.00 | 123.70 | dispatch p95=22.50ms, frame p95=109.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.00 |
| +syntax:100KB | prose-type | 60 | 23.50 | 23.50 | 32.60 | 123.40 | dispatch p95=21.80ms, frame p95=32.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +syntax:1MB | prose-type | 25 | 23.40 | 23.40 | 25.10 | 123.50 | dispatch p95=22.10ms, frame p95=25.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +input:100KB | prose-type | 60 | 23.10 | 23.10 | 27.00 | 123.40 | dispatch p95=21.70ms, frame p95=27.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +input:1MB | prose-type | 25 | 23.50 | 23.50 | 25.50 | 122.90 | dispatch p95=21.90ms, frame p95=25.50ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +live-preview:100KB | prose-type | 60 | 27.80 | 27.80 | 40.60 | 130.10 | dispatch p95=24.30ms, frame p95=40.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.52 |
| +live-preview:1MB | prose-type | 25 | 30.10 | 30.10 | 39.20 | 124.90 | dispatch p95=29.70ms, frame p95=39.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +suggestions:100KB | prose-type | 60 | 23.00 | 23.00 | 24.80 | 123.40 | dispatch p95=21.50ms, frame p95=24.80ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +suggestions:1MB | prose-type | 25 | 23.10 | 23.10 | 107.30 | 124.40 | dispatch p95=21.80ms, frame p95=107.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +links:100KB | prose-type | 60 | 22.80 | 22.80 | 25.00 | 123.70 | dispatch p95=21.50ms, frame p95=25.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +links:1MB | prose-type | 25 | 23.40 | 23.40 | 27.40 | 123.10 | dispatch p95=22.10ms, frame p95=27.40ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +block-widgets:100KB | prose-type | 60 | 22.70 | 22.70 | 24.60 | 123.40 | dispatch p95=21.50ms, frame p95=24.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +block-widgets:1MB | prose-type | 25 | 23.10 | 23.10 | 104.70 | 123.50 | dispatch p95=21.80ms, frame p95=104.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.00 |
| full:100KB | prose-type | 60 | 32.20 | 32.20 | 43.60 | 135.70 | dispatch p95=25.10ms, frame p95=43.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.53 |
| full:1MB | prose-type | 25 | 30.50 | 30.50 | 126.50 | 127.30 | dispatch p95=29.60ms, frame p95=126.50ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.36 |
