# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-28T04:52:23.631Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 3.00 | 3.90 | 4.20 | 16.70 | 17.70 | 253.20 | 1 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 5.60 | 34.00 | 45.60 | 16.80 | 35.90 | 47.50 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 2.60 | 3.90 | 4.10 | 16.70 | 17.00 | 17.30 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 4.50 | 11.90 | 23.30 | 16.70 | 17.20 | 24.60 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 2.60 | 3.50 | 3.70 | 16.60 | 17.00 | 17.40 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 4.40 | 23.70 | 28.90 | 16.60 | 24.90 | 30.20 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 2.80 | 4.10 | 4.70 | 16.60 | 17.10 | 23.30 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 7.10 | 10.50 | 20.00 | 16.70 | 72.20 | 76.30 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 2.40 | 3.30 | 3.60 | 16.60 | 17.10 | 17.30 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 4.40 | 9.80 | 14.70 | 16.60 | 17.00 | 18.80 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 3.80 | 5.80 | 6.40 | 16.70 | 17.30 | 17.50 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 10.70 | 25.60 | 27.60 | 17.20 | 31.30 | 32.60 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 3.30 | 5.50 | 5.70 | 16.60 | 17.50 | 17.90 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 5.50 | 27.20 | 37.70 | 17.00 | 40.70 | 69.40 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 3.80 | 5.60 | 7.60 | 16.60 | 17.10 | 17.60 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 9.10 | 13.80 | 64.60 | 16.70 | 41.20 | 174.20 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.22 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 0.13 | 21.6 | 1.60 | 16.5 | 1142 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.43 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 0.24 | 259.5 | 19.32 | 194.2 | 15889 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 9.04 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.20 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.17 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 0.12 | 14.8 | 2.68 | 14.1 | 1640 | 1.28 | 0.00 | 1.75 | 0.00 | 1.000 | 6.38 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 0.16 | 18.0 | 3.16 | 16.9 | 2139 | 1.48 | 0.60 | 1.56 | 0.00 | 0.595 | 8.20 (1/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 1400.9 | 2 | 32.8 |
| heavy-mixed | prose-type | 1024 | 24204.5 | -4 | 32.1 |
| heavy-mixed | prose-type | 100 | 1671.3 | 42 | 27.8 |
| heavy-mixed | prose-type | 1024 | 15684.0 | 162 | 29.7 |
| heavy-mixed | prose-type | 100 | 9459.6 | 0 | 26.6 |
| heavy-mixed | prose-type | 1024 | 25345.3 | 32 | 28.4 |
| heavy-mixed | prose-type | 100 | 13674.8 | 0 | 28.5 |
| heavy-mixed | prose-type | 1024 | 19732.3 | 178 | 26.9 |
| heavy-mixed | prose-type | 100 | 2313.9 | 0 | 27.6 |
| heavy-mixed | prose-type | 1024 | -6442.9 | -4 | 26.8 |
| heavy-mixed | prose-type | 100 | 5038.1 | 0 | 27.2 |
| heavy-mixed | prose-type | 1024 | 7555.1 | -4 | 40.6 |
| heavy-mixed | prose-type | 100 | 12456.0 | 0 | 29.8 |
| heavy-mixed | prose-type | 1024 | -112885.4 | -4 | 28.1 |
| heavy-mixed | prose-type | 100 | 11280.3 | 42 | 59.6 |
| heavy-mixed | prose-type | 1024 | 19587.8 | 623 | 31.0 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| full | heavy-mixed | prose-type | 1024 | table-block | 7 | 2 | 0 | 0 | 1 | 4.20 | 2.100 |
| full | heavy-mixed | prose-type | 1024 | mermaid | 7 | 2 | 0 | 0 | 1 | 0.60 | 0.300 |
| full | heavy-mixed | prose-type | 1024 | tasks | 8 | 2 | 0 | 0 | 1 | 0.50 | 0.250 |
| full | heavy-mixed | prose-type | 1024 | math-block | 7 | 1 | 0 | 0 | 0 | 0.40 | 0.400 |
| full | heavy-mixed | prose-type | 1024 | dql | 8 | 2 | 0 | 0 | 1 | 0.30 | 0.150 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - +live-preview heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 72.20ms; raw max = 76.30ms
  - full heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 41.20ms; raw max = 174.20ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 17.00ms; p95 = 40.70ms; raw max = 69.40ms
  - base heavy-mixed/prose-type@1024KB: median = 16.80ms; p95 = 35.90ms; raw max = 47.50ms
  - +links heavy-mixed/prose-type@1024KB: median = 17.20ms; p95 = 31.30ms; raw max = 32.60ms
  - +input heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 24.90ms; raw max = 30.20ms
  - base heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.70ms; raw max = 253.20ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.50ms; raw max = 17.90ms
  - +links heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.30ms; raw max = 17.50ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.20ms; raw max = 24.60ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 23.30ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.30ms
  - full heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.60ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.00ms; raw max = 17.30ms
  - +input heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.00ms; raw max = 17.40ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 17.00ms; raw max = 18.80ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-28T04:52:23.632Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.70 | 16.70 | 17.70 | 253.20 | dispatch p95=3.90ms, frame p95=17.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.22 |
