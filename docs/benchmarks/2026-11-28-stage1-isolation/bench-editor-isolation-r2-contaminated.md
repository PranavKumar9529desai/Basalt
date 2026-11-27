# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-27T21:44:02.773Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 2.30 | 3.20 | 3.50 | 16.50 | 17.30 | 104.80 | 0 | 60 | — |
| base | heavy-mixed | prose-type | 1024 | 8.10 | 9.40 | 9.90 | 16.60 | 16.90 | 22.80 | 0 | 25 | — |
| +syntax | heavy-mixed | prose-type | 100 | 2.30 | 2.70 | 2.80 | 16.60 | 17.10 | 17.20 | 0 | 60 | — |
| +syntax | heavy-mixed | prose-type | 1024 | 9.20 | 10.30 | 14.80 | 16.70 | 17.10 | 17.20 | 0 | 25 | — |
| +input | heavy-mixed | prose-type | 100 | 2.30 | 2.70 | 3.10 | 16.70 | 17.20 | 17.30 | 0 | 60 | — |
| +input | heavy-mixed | prose-type | 1024 | 8.00 | 11.60 | 11.80 | 16.70 | 17.10 | 17.10 | 0 | 25 | — |
| +live-preview | heavy-mixed | prose-type | 100 | 2.60 | 3.40 | 3.90 | 16.60 | 17.20 | 27.90 | 0 | 60 | — |
| +live-preview | heavy-mixed | prose-type | 1024 | 8.10 | 10.00 | 10.60 | 16.50 | 17.40 | 26.80 | 0 | 25 | — |
| +suggestions | heavy-mixed | prose-type | 100 | 2.10 | 3.60 | 4.40 | 16.90 | 251.90 | 252.70 | 15 | 60 | — |
| +suggestions | heavy-mixed | prose-type | 1024 | 6.10 | 6.80 | 6.90 | 256.40 | 257.10 | 257.30 | 25 | 25 | — |
| +links | heavy-mixed | prose-type | 100 | 1.50 | 2.50 | 7.40 | 251.90 | 253.00 | 257.90 | 60 | 60 | — |
| +links | heavy-mixed | prose-type | 1024 | 6.80 | 8.10 | 8.20 | 257.00 | 258.50 | 258.50 | 25 | 25 | — |
| +block-widgets | heavy-mixed | prose-type | 100 | 1.30 | 1.50 | 1.70 | 251.60 | 251.90 | 252.10 | 60 | 60 | — |
| +block-widgets | heavy-mixed | prose-type | 1024 | 6.00 | 7.90 | 9.50 | 256.30 | 258.40 | 259.80 | 25 | 25 | — |
| full | heavy-mixed | prose-type | 100 | 2.00 | 2.50 | 2.90 | 252.30 | 252.80 | 253.20 | 60 | 60 | — |
| full | heavy-mixed | prose-type | 1024 | 8.20 | 11.00 | 11.60 | 258.50 | 261.40 | 262.00 | 25 | 25 | — |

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
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.00 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 5.00 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 5.00 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 5.00 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 5.00 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 1.00 | 89.0 | 17.00 | 74.0 | 9371 | 9.00 | 0.00 | 12.00 | 0.00 | 1.000 | 8.00 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 1.00 | 127.0 | 21.00 | 119.0 | 14157 | 9.00 | 0.00 | 13.00 | 0.00 | 1.000 | 10.00 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 9628.7 | 0 | 28.5 |
| heavy-mixed | prose-type | 1024 | 4590.0 | -5 | 25.9 |
| heavy-mixed | prose-type | 100 | 650.0 | 0 | 22.4 |
| heavy-mixed | prose-type | 1024 | 21433.0 | 99 | 26.5 |
| heavy-mixed | prose-type | 100 | 5872.8 | 0 | 18.4 |
| heavy-mixed | prose-type | 1024 | 20501.7 | 23 | 24.8 |
| heavy-mixed | prose-type | 100 | -88671.1 | 0 | 19.7 |
| heavy-mixed | prose-type | 1024 | 20764.4 | 219 | 23.9 |
| heavy-mixed | prose-type | 100 | 476.9 | 0 | 16.5 |
| heavy-mixed | prose-type | 1024 | -9959.2 | 5 | 24.2 |
| heavy-mixed | prose-type | 100 | -826.3 | -4 | 18.2 |
| heavy-mixed | prose-type | 1024 | 7441.9 | -4 | 24.4 |
| heavy-mixed | prose-type | 100 | -20295.4 | -4 | 20.4 |
| heavy-mixed | prose-type | 1024 | -2410.3 | 5 | 24.5 |
| heavy-mixed | prose-type | 100 | 5496.0 | -2 | 19.9 |
| heavy-mixed | prose-type | 1024 | 23367.2 | 554 | 24.7 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| variant | profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | frontmatter | 2 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | table-block | 48 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | mermaid | 48 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | tasks | 48 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| full | heavy-mixed | prose-type | 100 | dql | 48 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - full heavy-mixed/prose-type@1024KB: median = 258.50ms; p95 = 261.40ms; raw max = 262.00ms
  - +links heavy-mixed/prose-type@1024KB: median = 257.00ms; p95 = 258.50ms; raw max = 258.50ms
  - +block-widgets heavy-mixed/prose-type@1024KB: median = 256.30ms; p95 = 258.40ms; raw max = 259.80ms
  - +suggestions heavy-mixed/prose-type@1024KB: median = 256.40ms; p95 = 257.10ms; raw max = 257.30ms
  - +links heavy-mixed/prose-type@100KB: median = 251.90ms; p95 = 253.00ms; raw max = 257.90ms
  - full heavy-mixed/prose-type@100KB: median = 252.30ms; p95 = 252.80ms; raw max = 253.20ms
  - +suggestions heavy-mixed/prose-type@100KB: median = 16.90ms; p95 = 251.90ms; raw max = 252.70ms
  - +block-widgets heavy-mixed/prose-type@100KB: median = 251.60ms; p95 = 251.90ms; raw max = 252.10ms
  - +live-preview heavy-mixed/prose-type@1024KB: median = 16.50ms; p95 = 17.40ms; raw max = 26.80ms
  - base heavy-mixed/prose-type@100KB: median = 16.50ms; p95 = 17.30ms; raw max = 104.80ms
  - +input heavy-mixed/prose-type@100KB: median = 16.70ms; p95 = 17.20ms; raw max = 17.30ms
  - +live-preview heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.20ms; raw max = 27.90ms
  - +syntax heavy-mixed/prose-type@100KB: median = 16.60ms; p95 = 17.10ms; raw max = 17.20ms
  - +syntax heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.10ms; raw max = 17.20ms
  - +input heavy-mixed/prose-type@1024KB: median = 16.70ms; p95 = 17.10ms; raw max = 17.10ms
  - base heavy-mixed/prose-type@1024KB: median = 16.60ms; p95 = 16.90ms; raw max = 22.80ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-27T21:44:02.773Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.50 | 16.50 | 17.30 | 104.80 | dispatch p95=3.20ms, frame p95=17.30ms, builds/key=0.03, ranges/key=0.4, docBytes/key=19, measures/key=6.08 |
