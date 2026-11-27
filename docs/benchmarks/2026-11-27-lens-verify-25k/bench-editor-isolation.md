# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-27T12:09:46.030Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 3.60 | 7.00 | 7.70 | 16.70 | 18.10 | 209.20 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 23.80 | 34.10 | 56.40 | 32.00 | 72.20 | 96.70 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 2.60 | 5.50 | 6.30 | 16.60 | 17.30 | 28.10 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 23.00 | 27.20 | 36.20 | 29.70 | 68.70 | 112.90 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 3.80 | 5.50 | 69.70 | 16.80 | 18.10 | 81.90 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 23.80 | 29.20 | 29.40 | 34.00 | 73.40 | 104.90 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 3.20 | 6.00 | 7.20 | 16.80 | 18.10 | 19.90 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 14.40 | 41.30 | 53.60 | 28.10 | 113.50 | 161.00 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 2.80 | 4.70 | 5.30 | 16.60 | 17.80 | 22.20 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 18.50 | 25.90 | 31.10 | 30.40 | 50.60 | 78.40 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 2.50 | 4.90 | 6.20 | 16.70 | 17.50 | 17.80 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 25.10 | 32.20 | 37.10 | 35.30 | 92.80 | 119.70 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 2.60 | 5.10 | 6.20 | 16.70 | 18.20 | 18.80 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 15.20 | 24.50 | 24.70 | 21.40 | 37.20 | 54.60 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 3.50 | 7.50 | 7.90 | 16.60 | 19.10 | 21.50 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 11.90 | 48.20 | 49.10 | 20.50 | 104.60 | 112.30 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.03 | 0.4 | 0.03 | 0.5 | 19 | 0.03 | 0.00 | 0.07 | 0.00 | 1.000 | 6.08 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.07 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.24 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 1.00 | 136.0 | 9.00 | 92.0 | 6136 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.07 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 1.12 | 1042.8 | 77.04 | 771.8 | 51255 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 8.40 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 1.00 | 98.0 | 17.00 | 88.0 | 9103 | 8.00 | 0.00 | 10.00 | 0.00 | 1.000 | 6.03 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 1.04 | 124.5 | 21.08 | 117.9 | 14318 | 9.24 | 0.56 | 12.84 | 0.00 | 0.939 | 7.40 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 20482.6 | 7 | 30.2 |
| heavy-mixed | prose-type | 1024 | 31923.1 | 10 | 39.1 |
| heavy-mixed | prose-type | 100 | 14336.0 | 161 | 24.7 |
| heavy-mixed | prose-type | 1024 | 17722.8 | 85 | 27.7 |
| heavy-mixed | prose-type | 100 | -8531.6 | 0 | 23.6 |
| heavy-mixed | prose-type | 1024 | 12656.4 | 39 | 25.5 |
| heavy-mixed | prose-type | 100 | -3726.5 | 7 | 30.3 |
| heavy-mixed | prose-type | 1024 | 14203.3 | 268 | 25.7 |
| heavy-mixed | prose-type | 100 | 12647.0 | 0 | 24.2 |
| heavy-mixed | prose-type | 1024 | 12223.9 | 10 | 24.8 |
| heavy-mixed | prose-type | 100 | -5275.4 | 0 | 24.0 |
| heavy-mixed | prose-type | 1024 | 19807.8 | 10 | 26.1 |
| heavy-mixed | prose-type | 100 | -7774.6 | 0 | 24.2 |
| heavy-mixed | prose-type | 1024 | 22101.2 | 10 | 26.2 |
| heavy-mixed | prose-type | 100 | 19942.3 | 0 | 26.7 |
| heavy-mixed | prose-type | 1024 | 32042.1 | 551 | 28.0 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | frontmatter | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | dql | 56 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | mermaid | 56 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | tasks | 56 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | math-block | 28 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - +live-preview heavy-mixed/prose-type@1024KB: median = 28.10ms; p95 = 113.50ms; raw max = 161.00ms
  - full heavy-mixed/prose-type@1024KB: median = 20.50ms; p95 = 104.60ms; raw max = 112.30ms
  - +links heavy-mixed/prose-type@1024KB: median = 35.30ms; p95 = 92.80ms; raw max = 119.70ms
  - +input heavy-mixed/prose-type@1024KB: median = 34.00ms; p95 = 73.40ms; raw max = 104.90ms
  - base heavy-mixed/prose-type@1024KB: median = 32.00ms; p95 = 72.20ms; raw max = 96.70ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 29.70ms; p95 = 68.70ms; raw max = 112.90ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 30.40ms; p95 = 50.60ms; raw max = 78.40ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 21.40ms; p95 = 37.20ms; raw max = 54.60ms
  - full heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 19.10ms; raw max = 21.50ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 18.20ms; raw max = 18.80ms
  - base heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 18.10ms; raw max = 209.20ms
  - +input heavy-mixed/prose-type@100KB: median = 16.80ms; p95 = 18.10ms; raw max = 81.90ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.80ms; p95 = 18.10ms; raw max = 19.90ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.80ms; raw max = 22.20ms
  - +links heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.50ms; raw max = 17.80ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.30ms; raw max = 28.10ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-27T12:09:46.030Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.70 | 16.70 | 18.10 | 209.20 | dispatch p95=7.00ms, builds=0.03, measures=6.08 |
