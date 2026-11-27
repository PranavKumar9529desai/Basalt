# Editor typing benchmark — extension isolation (heavy-mixed)

- timestamp: 2026-11-27T06:40:44.191Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

| variant | profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max | frame p50 | frame p95 | frame max | timeouts | samples |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 3.80 | 7.10 | 7.40 | 16.80 | 24.20 | 198.60 | 0 | 60 |
| base | heavy-mixed | prose-type | 1024 | 23.60 | 37.40 | 65.00 | 31.50 | 87.50 | 126.90 | 0 | 25 |
| +syntax | heavy-mixed | prose-type | 100 | 3.40 | 6.30 | 7.80 | 16.70 | 20.10 | 44.90 | 0 | 60 |
| +syntax | heavy-mixed | prose-type | 1024 | 22.20 | 30.90 | 48.90 | 31.90 | 69.10 | 103.30 | 0 | 25 |
| +input | heavy-mixed | prose-type | 100 | 3.00 | 6.20 | 6.60 | 16.70 | 17.90 | 21.70 | 0 | 60 |
| +input | heavy-mixed | prose-type | 1024 | 8.00 | 30.30 | 33.40 | 21.10 | 47.10 | 115.30 | 0 | 25 |
| +live-preview | heavy-mixed | prose-type | 100 | 3.30 | 6.40 | 7.70 | 16.80 | 18.90 | 29.30 | 0 | 60 |
| +live-preview | heavy-mixed | prose-type | 1024 | 44.50 | 67.70 | 81.10 | 61.20 | 150.60 | 186.30 | 0 | 25 |
| +suggestions | heavy-mixed | prose-type | 100 | 3.40 | 6.10 | 6.40 | 16.70 | 18.90 | 25.40 | 0 | 60 |
| +suggestions | heavy-mixed | prose-type | 1024 | 20.50 | 25.80 | 37.70 | 29.10 | 55.90 | 58.00 | 0 | 25 |
| +links | heavy-mixed | prose-type | 100 | 2.30 | 3.30 | 4.20 | 16.60 | 17.90 | 22.20 | 0 | 60 |
| +links | heavy-mixed | prose-type | 1024 | 13.10 | 33.60 | 37.30 | 31.00 | 51.20 | 141.00 | 0 | 25 |
| +block-widgets | heavy-mixed | prose-type | 100 | 2.50 | 4.70 | 5.40 | 16.60 | 17.70 | 20.00 | 0 | 60 |
| +block-widgets | heavy-mixed | prose-type | 1024 | 24.80 | 32.10 | 34.10 | 34.60 | 124.10 | 144.30 | 0 | 25 |
| full | heavy-mixed | prose-type | 100 | 3.80 | 7.10 | 8.50 | 16.60 | 20.00 | 22.50 | 0 | 60 |
| full | heavy-mixed | prose-type | 1024 | 18.20 | 50.30 | 67.60 | 31.60 | 163.70 | 184.00 | 0 | 25 |

## Structural Telemetry (per-keystroke)

| variant | profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| base | heavy-mixed | prose-type | 100 | 0.03 | 0.4 | 0.03 | 0.5 | 19 | 0.03 | 0.00 | 0.07 | 0.00 | 1.000 | 6.10 (0/0/0) |
| base | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.16 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.43 (0/0/0) |
| +syntax | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.24 (0/0/0) |
| +input | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +input | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 100 | 1.00 | 117.0 | 8.00 | 77.0 | 5164 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +live-preview | heavy-mixed | prose-type | 1024 | 1.12 | 2264.5 | 167.96 | 1684.7 | 112167 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 10.84 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +suggestions | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +links | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +links | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 100 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.03 (0/0/0) |
| +block-widgets | heavy-mixed | prose-type | 1024 | 0.00 | 0.0 | 0.00 | 0.0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 | n/a | 6.12 (0/0/0) |
| full | heavy-mixed | prose-type | 100 | 1.00 | 88.9 | 17.00 | 74.0 | 9590 | 9.00 | 0.00 | 11.00 | 0.00 | 1.000 | 6.03 (0/0/0) |
| full | heavy-mixed | prose-type | 1024 | 1.08 | 126.2 | 21.32 | 119.3 | 14425 | 9.32 | 0.56 | 12.92 | 0.00 | 0.940 | 7.20 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 100 | 17805.7 | 7 | 33.5 |
| heavy-mixed | prose-type | 1024 | 34286.0 | 10 | 28.5 |
| heavy-mixed | prose-type | 100 | 11564.7 | -18 | 24.5 |
| heavy-mixed | prose-type | 1024 | 2615.8 | 77 | 26.4 |
| heavy-mixed | prose-type | 100 | 10298.6 | 0 | 25.0 |
| heavy-mixed | prose-type | 1024 | 26976.9 | 35 | 27.3 |
| heavy-mixed | prose-type | 100 | 19752.3 | 0 | 27.0 |
| heavy-mixed | prose-type | 1024 | 37384.8 | 169 | 26.6 |
| heavy-mixed | prose-type | 100 | 8860.9 | 0 | 24.5 |
| heavy-mixed | prose-type | 1024 | 21632.6 | 10 | 34.7 |
| heavy-mixed | prose-type | 100 | 10214.6 | 0 | 24.0 |
| heavy-mixed | prose-type | 1024 | 22301.2 | 10 | 24.3 |
| heavy-mixed | prose-type | 100 | -2557.2 | 0 | 24.9 |
| heavy-mixed | prose-type | 1024 | 23647.7 | 10 | 26.0 |
| heavy-mixed | prose-type | 100 | 20031.3 | 0 | 25.9 |
| heavy-mixed | prose-type | 1024 | 29260.2 | 517 | 27.0 |

