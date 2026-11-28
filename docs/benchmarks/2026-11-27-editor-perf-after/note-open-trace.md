# Note Open — End-to-End Trace

- **Generated**: 2026-11-27T16:41:20.230Z
- **Windows**: 352
- **Surface**: note-open
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 1KB | open-cold | 22 | 30.00 / 156.70 / 296.30 | 0.01 / 0.00 / 0.00 / 0.00 | 9.59 / 155.08 | 183 (text) | - | 19.10 | 176.00 | 3603.9 | n/a |
| 1KB | warm-switch | 22 | 24.50 / 37.10 / 37.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 22.60 | 0.00 | 0.0 | n/a |
| 10KB | open-cold | 22 | 29.50 / 131.10 / 165.30 | 0.01 / 0.00 / 0.00 / 0.00 | 8.39 / 119.16 | 10381 (text) | - | 16.70 | 103.00 | 4363.8 | n/a |
| 10KB | warm-switch | 22 | 23.10 / 33.30 / 37.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 20.20 | 0.00 | 0.0 | n/a |
| 100KB | open-cold | 22 | 31.80 / 143.80 / 165.50 | 0.04 / 0.00 / 0.00 / 0.00 | 9.57 / 123.96 | 102532 (text) | - | 18.10 | 108.00 | 4709.9 | n/a |
| 100KB | warm-switch | 22 | 22.30 / 33.30 / 33.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 20.20 | 0.00 | 0.0 | n/a |
| 100KB-math | open-cold | 22 | 38.20 / 160.90 / 161.00 | 0.03 / 0.00 / 0.00 / 0.00 | 10.17 / 125.57 | 102472 (text) | - | 19.50 | 110.00 | 4241.7 | n/a |
| 100KB-math | warm-switch | 22 | 33.80 / 45.50 / 68.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 31.20 | 67.00 | 0.0 | n/a |
| 100KB-media | open-cold | 22 | 37.10 / 50.80 / 198.60 | 0.03 / 0.00 / 0.00 / 0.00 | 9.77 / 15.24 | 102421 (text) | - | 19.60 | 125.00 | 4853.2 | n/a |
| 100KB-media | warm-switch | 22 | 23.90 / 34.10 / 41.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 20.80 | 0.00 | 0.0 | n/a |
| 100KB-table | open-cold | 22 | 47.90 / 71.50 / 99.30 | 0.03 / 0.00 / 0.00 / 0.00 | 9.16 / 12.77 | 102951 (text) | - | 17.70 | 0.00 | 4491.9 | n/a |
| 100KB-table | warm-switch | 22 | 44.80 / 62.30 / 98.80 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 42.60 | 77.00 | 3575.3 | n/a |
| 500KB | open-cold | 22 | 34.90 / 48.50 / 51.60 | 0.11 / 0.00 / 0.00 / 0.00 | 10.00 / 11.28 | 513030 (text) | - | 17.60 | 0.00 | 0.0 | n/a |
| 500KB | warm-switch | 22 | 24.80 / 33.20 / 64.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 22.00 | 59.00 | 0.0 | n/a |
| 1MB | open-cold | 22 | 45.60 / 59.60 / 62.20 | 0.82 / 0.00 / 0.00 / 0.00 | 16.28 / 17.98 | 1049780 (text) | - | 19.70 | 0.00 | 8579.7 | n/a |
| 1MB | warm-switch | 22 | 27.40 / 34.40 / 42.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 25.00 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1KB | open-cold | 3 | 351.00 | 351.00 | 0.00 | 0.00 |
| 10KB | open-cold | 1 | 103.00 | 103.00 | 0.00 | 0.00 |
| 100KB | open-cold | 2 | 213.00 | 213.00 | 0.00 | 0.00 |
| 100KB-math | open-cold | 2 | 220.00 | 220.00 | 0.00 | 0.00 |
| 100KB-math | warm-switch | 7 | 407.20 | 251.50 | 139.60 | 16.10 |
| 100KB-media | open-cold | 1 | 125.00 | 125.00 | 0.00 | 0.00 |
| 100KB-table | warm-switch | 3 | 207.50 | 169.40 | 36.00 | 2.10 |
| 500KB | warm-switch | 1 | 59.00 | 59.00 | 0.00 | 0.00 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 1KB | Browser | 509509 | 0.4 | n/a | 0.6 |
| 1KB | GPU | 509553 | 0.2 | n/a | 1.0 |
| 1KB | Utility | 509556 | -0.1 | n/a | 0.0 |
| 1KB | Tab | 509564 | 164.5 | n/a | 8.6 |
| 1KB | Utility | 509572 | 31.9 | n/a | 1.2 |
| 1KB | MainHeap | 509509 | 0.2 | 0.4 | 0.0 |
| 10KB | Browser | 509509 | 0.0 | n/a | 0.6 |
| 10KB | GPU | 509553 | 0.1 | n/a | 1.0 |
| 10KB | Utility | 509556 | 0.0 | n/a | 0.0 |
| 10KB | Tab | 509564 | 7.1 | n/a | 8.8 |
| 10KB | Utility | 509572 | 5.1 | n/a | 1.5 |
| 10KB | MainHeap | 509509 | 0.1 | 0.0 | 0.0 |
| 100KB | Browser | 509509 | -0.5 | n/a | 0.6 |
| 100KB | GPU | 509553 | -0.3 | n/a | 1.0 |
| 100KB | Utility | 509556 | -0.5 | n/a | 0.0 |
| 100KB | Tab | 509564 | 3.3 | n/a | 8.8 |
| 100KB | Utility | 509572 | 1.1 | n/a | 1.5 |
| 100KB | MainHeap | 509509 | -0.4 | 0.6 | 0.0 |
| 100KB-math | Browser | 509509 | 1.1 | n/a | 0.6 |
| 100KB-math | GPU | 509553 | 0.3 | n/a | 1.0 |
| 100KB-math | Utility | 509556 | -0.1 | n/a | 0.0 |
| 100KB-math | Tab | 509564 | 12.5 | n/a | 9.1 |
| 100KB-math | Utility | 509572 | -0.5 | n/a | 1.1 |
| 100KB-math | MainHeap | 509509 | 0.8 | -0.4 | 0.0 |
| 100KB-media | Browser | 509509 | 0.3 | n/a | 0.6 |
| 100KB-media | GPU | 509553 | 0.1 | n/a | 1.0 |
| 100KB-media | Utility | 509556 | 0.0 | n/a | 0.0 |
| 100KB-media | Tab | 509564 | -24.0 | n/a | 8.9 |
| 100KB-media | Utility | 509572 | -4.5 | n/a | 1.5 |
| 100KB-media | MainHeap | 509509 | 0.4 | 0.3 | 0.0 |
| 100KB-table | Browser | 509509 | -2.1 | n/a | 0.5 |
| 100KB-table | GPU | 509553 | -0.1 | n/a | 0.8 |
| 100KB-table | Utility | 509556 | -0.1 | n/a | 0.0 |
| 100KB-table | Tab | 509564 | 14.2 | n/a | 7.9 |
| 100KB-table | Utility | 509572 | 0.9 | n/a | 1.2 |
| 100KB-table | MainHeap | 509509 | -2.0 | -0.4 | 0.0 |
| 500KB | Browser | 509509 | 2.1 | n/a | 0.6 |
| 500KB | GPU | 509553 | 0.0 | n/a | 1.0 |
| 500KB | Utility | 509556 | -0.1 | n/a | 0.0 |
| 500KB | Tab | 509564 | 26.5 | n/a | 9.0 |
| 500KB | Utility | 509572 | -6.9 | n/a | 1.3 |
| 500KB | MainHeap | 509509 | 1.3 | 2.0 | 0.0 |
| 1MB | Browser | 509509 | 2.2 | n/a | 0.7 |
| 1MB | GPU | 509553 | -0.1 | n/a | 1.0 |
| 1MB | Utility | 509556 | -0.2 | n/a | 0.0 |
| 1MB | Tab | 509564 | 14.1 | n/a | 9.1 |
| 1MB | Utility | 509572 | 11.7 | n/a | 1.7 |
| 1MB | MainHeap | 509509 | 1.9 | 3.1 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 1KB:start | Browser | 509509 | 212.4 | n/a | 0.0 |
| 1KB:start | GPU | 509553 | 205.0 | n/a | 0.0 |
| 1KB:start | Utility | 509556 | 85.8 | n/a | 0.0 |
| 1KB:start | Tab | 509564 | 251.7 | n/a | 0.0 |
| 1KB:start | Utility | 509572 | 237.6 | n/a | 0.0 |
| 1KB:start | MainHeap | 509509 | 211.6 | 5.1 | 0.0 |
| 1KB:end | Browser | 509509 | 212.8 | n/a | 0.6 |
| 1KB:end | GPU | 509553 | 205.2 | n/a | 1.0 |
| 1KB:end | Utility | 509556 | 85.8 | n/a | 0.0 |
| 1KB:end | Tab | 509564 | 416.3 | n/a | 8.6 |
| 1KB:end | Utility | 509572 | 269.4 | n/a | 1.2 |
| 1KB:end | MainHeap | 509509 | 211.8 | 5.4 | 0.0 |
| 10KB:start | Browser | 509509 | 213.1 | n/a | 0.0 |
| 10KB:start | GPU | 509553 | 205.2 | n/a | 0.0 |
| 10KB:start | Utility | 509556 | 85.8 | n/a | 0.0 |
| 10KB:start | Tab | 509564 | 416.3 | n/a | 0.0 |
| 10KB:start | Utility | 509572 | 264.1 | n/a | 0.0 |
| 10KB:start | MainHeap | 509509 | 212.2 | 5.5 | 0.0 |
| 10KB:end | Browser | 509509 | 213.1 | n/a | 0.6 |
| 10KB:end | GPU | 509553 | 205.3 | n/a | 1.0 |
| 10KB:end | Utility | 509556 | 85.8 | n/a | 0.0 |
| 10KB:end | Tab | 509564 | 423.3 | n/a | 8.8 |
| 10KB:end | Utility | 509572 | 269.3 | n/a | 1.5 |
| 10KB:end | MainHeap | 509509 | 212.3 | 5.5 | 0.0 |
| 100KB:start | Browser | 509509 | 213.5 | n/a | 0.0 |
| 100KB:start | GPU | 509553 | 205.3 | n/a | 0.0 |
| 100KB:start | Utility | 509556 | 85.8 | n/a | 0.0 |
| 100KB:start | Tab | 509564 | 423.3 | n/a | 0.0 |
| 100KB:start | Utility | 509572 | 269.3 | n/a | 0.0 |
| 100KB:start | MainHeap | 509509 | 212.8 | 5.5 | 0.0 |
| 100KB:end | Browser | 509509 | 213.0 | n/a | 0.6 |
| 100KB:end | GPU | 509553 | 205.0 | n/a | 1.0 |
| 100KB:end | Utility | 509556 | 85.3 | n/a | 0.0 |
| 100KB:end | Tab | 509564 | 426.6 | n/a | 8.8 |
| 100KB:end | Utility | 509572 | 270.4 | n/a | 1.5 |
| 100KB:end | MainHeap | 509509 | 212.3 | 6.0 | 0.0 |
| 100KB-math:start | Browser | 509509 | 213.4 | n/a | 0.0 |
| 100KB-math:start | GPU | 509553 | 205.0 | n/a | 0.0 |
| 100KB-math:start | Utility | 509556 | 85.3 | n/a | 0.0 |
| 100KB-math:start | Tab | 509564 | 426.6 | n/a | 0.0 |
| 100KB-math:start | Utility | 509572 | 270.8 | n/a | 0.0 |
| 100KB-math:start | MainHeap | 509509 | 213.0 | 6.0 | 0.0 |
| 100KB-math:end | Browser | 509509 | 214.5 | n/a | 0.6 |
| 100KB-math:end | GPU | 509553 | 205.2 | n/a | 1.0 |
| 100KB-math:end | Utility | 509556 | 85.2 | n/a | 0.0 |
| 100KB-math:end | Tab | 509564 | 439.2 | n/a | 9.1 |
| 100KB-math:end | Utility | 509572 | 270.3 | n/a | 1.1 |
| 100KB-math:end | MainHeap | 509509 | 213.8 | 5.6 | 0.0 |
| 100KB-media:start | Browser | 509509 | 214.9 | n/a | 26.0 |
| 100KB-media:start | GPU | 509553 | 205.2 | n/a | 0.0 |
| 100KB-media:start | Utility | 509556 | 85.2 | n/a | 0.0 |
| 100KB-media:start | Tab | 509564 | 439.2 | n/a | 0.0 |
| 100KB-media:start | Utility | 509572 | 270.4 | n/a | 32.7 |
| 100KB-media:start | MainHeap | 509509 | 214.2 | 5.6 | 0.0 |
| 100KB-media:end | Browser | 509509 | 215.2 | n/a | 0.6 |
| 100KB-media:end | GPU | 509553 | 205.4 | n/a | 1.0 |
| 100KB-media:end | Utility | 509556 | 85.2 | n/a | 0.0 |
| 100KB-media:end | Tab | 509564 | 415.2 | n/a | 8.9 |
| 100KB-media:end | Utility | 509572 | 265.9 | n/a | 1.5 |
| 100KB-media:end | MainHeap | 509509 | 214.5 | 5.9 | 0.0 |
| 100KB-table:start | Browser | 509509 | 215.2 | n/a | 0.0 |
| 100KB-table:start | GPU | 509553 | 205.4 | n/a | 0.0 |
| 100KB-table:start | Utility | 509556 | 85.2 | n/a | 0.0 |
| 100KB-table:start | Tab | 509564 | 415.2 | n/a | 0.0 |
| 100KB-table:start | Utility | 509572 | 265.9 | n/a | 0.0 |
| 100KB-table:start | MainHeap | 509509 | 214.5 | 5.9 | 0.0 |
| 100KB-table:end | Browser | 509509 | 213.1 | n/a | 0.5 |
| 100KB-table:end | GPU | 509553 | 205.2 | n/a | 0.8 |
| 100KB-table:end | Utility | 509556 | 85.1 | n/a | 0.0 |
| 100KB-table:end | Tab | 509564 | 429.4 | n/a | 7.9 |
| 100KB-table:end | Utility | 509572 | 266.9 | n/a | 1.2 |
| 100KB-table:end | MainHeap | 509509 | 212.5 | 5.5 | 0.0 |
| 500KB:start | Browser | 509509 | 213.5 | n/a | 40.0 |
| 500KB:start | GPU | 509553 | 205.2 | n/a | 0.0 |
| 500KB:start | Utility | 509556 | 85.1 | n/a | 0.0 |
| 500KB:start | Tab | 509564 | 429.4 | n/a | 0.0 |
| 500KB:start | Utility | 509572 | 267.0 | n/a | 0.0 |
| 500KB:start | MainHeap | 509509 | 213.0 | 5.5 | 0.0 |
| 500KB:end | Browser | 509509 | 215.6 | n/a | 0.6 |
| 500KB:end | GPU | 509553 | 205.3 | n/a | 1.0 |
| 500KB:end | Utility | 509556 | 85.0 | n/a | 0.0 |
| 500KB:end | Tab | 509564 | 455.9 | n/a | 9.0 |
| 500KB:end | Utility | 509572 | 260.0 | n/a | 1.3 |
| 500KB:end | MainHeap | 509509 | 214.3 | 7.5 | 0.0 |
| 1MB:start | Browser | 509509 | 215.7 | n/a | 0.0 |
| 1MB:start | GPU | 509553 | 205.3 | n/a | 0.0 |
| 1MB:start | Utility | 509556 | 85.0 | n/a | 0.0 |
| 1MB:start | Tab | 509564 | 455.9 | n/a | 0.0 |
| 1MB:start | Utility | 509572 | 260.1 | n/a | 0.0 |
| 1MB:start | MainHeap | 509509 | 214.5 | 7.5 | 0.0 |
| run-end | Browser | 509509 | 217.9 | n/a | 0.7 |
| run-end | GPU | 509553 | 205.2 | n/a | 1.0 |
| run-end | Utility | 509556 | 84.8 | n/a | 0.0 |
| run-end | Tab | 509564 | 470.0 | n/a | 9.1 |
| run-end | Utility | 509572 | 271.8 | n/a | 1.7 |
| run-end | MainHeap | 509509 | 216.4 | 10.6 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 1KB | open-cold | 0 | 296.30 | - | react 44.7ms ×20 → panes 28.3, dock-left 13.0, dock-right 3.4 | script 243.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=40, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 1KB | open-cold | 1 | 41.60 | - | react 10.2ms ×9 → panes 6.0, dock-left 3.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 2 | 38.40 | - | react 8.0ms ×7 → panes 5.2, dock-left 2.3, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 3 | 156.70 | - | react 13.1ms ×10 → dock-left 6.5, panes 5.8, dock-right 0.8 | script 108.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=52, widgets=4, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 4 | 27.00 | - | react 5.2ms ×7 → panes 3.2, dock-left 1.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 5 | 38.50 | - | react 8.1ms ×7 → panes 4.8, dock-left 2.7, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 6 | 30.00 | - | react 6.0ms ×7 → panes 3.4, dock-left 2.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 7 | 29.30 | - | react 7.0ms ×7 → panes 4.5, dock-left 2.2, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 8 | 28.40 | - | react 5.1ms ×7 → panes 3.1, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 9 | 28.30 | - | react 4.7ms ×10 → panes 2.8, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 10 | 30.20 | - | react 6.4ms ×7 → panes 3.6, dock-left 2.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 11 | 32.80 | - | react 5.8ms ×7 → panes 3.3, dock-left 2.2, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 12 | 28.70 | - | react 5.9ms ×7 → panes 3.9, dock-left 1.6, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 13 | 34.20 | - | react 6.6ms ×7 → panes 3.9, dock-left 2.1, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 14 | 26.50 | - | react 5.3ms ×7 → panes 3.2, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 15 | 28.70 | - | react 6.0ms ×7 → panes 3.6, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 16 | 37.70 | - | react 9.1ms ×7 → panes 5.5, dock-left 3.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 17 | 34.50 | - | react 5.3ms ×7 → panes 2.8, dock-left 2.2, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 18 | 27.80 | - | react 5.9ms ×7 → panes 3.7, dock-left 1.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 19 | 28.40 | - | react 5.8ms ×7 → panes 3.3, dock-left 2.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 20 | 31.20 | - | react 5.9ms ×7 → panes 3.5, dock-left 2.0, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 21 | 30.00 | - | react 6.2ms ×7 → panes 3.6, dock-left 2.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | warm-switch | 0 | 26.30 | - | react 6.4ms ×7 → panes 4.2, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 1 | 23.30 | - | react 4.6ms ×7 → panes 3.2, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 2 | 19.40 | - | react 4.4ms ×7 → panes 2.7, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 3 | 26.90 | - | react 6.8ms ×7 → panes 3.7, dock-left 3.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 4 | 21.10 | - | react 4.3ms ×7 → panes 2.4, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 5 | 37.50 | - | react 4.3ms ×7 → panes 2.4, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 6 | 24.60 | - | react 4.5ms ×7 → dock-left 2.3, panes 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 7 | 23.50 | - | react 4.6ms ×7 → panes 3.0, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 8 | 21.50 | - | react 4.0ms ×7 → panes 2.3, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 9 | 25.20 | - | react 5.7ms ×7 → panes 3.4, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 10 | 23.20 | - | react 4.3ms ×7 → panes 2.4, dock-left 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 11 | 25.20 | - | react 5.0ms ×7 → panes 2.8, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 12 | 24.00 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 13 | 24.70 | - | react 5.3ms ×7 → dock-left 2.8, panes 2.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 14 | 25.30 | - | react 5.0ms ×7 → panes 2.9, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 15 | 37.10 | - | react 19.8ms ×7 → dock-left 16.1, panes 3.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 16 | 19.20 | - | react 3.7ms ×7 → panes 1.9, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 17 | 22.70 | - | react 4.0ms ×7 → panes 2.3, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 18 | 21.90 | - | react 3.0ms ×7 → panes 1.7, dock-left 1.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 19 | 26.70 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 20 | 26.20 | - | react 7.4ms ×12 → dock-left 4.0, panes 3.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 21 | 24.50 | - | react 3.8ms ×7 → dock-left 2.0, panes 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | open-cold | 22 | 165.30 | - | react 13.8ms ×14 → panes 7.0, dock-left 5.5, dock-right 1.3 | script 103.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=119, widgets=12, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 23 | 41.80 | - | react 6.0ms ×10 → panes 2.8, dock-left 2.0, dock-right 1.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 24 | 38.60 | - | react 5.0ms ×7 → panes 2.7, dock-left 2.1, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 25 | 41.00 | - | react 5.5ms ×7 → panes 3.4, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 26 | 131.10 | - | react 9.9ms ×10 → dock-left 6.3, panes 3.2, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=119, widgets=12, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 27 | 30.80 | - | react 5.4ms ×7 → panes 3.5, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 28 | 31.00 | - | react 5.3ms ×7 → panes 3.0, dock-left 2.1, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 29 | 29.00 | - | react 4.8ms ×7 → panes 3.0, dock-left 1.6, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 30 | 33.20 | - | react 5.8ms ×7 → panes 3.4, dock-left 2.0, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 31 | 28.90 | - | react 4.5ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 32 | 29.30 | - | react 4.9ms ×7 → panes 2.8, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 33 | 29.60 | - | react 5.2ms ×10 → panes 3.1, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 34 | 27.10 | - | react 5.1ms ×7 → panes 3.4, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 35 | 29.20 | - | react 4.7ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 36 | 30.50 | - | react 4.7ms ×7 → panes 2.6, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 37 | 27.00 | - | react 5.0ms ×7 → panes 2.8, dock-left 1.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 38 | 29.10 | - | react 4.9ms ×7 → panes 2.9, dock-left 1.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 39 | 26.80 | - | react 4.4ms ×7 → panes 2.2, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 40 | 29.20 | - | react 4.8ms ×7 → panes 2.9, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 41 | 29.20 | - | react 4.5ms ×7 → panes 2.4, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 42 | 29.50 | - | react 4.5ms ×7 → panes 2.4, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 43 | 30.00 | - | react 5.5ms ×7 → panes 3.3, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | warm-switch | 0 | 24.70 | - | react 4.7ms ×7 → panes 2.7, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 1 | 24.90 | - | react 4.4ms ×7 → dock-left 2.2, panes 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 2 | 20.40 | - | react 3.0ms ×7 → panes 1.9, dock-left 1.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 3 | 23.30 | - | react 2.6ms ×7 → panes 1.6, dock-left 1.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 4 | 22.00 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 5 | 24.30 | - | react 3.5ms ×7 → panes 2.0, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 6 | 21.40 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 7 | 33.30 | - | react 14.5ms ×7 → panes 13.3, dock-left 1.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 8 | 20.30 | - | react 4.0ms ×7 → panes 2.4, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 9 | 22.80 | - | react 3.9ms ×7 → panes 2.1, dock-left 1.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 10 | 21.60 | - | react 3.5ms ×7 → panes 2.1, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 11 | 21.00 | - | react 3.8ms ×7 → panes 2.3, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 12 | 23.10 | - | react 4.2ms ×7 → panes 2.3, dock-left 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 13 | 21.60 | - | react 3.7ms ×7 → panes 2.1, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 14 | 26.10 | - | react 4.1ms ×7 → panes 2.6, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 15 | 24.70 | - | react 3.5ms ×7 → panes 2.3, dock-left 1.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 16 | 37.30 | - | react 5.3ms ×7 → panes 2.9, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 17 | 21.60 | - | react 4.2ms ×7 → panes 2.6, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 18 | 22.00 | - | react 3.4ms ×7 → panes 2.2, dock-left 1.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 19 | 26.20 | - | react 4.7ms ×7 → panes 2.4, dock-left 2.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 20 | 23.20 | - | react 4.4ms ×7 → dock-left 2.2, panes 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 21 | 28.60 | - | react 7.4ms ×12 → panes 3.8, dock-left 3.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | open-cold | 44 | 165.50 | - | react 15.3ms ×14 → dock-left 7.7, panes 6.2, dock-right 1.4 | script 108.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=119, widgets=12, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 45 | 38.40 | - | react 6.2ms ×10 → panes 2.9, dock-left 2.0, dock-right 1.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 46 | 34.40 | - | react 4.6ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 47 | 37.70 | - | react 5.7ms ×7 → panes 2.8, dock-left 2.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 48 | 36.70 | - | react 5.6ms ×7 → panes 3.1, dock-left 2.1, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 49 | 143.80 | - | react 9.6ms ×10 → dock-left 6.2, panes 3.0, dock-right 0.4 | script 105.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=119, widgets=12, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 50 | 35.40 | - | react 5.2ms ×7 → panes 3.0, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 51 | 31.40 | - | react 6.6ms ×7 → panes 4.2, dock-left 2.0, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 52 | 31.20 | - | react 5.4ms ×7 → panes 3.3, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 53 | 28.30 | - | react 4.7ms ×7 → panes 3.0, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 54 | 33.10 | - | react 7.9ms ×7 → dock-left 3.9, panes 3.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 55 | 34.80 | - | react 5.8ms ×7 → panes 3.1, dock-left 2.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 56 | 33.30 | - | react 6.4ms ×10 → panes 4.1, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 57 | 30.50 | - | react 4.0ms ×7 → panes 1.9, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 58 | 28.90 | - | react 4.7ms ×7 → panes 2.6, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 59 | 29.20 | - | react 5.1ms ×7 → panes 2.9, dock-left 1.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 60 | 26.70 | - | react 4.5ms ×7 → panes 2.3, dock-left 1.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 61 | 29.20 | - | react 5.3ms ×7 → panes 3.3, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 62 | 30.10 | - | react 4.7ms ×7 → panes 2.7, dock-left 1.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 63 | 28.00 | - | react 5.3ms ×7 → panes 3.4, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 64 | 31.80 | - | react 5.6ms ×7 → panes 3.1, dock-left 2.2, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 65 | 35.30 | - | react 6.1ms ×7 → dock-left 3.2, panes 2.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | warm-switch | 0 | 21.50 | - | react 3.7ms ×7 → panes 2.4, dock-left 1.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 1 | 20.20 | - | react 3.0ms ×7 → panes 1.7, dock-left 1.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 2 | 20.30 | - | react 3.3ms ×6 → panes 2.2, dock-left 1.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 3 | 24.40 | - | react 4.1ms ×7 → panes 2.2, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 4 | 20.70 | - | react 4.5ms ×7 → panes 2.4, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 5 | 23.50 | - | react 3.7ms ×7 → panes 1.9, dock-left 1.6, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 6 | 21.70 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 7 | 24.80 | - | react 4.3ms ×7 → panes 2.2, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 8 | 33.30 | - | react 4.4ms ×7 → panes 3.0, dock-left 1.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 9 | 23.80 | - | react 3.8ms ×7 → panes 2.6, dock-left 1.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 10 | 22.10 | - | react 3.7ms ×7 → panes 2.4, dock-left 1.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 11 | 21.40 | - | react 3.4ms ×7 → panes 1.8, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 12 | 23.00 | - | react 3.4ms ×7 → panes 1.8, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 13 | 21.40 | - | react 3.6ms ×7 → panes 2.2, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 14 | 22.30 | - | react 3.8ms ×7 → panes 2.2, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 15 | 21.10 | - | react 2.8ms ×7 → panes 1.5, dock-left 1.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 16 | 24.40 | - | react 3.7ms ×7 → panes 2.2, dock-left 1.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 17 | 26.50 | - | react 3.9ms ×7 → panes 2.1, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 18 | 33.70 | - | react 15.9ms ×7 → dock-left 14.0, panes 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 19 | 21.50 | - | react 3.1ms ×7 → panes 1.9, dock-left 1.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 20 | 26.10 | - | react 4.3ms ×7 → panes 2.2, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 21 | 27.70 | - | react 5.5ms ×12 → dock-left 3.0, panes 2.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB-math | open-cold | 66 | 160.90 | - | react 12.0ms ×14 → dock-left 5.7, panes 5.0, dock-right 1.3 | script 110.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=75, widgets=7, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 67 | 54.40 | - | react 6.9ms ×10 → panes 3.1, dock-left 2.5, dock-right 1.3 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 68 | 41.20 | - | react 5.2ms ×7 → panes 3.2, dock-left 1.7, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 69 | 44.40 | - | react 6.2ms ×7 → panes 3.8, dock-left 2.2, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 70 | 161.00 | - | react 7.0ms ×10 → dock-left 3.9, panes 2.9, dock-right 0.2 | script 110.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=75, widgets=7, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 71 | 37.50 | - | react 6.1ms ×7 → panes 3.6, dock-left 2.2, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 72 | 36.40 | - | react 5.6ms ×7 → panes 2.6, dock-left 2.5, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 73 | 35.50 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.1, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 74 | 30.70 | - | react 5.8ms ×7 → panes 3.6, dock-left 1.8, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 75 | 35.30 | - | react 4.6ms ×7 → panes 2.5, dock-left 1.9, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 76 | 31.70 | - | react 5.4ms ×7 → panes 3.5, dock-left 1.6, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 77 | 36.80 | - | react 5.8ms ×10 → panes 3.8, dock-left 1.8, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 78 | 36.70 | - | react 6.1ms ×7 → panes 3.5, dock-left 2.2, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 79 | 35.20 | - | react 5.9ms ×7 → panes 3.7, dock-left 1.9, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 80 | 31.20 | - | react 4.5ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 81 | 44.90 | - | react 5.6ms ×7 → panes 3.1, dock-left 2.3, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 82 | 52.30 | - | react 8.4ms ×7 → panes 4.5, dock-left 3.5, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 83 | 44.50 | - | react 6.5ms ×7 → panes 3.6, dock-left 2.5, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 84 | 42.80 | - | react 7.8ms ×7 → panes 4.5, dock-left 2.7, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 85 | 40.60 | - | react 7.5ms ×7 → dock-left 4.1, panes 3.1, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 86 | 38.20 | - | react 5.8ms ×7 → panes 3.3, dock-left 2.1, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 87 | 38.50 | - | react 5.6ms ×7 → panes 3.2, dock-left 2.1, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | warm-switch | 0 | 33.80 | - | react 5.0ms ×7 → panes 2.8, dock-left 2.2, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 1 | 31.90 | - | react 5.0ms ×7 → panes 2.8, dock-left 2.2, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 2 | 33.10 | - | react 4.6ms ×6 → panes 2.4, dock-left 2.2, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 3 | 34.50 | - | react 4.4ms ×7 → panes 2.9, dock-left 1.4, dock-right 0.1 | script 77.8ms / layout 27.5ms / paint 3.7ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 4 | 38.70 | - | react 5.6ms ×7 → panes 3.5, dock-left 1.8, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 5 | 29.70 | - | react 3.2ms ×7 → panes 2.0, dock-left 1.1, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 6 | 34.10 | - | react 5.1ms ×7 → panes 3.5, dock-left 1.5, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 7 | 45.00 | - | react 5.2ms ×7 → panes 3.0, dock-left 2.2, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 8 | 30.00 | - | react 4.4ms ×7 → panes 2.2, dock-left 2.1, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 9 | 33.00 | - | react 4.4ms ×7 → panes 2.5, dock-left 1.9, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 10 | 34.30 | - | react 3.8ms ×7 → panes 2.2, dock-left 1.5, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 11 | 38.90 | - | react 3.4ms ×7 → panes 2.1, dock-left 1.3, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 12 | 35.20 | - | react 5.5ms ×7 → panes 3.1, dock-left 2.3, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 13 | 32.50 | - | react 3.6ms ×7 → panes 2.4, dock-left 1.1, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 14 | 40.10 | - | react 6.5ms ×12 → dock-left 3.5, panes 3.0, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 15 | 35.70 | - | react 4.1ms ×7 → panes 2.4, dock-left 1.6, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 16 | 32.40 | - | react 4.0ms ×7 → panes 2.4, dock-left 1.5, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 17 | 45.50 | - | react 18.3ms ×7 → dock-left 16.0, panes 2.2, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 18 | 33.60 | - | react 3.8ms ×7 → panes 2.1, dock-left 1.7, dock-right 0.0 | script 24.3ms / layout 25.1ms / paint 3.1ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 19 | 33.40 | - | react 3.8ms ×7 → panes 2.4, dock-left 1.4, dock-right 0.0 | script 54.2ms / layout 63.2ms / paint 6.5ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 20 | 68.60 | - | react 27.2ms ×7 → dock-left 22.6, panes 4.5, dock-right 0.1 | script 95.2ms / layout 23.8ms / paint 2.8ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 21 | 33.30 | - | react 3.9ms ×7 → panes 2.5, dock-left 1.3, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | open-cold | 88 | 198.60 | - | react 16.5ms ×15 → dock-left 7.4, panes 7.3, dock-right 1.8 | script 125.0ms / layout 0.0ms / paint 0.0ms | profile=asset-media-heavy, ranges=126, widgets=14, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 89 | 50.40 | - | react 8.0ms ×10 → panes 3.7, dock-left 3.0, dock-right 1.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 90 | 42.90 | - | react 6.2ms ×7 → panes 3.2, dock-left 2.6, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 91 | 44.30 | - | react 6.7ms ×7 → panes 4.0, dock-left 2.4, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 92 | 42.90 | - | react 6.0ms ×7 → panes 3.5, dock-left 2.2, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 93 | 50.80 | - | react 10.6ms ×7 → panes 5.2, dock-left 5.0, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 94 | 38.30 | - | react 5.4ms ×7 → panes 3.2, dock-left 1.9, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 95 | 37.20 | - | react 5.2ms ×7 → panes 3.0, dock-left 1.9, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 96 | 38.00 | - | react 6.0ms ×7 → panes 3.5, dock-left 2.1, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 97 | 38.30 | - | react 5.7ms ×7 → panes 3.0, dock-left 2.4, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 98 | 37.10 | - | react 5.4ms ×10 → panes 3.3, dock-left 1.8, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 99 | 37.10 | - | react 5.0ms ×7 → dock-left 2.6, panes 2.2, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 100 | 34.00 | - | react 5.1ms ×7 → panes 2.8, dock-left 2.1, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 101 | 27.20 | - | react 4.9ms ×7 → panes 2.9, dock-left 1.8, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 102 | 30.20 | - | react 4.5ms ×7 → panes 2.3, dock-left 2.0, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 103 | 31.60 | - | react 4.2ms ×7 → panes 2.4, dock-left 1.6, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 104 | 30.50 | - | react 6.0ms ×7 → panes 4.0, dock-left 1.9, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 105 | 29.50 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.6, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 106 | 37.60 | - | react 5.4ms ×7 → panes 2.7, dock-left 2.4, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 107 | 30.00 | - | react 4.9ms ×7 → panes 2.6, dock-left 2.1, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 108 | 31.50 | - | react 5.0ms ×7 → panes 2.6, dock-left 2.0, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 109 | 28.20 | - | react 5.2ms ×7 → panes 3.3, dock-left 1.6, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | warm-switch | 0 | 25.20 | - | react 3.8ms ×7 → panes 2.9, dock-left 0.8, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 1 | 23.10 | - | react 3.0ms ×7 → panes 2.0, dock-left 0.9, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 2 | 17.90 | - | react 2.5ms ×7 → panes 1.6, dock-left 0.9, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 3 | 21.50 | - | react 3.2ms ×7 → panes 2.1, dock-left 1.1, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 4 | 27.60 | - | react 4.0ms ×7 → panes 2.7, dock-left 1.3, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 5 | 27.40 | - | react 2.5ms ×7 → panes 1.5, dock-left 1.0, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 6 | 24.90 | - | react 3.4ms ×7 → dock-left 1.8, panes 1.6, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 7 | 22.10 | - | react 4.2ms ×7 → panes 2.5, dock-left 1.7, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 8 | 26.20 | - | react 2.8ms ×7 → panes 1.7, dock-left 1.1, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 9 | 23.70 | - | react 2.7ms ×7 → panes 1.6, dock-left 1.1, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 10 | 20.70 | - | react 3.2ms ×7 → panes 2.1, dock-left 1.0, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 11 | 19.60 | - | react 2.7ms ×7 → panes 1.6, dock-left 1.0, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 12 | 34.10 | - | react 2.6ms ×7 → panes 1.5, dock-left 1.1, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 13 | 21.70 | - | react 2.6ms ×7 → panes 1.4, dock-left 1.2, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 14 | 23.60 | - | react 2.7ms ×7 → panes 1.5, dock-left 1.2, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 15 | 24.80 | - | react 3.7ms ×7 → panes 2.1, dock-left 1.6, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 16 | 25.10 | - | react 3.0ms ×7 → panes 1.7, dock-left 1.3, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 17 | 41.40 | - | react 10.0ms ×7 → panes 6.1, dock-left 3.8, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 18 | 30.10 | - | react 3.6ms ×7 → panes 2.4, dock-left 1.2, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 19 | 24.00 | - | react 4.9ms ×12 → dock-left 2.7, panes 2.1, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 20 | 20.90 | - | react 3.8ms ×7 → panes 2.0, dock-left 1.8, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 21 | 23.90 | - | react 3.7ms ×7 → panes 2.3, dock-left 1.4, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | open-cold | 110 | 99.30 | - | react 7.7ms ×12 → panes 4.6, dock-left 2.2, dock-right 0.9 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 111 | 71.50 | - | react 6.3ms ×9 → panes 3.2, dock-left 2.7, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 112 | 62.90 | - | react 5.4ms ×7 → panes 3.1, dock-left 2.0, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 113 | 54.00 | - | react 7.3ms ×7 → panes 4.7, dock-left 2.0, dock-right 0.6 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 114 | 48.70 | - | react 4.4ms ×7 → dock-left 2.4, panes 1.8, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 115 | 46.90 | - | react 5.6ms ×7 → panes 3.0, dock-left 2.3, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 116 | 47.60 | - | react 5.5ms ×7 → panes 2.9, dock-left 2.5, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 117 | 49.10 | - | react 5.0ms ×10 → panes 3.1, dock-left 1.6, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 118 | 48.50 | - | react 4.8ms ×7 → panes 2.9, dock-left 1.8, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 119 | 48.80 | - | react 5.0ms ×7 → panes 2.9, dock-left 2.0, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 120 | 44.80 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.6, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 121 | 48.60 | - | react 5.2ms ×7 → panes 3.2, dock-left 1.6, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 122 | 43.40 | - | react 5.0ms ×7 → panes 2.9, dock-left 1.8, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 123 | 44.50 | - | react 4.9ms ×7 → panes 2.6, dock-left 2.2, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 124 | 44.40 | - | react 4.5ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 125 | 45.10 | - | react 4.8ms ×7 → panes 2.9, dock-left 1.7, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 126 | 62.90 | - | react 5.0ms ×7 → panes 2.8, dock-left 1.8, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 127 | 48.40 | - | react 5.1ms ×7 → panes 2.8, dock-left 2.0, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 128 | 47.90 | - | react 4.3ms ×7 → panes 2.4, dock-left 1.8, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 129 | 46.70 | - | react 5.3ms ×10 → panes 3.6, dock-left 1.5, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 130 | 43.70 | - | react 4.4ms ×7 → panes 2.6, dock-left 1.6, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 131 | 45.80 | - | react 5.2ms ×7 → panes 2.8, dock-left 2.1, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | warm-switch | 0 | 62.30 | - | react 6.6ms ×7 → panes 4.7, dock-left 1.7, dock-right 0.2 | script 58.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 1 | 48.60 | - | react 4.3ms ×7 → panes 2.9, dock-left 1.4, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 2 | 37.00 | - | react 3.5ms ×7 → panes 1.9, dock-left 1.6, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 3 | 46.50 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.4, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 4 | 98.80 | - | react 7.5ms ×7 → panes 4.1, dock-left 3.4, dock-right 0.0 | script 111.4ms / layout 36.0ms / paint 2.1ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 5 | 43.80 | - | react 4.0ms ×7 → panes 2.2, dock-left 1.8, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 6 | 49.30 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.4, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 7 | 49.10 | - | react 4.5ms ×7 → panes 2.6, dock-left 1.9, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 8 | 43.00 | - | react 4.2ms ×7 → panes 2.7, dock-left 1.5, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 9 | 45.60 | - | react 3.5ms ×7 → panes 2.1, dock-left 1.4, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 10 | 47.10 | - | react 6.2ms ×12 → panes 3.2, dock-left 2.9, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 11 | 45.80 | - | react 4.2ms ×7 → panes 2.6, dock-left 1.6, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 12 | 44.20 | - | react 4.5ms ×7 → panes 2.6, dock-left 1.8, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 13 | 43.00 | - | react 4.0ms ×7 → panes 2.5, dock-left 1.4, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 14 | 43.20 | - | react 3.5ms ×7 → panes 1.9, dock-left 1.6, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 15 | 43.20 | - | react 3.6ms ×7 → panes 1.9, dock-left 1.6, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 16 | 43.50 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.4, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 17 | 43.20 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.4, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 18 | 44.80 | - | react 4.7ms ×7 → panes 2.6, dock-left 2.1, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 19 | 43.60 | - | react 4.2ms ×7 → panes 2.7, dock-left 1.5, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 20 | 45.60 | - | react 4.0ms ×7 → dock-left 2.1, panes 1.9, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 21 | 48.20 | - | react 4.5ms ×7 → panes 2.5, dock-left 2.0, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 500KB | open-cold | 132 | 51.60 | - | react 5.8ms ×14 → panes 3.6, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 133 | 43.40 | - | react 4.7ms ×7 → panes 3.0, dock-left 1.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 134 | 41.20 | - | react 4.6ms ×7 → panes 2.6, dock-left 1.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 135 | 43.90 | - | react 5.9ms ×7 → panes 3.4, dock-left 2.2, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 136 | 48.50 | - | react 6.3ms ×7 → panes 3.9, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 137 | 33.70 | - | react 4.4ms ×7 → panes 2.7, dock-left 1.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 138 | 34.80 | - | react 4.9ms ×7 → panes 3.1, dock-left 1.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 139 | 33.10 | - | react 4.9ms ×7 → panes 2.9, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 140 | 32.70 | - | react 5.1ms ×7 → panes 3.3, dock-left 1.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 141 | 32.70 | - | react 5.5ms ×7 → panes 3.6, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 142 | 32.70 | - | react 4.7ms ×7 → panes 2.8, dock-left 1.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 143 | 35.00 | - | react 4.8ms ×7 → panes 2.5, dock-left 1.9, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 144 | 35.10 | - | react 5.2ms ×7 → panes 2.7, dock-left 2.2, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 145 | 33.60 | - | react 5.0ms ×10 → panes 3.1, dock-left 1.5, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 146 | 35.50 | - | react 4.9ms ×7 → panes 3.1, dock-left 1.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 147 | 33.90 | - | react 5.0ms ×7 → panes 3.0, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 148 | 35.80 | - | react 5.4ms ×7 → panes 2.8, dock-left 2.4, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 149 | 34.60 | - | react 5.2ms ×7 → panes 3.1, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 150 | 35.40 | - | react 5.4ms ×7 → panes 3.4, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 151 | 33.20 | - | react 4.2ms ×7 → panes 2.4, dock-left 1.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 152 | 36.80 | - | react 4.3ms ×7 → panes 2.6, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 153 | 34.90 | - | react 5.0ms ×7 → panes 2.8, dock-left 1.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | warm-switch | 0 | 25.60 | - | react 3.7ms ×7 → panes 2.6, dock-left 1.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 1 | 22.60 | - | react 3.0ms ×7 → panes 1.7, dock-left 1.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 2 | 18.60 | - | react 2.7ms ×7 → panes 1.6, dock-left 1.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 3 | 22.10 | - | react 2.4ms ×7 → panes 1.4, dock-left 1.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 4 | 33.20 | - | react 2.8ms ×7 → panes 1.6, dock-left 1.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 5 | 23.80 | - | react 3.5ms ×7 → dock-left 1.9, panes 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 6 | 24.20 | - | react 3.5ms ×7 → panes 1.9, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 7 | 24.50 | - | react 3.5ms ×7 → panes 2.0, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 8 | 25.80 | - | react 4.9ms ×7 → panes 2.5, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 9 | 27.90 | - | react 4.1ms ×7 → panes 2.0, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 10 | 22.60 | - | react 3.6ms ×7 → dock-left 1.8, panes 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 11 | 24.80 | - | react 3.5ms ×7 → panes 2.0, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 12 | 28.50 | - | react 4.8ms ×7 → panes 2.7, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 13 | 21.80 | - | react 3.2ms ×7 → panes 1.7, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 14 | 22.20 | - | react 3.1ms ×7 → panes 1.9, dock-left 1.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 15 | 26.20 | - | react 3.9ms ×7 → panes 2.4, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 16 | 25.50 | - | react 3.5ms ×7 → panes 2.2, dock-left 1.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 17 | 28.60 | - | react 4.3ms ×7 → dock-left 2.2, panes 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 18 | 24.00 | - | react 3.4ms ×7 → panes 2.3, dock-left 1.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 19 | 27.70 | - | react 3.9ms ×7 → panes 2.6, dock-left 1.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 20 | 64.70 | - | react 10.6ms ×12 → panes 5.7, dock-left 4.9, dock-right 0.0 | script 59.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 21 | 27.90 | - | react 3.9ms ×7 → panes 2.1, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | open-cold | 154 | 62.20 | - | react 7.0ms ×13 → panes 4.6, dock-left 2.2, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 155 | 57.10 | - | react 8.0ms ×9 → panes 3.6, dock-left 2.7, dock-right 1.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 156 | 56.30 | - | react 7.7ms ×9 → panes 4.0, dock-left 1.9, dock-right 1.8 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 157 | 59.60 | - | react 6.3ms ×7 → panes 4.2, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 158 | 45.60 | - | react 5.5ms ×7 → panes 3.4, dock-left 1.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 159 | 43.20 | - | react 5.4ms ×7 → panes 3.3, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 160 | 45.20 | - | react 5.6ms ×7 → panes 3.7, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 161 | 58.10 | - | react 7.1ms ×7 → panes 4.1, dock-left 2.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 162 | 49.50 | - | react 6.5ms ×7 → panes 3.8, dock-left 2.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 163 | 46.50 | - | react 5.2ms ×7 → panes 3.2, dock-left 1.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 164 | 43.50 | - | react 5.0ms ×10 → panes 3.1, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 165 | 48.20 | - | react 5.7ms ×7 → panes 3.4, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 166 | 46.60 | - | react 5.5ms ×7 → panes 3.2, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 167 | 44.00 | - | react 4.8ms ×7 → panes 3.0, dock-left 1.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 168 | 44.60 | - | react 4.9ms ×7 → panes 3.6, dock-left 1.1, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 169 | 43.20 | - | react 5.7ms ×7 → panes 3.7, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 170 | 44.10 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 171 | 43.90 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 172 | 42.30 | - | react 4.7ms ×7 → panes 2.8, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 173 | 46.30 | - | react 5.1ms ×7 → panes 2.8, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 174 | 46.30 | - | react 5.7ms ×7 → panes 3.4, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 175 | 44.20 | - | react 4.6ms ×7 → panes 2.6, dock-left 1.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | warm-switch | 0 | 29.50 | - | react 4.4ms ×7 → panes 2.8, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 1 | 26.40 | - | react 5.8ms ×7 → dock-left 3.2, panes 2.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 2 | 21.60 | - | react 4.5ms ×6 → panes 3.2, dock-left 1.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 3 | 28.40 | - | react 4.1ms ×7 → panes 2.5, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 4 | 33.20 | - | react 3.8ms ×7 → panes 2.5, dock-left 1.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 5 | 24.10 | - | react 3.6ms ×7 → panes 2.0, dock-left 1.4, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 6 | 25.50 | - | react 3.4ms ×7 → panes 2.1, dock-left 1.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 7 | 25.10 | - | react 3.5ms ×7 → panes 1.9, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 8 | 25.10 | - | react 3.9ms ×7 → dock-left 2.0, panes 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 9 | 26.70 | - | react 3.4ms ×7 → panes 2.1, dock-left 1.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 10 | 32.60 | - | react 10.3ms ×7 → panes 8.9, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 11 | 27.00 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 12 | 27.50 | - | react 3.7ms ×7 → panes 2.3, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 13 | 27.40 | - | react 4.5ms ×7 → panes 2.9, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 14 | 25.80 | - | react 4.4ms ×7 → panes 2.6, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 15 | 25.80 | - | react 3.9ms ×7 → panes 2.2, dock-left 1.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 16 | 28.50 | - | react 4.7ms ×7 → panes 2.6, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 17 | 42.10 | - | react 7.5ms ×7 → panes 4.0, dock-left 3.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 18 | 34.00 | - | react 6.8ms ×12 → panes 3.3, dock-left 3.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 19 | 27.40 | - | react 4.3ms ×7 → panes 2.3, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 20 | 31.80 | - | react 4.0ms ×7 → panes 2.3, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 21 | 34.40 | - | react 4.4ms ×7 → panes 2.5, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