| base:1MB | prose-type | 25 | 16.60 | 16.60 | 16.90 | 22.80 | dispatch p95=9.40ms, frame p95=16.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.12 |
| +syntax:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 17.20 | dispatch p95=2.70ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.07 |
| +syntax:1MB | prose-type | 25 | 16.70 | 16.70 | 17.10 | 17.20 | dispatch p95=10.30ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 17.30 | dispatch p95=2.70ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.07 |
| +input:1MB | prose-type | 25 | 16.70 | 16.70 | 17.10 | 17.10 | dispatch p95=11.60ms, frame p95=17.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.08 |
| +live-preview:100KB | prose-type | 60 | 16.60 | 16.60 | 17.20 | 27.90 | dispatch p95=3.40ms, frame p95=17.20ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.03 |
| +live-preview:1MB | prose-type | 25 | 16.50 | 16.50 | 17.40 | 26.80 | dispatch p95=10.00ms, frame p95=17.40ms, builds/key=0.04, ranges/key=48.5, docBytes/key=2353, measures/key=6.32 |
| +suggestions:100KB | prose-type | 60 | 16.90 | 16.90 | 251.90 | 252.70 | dispatch p95=3.60ms, frame p95=251.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.07 |
| +suggestions:1MB | prose-type | 25 | 256.40 | 256.40 | 257.10 | 257.30 | dispatch p95=6.80ms, frame p95=257.10ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=6.00 |
| +links:100KB | prose-type | 60 | 251.90 | 251.90 | 253.00 | 257.90 | dispatch p95=2.50ms, frame p95=253.00ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=5.00 |
| +links:1MB | prose-type | 25 | 257.00 | 257.00 | 258.50 | 258.50 | dispatch p95=8.10ms, frame p95=258.50ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=5.00 |
| +block-widgets:100KB | prose-type | 60 | 251.60 | 251.60 | 251.90 | 252.10 | dispatch p95=1.50ms, frame p95=251.90ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=5.00 |
| +block-widgets:1MB | prose-type | 25 | 256.30 | 256.30 | 258.40 | 259.80 | dispatch p95=7.90ms, frame p95=258.40ms, builds/key=0.00, ranges/key=0.0, docBytes/key=0, measures/key=5.00 |
| full:100KB | prose-type | 60 | 252.30 | 252.30 | 252.80 | 253.20 | dispatch p95=2.50ms, frame p95=252.80ms, builds/key=1.00, ranges/key=89.0, docBytes/key=9371, measures/key=8.00 |
| full:1MB | prose-type | 25 | 258.50 | 258.50 | 261.40 | 262.00 | dispatch p95=11.00ms, frame p95=261.40ms, builds/key=1.00, ranges/key=127.0, docBytes/key=14157, measures/key=10.00 |
