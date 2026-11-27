# Note Open — End-to-End Trace

- **Generated**: 2026-11-27T12:02:26.884Z
- **Windows**: 352
- **Surface**: note-open
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 1KB | open-cold | 22 | 65.40 / 293.30 / 388.80 | 0.02 / 0.00 / 0.00 / 0.00 | 19.08 / 301.79 | 183 (text) | - | 39.60 | 208.00 | 2925.2 | n/a |
| 1KB | warm-switch | 22 | 62.30 / 115.70 / 149.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 49.20 | 150.00 | 1982.9 | n/a |
| 10KB | open-cold | 22 | 72.00 / 329.60 / 1206.90 | 0.04 / 0.00 / 0.00 / 0.00 | 20.74 / 112.85 | 10381 (text) | - | 39.30 | 158.00 | 3014.1 | n/a |
| 10KB | warm-switch | 22 | 54.10 / 112.40 / 203.90 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 44.60 | 213.00 | 3568.0 | n/a |
| 100KB | open-cold | 22 | 68.70 / 99.20 / 324.00 | 0.06 / 0.00 / 0.00 / 0.00 | 19.24 / 32.55 | 102532 (text) | - | 37.70 | 193.00 | 3519.7 | n/a |
| 100KB | warm-switch | 22 | 61.30 / 140.90 / 155.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 49.50 | 144.00 | 4209.1 | n/a |
| 100KB-math | open-cold | 22 | 81.40 / 291.60 / 376.00 | 0.06 / 0.00 / 0.00 / 0.00 | 20.31 / 282.17 | 102472 (text) | - | 39.70 | 242.00 | 2984.4 | n/a |
| 100KB-math | warm-switch | 22 | 65.90 / 95.90 / 99.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 56.90 | 85.00 | 3802.8 | n/a |
| 100KB-media | open-cold | 22 | 48.50 / 99.10 / 322.00 | 0.05 / 0.00 / 0.00 / 0.00 | 14.34 / 28.10 | 102421 (text) | - | 25.90 | 215.00 | 3698.7 | n/a |
| 100KB-media | warm-switch | 22 | 32.70 / 41.00 / 44.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 27.90 | 0.00 | 0.0 | n/a |
| 100KB-table | open-cold | 22 | 72.20 / 116.30 / 259.40 | 0.04 / 0.00 / 0.00 / 0.00 | 12.07 / 19.35 | 102951 (text) | - | 24.90 | 127.00 | 5423.9 | n/a |
| 100KB-table | warm-switch | 22 | 67.90 / 96.80 / 106.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 58.50 | 97.00 | 3213.8 | n/a |
| 500KB | open-cold | 22 | 53.40 / 97.90 / 227.80 | 0.12 / 0.00 / 0.00 / 0.00 | 13.29 / 22.77 | 513030 (text) | - | 24.30 | 143.00 | 5706.9 | n/a |
| 500KB | warm-switch | 22 | 45.90 / 69.50 / 73.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 41.30 | 64.00 | 5475.5 | n/a |
| 1MB | open-cold | 22 | 63.00 / 82.70 / 116.60 | 0.99 / 0.00 / 0.00 / 0.00 | 16.96 / 22.99 | 1049780 (text) | - | 22.50 | 0.00 | 9213.3 | n/a |
| 1MB | warm-switch | 22 | 61.10 / 95.20 / 140.90 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 48.10 | 85.00 | 1483.5 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1KB | open-cold | 6 | 670.00 | 670.00 | 0.00 | 0.00 |
| 1KB | warm-switch | 19 | 1720.00 | 1208.20 | 497.70 | 14.10 |
| 10KB | open-cold | 8 | 647.00 | 647.00 | 0.00 | 0.00 |
| 10KB | warm-switch | 18 | 1720.10 | 1227.90 | 479.00 | 13.20 |
| 100KB | open-cold | 2 | 264.00 | 264.00 | 0.00 | 0.00 |
| 100KB | warm-switch | 23 | 1994.30 | 1396.20 | 580.10 | 18.00 |
| 100KB-math | open-cold | 4 | 546.00 | 546.00 | 0.00 | 0.00 |
| 100KB-math | warm-switch | 25 | 1918.90 | 1481.10 | 388.20 | 49.60 |
| 100KB-media | open-cold | 3 | 490.20 | 489.20 | 1.00 | 0.00 |
| 100KB-table | open-cold | 2 | 209.00 | 209.00 | 0.00 | 0.00 |
| 100KB-table | warm-switch | 34 | 2845.90 | 2082.00 | 730.50 | 33.40 |
| 500KB | open-cold | 2 | 200.50 | 193.30 | 6.70 | 0.50 |
| 500KB | warm-switch | 4 | 264.00 | 179.80 | 82.20 | 2.00 |
| 1MB | open-cold | 1 | 68.80 | 64.10 | 4.50 | 0.20 |
| 1MB | warm-switch | 5 | 423.80 | 295.90 | 125.00 | 2.90 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 1KB | Browser | 106063 | 0.1 | n/a | 0.6 |
| 1KB | GPU | 106129 | 0.2 | n/a | 1.3 |
| 1KB | Utility | 106133 | -0.0 | n/a | 0.0 |
| 1KB | Tab | 106140 | 12.7 | n/a | 8.9 |
| 1KB | Utility | 106148 | 21.6 | n/a | 1.5 |
| 1KB | MainHeap | 106063 | 0.3 | 0.3 | 0.0 |
| 10KB | Browser | 106063 | -0.9 | n/a | 0.6 |
| 10KB | GPU | 106129 | 0.1 | n/a | 1.5 |
| 10KB | Utility | 106133 | 0.0 | n/a | 0.0 |
| 10KB | Tab | 106140 | 8.1 | n/a | 8.9 |
| 10KB | Utility | 106148 | -29.1 | n/a | 1.5 |
| 10KB | MainHeap | 106063 | -0.8 | -0.9 | 0.0 |
| 100KB | Browser | 106063 | 0.6 | n/a | 0.7 |
| 100KB | GPU | 106129 | 0.2 | n/a | 1.4 |
| 100KB | Utility | 106133 | 0.0 | n/a | 0.0 |
| 100KB | Tab | 106140 | 13.5 | n/a | 9.3 |
| 100KB | Utility | 106148 | 7.4 | n/a | 1.3 |
| 100KB | MainHeap | 106063 | 0.9 | 0.5 | 0.0 |
| 100KB-math | Browser | 106063 | 0.2 | n/a | 0.7 |
| 100KB-math | GPU | 106129 | 0.1 | n/a | 1.4 |
| 100KB-math | Utility | 106133 | 0.0 | n/a | 0.0 |
| 100KB-math | Tab | 106140 | 9.5 | n/a | 9.0 |
| 100KB-math | Utility | 106148 | -4.9 | n/a | 1.3 |
| 100KB-math | MainHeap | 106063 | -0.3 | -0.6 | 0.0 |
| 100KB-media | Browser | 106063 | -1.5 | n/a | 0.6 |
| 100KB-media | GPU | 106129 | 0.2 | n/a | 1.1 |
| 100KB-media | Utility | 106133 | 0.0 | n/a | 0.0 |
| 100KB-media | Tab | 106140 | 2.7 | n/a | 8.7 |
| 100KB-media | Utility | 106148 | 5.9 | n/a | 1.9 |
| 100KB-media | MainHeap | 106063 | -1.4 | 0.1 | 0.0 |
| 100KB-table | Browser | 106063 | 0.5 | n/a | 0.5 |
| 100KB-table | GPU | 106129 | -0.1 | n/a | 0.8 |
| 100KB-table | Utility | 106133 | 0.0 | n/a | 0.0 |
| 100KB-table | Tab | 106140 | 13.0 | n/a | 7.9 |
| 100KB-table | Utility | 106148 | 17.1 | n/a | 0.9 |
| 100KB-table | MainHeap | 106063 | 0.4 | 0.6 | 0.0 |
| 500KB | Browser | 106063 | 1.6 | n/a | 0.5 |
| 500KB | GPU | 106129 | 0.4 | n/a | 0.9 |
| 500KB | Utility | 106133 | 0.0 | n/a | 0.0 |
| 500KB | Tab | 106140 | 11.6 | n/a | 8.8 |
| 500KB | Utility | 106148 | 8.0 | n/a | 2.1 |
| 500KB | MainHeap | 106063 | 1.1 | 1.3 | 0.0 |
| 1MB | Browser | 106063 | 3.7 | n/a | 0.5 |
| 1MB | GPU | 106129 | 0.1 | n/a | 0.7 |
| 1MB | Utility | 106133 | 0.0 | n/a | 0.0 |
| 1MB | Tab | 106140 | -10.0 | n/a | 9.8 |
| 1MB | Utility | 106148 | -4.3 | n/a | 1.5 |
| 1MB | MainHeap | 106063 | 4.0 | 3.1 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 1KB:start | Browser | 106063 | 213.7 | n/a | 0.0 |
| 1KB:start | GPU | 106129 | 207.6 | n/a | 0.0 |
| 1KB:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 1KB:start | Tab | 106140 | 394.9 | n/a | 0.0 |
| 1KB:start | Utility | 106148 | 282.9 | n/a | 0.0 |
| 1KB:start | MainHeap | 106063 | 212.8 | 7.1 | 0.0 |
| 1KB:end | Browser | 106063 | 213.9 | n/a | 0.6 |
| 1KB:end | GPU | 106129 | 207.8 | n/a | 1.3 |
| 1KB:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 1KB:end | Tab | 106140 | 407.6 | n/a | 8.9 |
| 1KB:end | Utility | 106148 | 304.5 | n/a | 1.5 |
| 1KB:end | MainHeap | 106063 | 213.1 | 7.4 | 0.0 |
| 10KB:start | Browser | 106063 | 214.3 | n/a | 0.0 |
| 10KB:start | GPU | 106129 | 207.8 | n/a | 0.0 |
| 10KB:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 10KB:start | Tab | 106140 | 407.6 | n/a | 0.0 |
| 10KB:start | Utility | 106148 | 304.6 | n/a | 19.8 |
| 10KB:start | MainHeap | 106063 | 213.6 | 7.4 | 0.0 |
| 10KB:end | Browser | 106063 | 213.4 | n/a | 0.6 |
| 10KB:end | GPU | 106129 | 207.8 | n/a | 1.5 |
| 10KB:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 10KB:end | Tab | 106140 | 415.7 | n/a | 8.9 |
| 10KB:end | Utility | 106148 | 275.5 | n/a | 1.5 |
| 10KB:end | MainHeap | 106063 | 212.7 | 6.5 | 0.0 |
| 100KB:start | Browser | 106063 | 213.8 | n/a | 0.0 |
| 100KB:start | GPU | 106129 | 207.8 | n/a | 0.0 |
| 100KB:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 100KB:start | Tab | 106140 | 415.7 | n/a | 0.0 |
| 100KB:start | Utility | 106148 | 275.7 | n/a | 0.0 |
| 100KB:start | MainHeap | 106063 | 213.2 | 6.5 | 0.0 |
| 100KB:end | Browser | 106063 | 214.4 | n/a | 0.7 |
| 100KB:end | GPU | 106129 | 208.0 | n/a | 1.4 |
| 100KB:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 100KB:end | Tab | 106140 | 429.1 | n/a | 9.3 |
| 100KB:end | Utility | 106148 | 283.1 | n/a | 1.3 |
| 100KB:end | MainHeap | 106063 | 214.1 | 7.0 | 0.0 |
| 100KB-math:start | Browser | 106063 | 214.8 | n/a | 13.0 |
| 100KB-math:start | GPU | 106129 | 208.0 | n/a | 0.0 |
| 100KB-math:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 100KB-math:start | Tab | 106140 | 429.1 | n/a | 0.0 |
| 100KB-math:start | Utility | 106148 | 283.3 | n/a | 14.9 |
| 100KB-math:start | MainHeap | 106063 | 214.6 | 7.0 | 0.0 |
| 100KB-math:end | Browser | 106063 | 215.0 | n/a | 0.7 |
| 100KB-math:end | GPU | 106129 | 208.2 | n/a | 1.4 |
| 100KB-math:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 100KB-math:end | Tab | 106140 | 438.7 | n/a | 9.0 |
| 100KB-math:end | Utility | 106148 | 278.4 | n/a | 1.3 |
| 100KB-math:end | MainHeap | 106063 | 214.4 | 6.4 | 0.0 |
| 100KB-media:start | Browser | 106063 | 215.4 | n/a | 0.0 |
| 100KB-media:start | GPU | 106129 | 208.2 | n/a | 0.0 |
| 100KB-media:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 100KB-media:start | Tab | 106140 | 438.7 | n/a | 0.0 |
| 100KB-media:start | Utility | 106148 | 278.7 | n/a | 22.6 |
| 100KB-media:start | MainHeap | 106063 | 214.9 | 6.4 | 0.0 |
| 100KB-media:end | Browser | 106063 | 213.9 | n/a | 0.6 |
| 100KB-media:end | GPU | 106129 | 208.3 | n/a | 1.1 |
| 100KB-media:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 100KB-media:end | Tab | 106140 | 441.3 | n/a | 8.7 |
| 100KB-media:end | Utility | 106148 | 284.6 | n/a | 1.9 |
| 100KB-media:end | MainHeap | 106063 | 213.4 | 6.5 | 0.0 |
| 100KB-table:start | Browser | 106063 | 214.3 | n/a | 0.0 |
| 100KB-table:start | GPU | 106129 | 208.3 | n/a | 0.0 |
| 100KB-table:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 100KB-table:start | Tab | 106140 | 441.3 | n/a | 0.0 |
| 100KB-table:start | Utility | 106148 | 280.1 | n/a | 0.0 |
| 100KB-table:start | MainHeap | 106063 | 213.9 | 6.5 | 0.0 |
| 100KB-table:end | Browser | 106063 | 214.8 | n/a | 0.5 |
| 100KB-table:end | GPU | 106129 | 208.3 | n/a | 0.8 |
| 100KB-table:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 100KB-table:end | Tab | 106140 | 454.4 | n/a | 7.9 |
| 100KB-table:end | Utility | 106148 | 297.2 | n/a | 0.9 |
| 100KB-table:end | MainHeap | 106063 | 214.3 | 7.1 | 0.0 |
| 500KB:start | Browser | 106063 | 215.2 | n/a | 0.0 |
| 500KB:start | GPU | 106129 | 208.3 | n/a | 0.0 |
| 500KB:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 500KB:start | Tab | 106140 | 454.4 | n/a | 0.0 |
| 500KB:start | Utility | 106148 | 286.4 | n/a | 0.0 |
| 500KB:start | MainHeap | 106063 | 214.8 | 7.1 | 0.0 |
| 500KB:end | Browser | 106063 | 216.7 | n/a | 0.5 |
| 500KB:end | GPU | 106129 | 208.7 | n/a | 0.9 |
| 500KB:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 500KB:end | Tab | 106140 | 465.9 | n/a | 8.8 |
| 500KB:end | Utility | 106148 | 294.4 | n/a | 2.1 |
| 500KB:end | MainHeap | 106063 | 215.9 | 8.4 | 0.0 |
| 1MB:start | Browser | 106063 | 217.1 | n/a | 0.0 |
| 1MB:start | GPU | 106129 | 208.7 | n/a | 0.0 |
| 1MB:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 1MB:start | Tab | 106140 | 465.9 | n/a | 0.0 |
| 1MB:start | Utility | 106148 | 290.7 | n/a | 0.0 |
| 1MB:start | MainHeap | 106063 | 216.4 | 8.4 | 0.0 |
| run-end | Browser | 106063 | 220.9 | n/a | 0.5 |
| run-end | GPU | 106129 | 208.8 | n/a | 0.7 |
| run-end | Utility | 106133 | 87.6 | n/a | 0.0 |
| run-end | Tab | 106140 | 455.9 | n/a | 9.8 |
| run-end | Utility | 106148 | 286.4 | n/a | 1.5 |
| run-end | MainHeap | 106063 | 220.4 | 11.5 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 1KB | open-cold | 0 | 388.80 | - | react 50.8ms ×19 → panes 29.6, dock-left 15.5, dock-right 5.7 | script 292.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=64, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 1KB | open-cold | 1 | 65.40 | - | react 11.1ms ×7 → panes 6.5, dock-left 4.1, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 2 | 67.80 | - | react 13.7ms ×7 → panes 9.0, dock-left 4.0, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 3 | 73.30 | - | react 11.9ms ×7 → panes 7.2, dock-left 4.0, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 4 | 70.80 | - | react 12.4ms ×7 → panes 7.8, dock-left 3.9, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 5 | 293.30 | - | react 20.4ms ×10 → dock-left 12.2, panes 7.0, dock-right 1.2 | script 208.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=52, widgets=4, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 6 | 59.20 | - | react 14.8ms ×10 → panes 11.0, dock-left 3.2, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 7 | 94.90 | - | react 20.1ms ×7 → dock-left 9.5, panes 9.3, dock-right 1.3 | script 65.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 8 | 78.60 | - | react 15.0ms ×7 → panes 10.7, dock-left 3.6, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 9 | 57.20 | - | react 11.4ms ×7 → panes 6.6, dock-left 4.3, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 10 | 52.30 | - | react 12.1ms ×7 → panes 8.1, dock-left 3.6, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 11 | 74.50 | - | react 16.5ms ×7 → panes 11.4, dock-left 4.2, dock-right 0.9 | script 52.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 12 | 50.90 | - | react 10.3ms ×7 → panes 6.1, dock-left 3.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 13 | 44.10 | - | react 9.9ms ×7 → panes 5.0, dock-left 4.3, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 14 | 45.90 | - | react 8.5ms ×7 → panes 4.8, dock-left 3.3, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 15 | 75.50 | - | react 19.2ms ×10 → panes 14.3, dock-left 3.9, dock-right 1.0 | script 53.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 16 | 56.20 | - | react 10.8ms ×7 → panes 6.1, dock-left 4.0, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 17 | 53.60 | - | react 9.8ms ×7 → panes 5.7, dock-left 3.6, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 18 | 67.10 | - | react 16.7ms ×7 → panes 12.0, dock-left 3.7, dock-right 1.0 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 19 | 77.90 | - | react 12.8ms ×7 → panes 6.6, dock-left 5.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 20 | 58.20 | - | react 9.8ms ×7 → panes 5.6, dock-left 3.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 21 | 65.30 | - | react 12.6ms ×7 → panes 6.9, dock-left 4.9, dock-right 0.8 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | warm-switch | 0 | 49.10 | - | react 13.2ms ×7 → dock-left 7.8, panes 5.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 1 | 40.50 | - | react 6.9ms ×7 → panes 4.1, dock-left 2.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 2 | 34.50 | - | react 7.4ms ×6 → panes 4.3, dock-left 3.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 3 | 44.90 | - | react 8.4ms ×7 → panes 4.9, dock-left 3.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 4 | 53.90 | - | react 9.3ms ×7 → panes 5.4, dock-left 3.8, dock-right 0.1 | script 53.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 5 | 62.40 | - | react 8.1ms ×7 → panes 5.1, dock-left 2.9, dock-right 0.1 | script 37.5ms / layout 45.5ms / paint 1.2ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 6 | 41.00 | - | react 7.2ms ×7 → panes 4.1, dock-left 3.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 7 | 44.60 | - | react 8.0ms ×7 → panes 4.7, dock-left 3.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 8 | 64.10 | - | react 11.1ms ×7 → panes 6.8, dock-left 4.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 9 | 81.00 | - | react 9.2ms ×7 → panes 5.5, dock-left 3.6, dock-right 0.1 | script 61.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 10 | 115.70 | - | react 20.4ms ×12 → dock-left 13.0, panes 7.1, dock-right 0.3 | script 173.5ms / layout 94.0ms / paint 4.4ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 11 | 84.70 | - | react 22.6ms ×7 → dock-left 12.7, panes 9.8, dock-right 0.1 | script 146.6ms / layout 99.3ms / paint 1.2ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 12 | 62.30 | - | react 11.2ms ×7 → panes 7.7, dock-left 3.4, dock-right 0.1 | script 86.6ms / layout 68.5ms / paint 2.9ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 13 | 64.40 | - | react 13.6ms ×7 → panes 10.2, dock-left 3.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 14 | 96.10 | - | react 12.1ms ×7 → panes 8.3, dock-left 3.6, dock-right 0.2 | script 80.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 15 | 63.40 | - | react 9.6ms ×7 → panes 5.7, dock-left 3.8, dock-right 0.1 | script 93.8ms / layout 63.0ms / paint 1.3ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 16 | 65.70 | - | react 11.3ms ×7 → panes 6.6, dock-left 4.5, dock-right 0.2 | script 63.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 17 | 149.70 | - | react 47.6ms ×12 → dock-left 26.3, panes 20.8, dock-right 0.5 | script 150.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 18 | 65.10 | - | react 11.3ms ×7 → panes 7.7, dock-left 3.3, dock-right 0.3 | script 154.2ms / layout 127.4ms / paint 3.1ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 19 | 49.60 | - | react 8.2ms ×7 → panes 5.2, dock-left 3.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 20 | 53.40 | - | react 9.8ms ×7 → panes 5.5, dock-left 4.3, dock-right 0.0 | script 52.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 21 | 55.90 | - | react 9.5ms ×7 → panes 5.8, dock-left 3.5, dock-right 0.2 | script 57.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | open-cold | 22 | 1206.90 | - | react 108.6ms ×13 → dock-left 85.8, panes 19.0, dock-right 3.8 | script 149.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=55, widgets=6, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 23 | 209.10 | - | react 59.4ms ×10 → panes 41.1, dock-left 15.3, dock-right 3.0 | script 158.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 24 | 180.40 | - | react 25.7ms ×7 → panes 12.5, dock-left 12.4, dock-right 0.8 | script 154.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 25 | 82.40 | - | react 11.0ms ×7 → panes 6.5, dock-left 3.7, dock-right 0.8 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 26 | 114.70 | - | react 18.6ms ×7 → panes 11.2, dock-left 6.3, dock-right 1.1 | script 62.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 27 | 329.60 | - | react 64.8ms ×10 → panes 39.0, dock-left 22.5, dock-right 3.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 28 | 80.00 | - | react 11.7ms ×7 → panes 7.2, dock-left 3.8, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 29 | 95.70 | - | react 18.9ms ×7 → panes 12.0, dock-left 5.6, dock-right 1.3 | script 59.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 30 | 71.50 | - | react 10.2ms ×7 → panes 6.0, dock-left 3.6, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 31 | 60.10 | - | react 10.9ms ×7 → panes 7.0, dock-left 3.3, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 32 | 64.10 | - | react 10.3ms ×7 → panes 5.4, dock-left 4.3, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 33 | 63.00 | - | react 11.2ms ×10 → panes 7.2, dock-left 3.6, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 34 | 69.10 | - | react 14.6ms ×7 → dock-left 8.6, panes 5.4, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 35 | 90.80 | - | react 16.7ms ×7 → dock-left 9.8, panes 6.1, dock-right 0.8 | script 65.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 36 | 95.70 | - | react 10.2ms ×7 → panes 5.9, dock-left 3.8, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 37 | 72.00 | - | react 16.2ms ×7 → panes 11.3, dock-left 3.8, dock-right 1.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 38 | 66.80 | - | react 11.8ms ×7 → panes 6.1, dock-left 5.0, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 39 | 63.00 | - | react 9.6ms ×7 → panes 5.6, dock-left 3.4, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 40 | 50.70 | - | react 8.4ms ×7 → panes 4.9, dock-left 3.1, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 41 | 68.40 | - | react 10.7ms ×10 → panes 6.8, dock-left 3.4, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 42 | 59.90 | - | react 9.7ms ×7 → panes 5.5, dock-left 3.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 43 | 75.60 | - | react 8.0ms ×7 → panes 4.5, dock-left 3.1, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | warm-switch | 0 | 54.10 | - | react 9.4ms ×7 → panes 6.9, dock-left 2.4, dock-right 0.1 | script 50.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 1 | 50.90 | - | react 8.5ms ×7 → panes 5.0, dock-left 3.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 2 | 65.90 | - | react 19.8ms ×6 → dock-left 11.6, panes 8.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 3 | 59.40 | - | react 9.7ms ×7 → panes 5.1, dock-left 4.6, dock-right 0.0 | script 122.9ms / layout 46.1ms / paint 1.8ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 4 | 36.50 | - | react 5.9ms ×7 → panes 3.3, dock-left 2.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 5 | 37.70 | - | react 6.1ms ×7 → panes 3.8, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 6 | 49.70 | - | react 9.0ms ×7 → panes 5.2, dock-left 3.6, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 7 | 46.30 | - | react 7.2ms ×7 → panes 4.2, dock-left 2.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 8 | 37.70 | - | react 6.2ms ×7 → panes 3.7, dock-left 2.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 9 | 50.60 | - | react 7.9ms ×7 → panes 4.7, dock-left 3.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 10 | 93.50 | - | react 13.5ms ×12 → panes 7.0, dock-left 6.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 11 | 203.90 | - | react 30.9ms ×7 → panes 20.9, dock-left 9.7, dock-right 0.3 | script 244.8ms / layout 78.3ms / paint 1.7ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 12 | 112.40 | - | react 11.7ms ×7 → panes 6.7, dock-left 4.8, dock-right 0.2 | script 75.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 13 | 72.40 | - | react 11.3ms ×7 → panes 7.1, dock-left 4.0, dock-right 0.2 | script 105.2ms / layout 53.1ms / paint 1.8ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 14 | 51.40 | - | react 7.9ms ×7 → panes 5.0, dock-left 2.8, dock-right 0.1 | script 97.5ms / layout 59.0ms / paint 1.6ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 15 | 56.50 | - | react 8.9ms ×7 → panes 5.5, dock-left 3.2, dock-right 0.2 | script 52.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 16 | 103.60 | - | react 26.7ms ×12 → panes 15.9, dock-left 10.5, dock-right 0.3 | script 106.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 17 | 84.30 | - | react 10.7ms ×7 → panes 6.2, dock-left 4.3, dock-right 0.2 | script 94.7ms / layout 94.4ms / paint 1.8ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 18 | 60.00 | - | react 8.5ms ×7 → panes 5.5, dock-left 2.9, dock-right 0.1 | script 91.7ms / layout 49.6ms / paint 1.8ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 19 | 52.60 | - | react 9.4ms ×7 → panes 5.5, dock-left 3.8, dock-right 0.1 | script 53.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 20 | 69.10 | - | react 13.4ms ×7 → panes 9.5, dock-left 3.7, dock-right 0.2 | script 97.5ms / layout 42.4ms / paint 1.5ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 21 | 43.50 | - | react 7.6ms ×7 → panes 4.3, dock-left 3.2, dock-right 0.1 | script 37.6ms / layout 56.1ms / paint 1.2ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | open-cold | 44 | 324.00 | - | react 39.8ms ×16 → panes 18.9, dock-left 17.6, dock-right 3.3 | script 264.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=119, widgets=12, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 45 | 68.70 | - | react 9.1ms ×7 → panes 4.8, dock-left 3.8, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 46 | 99.20 | - | react 23.2ms ×7 → panes 11.3, dock-left 10.8, dock-right 1.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 47 | 62.10 | - | react 9.6ms ×7 → panes 5.5, dock-left 3.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 48 | 62.70 | - | react 9.7ms ×10 → panes 6.0, dock-left 3.2, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 49 | 59.80 | - | react 9.4ms ×7 → panes 5.4, dock-left 3.5, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 50 | 68.00 | - | react 12.8ms ×7 → panes 7.5, dock-left 4.7, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 51 | 55.90 | - | react 7.1ms ×7 → panes 4.0, dock-left 2.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 52 | 83.00 | - | react 10.9ms ×7 → panes 6.4, dock-left 3.9, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 53 | 68.40 | - | react 14.7ms ×7 → panes 10.4, dock-left 3.5, dock-right 0.8 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 54 | 72.00 | - | react 14.5ms ×7 → panes 7.6, dock-left 6.1, dock-right 0.8 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 55 | 90.40 | - | react 12.1ms ×7 → panes 6.5, dock-left 4.9, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 56 | 86.60 | - | react 13.8ms ×10 → panes 8.4, dock-left 4.5, dock-right 0.9 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 57 | 76.10 | - | react 10.8ms ×7 → panes 6.3, dock-left 3.8, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 58 | 72.60 | - | react 14.2ms ×7 → panes 9.7, dock-left 3.7, dock-right 0.8 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 59 | 63.60 | - | react 10.3ms ×7 → panes 6.0, dock-left 3.6, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 60 | 67.90 | - | react 10.2ms ×7 → panes 6.1, dock-left 3.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 61 | 74.80 | - | react 11.9ms ×7 → panes 6.2, dock-left 4.9, dock-right 0.8 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 62 | 58.60 | - | react 9.6ms ×7 → panes 5.9, dock-left 3.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 63 | 88.70 | - | react 14.2ms ×7 → panes 9.5, dock-left 3.7, dock-right 1.0 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 64 | 74.40 | - | react 15.4ms ×10 → panes 10.5, dock-left 4.0, dock-right 0.9 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 65 | 68.00 | - | react 9.3ms ×7 → panes 5.4, dock-left 3.4, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | warm-switch | 0 | 55.00 | - | react 9.9ms ×7 → panes 6.7, dock-left 2.9, dock-right 0.3 | script 51.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 1 | 56.00 | - | react 9.0ms ×7 → panes 5.0, dock-left 3.9, dock-right 0.1 | script 63.7ms / layout 42.2ms / paint 1.3ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 2 | 50.00 | - | react 9.0ms ×6 → panes 5.2, dock-left 3.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 3 | 54.70 | - | react 8.8ms ×7 → panes 5.2, dock-left 3.5, dock-right 0.1 | script 55.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 4 | 92.50 | - | react 20.0ms ×7 → dock-left 10.8, panes 9.1, dock-right 0.1 | script 88.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 5 | 61.30 | - | react 10.3ms ×7 → panes 7.3, dock-left 3.0, dock-right 0.0 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 6 | 41.20 | - | react 6.3ms ×7 → panes 3.6, dock-left 2.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 7 | 56.40 | - | react 8.0ms ×7 → panes 4.7, dock-left 3.3, dock-right 0.0 | script 53.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 8 | 140.90 | - | react 44.8ms ×12 → dock-left 28.9, panes 15.6, dock-right 0.3 | script 162.3ms / layout 41.9ms / paint 2.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 9 | 65.10 | - | react 11.3ms ×7 → panes 8.3, dock-left 2.8, dock-right 0.2 | script 98.9ms / layout 115.1ms / paint 3.1ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 10 | 40.50 | - | react 6.0ms ×7 → panes 3.7, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 11 | 52.10 | - | react 6.9ms ×7 → panes 4.2, dock-left 2.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 12 | 155.70 | - | react 29.9ms ×7 → panes 16.2, dock-left 13.2, dock-right 0.5 | script 167.9ms / layout 34.9ms / paint 1.3ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 13 | 64.90 | - | react 7.6ms ×7 → panes 4.3, dock-left 3.1, dock-right 0.2 | script 41.2ms / layout 128.3ms / paint 3.8ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 14 | 50.60 | - | react 7.8ms ×7 → panes 5.0, dock-left 2.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 15 | 61.00 | - | react 9.4ms ×7 → panes 5.3, dock-left 4.0, dock-right 0.1 | script 54.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 16 | 65.80 | - | react 15.3ms ×12 → panes 7.9, dock-left 7.2, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 17 | 68.90 | - | react 7.8ms ×7 → panes 4.8, dock-left 2.9, dock-right 0.1 | script 99.2ms / layout 56.3ms / paint 1.5ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 18 | 62.20 | - | react 8.0ms ×7 → panes 4.2, dock-left 3.8, dock-right 0.0 | script 61.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 19 | 136.10 | - | react 23.5ms ×7 → panes 12.9, dock-left 10.6, dock-right 0.0 | script 119.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 20 | 93.10 | - | react 9.0ms ×7 → panes 5.3, dock-left 3.5, dock-right 0.2 | script 107.0ms / layout 97.5ms / paint 3.4ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 21 | 69.80 | - | react 9.1ms ×7 → panes 5.0, dock-left 3.9, dock-right 0.2 | script 119.0ms / layout 63.9ms / paint 1.6ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB-math | open-cold | 66 | 376.00 | - | react 38.6ms ×15 → dock-left 17.5, panes 16.6, dock-right 4.5 | script 294.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=75, widgets=7, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 67 | 133.80 | - | react 13.2ms ×7 → panes 8.1, dock-left 4.2, dock-right 0.9 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 68 | 106.90 | - | react 22.3ms ×7 → dock-left 12.9, panes 8.7, dock-right 0.7 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 69 | 291.60 | - | react 21.3ms ×10 → dock-left 13.8, panes 6.6, dock-right 0.9 | script 196.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=75, widgets=7, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 70 | 84.90 | - | react 11.5ms ×10 → panes 7.2, dock-left 3.7, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 71 | 73.80 | - | react 9.2ms ×7 → panes 5.4, dock-left 3.3, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 72 | 101.10 | - | react 11.1ms ×7 → dock-left 5.6, panes 5.1, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 73 | 100.20 | - | react 11.2ms ×7 → panes 7.0, dock-left 3.7, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 74 | 78.50 | - | react 14.6ms ×7 → panes 10.1, dock-left 3.9, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 75 | 78.50 | - | react 9.1ms ×7 → panes 5.6, dock-left 3.0, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 76 | 77.70 | - | react 10.1ms ×7 → panes 5.7, dock-left 3.9, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 77 | 62.40 | - | react 8.6ms ×7 → panes 4.8, dock-left 3.3, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 78 | 76.80 | - | react 12.3ms ×10 → panes 8.3, dock-left 3.5, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 79 | 79.20 | - | react 11.0ms ×7 → panes 6.2, dock-left 4.1, dock-right 0.7 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 80 | 82.20 | - | react 11.8ms ×7 → panes 7.1, dock-left 3.8, dock-right 0.9 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 81 | 76.00 | - | react 11.4ms ×7 → panes 6.1, dock-left 4.7, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 82 | 77.80 | - | react 9.8ms ×7 → panes 6.2, dock-left 3.2, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 83 | 83.30 | - | react 9.0ms ×7 → panes 5.1, dock-left 3.3, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 84 | 75.20 | - | react 13.2ms ×7 → panes 9.0, dock-left 3.5, dock-right 0.7 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 85 | 93.50 | - | react 17.4ms ×7 → panes 11.3, dock-left 5.6, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 86 | 87.40 | - | react 13.0ms ×10 → panes 8.3, dock-left 4.2, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 87 | 81.40 | - | react 11.6ms ×7 → panes 6.7, dock-left 4.3, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | warm-switch | 0 | 67.30 | - | react 8.7ms ×7 → panes 5.4, dock-left 3.2, dock-right 0.1 | script 61.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 1 | 64.00 | - | react 7.7ms ×7 → panes 4.5, dock-left 3.2, dock-right 0.0 | script 71.5ms / layout 47.3ms / paint 6.3ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 2 | 56.90 | - | react 7.3ms ×7 → panes 4.4, dock-left 2.8, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 3 | 64.00 | - | react 7.1ms ×7 → panes 4.4, dock-left 2.6, dock-right 0.1 | script 149.3ms / layout 6.0ms / paint 0.5ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 4 | 65.10 | - | react 7.5ms ×7 → panes 4.5, dock-left 3.0, dock-right 0.0 | script 103.0ms / layout 45.7ms / paint 5.8ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 5 | 65.90 | - | react 6.9ms ×7 → panes 4.0, dock-left 2.8, dock-right 0.1 | script 102.8ms / layout 46.3ms / paint 5.8ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 6 | 65.40 | - | react 7.4ms ×7 → panes 4.2, dock-left 3.1, dock-right 0.1 | script 63.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 7 | 95.90 | - | react 8.7ms ×7 → panes 5.1, dock-left 3.5, dock-right 0.1 | script 110.8ms / layout 45.2ms / paint 6.2ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 8 | 72.10 | - | react 13.6ms ×12 → panes 7.2, dock-left 6.3, dock-right 0.1 | script 114.9ms / layout 51.6ms / paint 6.5ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 9 | 46.00 | - | react 5.0ms ×7 → panes 3.0, dock-left 2.0, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 10 | 81.50 | - | react 9.0ms ×7 → panes 5.3, dock-left 3.6, dock-right 0.1 | script 110.3ms / layout 33.1ms / paint 4.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 11 | 74.20 | - | react 9.4ms ×7 → panes 5.5, dock-left 3.8, dock-right 0.1 | script 76.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 12 | 79.60 | - | react 9.0ms ×7 → panes 5.6, dock-left 3.3, dock-right 0.1 | script 79.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 13 | 74.10 | - | react 8.1ms ×7 → panes 4.7, dock-left 3.2, dock-right 0.2 | script 72.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 14 | 75.20 | - | react 8.8ms ×7 → panes 4.9, dock-left 3.8, dock-right 0.1 | script 74.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 15 | 66.70 | - | react 8.1ms ×7 → panes 5.0, dock-left 3.1, dock-right 0.0 | script 68.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 16 | 99.30 | - | react 14.9ms ×12 → dock-left 7.8, panes 6.9, dock-right 0.2 | script 123.5ms / layout 49.6ms / paint 6.5ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 17 | 67.20 | - | react 7.1ms ×7 → panes 4.0, dock-left 2.9, dock-right 0.2 | script 102.0ms / layout 63.4ms / paint 8.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 18 | 50.20 | - | react 6.4ms ×7 → panes 3.5, dock-left 2.9, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 19 | 48.90 | - | react 6.3ms ×7 → panes 3.7, dock-left 2.5, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 20 | 53.60 | - | react 5.7ms ×7 → panes 3.3, dock-left 2.4, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 21 | 44.30 | - | react 5.9ms ×7 → panes 3.3, dock-left 2.6, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | open-cold | 88 | 322.00 | - | react 23.3ms ×15 → dock-left 11.0, panes 9.5, dock-right 2.8 | script 215.0ms / layout 0.0ms / paint 0.0ms | profile=asset-media-heavy, ranges=126, widgets=14, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 89 | 99.10 | - | react 13.4ms ×7 → panes 7.2, dock-left 5.5, dock-right 0.7 | script 218.2ms / layout 1.0ms / paint 0.0ms | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 90 | 97.30 | - | react 17.7ms ×7 → panes 12.3, dock-left 4.4, dock-right 1.0 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 91 | 91.30 | - | react 11.6ms ×7 → panes 6.8, dock-left 4.1, dock-right 0.7 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 92 | 98.90 | - | react 13.1ms ×10 → panes 7.8, dock-left 4.4, dock-right 0.9 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 93 | 78.80 | - | react 16.5ms ×7 → dock-left 10.5, panes 5.5, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 94 | 71.10 | - | react 9.4ms ×7 → panes 5.5, dock-left 3.5, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 95 | 71.80 | - | react 10.4ms ×7 → panes 6.2, dock-left 3.6, dock-right 0.6 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 96 | 57.80 | - | react 7.5ms ×7 → panes 4.2, dock-left 2.8, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 97 | 46.20 | - | react 7.3ms ×7 → panes 4.1, dock-left 2.8, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 98 | 48.50 | - | react 6.5ms ×7 → panes 4.0, dock-left 2.2, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 99 | 52.50 | - | react 7.8ms ×7 → panes 4.4, dock-left 2.9, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 100 | 45.40 | - | react 6.8ms ×7 → panes 3.8, dock-left 2.6, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 101 | 39.60 | - | react 6.3ms ×10 → panes 4.0, dock-left 2.0, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 102 | 39.10 | - | react 5.7ms ×7 → panes 3.4, dock-left 2.1, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 103 | 47.80 | - | react 5.8ms ×7 → panes 3.2, dock-left 2.4, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 104 | 62.90 | - | react 8.6ms ×7 → panes 4.8, dock-left 3.4, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 105 | 44.80 | - | react 6.9ms ×7 → panes 3.8, dock-left 2.6, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 106 | 42.60 | - | react 5.8ms ×7 → panes 3.3, dock-left 2.1, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 107 | 44.20 | - | react 6.9ms ×7 → panes 3.7, dock-left 3.0, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 108 | 44.20 | - | react 6.3ms ×7 → panes 3.6, dock-left 2.3, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 109 | 46.80 | - | react 6.4ms ×7 → panes 3.5, dock-left 2.5, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | warm-switch | 0 | 33.70 | - | react 5.8ms ×7 → panes 3.7, dock-left 2.0, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 1 | 34.00 | - | react 5.2ms ×7 → panes 2.7, dock-left 2.4, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 2 | 33.80 | - | react 5.6ms ×6 → panes 3.3, dock-left 2.2, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 3 | 30.80 | - | react 4.5ms ×7 → panes 2.6, dock-left 1.9, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 4 | 28.60 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.9, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 5 | 29.20 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.9, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 6 | 29.90 | - | react 4.3ms ×7 → panes 2.4, dock-left 1.8, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 7 | 30.30 | - | react 4.9ms ×7 → panes 2.8, dock-left 2.0, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 8 | 29.70 | - | react 4.6ms ×7 → panes 2.6, dock-left 2.0, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 9 | 41.00 | - | react 4.1ms ×7 → panes 2.3, dock-left 1.7, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 10 | 29.70 | - | react 4.2ms ×7 → panes 2.3, dock-left 1.9, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 11 | 35.10 | - | react 5.0ms ×7 → panes 2.9, dock-left 1.9, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 12 | 34.00 | - | react 4.7ms ×7 → panes 2.5, dock-left 2.1, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 13 | 31.60 | - | react 4.1ms ×7 → panes 2.4, dock-left 1.7, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 14 | 32.40 | - | react 4.5ms ×7 → panes 2.8, dock-left 1.6, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 15 | 31.20 | - | react 4.3ms ×7 → panes 2.8, dock-left 1.4, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 16 | 44.60 | - | react 15.7ms ×12 → panes 11.7, dock-left 3.8, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 17 | 32.80 | - | react 4.5ms ×7 → panes 2.5, dock-left 1.9, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 18 | 32.70 | - | react 4.5ms ×7 → panes 2.4, dock-left 2.1, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 19 | 33.30 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.2, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 20 | 35.90 | - | react 5.1ms ×7 → panes 2.8, dock-left 2.1, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 21 | 33.40 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.2, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | open-cold | 110 | 259.40 | - | react 14.1ms ×15 → dock-left 6.9, panes 5.3, dock-right 1.9 | script 209.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=85, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 111 | 106.30 | - | react 6.8ms ×7 → panes 3.6, dock-left 2.9, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 112 | 116.30 | - | react 9.9ms ×7 → panes 5.5, dock-left 3.7, dock-right 0.7 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 113 | 80.70 | - | react 7.3ms ×7 → panes 4.0, dock-left 2.9, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 114 | 71.50 | - | react 6.8ms ×10 → panes 4.3, dock-left 2.1, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 115 | 72.60 | - | react 6.3ms ×7 → panes 3.6, dock-left 2.4, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 116 | 67.90 | - | react 6.4ms ×7 → panes 3.7, dock-left 2.5, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 117 | 67.10 | - | react 6.1ms ×7 → panes 3.5, dock-left 2.3, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 118 | 67.20 | - | react 5.8ms ×7 → panes 3.2, dock-left 2.4, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 119 | 65.60 | - | react 5.9ms ×7 → panes 3.2, dock-left 2.5, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 120 | 66.40 | - | react 6.3ms ×7 → panes 3.4, dock-left 2.6, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 121 | 67.50 | - | react 6.0ms ×7 → panes 3.3, dock-left 2.3, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 122 | 81.00 | - | react 7.7ms ×7 → panes 4.6, dock-left 2.7, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 123 | 80.50 | - | react 7.5ms ×10 → panes 4.8, dock-left 2.4, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 124 | 72.60 | - | react 7.0ms ×7 → panes 4.0, dock-left 2.6, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 125 | 71.90 | - | react 6.6ms ×7 → panes 4.0, dock-left 2.1, dock-right 0.5 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 126 | 97.20 | - | react 8.1ms ×7 → panes 4.7, dock-left 2.9, dock-right 0.5 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 127 | 88.90 | - | react 7.9ms ×7 → panes 4.6, dock-left 2.9, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 128 | 79.40 | - | react 7.5ms ×7 → panes 4.2, dock-left 2.9, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 129 | 72.20 | - | react 8.8ms ×7 → panes 6.0, dock-left 2.6, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 130 | 57.80 | - | react 5.5ms ×7 → panes 3.0, dock-left 2.2, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 131 | 63.50 | - | react 6.3ms ×10 → panes 3.9, dock-left 2.1, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | warm-switch | 0 | 54.80 | - | react 4.5ms ×7 → panes 2.5, dock-left 1.9, dock-right 0.1 | script 51.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 1 | 59.80 | - | react 5.0ms ×7 → panes 3.0, dock-left 2.0, dock-right 0.0 | script 61.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 2 | 51.70 | - | react 4.7ms ×7 → panes 2.4, dock-left 2.2, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 3 | 66.10 | - | react 4.5ms ×7 → panes 2.7, dock-left 1.8, dock-right 0.0 | script 147.3ms / layout 5.6ms / paint 0.4ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 4 | 78.60 | - | react 5.5ms ×7 → panes 3.2, dock-left 2.3, dock-right 0.0 | script 109.5ms / layout 48.5ms / paint 2.4ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 5 | 95.70 | - | react 8.9ms ×7 → panes 5.9, dock-left 3.0, dock-right 0.0 | script 183.4ms / layout 54.8ms / paint 2.5ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 6 | 60.70 | - | react 4.8ms ×7 → panes 2.9, dock-left 1.8, dock-right 0.1 | script 97.5ms / layout 68.3ms / paint 2.9ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 7 | 59.00 | - | react 7.0ms ×12 → dock-left 3.5, panes 3.3, dock-right 0.2 | script 60.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 8 | 66.50 | - | react 4.3ms ×7 → panes 2.8, dock-left 1.5, dock-right 0.0 | script 59.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 9 | 59.80 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.9, dock-right 0.0 | script 58.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 10 | 74.50 | - | react 5.1ms ×7 → panes 3.0, dock-left 2.1, dock-right 0.0 | script 108.3ms / layout 46.7ms / paint 2.2ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 11 | 67.90 | - | react 4.7ms ×7 → panes 2.7, dock-left 2.0, dock-right 0.0 | script 99.0ms / layout 50.7ms / paint 2.2ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 12 | 65.20 | - | react 4.2ms ×7 → panes 2.3, dock-left 1.9, dock-right 0.0 | script 94.6ms / layout 44.3ms / paint 2.2ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 13 | 77.90 | - | react 5.2ms ×7 → panes 3.2, dock-left 2.0, dock-right 0.0 | script 110.9ms / layout 46.3ms / paint 2.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 14 | 87.80 | - | react 6.5ms ×7 → panes 3.4, dock-left 2.9, dock-right 0.2 | script 118.7ms / layout 57.2ms / paint 2.8ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 15 | 106.30 | - | react 10.2ms ×12 → panes 5.1, dock-left 5.0, dock-right 0.1 | script 97.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 16 | 96.80 | - | react 7.0ms ×7 → panes 4.4, dock-left 2.5, dock-right 0.1 | script 150.1ms / layout 77.5ms / paint 3.8ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 17 | 79.40 | - | react 4.2ms ×7 → panes 2.6, dock-left 1.6, dock-right 0.0 | script 156.5ms / layout 72.1ms / paint 2.7ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 18 | 80.40 | - | react 5.5ms ×7 → panes 3.2, dock-left 2.3, dock-right 0.0 | script 107.7ms / layout 53.2ms / paint 2.4ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 19 | 76.80 | - | react 4.7ms ×7 → panes 2.6, dock-left 2.1, dock-right 0.0 | script 103.9ms / layout 52.4ms / paint 2.5ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 20 | 63.70 | - | react 4.9ms ×7 → panes 2.9, dock-left 2.0, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 21 | 80.60 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.1, dock-right 0.1 | script 108.6ms / layout 52.9ms / paint 2.4ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 500KB | open-cold | 132 | 82.90 | - | react 9.1ms ×12 → panes 5.7, dock-left 2.9, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 133 | 97.90 | - | react 10.6ms ×7 → panes 5.7, dock-left 4.3, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 134 | 91.90 | - | react 8.8ms ×7 → panes 4.8, dock-left 3.5, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 135 | 227.80 | - | react 15.3ms ×10 → dock-left 8.8, panes 5.7, dock-right 0.8 | script 193.3ms / layout 6.7ms / paint 0.5ms | profile=heavy-mixed, ranges=119, widgets=12, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 136 | 80.40 | - | react 10.3ms ×7 → panes 6.0, dock-left 3.7, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 137 | 52.10 | - | react 6.9ms ×7 → panes 3.9, dock-left 2.4, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 138 | 44.70 | - | react 5.4ms ×7 → panes 3.4, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 139 | 49.10 | - | react 6.6ms ×10 → panes 4.2, dock-left 1.9, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 140 | 49.10 | - | react 5.7ms ×7 → panes 3.1, dock-left 2.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 141 | 47.20 | - | react 5.3ms ×7 → panes 3.0, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 142 | 54.00 | - | react 7.3ms ×7 → panes 4.5, dock-left 2.2, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 143 | 58.80 | - | react 7.0ms ×7 → panes 3.9, dock-left 2.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 144 | 59.90 | - | react 6.6ms ×7 → panes 3.5, dock-left 2.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 145 | 78.80 | - | react 8.6ms ×7 → panes 5.0, dock-left 3.1, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 146 | 51.50 | - | react 5.9ms ×7 → panes 3.2, dock-left 2.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 147 | 52.30 | - | react 6.0ms ×7 → panes 3.3, dock-left 2.2, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 148 | 53.10 | - | react 6.5ms ×7 → panes 3.9, dock-left 2.4, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 149 | 52.60 | - | react 5.9ms ×10 → panes 3.7, dock-left 1.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 150 | 54.60 | - | react 6.3ms ×7 → panes 3.5, dock-left 2.4, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 151 | 45.40 | - | react 5.2ms ×7 → panes 2.9, dock-left 2.1, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 152 | 53.40 | - | react 5.0ms ×7 → panes 3.1, dock-left 1.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 153 | 66.70 | - | react 8.1ms ×7 → panes 4.5, dock-left 3.1, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | warm-switch | 0 | 45.90 | - | react 5.9ms ×7 → panes 3.2, dock-left 2.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 1 | 44.50 | - | react 5.7ms ×7 → panes 3.4, dock-left 2.1, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 2 | 42.80 | - | react 6.0ms ×6 → panes 3.3, dock-left 2.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 3 | 46.70 | - | react 5.5ms ×7 → panes 2.9, dock-left 2.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 4 | 45.00 | - | react 5.9ms ×7 → panes 3.5, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 5 | 42.30 | - | react 5.9ms ×7 → panes 3.4, dock-left 2.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 6 | 60.80 | - | react 5.2ms ×7 → panes 3.0, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 7 | 63.60 | - | react 5.7ms ×7 → panes 3.3, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 8 | 61.30 | - | react 5.8ms ×7 → panes 3.2, dock-left 2.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 9 | 69.50 | - | react 5.6ms ×7 → panes 3.3, dock-left 2.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 10 | 73.60 | - | react 9.2ms ×12 → dock-left 4.6, panes 4.4, dock-right 0.2 | script 52.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 11 | 59.50 | - | react 5.4ms ×7 → panes 2.9, dock-left 2.4, dock-right 0.1 | script 33.1ms / layout 45.9ms / paint 1.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 12 | 50.50 | - | react 4.9ms ×7 → panes 2.9, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 13 | 62.60 | - | react 5.5ms ×7 → panes 3.3, dock-left 2.2, dock-right 0.0 | script 30.7ms / layout 36.3ms / paint 1.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 14 | 59.90 | - | react 5.6ms ×7 → panes 3.4, dock-left 2.2, dock-right 0.0 | script 64.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 15 | 37.30 | - | react 4.3ms ×7 → panes 2.4, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 16 | 48.30 | - | react 4.2ms ×7 → panes 2.5, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 17 | 44.50 | - | react 4.1ms ×7 → panes 2.3, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 18 | 31.80 | - | react 4.2ms ×7 → panes 2.4, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 19 | 44.20 | - | react 4.1ms ×7 → panes 2.3, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 20 | 39.50 | - | react 4.4ms ×7 → panes 2.3, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 21 | 44.50 | - | react 6.7ms ×12 → dock-left 3.5, panes 3.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | open-cold | 154 | 116.60 | - | react 14.0ms ×11 → panes 9.3, dock-left 4.0, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 155 | 82.70 | - | react 9.6ms ×9 → panes 4.5, dock-left 2.8, dock-right 2.3 | script 64.1ms / layout 4.5ms / paint 0.2ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 156 | 63.00 | - | react 7.0ms ×7 → panes 4.2, dock-left 2.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 157 | 61.50 | - | react 5.9ms ×7 → panes 3.5, dock-left 2.0, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 158 | 58.30 | - | react 5.8ms ×7 → panes 3.1, dock-left 2.3, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 159 | 55.30 | - | react 5.6ms ×7 → panes 3.0, dock-left 2.2, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 160 | 56.00 | - | react 5.3ms ×7 → panes 3.1, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 161 | 62.80 | - | react 5.6ms ×7 → panes 3.3, dock-left 1.9, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 162 | 64.10 | - | react 10.4ms ×10 → dock-left 6.2, panes 3.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 163 | 62.70 | - | react 5.4ms ×7 → panes 3.1, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 164 | 63.00 | - | react 5.7ms ×7 → panes 3.4, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 165 | 65.20 | - | react 6.3ms ×7 → panes 3.6, dock-left 2.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 166 | 71.60 | - | react 5.9ms ×7 → panes 3.3, dock-left 2.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 167 | 58.60 | - | react 5.6ms ×7 → panes 3.5, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 168 | 68.40 | - | react 6.1ms ×7 → panes 3.2, dock-left 2.4, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 169 | 63.10 | - | react 6.0ms ×7 → panes 3.4, dock-left 2.4, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 170 | 68.60 | - | react 6.0ms ×7 → panes 3.3, dock-left 2.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 171 | 62.10 | - | react 5.9ms ×7 → panes 3.3, dock-left 2.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 172 | 64.70 | - | react 6.1ms ×10 → panes 3.5, dock-left 2.4, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 173 | 62.10 | - | react 5.3ms ×7 → panes 3.1, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 174 | 66.10 | - | react 5.9ms ×7 → panes 3.2, dock-left 2.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 175 | 61.80 | - | react 5.9ms ×7 → panes 3.2, dock-left 2.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | warm-switch | 0 | 49.90 | - | react 5.3ms ×7 → panes 3.3, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 1 | 46.40 | - | react 4.3ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 2 | 41.90 | - | react 4.8ms ×7 → panes 2.7, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 3 | 44.10 | - | react 4.8ms ×7 → panes 2.8, dock-left 1.9, dock-right 0.1 | script 30.3ms / layout 41.2ms / paint 0.8ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 4 | 44.60 | - | react 4.8ms ×7 → panes 2.7, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 5 | 44.00 | - | react 4.6ms ×7 → panes 2.5, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 6 | 52.00 | - | react 5.5ms ×7 → panes 3.2, dock-left 2.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 7 | 95.20 | - | react 5.5ms ×7 → panes 3.5, dock-left 2.0, dock-right 0.0 | script 50.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 8 | 140.90 | - | react 7.5ms ×7 → panes 4.6, dock-left 2.8, dock-right 0.1 | script 125.7ms / layout 44.8ms / paint 1.1ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 9 | 79.80 | - | react 7.4ms ×12 → dock-left 3.9, panes 3.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 10 | 74.90 | - | react 4.5ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.2 | script 58.3ms / layout 3.4ms / paint 0.2ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 11 | 54.30 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 12 | 62.70 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 13 | 40.80 | - | react 4.7ms ×7 → panes 2.6, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 14 | 78.20 | - | react 4.8ms ×7 → panes 2.6, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 15 | 66.40 | - | react 4.9ms ×7 → panes 2.6, dock-left 2.2, dock-right 0.1 | script 31.6ms / layout 35.6ms / paint 0.8ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 16 | 68.40 | - | react 4.8ms ×7 → panes 2.6, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 17 | 71.70 | - | react 4.7ms ×7 → panes 2.5, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 18 | 71.60 | - | react 4.5ms ×7 → panes 2.7, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 19 | 76.90 | - | react 7.4ms ×12 → dock-left 4.0, panes 3.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 20 | 61.10 | - | react 4.6ms ×7 → panes 2.5, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 21 | 60.60 | - | react 5.1ms ×7 → panes 3.0, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
