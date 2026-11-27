# Editor deep benchmark — full extension stack

- timestamp: 2026-11-27T06:39:06.582Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max | frame p50 | frame p95 | frame max | timeouts | samples |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 5.90 | 12.70 | 12.70 | 16.90 | 35.00 | 35.00 | 0 | 15 |
| heavy-mixed | widget-adjacent | 10 | 5.00 | 6.10 | 6.10 | 20.10 | 22.80 | 22.80 | 0 | 15 |
| heavy-mixed | delete-burst | 10 | 4.40 | 9.50 | 9.50 | 16.80 | 28.50 | 28.50 | 0 | 15 |
| heavy-mixed | prose-type | 100 | 5.30 | 8.40 | 8.40 | 16.30 | 57.70 | 57.70 | 0 | 15 |
| heavy-mixed | widget-adjacent | 100 | 9.00 | 10.00 | 10.00 | 23.80 | 26.70 | 26.70 | 0 | 15 |
| heavy-mixed | delete-burst | 100 | 7.90 | 13.90 | 13.90 | 21.20 | 29.90 | 29.90 | 0 | 15 |
| heavy-mixed | prose-type | 1024 | 15.00 | 42.00 | 42.00 | 25.30 | 1099.60 | 1099.60 | 0 | 15 |
| heavy-mixed | widget-adjacent | 1024 | 82.20 | 233.40 | 233.40 | 377.40 | 16955.30 | 16955.30 | 2 | 15 |
| heavy-mixed | delete-burst | 1024 | 108.10 | 155.50 | 155.50 | 127.20 | 313.60 | 313.60 | 0 | 15 |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.00 | 114.0 | 19.00 | 105.0 | 12080 | 10.00 | 0.00 | 14.00 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.00 | 120.0 | 22.00 | 108.0 | 12490 | 13.00 | 0.00 | 16.00 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.00 | 143.4 | 25.00 | 136.4 | 15435 | 14.00 | 0.00 | 17.00 | 0.00 | 1.000 | 6.47 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.07 | 94.9 | 18.13 | 78.9 | 10686 | 10.67 | 0.00 | 13.87 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.00 | 945.0 | 165.00 | 892.0 | 100618 | 91.00 | 0.00 | 94.00 | 0.00 | 1.000 | 6.00 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 1.00 | 1034.0 | 178.00 | 979.0 | 109098 | 97.00 | 0.00 | 100.00 | 0.00 | 1.000 | 6.27 (0/0/0) |
| heavy-mixed | prose-type | 1024 | 1.07 | 110.1 | 18.53 | 103.5 | 12412 | 9.87 | 0.47 | 12.27 | 0.00 | 0.953 | 6.87 (0/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.47 | 13458.1 | 2328.00 | 12690.1 | 1447997 | 1271.07 | 0.47 | 1242.67 | 0.00 | 1.000 | 9.00 (1/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.13 | 10624.9 | 1837.27 | 10020.4 | 1159314 | 1002.67 | 0.33 | 969.07 | 0.00 | 1.000 | 8.20 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 14828.1 | 0 | 37.3 |
| heavy-mixed | widget-adjacent | 10 | 7657.7 | 0 | 26.3 |
| heavy-mixed | delete-burst | 10 | 46902.2 | -71 | 11.5 |
| heavy-mixed | prose-type | 100 | 15860.2 | 0 | 26.4 |
| heavy-mixed | widget-adjacent | 100 | 23404.7 | -2 | 23.8 |
| heavy-mixed | delete-burst | 100 | -2157.9 | -463 | 25.8 |
| heavy-mixed | prose-type | 1024 | 75048.9 | 517 | 30.0 |
| heavy-mixed | widget-adjacent | 1024 | -58004.4 | 475511 | 25.6 |
| heavy-mixed | delete-burst | 1024 | -84000.5 | 506 | 27.4 |

## Top Widget Specs (by toDomMs)

| specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| media | 0 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| table-block | 0 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| mermaid | 0 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| tasks | 0 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |
| dql | 0 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/prose-type@10KB: frame p95 = 35.00ms
  - heavy-mixed/widget-adjacent@10KB: frame p95 = 22.80ms
  - heavy-mixed/delete-burst@10KB: frame p95 = 28.50ms
  - heavy-mixed/prose-type@100KB: frame p95 = 57.70ms
  - heavy-mixed/widget-adjacent@100KB: frame p95 = 26.70ms
  - heavy-mixed/delete-burst@100KB: frame p95 = 29.90ms
  - heavy-mixed/prose-type@1024KB: frame p95 = 1099.60ms
  - heavy-mixed/widget-adjacent@1024KB: frame p95 = 16955.30ms
  - heavy-mixed/delete-burst@1024KB: frame p95 = 313.60ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-11-27T06:39:06.582Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 16.90 | 16.90 | 35.00 | 35.00 | dispatch p95=12.70ms, builds=1.00, measures=6.07 |
| heavy-mixed:10KB | widget-adjacent | 15 | 20.10 | 20.10 | 22.80 | 22.80 | dispatch p95=6.10ms, builds=1.00, measures=6.13 |
| heavy-mixed:10KB | delete-burst | 15 | 16.80 | 16.80 | 28.50 | 28.50 | dispatch p95=9.50ms, builds=1.00, measures=6.47 |
| heavy-mixed:100KB | prose-type | 15 | 16.30 | 16.30 | 57.70 | 57.70 | dispatch p95=8.40ms, builds=1.07, measures=6.07 |
| heavy-mixed:100KB | widget-adjacent | 15 | 23.80 | 23.80 | 26.70 | 26.70 | dispatch p95=10.00ms, builds=1.00, measures=6.00 |
| heavy-mixed:100KB | delete-burst | 15 | 21.20 | 21.20 | 29.90 | 29.90 | dispatch p95=13.90ms, builds=1.00, measures=6.27 |
| heavy-mixed:1MB | prose-type | 15 | 25.30 | 25.30 | 1099.60 | 1099.60 | dispatch p95=42.00ms, builds=1.07, measures=6.87 |
| heavy-mixed:1MB | widget-adjacent | 15 | 377.40 | 377.40 | 16955.30 | 16955.30 | dispatch p95=233.40ms, builds=1.47, measures=9.00 |
| heavy-mixed:1MB | delete-burst | 15 | 127.20 | 127.20 | 313.60 | 313.60 | dispatch p95=155.50ms, builds=1.13, measures=8.20 |
