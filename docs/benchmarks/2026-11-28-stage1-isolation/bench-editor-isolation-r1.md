# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-27T21:41:56.351Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 2.40 | 3.30 | 3.80 | 16.70 | 17.20 | 115.80 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 9.00 | 10.00 | 11.50 | 16.60 | 17.30 | 25.00 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 2.20 | 2.60 | 2.80 | 16.70 | 17.00 | 17.10 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 9.20 | 10.10 | 10.20 | 16.60 | 17.00 | 17.40 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 2.40 | 2.80 | 3.00 | 16.60 | 17.10 | 17.20 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 8.30 | 9.20 | 9.70 | 16.60 | 17.10 | 17.20 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 2.80 | 4.00 | 4.70 | 16.70 | 17.30 | 20.10 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 8.70 | 11.80 | 12.50 | 16.60 | 17.30 | 29.20 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 2.30 | 2.80 | 3.20 | 16.60 | 17.10 | 17.40 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 8.40 | 8.80 | 8.90 | 16.70 | 17.10 | 17.10 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 2.10 | 2.30 | 2.70 | 16.60 | 17.10 | 17.30 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 7.60 | 8.30 | 8.50 | 16.60 | 17.10 | 17.30 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 1.90 | 2.40 | 2.70 | 16.60 | 17.20 | 17.60 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 8.60 | 10.70 | 11.40 | 16.70 | 17.20 | 17.40 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 3.20 | 3.90 | 4.60 | 16.60 | 17.20 | 18.40 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 10.80 | 15.70 | 15.80 | 16.60 | 24.10 | 34.80 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.03 | 0.4 | 0.03 | 0.5 | 19 | 0.03 | 0.00 | 0.07 | 0.00 | 1.000 | 6.08 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.07 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.07 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 0.04 | 48.5 | 3.60 | 36.0 | 2353 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.32 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.07 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.07 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.07 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.08 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 0.10 | 12.4 | 2.10 | 11.9 | 1380 | 0.90 | 0.00 | 1.30 | 0.00 | 1.000 | 6.07 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.04 | 5.1 | 0.88 | 4.8 | 569 | 0.40 | 0.00 | 0.44 | 0.00 | 1.000 | 6.40 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 26398.6 | 0 | 28.2 |
| heavy-mixed | prose-type | 1024 | 27873.8 | -5 | 25.8 |
| heavy-mixed | prose-type | 100 | 21547.2 | 0 | 24.2 |
| heavy-mixed | prose-type | 1024 | 26210.9 | 99 | 26.5 |
| heavy-mixed | prose-type | 100 | 7902.5 | 0 | 17.9 |
| heavy-mixed | prose-type | 1024 | 2437.5 | 23 | 25.2 |
| heavy-mixed | prose-type | 100 | -90906.0 | 0 | 20.0 |
| heavy-mixed | prose-type | 1024 | 17311.3 | 219 | 24.3 |
| heavy-mixed | prose-type | 100 | -984.0 | 0 | 18.9 |
| heavy-mixed | prose-type | 1024 | 23375.7 | -5 | 24.7 |
| heavy-mixed | prose-type | 100 | -330.7 | 0 | 18.2 |
| heavy-mixed | prose-type | 1024 | 23108.4 | -5 | 25.3 |
| heavy-mixed | prose-type | 100 | -347.9 | 0 | 17.0 |
| heavy-mixed | prose-type | 1024 | 23264.6 | -5 | 24.4 |
| heavy-mixed | prose-type | 100 | 5821.0 | 0 | 21.9 |
| heavy-mixed | prose-type | 1024 | 16268.2 | 542 | 25.9 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | frontmatter | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | math-block | 12 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | table-block | 12 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | mermaid | 12 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | tasks | 12 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - full heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 24.10ms; raw max = 34.80ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.30ms; raw max = 20.10ms
  - base heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.30ms; raw max = 25.00ms
  - +live-preview heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.30ms; raw max = 29.20ms
  - base heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.20ms; raw max = 115.80ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.20ms; raw max = 17.40ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.20ms; raw max = 17.60ms
  - full heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.20ms; raw max = 18.40ms
  - +input heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.20ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.40ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.10ms; raw max = 17.10ms
  - +links heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.30ms
  - +links heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.30ms
  - +input heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.20ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.00ms; raw max = 17.10ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.00ms; raw max = 17.40ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-27T21:41:56.351Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 115.80 | dispatch p95=3.30ms, frame p95=17.20ms, builds/key=0.03, ranges/key=0.4, docBytes/key=19, measures/key=6.08 |
| base:1MB | prose-type | 25 | 16.60 | 16.60 | 17.30 | 25.00 | dispatch p95=10.00ms, frame p95=17.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +syntax:100KB | prose-type | 60 | 16.70 | 16.70 | 17.00 | 17.10 | dispatch p95=2.60ms, frame p95=17.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.07 |
| +syntax:1MB | prose-type | 25 | 16.60 | 16.60 | 17.00 | 17.40 | dispatch p95=10.10ms, frame p95=17.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +input:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 17.20 | dispatch p95=2.80ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.07 |
| +input:1MB | prose-type | 25 | 16.60 | 16.60 | 17.10 | 17.20 | dispatch p95=9.20ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +live-preview:100KB | prose-type | 60 | 16.70 | 16.70 | 17.30 | 20.10 | dispatch p95=4.00ms, frame p95=17.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +live-preview:1MB | prose-type | 25 | 16.60 | 16.60 | 17.30 | 29.20 | dispatch p95=11.80ms, frame p95=17.30ms, builds/key=0.04, ranges/key=48.5, docBytes/key=2353, measures/key=6.32 |
| +suggestions:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 17.40 | dispatch p95=2.80ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.07 |
| +suggestions:1MB | prose-type | 25 | 16.70 | 16.70 | 17.10 | 17.10 | dispatch p95=8.80ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +links:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 17.30 | dispatch p95=2.30ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.07 |
| +links:1MB | prose-type | 25 | 16.60 | 16.60 | 17.10 | 17.30 | dispatch p95=8.30ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +block-widgets:100KB | prose-type | 60 | 16.60 | 16.60 | 17.20 | 17.60 | dispatch p95=2.40ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.07 |
| +block-widgets:1MB | prose-type | 25 | 16.70 | 16.70 | 17.20 | 17.40 | dispatch p95=10.70ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| full:100KB | prose-type | 60 | 16.60 | 16.60 | 17.20 | 18.40 | dispatch p95=3.90ms, frame p95=17.20ms, builds/key=0.10, ranges/key=12.4, docBytes/key=1380, measures/key=6.07 |
| full:1MB | prose-type | 25 | 16.60 | 16.60 | 24.10 | 34.80 | dispatch p95=15.70ms, frame p95=24.10ms, builds/key=0.04, ranges/key=5.1, docBytes/key=569, measures/key=6.40 |
