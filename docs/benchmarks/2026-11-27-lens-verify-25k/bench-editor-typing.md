# Editor deep benchmark — full extension stack

- timestamp: 2026-11-27T12:06:40.471Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms (60fps) / 8.33ms (120fps)
- "frame" = dispatch + next rAF (measure, layout, paint)

## Timing Results

- p95 uses nearest rank at the row's actual sample count; `max (raw)` is published beside it.
- `p95 = max (nearest-rank at n=…)` means the percentile is the worst sample, not a tail estimate.

| profile | scenario | sizeKB | dispatch p50 | dispatch p95 | dispatch max (raw) | frame p50 | frame p95 | frame max (raw) | timeouts | samples | p95 note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 6.10 | 20.40 | 20.40 | 21.80 | 187.20 | 187.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 10 | 5.70 | 9.90 | 9.90 | 28.20 | 49.50 | 49.50 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 10 | 7.60 | 15.90 | 15.90 | 30.00 | 49.10 | 49.10 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 100 | 6.00 | 12.10 | 12.10 | 17.00 | 1440.20 | 1440.20 | 3 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 100 | 15.00 | 33.80 | 33.80 | 38.80 | 142.20 | 142.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 100 | 22.90 | 63.30 | 63.30 | 526.30 | 31806.40 | 31806.40 | 3 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | prose-type | 1024 | 92.20 | 386.00 | 386.00 | 166.00 | 1417.20 | 1417.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | widget-adjacent | 1024 | 21.60 | 46.00 | 46.00 | 35.60 | 80.30 | 80.30 | 0 | 15 | p95 = max (nearest-rank at n=15) |
| heavy-mixed | delete-burst | 1024 | 50.10 | 61.60 | 61.60 | 170.80 | 13185.20 | 13185.20 | 0 | 15 | p95 = max (nearest-rank at n=15) |

## Structural Telemetry (per-keystroke)

| profile | scenario | sizeKB | builds | ranges | widgetRanges | nodes | docBytes | widgets | toDom | eqHits | eqMisses | reuse | measures (bc/media/cap) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 1.33 | 114.4 | 19.33 | 104.0 | 11146 | 10.93 | 0.00 | 14.67 | 0.00 | 1.000 | 6.13 (0/0/0) |
| heavy-mixed | widget-adjacent | 10 | 1.00 | 158.0 | 28.00 | 155.0 | 17745 | 16.00 | 0.00 | 19.00 | 0.00 | 1.000 | 7.13 (0/0/0) |
| heavy-mixed | delete-burst | 10 | 1.00 | 158.0 | 28.00 | 154.0 | 17419 | 16.00 | 0.00 | 21.00 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | prose-type | 100 | 1.27 | 157.1 | 27.87 | 149.5 | 17552 | 15.20 | 0.00 | 19.00 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | widget-adjacent | 100 | 1.07 | 1018.7 | 177.07 | 965.3 | 108343 | 97.07 | 0.00 | 100.27 | 0.00 | 1.000 | 6.07 (0/0/0) |
| heavy-mixed | delete-burst | 100 | 1.07 | 1137.1 | 196.27 | 1070.9 | 120099 | 106.67 | 0.20 | 110.60 | 0.13 | 0.998 | 8.13 (1/0/0) |
| heavy-mixed | prose-type | 1024 | 1.07 | 8763.1 | 1514.93 | 8268.7 | 1642163 | 826.53 | 2.67 | 791.80 | 0.00 | 0.997 | 14.40 (2/0/0) |
| heavy-mixed | widget-adjacent | 1024 | 1.07 | 123.3 | 21.00 | 117.7 | 14582 | 11.13 | 0.47 | 14.40 | 0.00 | 0.958 | 6.67 (0/0/0) |
| heavy-mixed | delete-burst | 1024 | 1.20 | 11369.7 | 1966.80 | 10717.7 | 1204048 | 1074.00 | 0.20 | 1076.80 | 0.07 | 1.000 | 8.00 (0/0/0) |

## Resource Deltas (before/after tier)

| profile | scenario | sizeKB | heapΔ KB | domNodeΔ | setDocMs |
| --- | --- | --- | --- | --- | --- |
| heavy-mixed | prose-type | 10 | 11778.3 | 5 | 48.7 |
| heavy-mixed | widget-adjacent | 10 | 8457.4 | 1 | 26.9 |
| heavy-mixed | delete-burst | 10 | 9660.5 | 5 | 13.6 |
| heavy-mixed | prose-type | 100 | 70831.3 | 811 | 31.2 |
| heavy-mixed | widget-adjacent | 100 | 1222.7 | -2 | 25.3 |
| heavy-mixed | delete-burst | 100 | -18365.5 | 475533 | 26.9 |
| heavy-mixed | prose-type | 1024 | 17109.7 | 660 | 33.5 |
| heavy-mixed | widget-adjacent | 1024 | 28369.0 | 551 | 25.6 |
| heavy-mixed | delete-burst | 1024 | 61074.5 | 475987 | 27.9 |