| base:1MB | prose-type | 25 | 16.80 | 16.80 | 35.90 | 47.50 | dispatch p95=34.00ms, frame p95=35.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.16 |
| +syntax:100KB | prose-type | 60 | 16.70 | 16.70 | 17.00 | 17.30 | dispatch p95=3.90ms, frame p95=17.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +syntax:1MB | prose-type | 25 | 16.70 | 16.70 | 17.20 | 24.60 | dispatch p95=11.90ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +input:100KB | prose-type | 60 | 16.60 | 16.60 | 17.00 | 17.40 | dispatch p95=3.50ms, frame p95=17.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +input:1MB | prose-type | 25 | 16.60 | 16.60 | 24.90 | 30.20 | dispatch p95=23.70ms, frame p95=24.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +live-preview:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 23.30 | dispatch p95=4.10ms, frame p95=17.10ms, builds/key=0.13, ranges/key=21.6, docBytes/key=1142, measures/key=6.43 |
| +live-preview:1MB | prose-type | 25 | 16.70 | 16.70 | 72.20 | 76.30 | dispatch p95=10.50ms, frame p95=72.20ms, builds/key=0.24, ranges/key=259.5, docBytes/key=15889, measures/key=9.04 |
| +suggestions:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 17.30 | dispatch p95=3.30ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +suggestions:1MB | prose-type | 25 | 16.60 | 16.60 | 17.00 | 18.80 | dispatch p95=9.80ms, frame p95=17.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.20 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 17.30 | 17.50 | dispatch p95=5.80ms, frame p95=17.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +links:1MB | prose-type | 25 | 17.20 | 17.20 | 31.30 | 32.60 | dispatch p95=25.60ms, frame p95=31.30ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.16 |
| +block-widgets:100KB | prose-type | 60 | 16.60 | 16.60 | 17.50 | 17.90 | dispatch p95=5.50ms, frame p95=17.50ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.17 |
| +block-widgets:1MB | prose-type | 25 | 17.00 | 17.00 | 40.70 | 69.40 | dispatch p95=27.20ms, frame p95=40.70ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.16 |
| full:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 17.60 | dispatch p95=5.60ms, frame p95=17.10ms, builds/key=0.12, ranges/key=14.8, docBytes/key=1640, measures/key=6.38 |
| full:1MB | prose-type | 25 | 16.70 | 16.70 | 41.20 | 174.20 | dispatch p95=13.80ms, frame p95=41.20ms, builds/key=0.16, ranges/key=18.0, docBytes/key=2139, measures/key=8.20 |
