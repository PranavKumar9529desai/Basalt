# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-27T16:44:12.007Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 2.00 | 2.90 | 3.20 | 16.70 | 17.40 | 130.30 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 11.00 | 23.10 | 26.50 | 16.70 | 31.10 | 34.80 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 2.20 | 3.60 | 4.50 | 16.70 | 17.30 | 18.20 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 10.40 | 15.40 | 21.90 | 16.80 | 23.70 | 35.10 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 2.00 | 2.60 | 2.70 | 16.70 | 17.20 | 18.40 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 10.90 | 14.70 | 22.70 | 16.70 | 27.40 | 37.70 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 2.40 | 2.80 | 3.20 | 16.60 | 17.10 | 18.60 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 25.00 | 31.00 | 32.30 | 30.60 | 65.10 | 69.60 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 1.90 | 2.40 | 2.70 | 16.60 | 17.10 | 18.00 | 0 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 9.70 | 14.30 | 14.90 | 16.60 | 19.90 | 33.30 | 0 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 1.70 | 2.10 | 2.20 | 16.70 | 17.10 | 18.40 | 0 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 9.80 | 12.10 | 12.50 | 16.60 | 18.50 | 33.40 | 0 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 1.70 | 2.40 | 2.70 | 16.70 | 17.50 | 18.20 | 0 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 10.30 | 11.70 | 18.00 | 16.70 | 23.00 | 36.00 | 0 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 2.80 | 3.80 | 6.40 | 16.60 | 17.50 | 18.00 | 0 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 13.40 | 45.00 | 48.80 | 20.00 | 51.50 | 54.80 | 0 | 25 | — |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.03 | 0.4 | 0.03 | 0.5 | 19 | 0.03 | 0.00 | 0.07 | 0.00 | 1.000 | 6.08 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 1.00 | 136.0 | 9.00 | 91.0 | 5957 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 1.04 | 2583.4 | 192.40 | 1931.3 | 128283 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.88 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 1.00 | 93.3 | 17.17 | 80.9 | 9704 | 9.00 | 0.00 | 11.00 | 0.00 | 1.000 | 6.03 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 1.04 | 129.1 | 21.76 | 122.1 | 14614 | 9.48 | 0.00 | 13.52 | 0.00 | 1.000 | 6.32 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 14435.0 | 2 | 22.0 |
| heavy-mixed | prose-type | 1024 | 29292.2 | -5 | 24.6 |
| heavy-mixed | prose-type | 100 | 12016.5 | 42 | 22.6 |
| heavy-mixed | prose-type | 1024 | 25236.8 | 91 | 23.8 |
| heavy-mixed | prose-type | 100 | 9393.5 | 0 | 23.0 |
| heavy-mixed | prose-type | 1024 | 31792.0 | 24 | 23.8 |
| heavy-mixed | prose-type | 100 | 11677.8 | 0 | 23.8 |
| heavy-mixed | prose-type | 1024 | 23672.3 | 108 | 23.9 |
| heavy-mixed | prose-type | 100 | 7422.4 | 0 | 21.6 |
| heavy-mixed | prose-type | 1024 | 23763.6 | -5 | 24.0 |
| heavy-mixed | prose-type | 100 | 7564.0 | 0 | 21.8 |
| heavy-mixed | prose-type | 1024 | 25347.8 | -5 | 24.1 |
| heavy-mixed | prose-type | 100 | 6867.9 | 0 | 21.5 |
| heavy-mixed | prose-type | 1024 | 26690.9 | -5 | 24.7 |
| heavy-mixed | prose-type | 100 | 18787.2 | 0 | 22.4 |
| heavy-mixed | prose-type | 1024 | 18039.3 | 536 | 24.2 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | frontmatter | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | dql | 51 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | table-block | 50 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | mermaid | 50 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | tasks | 50 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - +live-preview heavy-mixed/prose-type@1024KB: median = 30.60ms; p95 = 65.10ms; raw max = 69.60ms
  - full heavy-mixed/prose-type@1024KB: median = 20.00ms; p95 = 51.50ms; raw max = 54.80ms
  - base heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 31.10ms; raw max = 34.80ms
  - +input heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 27.40ms; raw max = 37.70ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 16.80ms; p95 = 23.70ms; raw max = 35.10ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 23.00ms; raw max = 36.00ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 19.90ms; raw max = 33.30ms
  - +links heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 18.50ms; raw max = 33.40ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.50ms; raw max = 18.20ms
  - full heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.50ms; raw max = 18.00ms
  - base heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.40ms; raw max = 130.30ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.30ms; raw max = 18.20ms
  - +input heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.20ms; raw max = 18.40ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 18.60ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 18.00ms
  - +links heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.10ms; raw max = 18.40ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-27T16:44:12.007Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.70 | 16.70 | 17.40 | 130.30 | dispatch p95=2.90ms, builds=0.03, measures=6.08 |
| base:1MB | prose-type | 25 | 16.70 | 16.70 | 31.10 | 34.80 | dispatch p95=23.10ms, builds=0.00, measures=6.12 |
| +syntax:100KB | prose-type | 60 | 16.70 | 16.70 | 17.30 | 18.20 | dispatch p95=3.60ms, builds=0.00, measures=6.03 |
| +syntax:1MB | prose-type | 25 | 16.80 | 16.80 | 23.70 | 35.10 | dispatch p95=15.40ms, builds=0.00, measures=6.12 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 18.40 | dispatch p95=2.60ms, builds=0.00, measures=6.03 |
| +input:1MB | prose-type | 25 | 16.70 | 16.70 | 27.40 | 37.70 | dispatch p95=14.70ms, builds=0.00, measures=6.12 |
| +live-preview:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 18.60 | dispatch p95=2.80ms, builds=1.00, measures=6.03 |
| +live-preview:1MB | prose-type | 25 | 30.60 | 30.60 | 65.10 | 69.60 | dispatch p95=31.00ms, builds=1.04, measures=6.88 |
| +suggestions:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 18.00 | dispatch p95=2.40ms, builds=0.00, measures=6.03 |
| +suggestions:1MB | prose-type | 25 | 16.60 | 16.60 | 19.90 | 33.30 | dispatch p95=14.30ms, builds=0.00, measures=6.12 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 17.10 | 18.40 | dispatch p95=2.10ms, builds=0.00, measures=6.03 |
| +links:1MB | prose-type | 25 | 16.60 | 16.60 | 18.50 | 33.40 | dispatch p95=12.10ms, builds=0.00, measures=6.12 |
| +block-widgets:100KB | prose-type | 60 | 16.70 | 16.70 | 17.50 | 18.20 | dispatch p95=2.40ms, builds=0.00, measures=6.03 |
| +block-widgets:1MB | prose-type | 25 | 16.70 | 16.70 | 23.00 | 36.00 | dispatch p95=11.70ms, builds=0.00, measures=6.12 |
| full:100KB | prose-type | 60 | 16.60 | 16.60 | 17.50 | 18.00 | dispatch p95=3.80ms, builds=1.00, measures=6.03 |
| full:1MB | prose-type | 25 | 20.00 | 20.00 | 51.50 | 54.80 | dispatch p95=45.00ms, builds=1.04, measures=6.32 |
