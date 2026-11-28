# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-28T07:31:11.087Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 8.90 | 80.70 | 184.80 | 19.20 | 165.30 | 756.20 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 25.00 | 32.10 | 74.30 | 36.50 | 132.50 | 136.20 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 5.10 | 20.70 | 26.70 | 19.80 | 45.30 | 57.60 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 25.30 | 35.30 | 40.60 | 36.20 | 135.80 | 137.30 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 6.20 | 9.30 | 13.90 | 17.30 | 26.60 | 32.40 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 25.90 | 62.40 | 83.80 | 35.80 | 141.40 | 169.80 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 9.00 | 27.20 | 31.50 | 32.30 | 55.30 | 72.20 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 32.00 | 77.90 | 106.30 | 88.70 | 205.30 | 271.30 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 5.80 | 25.40 | 59.40 | 18.80 | 54.60 | 76.10 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 25.80 | 61.60 | 73.60 | 39.60 | 138.70 | 145.10 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 5.10 | 22.80 | 31.30 | 20.00 | 46.90 | 66.60 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 23.80 | 52.00 | 56.70 | 32.30 | 131.00 | 141.90 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 6.10 | 15.20 | 19.70 | 20.80 | 41.00 | 59.80 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 24.60 | 27.90 | 28.30 | 35.60 | 131.20 | 137.30 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 13.60 | 34.90 | 89.50 | 34.40 | 97.80 | 253.00 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 26.90 | 43.90 | 64.90 | 67.40 | 156.20 | 160.90 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.03 | 0.6 | 0.07 | 0.6 | 18 | 0.03 | 0.00 | 0.07 | 0.00 | 1.000 | 6.17 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.13 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 0.05 | 6.3 | 0.45 | 4.5 | 283 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.28 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 0.16 | 43.8 | 3.24 | 33.0 | 2543 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 9.64 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.13 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.15 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.13 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 0.10 | 9.6 | 1.67 | 8.4 | 912 | 0.80 | 0.00 | 0.67 | 0.00 | 1.000 | 6.45 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.24 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 7.12 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 28160.7 | 2 | 57.3 |
| heavy-mixed | prose-type | 1024 | -9661.7 | -5 | 121.2 |
| heavy-mixed | prose-type | 100 | 14036.7 | 150 | 26.8 |
| heavy-mixed | prose-type | 1024 | 27418.6 | 0 | 57.5 |
| heavy-mixed | prose-type | 100 | 14938.6 | 21 | 31.2 |
| heavy-mixed | prose-type | 1024 | 24966.5 | 24 | 36.7 |
| heavy-mixed | prose-type | 100 | -17474.7 | 0 | 25.3 |
| heavy-mixed | prose-type | 1024 | 13393.9 | 13 | 28.5 |
| heavy-mixed | prose-type | 100 | -8500.0 | 2 | 26.0 |
| heavy-mixed | prose-type | 1024 | 11486.6 | -5 | 32.6 |
| heavy-mixed | prose-type | 100 | 13134.4 | 2 | 42.6 |
| heavy-mixed | prose-type | 1024 | -3655.7 | -5 | 48.8 |
| heavy-mixed | prose-type | 100 | -7009.7 | 2 | 25.9 |
| heavy-mixed | prose-type | 1024 | 7848.0 | 0 | 38.3 |
| heavy-mixed | prose-type | 100 | 14758.5 | 0 | 61.9 |
| heavy-mixed | prose-type | 1024 | -11304.7 | 0 | 41.8 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | frontmatter | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | mermaid | 12 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | tasks | 12 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | dql | 12 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | math-block | 6 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - +live-preview heavy-mixed/prose-type@1024KB: median = 88.70ms; p95 = 205.30ms; raw max = 271.30ms
  - base heavy-mixed/prose-type@100KB: median = 19.20ms; p95 = 165.30ms; raw max = 756.20ms
  - full heavy-mixed/prose-type@1024KB: median = 67.40ms; p95 = 156.20ms; raw max = 160.90ms
  - +input heavy-mixed/prose-type@1024KB: median = 35.80ms; p95 = 141.40ms; raw max = 169.80ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 39.60ms; p95 = 138.70ms; raw max = 145.10ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 36.20ms; p95 = 135.80ms; raw max = 137.30ms
  - base heavy-mixed/prose-type@1024KB: median = 36.50ms; p95 = 132.50ms; raw max = 136.20ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 35.60ms; p95 = 131.20ms; raw max = 137.30ms
  - +links heavy-mixed/prose-type@1024KB: median = 32.30ms; p95 = 131.00ms; raw max = 141.90ms
  - full heavy-mixed/prose-type@100KB: median = 34.40ms; p95 = 97.80ms; raw max = 253.00ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 32.30ms; p95 = 55.30ms; raw max = 72.20ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 18.80ms; p95 = 54.60ms; raw max = 76.10ms
  - +links heavy-mixed/prose-type@100KB: median = 20.00ms; p95 = 46.90ms; raw max = 66.60ms
  - +syntax heavy-mixed/prose-type@100KB: median = 19.80ms; p95 = 45.30ms; raw max = 57.60ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 20.80ms; p95 = 41.00ms; raw max = 59.80ms
  - +input heavy-mixed/prose-type@100KB: median = 17.30ms; p95 = 26.60ms; raw max = 32.40ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-28T07:31:11.091Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 19.20 | 19.20 | 165.30 | 756.20 | dispatch p95=80.70ms, frame p95=165.30ms, builds/key=0.03, ranges/key=0.6, docBytes/key=18, measures/key=6.17 |