| base:1MB | prose-type | 25 | 32.00 | 32.00 | 72.20 | 96.70 | dispatch p95=34.10ms, builds=0.00, measures=6.16 |
| +syntax:100KB | prose-type | 60 | 16.60 | 16.60 | 17.30 | 28.10 | dispatch p95=5.50ms, builds=0.00, measures=6.07 |
| +syntax:1MB | prose-type | 25 | 29.70 | 29.70 | 68.70 | 112.90 | dispatch p95=27.20ms, builds=0.00, measures=6.24 |
| +input:100KB | prose-type | 60 | 16.80 | 16.80 | 18.10 | 81.90 | dispatch p95=5.50ms, builds=0.00, measures=6.03 |
| +input:1MB | prose-type | 25 | 34.00 | 34.00 | 73.40 | 104.90 | dispatch p95=29.20ms, builds=0.00, measures=6.16 |
| +live-preview:100KB | prose-type | 60 | 16.80 | 16.80 | 18.10 | 19.90 | dispatch p95=6.00ms, builds=1.00, measures=6.07 |
| +live-preview:1MB | prose-type | 25 | 28.10 | 28.10 | 113.50 | 161.00 | dispatch p95=41.30ms, builds=1.12, measures=8.40 |
| +suggestions:100KB | prose-type | 60 | 16.60 | 16.60 | 17.80 | 22.20 | dispatch p95=4.70ms, builds=0.00, measures=6.03 |
| +suggestions:1MB | prose-type | 25 | 30.40 | 30.40 | 50.60 | 78.40 | dispatch p95=25.90ms, builds=0.00, measures=6.16 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 17.50 | 17.80 | dispatch p95=4.90ms, builds=0.00, measures=6.03 |
| +links:1MB | prose-type | 25 | 35.30 | 35.30 | 92.80 | 119.70 | dispatch p95=32.20ms, builds=0.00, measures=6.16 |
| +block-widgets:100KB | prose-type | 60 | 16.70 | 16.70 | 18.20 | 18.80 | dispatch p95=5.10ms, builds=0.00, measures=6.03 |
| +block-widgets:1MB | prose-type | 25 | 21.40 | 21.40 | 37.20 | 54.60 | dispatch p95=24.50ms, builds=0.00, measures=6.12 |
| full:100KB | prose-type | 60 | 16.60 | 16.60 | 19.10 | 21.50 | dispatch p95=7.50ms, builds=1.00, measures=6.03 |
| full:1MB | prose-type | 25 | 20.50 | 20.50 | 104.60 | 112.30 | dispatch p95=48.20ms, builds=1.04, measures=7.40 |