## Top Widget Specs (by toDomMs, attributed to measurement row)

| profile | scenario | sizeKB | specId | constructs | toDom | updateDOM | eqMisses | domBalance | toDomMs | avgToDomMs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy-mixed | widget-adjacent | 1024 | table-block | 29 | 1 | 0 | 0 | 1 | 1.60 | 1.600 |
| heavy-mixed | widget-adjacent | 1024 | tasks | 32 | 1 | 0 | 0 | 1 | 0.20 | 0.200 |
| heavy-mixed | widget-adjacent | 1024 | mermaid | 16 | 1 | 0 | 0 | 1 | 0.10 | 0.100 |
| heavy-mixed | widget-adjacent | 1024 | dql | 32 | 1 | 0 | 0 | 1 | 0.10 | 0.100 |
| heavy-mixed | prose-type | 10 | mermaid | 36 | 0 | 0 | 0 | 0 | 0.00 | 0.000 |

## Verdict

- Ranked by median where nearest-rank p95 is the raw maximum; the outlier stays published beside it.

⚠️ 9 scenario(s) exceed 60fps frame budget:
  - heavy-mixed/delete-burst@100KB: median = 526.30ms; p95 = max (nearest-rank at n=15); raw max = 31806.40ms
  - heavy-mixed/delete-burst@1024KB: median = 170.80ms; p95 = max (nearest-rank at n=15); raw max = 13185.20ms
  - heavy-mixed/prose-type@1024KB: median = 166.00ms; p95 = max (nearest-rank at n=15); raw max = 1417.20ms
  - heavy-mixed/widget-adjacent@100KB: median = 38.80ms; p95 = max (nearest-rank at n=15); raw max = 142.20ms
  - heavy-mixed/widget-adjacent@1024KB: median = 35.60ms; p95 = max (nearest-rank at n=15); raw max = 80.30ms
  - heavy-mixed/delete-burst@10KB: median = 30.00ms; p95 = max (nearest-rank at n=15); raw max = 49.10ms
  - heavy-mixed/widget-adjacent@10KB: median = 28.20ms; p95 = max (nearest-rank at n=15); raw max = 49.50ms
  - heavy-mixed/prose-type@10KB: median = 21.80ms; p95 = max (nearest-rank at n=15); raw max = 187.20ms
  - heavy-mixed/prose-type@100KB: median = 17.00ms; p95 = max (nearest-rank at n=15); raw max = 1440.20ms

---

# Editor typing — summary rows — benchmark

- timestamp: 2026-11-27T12:06:40.472Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: heavy-mixed @ 10KB/100KB/1MB (prose-type, widget-adjacent, delete-burst), 15 keys; full matrix via dev:editor-benchmark

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 21.80 | 21.80 | 187.20 | 187.20 | dispatch p95=20.40ms, builds=1.33, measures=6.13 |
| heavy-mixed:10KB | widget-adjacent | 15 | 28.20 | 28.20 | 49.50 | 49.50 | dispatch p95=9.90ms, builds=1.00, measures=7.13 |
| heavy-mixed:10KB | delete-burst | 15 | 30.00 | 30.00 | 49.10 | 49.10 | dispatch p95=15.90ms, builds=1.00, measures=6.07 |
| heavy-mixed:100KB | prose-type | 15 | 17.00 | 17.00 | 1440.20 | 1440.20 | dispatch p95=12.10ms, builds=1.27, measures=6.07 |
| heavy-mixed:100KB | widget-adjacent | 15 | 38.80 | 38.80 | 142.20 | 142.20 | dispatch p95=33.80ms, builds=1.07, measures=6.07 |
| heavy-mixed:100KB | delete-burst | 15 | 526.30 | 526.30 | 31806.40 | 31806.40 | dispatch p95=63.30ms, builds=1.07, measures=8.13 |
| heavy-mixed:1MB | prose-type | 15 | 166.00 | 166.00 | 1417.20 | 1417.20 | dispatch p95=386.00ms, builds=1.07, measures=14.40 |
| heavy-mixed:1MB | widget-adjacent | 15 | 35.60 | 35.60 | 80.30 | 80.30 | dispatch p95=46.00ms, builds=1.07, measures=6.67 |
| heavy-mixed:1MB | delete-burst | 15 | 170.80 | 170.80 | 13185.20 | 13185.20 | dispatch p95=61.60ms, builds=1.20, measures=8.00 |