## Top Widget Specs (by toDomMs)

| specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| tasks | 46 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| dql | 46 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| math-block | 46 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| table-block | 46 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| mermaid | 25 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

⚠️ 16 scenario(s) exceed 60fps frame budget:
  - base heavy-mixed/prose-type@100KB: frame p95 = 24.20ms
  - base heavy-mixed/prose-type@1024KB: frame p95 = 87.50ms
  - +syntax heavy-mixed/prose-type@100KB: frame p95 = 20.10ms
  - +syntax heavy-mixed/prose-type@1024KB: frame p95 = 69.10ms
  - +input heavy-mixed/prose-type@100KB: frame p95 = 17.90ms
  - +input heavy-mixed/prose-type@1024KB: frame p95 = 47.10ms
  - +live-preview heavy-mixed/prose-type@100KB: frame p95 = 18.90ms
  - +live-preview heavy-mixed/prose-type@1024KB: frame p95 = 150.60ms
  - +suggestions heavy-mixed/prose-type@100KB: frame p95 = 18.90ms
  - +suggestions heavy-mixed/prose-type@1024KB: frame p95 = 55.90ms
  - +links heavy-mixed/prose-type@100KB: frame p95 = 17.90ms
  - +links heavy-mixed/prose-type@1024KB: frame p95 = 51.20ms
  - +block-widgets heavy-mixed/prose-type@100KB: frame p95 = 17.70ms
  - +block-widgets heavy-mixed/prose-type@1024KB: frame p95 = 124.10ms
  - full heavy-mixed/prose-type@100KB: frame p95 = 20.00ms
  - full heavy-mixed/prose-type@1024KB: frame p95 = 163.70ms

---

# Editor isolation — summary rows — benchmark

- timestamp: 2026-11-27T06:40:44.192Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.80 | 16.80 | 24.20 | 198.60 | dispatch p95=7.10ms, builds=0.03, measures=6.10 |
| base:1MB | prose-type | 25 | 31.50 | 31.50 | 87.50 | 126.90 | dispatch p95=37.40ms, builds=0.00, measures=6.16 |
| +syntax:100KB | prose-type | 60 | 16.70 | 16.70 | 20.10 | 44.90 | dispatch p95=6.30ms, builds=0.00, measures=6.43 |
| +syntax:1MB | prose-type | 25 | 31.90 | 31.90 | 69.10 | 103.30 | dispatch p95=30.90ms, builds=0.00, measures=6.24 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.90 | 21.70 | dispatch p95=6.20ms, builds=0.00, measures=6.03 |
| +input:1MB | prose-type | 25 | 21.10 | 21.10 | 47.10 | 115.30 | dispatch p95=30.30ms, builds=0.00, measures=6.12 |
| +live-preview:100KB | prose-type | 60 | 16.80 | 16.80 | 18.90 | 29.30 | dispatch p95=6.40ms, builds=1.00, measures=6.03 |
| +live-preview:1MB | prose-type | 25 | 61.20 | 61.20 | 150.60 | 186.30 | dispatch p95=67.70ms, builds=1.12, measures=10.84 |
| +suggestions:100KB | prose-type | 60 | 16.70 | 16.70 | 18.90 | 25.40 | dispatch p95=6.10ms, builds=0.00, measures=6.03 |
| +suggestions:1MB | prose-type | 25 | 29.10 | 29.10 | 55.90 | 58.00 | dispatch p95=25.80ms, builds=0.00, measures=6.12 |
| +links:100KB | prose-type | 60 | 16.60 | 16.60 | 17.90 | 22.20 | dispatch p95=3.30ms, builds=0.00, measures=6.03 |
| +links:1MB | prose-type | 25 | 31.00 | 31.00 | 51.20 | 141.00 | dispatch p95=33.60ms, builds=0.00, measures=6.12 |
| +block-widgets:100KB | prose-type | 60 | 16.60 | 16.60 | 17.70 | 20.00 | dispatch p95=4.70ms, builds=0.00, measures=6.03 |
| +block-widgets:1MB | prose-type | 25 | 34.60 | 34.60 | 124.10 | 144.30 | dispatch p95=32.10ms, builds=0.00, measures=6.12 |
| full:100KB | prose-type | 60 | 16.60 | 16.60 | 20.00 | 22.50 | dispatch p95=7.10ms, builds=1.00, measures=6.03 |
| full:1MB | prose-type | 25 | 31.60 | 31.60 | 163.70 | 184.00 | dispatch p95=50.30ms, builds=1.08, measures=7.20 |
