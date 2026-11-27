# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-27T21:45:06.720Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 6.20 | 37.10 | 44.20 | 18.60 | 87.60 | 421.50 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 15.60 | 24.20 | 26.40 | 20.10 | 34.20 | 44.20 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 2.60 | 3.10 | 3.50 | 16.60 | 17.10 | 18.70 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 11.70 | 21.80 | 22.50 | 16.20 | 30.60 | 45.60 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 2.70 | 3.10 | 3.60 | 16.70 | 17.10 | 18.10 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 12.00 | 19.10 | 23.10 | 16.90 | 27.70 | 35.10 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 2.20 | 10.40 | 12.40 | 16.70 | 27.30 | 30.00 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 13.00 | 15.80 | 17.50 | 16.80 | 20.90 | 46.10 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 1.90 | 2.80 | 3.30 | 16.70 | 17.10 | 18.70 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 10.30 | 12.90 | 13.60 | 16.60 | 17.20 | 31.80 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 1.50 | 8.80 | 24.70 | 16.70 | 22.10 | 38.20 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 10.80 | 12.70 | 13.40 | 16.70 | 19.70 | 41.20 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 1.40 | 1.70 | 1.90 | 16.60 | 17.20 | 18.00 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 9.70 | 10.40 | 10.50 | 16.60 | 16.90 | 16.90 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 2.30 | 3.30 | 3.70 | 16.70 | 16.90 | 18.20 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 16.80 | 23.00 | 23.60 | 19.10 | 26.10 | 49.40 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.05 | 0.6 | 0.05 | 0.8 | 29 | 0.05 | 0.00 | 0.10 | 0.00 | 1.000 | 6.13 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 0.04 | 48.2 | 3.60 | 36.0 | 2349 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.40 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.04 | 5.1 | 0.88 | 4.8 | 569 | 0.40 | 0.00 | 0.44 | 0.00 | 1.000 | 6.44 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 19024.8 | 2 | 51.4 |
| heavy-mixed | prose-type | 1024 | 11138.0 | -5 | 28.1 |
| heavy-mixed | prose-type | 100 | 3495.7 | 42 | 24.2 |
| heavy-mixed | prose-type | 1024 | 5171.6 | 83 | 25.5 |
| heavy-mixed | prose-type | 100 | 8027.7 | 0 | 22.8 |
| heavy-mixed | prose-type | 1024 | 17152.5 | 20 | 24.4 |
| heavy-mixed | prose-type | 100 | -15830.6 | 0 | 23.0 |
| heavy-mixed | prose-type | 1024 | -4948.6 | 205 | 24.5 |
| heavy-mixed | prose-type | 100 | -1463.4 | 0 | 21.8 |
| heavy-mixed | prose-type | 1024 | 14524.9 | -5 | 23.0 |
| heavy-mixed | prose-type | 100 | 20425.0 | 0 | 21.9 |
| heavy-mixed | prose-type | 1024 | 15763.9 | -5 | 24.1 |
| heavy-mixed | prose-type | 100 | -74.9 | 0 | 21.7 |
| heavy-mixed | prose-type | 1024 | 15883.3 | -5 | 22.9 |
| heavy-mixed | prose-type | 100 | 6775.3 | 0 | 23.5 |
| heavy-mixed | prose-type | 1024 | -126177.3 | 502 | 24.2 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | frontmatter | 3 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 1024 | tasks | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 1024 | dql | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 1024 | math-block | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 1024 | table-block | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - base heavy-mixed/prose-type@100KB: median = 18.60ms; p95 = 87.60ms; raw max = 421.50ms
  - base heavy-mixed/prose-type@1024KB: median = 20.10ms; p95 = 34.20ms; raw max = 44.20ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 16.20ms; p95 = 30.60ms; raw max = 45.60ms
  - +input heavy-mixed/prose-type@1024KB: median = 16.90ms; p95 = 27.70ms; raw max = 35.10ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 27.30ms; raw max = 30.00ms
  - full heavy-mixed/prose-type@1024KB: median = 19.10ms; p95 = 26.10ms; raw max = 49.40ms
  - +links heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 22.10ms; raw max = 38.20ms
  - +live-preview heavy-mixed/prose-type@1024KB: median = 16.80ms; p95 = 20.90ms; raw max = 46.10ms
  - +links heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 19.70ms; raw max = 41.20ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.20ms; raw max = 31.80ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.20ms; raw max = 18.00ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 18.70ms
  - +input heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.10ms; raw max = 18.10ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.10ms; raw max = 18.70ms
  - full heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 16.90ms; raw max = 18.20ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 16.90ms; raw max = 16.90ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-27T21:45:06.721Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 18.60 | 18.60 | 87.60 | 421.50 | dispatch p95=37.10ms, frame p95=87.60ms, builds/key=0.05, ranges/key=0.6, docBytes/key=29, measures/key=6.13 |
| base:1MB | prose-type | 25 | 20.10 | 20.10 | 34.20 | 44.20 | dispatch p95=24.20ms, frame p95=34.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +syntax:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 18.70 | dispatch p95=3.10ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +syntax:1MB | prose-type | 25 | 16.20 | 16.20 | 30.60 | 45.60 | dispatch p95=21.80ms, frame p95=30.60ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.10 | 18.10 | dispatch p95=3.10ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +input:1MB | prose-type | 25 | 16.90 | 16.90 | 27.70 | 35.10 | dispatch p95=19.10ms, frame p95=27.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +live-preview:100KB | prose-type | 60 | 16.70 | 16.70 | 27.30 | 30.00 | dispatch p95=10.40ms, frame p95=27.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +live-preview:1MB | prose-type | 25 | 16.80 | 16.80 | 20.90 | 46.10 | dispatch p95=15.80ms, frame p95=20.90ms, builds/key=0.04, ranges/key=48.2, docBytes/key=2349, measures/key=6.40 |
| +suggestions:100KB | prose-type | 60 | 16.70 | 16.70 | 17.10 | 18.70 | dispatch p95=2.80ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +suggestions:1MB | prose-type | 25 | 16.60 | 16.60 | 17.20 | 31.80 | dispatch p95=12.90ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 22.10 | 38.20 | dispatch p95=8.80ms, frame p95=22.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +links:1MB | prose-type | 25 | 16.70 | 16.70 | 19.70 | 41.20 | dispatch p95=12.70ms, frame p95=19.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +block-widgets:100KB | prose-type | 60 | 16.60 | 16.60 | 17.20 | 18.00 | dispatch p95=1.70ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +block-widgets:1MB | prose-type | 25 | 16.60 | 16.60 | 16.90 | 16.90 | dispatch p95=10.40ms, frame p95=16.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| full:100KB | prose-type | 60 | 16.70 | 16.70 | 16.90 | 18.20 | dispatch p95=3.30ms, frame p95=16.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| full:1MB | prose-type | 25 | 19.10 | 19.10 | 26.10 | 49.40 | dispatch p95=23.00ms, frame p95=26.10ms, builds/key=0.04, ranges/key=5.1, docBytes/key=569, measures/key=6.44 |