| base:1MB | prose-type | 25 | 36.50 | 36.50 | 132.50 | 136.20 | dispatch p95=32.10ms, frame p95=132.50ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +syntax:100KB | prose-type | 60 | 19.80 | 19.80 | 45.30 | 57.60 | dispatch p95=20.70ms, frame p95=45.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.13 |
| +syntax:1MB | prose-type | 25 | 36.20 | 36.20 | 135.80 | 137.30 | dispatch p95=35.30ms, frame p95=135.80ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +input:100KB | prose-type | 60 | 17.30 | 17.30 | 26.60 | 32.40 | dispatch p95=9.30ms, frame p95=26.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +input:1MB | prose-type | 25 | 35.80 | 35.80 | 141.40 | 169.80 | dispatch p95=62.40ms, frame p95=141.40ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +live-preview:100KB | prose-type | 60 | 32.30 | 32.30 | 55.30 | 72.20 | dispatch p95=27.20ms, frame p95=55.30ms, builds/key=0.05, ranges/key=6.3, docBytes/key=283, measures/key=6.28 |
| +live-preview:1MB | prose-type | 25 | 88.70 | 88.70 | 205.30 | 271.30 | dispatch p95=77.90ms, frame p95=205.30ms, builds/key=0.16, ranges/key=43.8, docBytes/key=2543, measures/key=9.64 |
| +suggestions:100KB | prose-type | 60 | 18.80 | 18.80 | 54.60 | 76.10 | dispatch p95=25.40ms, frame p95=54.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.13 |
| +suggestions:1MB | prose-type | 25 | 39.60 | 39.60 | 138.70 | 145.10 | dispatch p95=61.60ms, frame p95=138.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +links:100KB | prose-type | 60 | 20.00 | 20.00 | 46.90 | 66.60 | dispatch p95=22.80ms, frame p95=46.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.15 |
| +links:1MB | prose-type | 25 | 32.30 | 32.30 | 131.00 | 141.90 | dispatch p95=52.00ms, frame p95=131.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +block-widgets:100KB | prose-type | 60 | 20.80 | 20.80 | 41.00 | 59.80 | dispatch p95=15.20ms, frame p95=41.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.13 |
| +block-widgets:1MB | prose-type | 25 | 35.60 | 35.60 | 131.20 | 137.30 | dispatch p95=27.90ms, frame p95=131.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| full:100KB | prose-type | 60 | 34.40 | 34.40 | 97.80 | 253.00 | dispatch p95=34.90ms, frame p95=97.80ms, builds/key=0.10, ranges/key=9.6, docBytes/key=912, measures/key=6.45 |
| full:1MB | prose-type | 25 | 67.40 | 67.40 | 156.20 | 160.90 | dispatch p95=43.90ms, frame p95=156.20ms, builds/key=0.24, ranges/key=0.0, docBytes/key=0, measures/key=7.12 |
