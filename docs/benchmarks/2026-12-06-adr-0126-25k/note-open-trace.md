# Note Open — End-to-End Trace

- **Generated**: 2026-12-06T10:52:36.317Z
- **Windows**: 352
- **Surface**: note-open
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 1KB | open-cold | 22 | 28.00 / 122.30 / 123.80 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | 1950211 (binary) | - | 16.80 | 52.00 | 4084.6 | n/a |
| 1KB | warm-switch | 22 | 22.00 / 25.00 / 25.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 19.60 | 0.00 | 0.0 | n/a |
| 10KB | open-cold | 22 | 27.90 / 37.90 / 98.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 16.30 | 0.00 | 0.0 | n/a |
| 10KB | warm-switch | 22 | 21.40 / 34.60 / 36.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 19.40 | 0.00 | 0.0 | n/a |
| 100KB | open-cold | 22 | 33.40 / 46.40 / 125.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 19.90 | 68.00 | 0.0 | n/a |
| 100KB | warm-switch | 22 | 23.00 / 33.60 / 37.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 20.20 | 0.00 | 0.0 | n/a |
| 100KB-math | open-cold | 22 | 28.40 / 43.20 / 113.80 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 15.40 | 54.00 | 0.0 | n/a |
| 100KB-math | warm-switch | 22 | 25.30 / 32.40 / 56.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 22.50 | 55.00 | 0.0 | n/a |
| 100KB-media | open-cold | 22 | 28.50 / 37.90 / 103.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 16.40 | 50.00 | 0.0 | n/a |
| 100KB-media | warm-switch | 22 | 23.60 / 30.00 / 68.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 20.70 | 67.00 | 0.0 | n/a |
| 100KB-table | open-cold | 22 | 38.90 / 62.90 / 157.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 17.70 | 63.00 | 0.0 | n/a |
| 100KB-table | warm-switch | 22 | 45.10 / 63.60 / 70.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 42.60 | 59.00 | 3870.4 | n/a |
| 500KB | open-cold | 22 | 36.20 / 45.00 / 105.00 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 17.20 | 57.00 | 7908.2 | n/a |
| 500KB | warm-switch | 22 | 21.30 / 26.70 / 41.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 19.50 | 0.00 | 0.0 | n/a |
| 1MB | open-cold | 22 | 45.20 / 56.70 / 66.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 17.00 | 0.00 | 0.0 | n/a |
| 1MB | warm-switch | 22 | 22.00 / 27.10 / 29.00 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 19.50 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1KB | open-cold | 2 | 104.00 | 104.00 | 0.00 | 0.00 |
| 100KB | open-cold | 1 | 68.00 | 68.00 | 0.00 | 0.00 |
| 100KB-math | open-cold | 1 | 54.00 | 54.00 | 0.00 | 0.00 |
| 100KB-math | warm-switch | 1 | 55.00 | 55.00 | 0.00 | 0.00 |
| 100KB-media | open-cold | 0 | 50.00 | 50.00 | 0.00 | 0.00 |
| 100KB-media | warm-switch | 1 | 67.00 | 67.00 | 0.00 | 0.00 |
| 100KB-table | open-cold | 2 | 115.00 | 115.00 | 0.00 | 0.00 |
| 100KB-table | warm-switch | 6 | 452.20 | 295.10 | 144.70 | 12.40 |
| 500KB | open-cold | 1 | 57.00 | 57.00 | 0.00 | 0.00 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 1KB | Browser | 19906 | 0.8 | n/a | 0.3 |
| 1KB | GPU | 19947 | 7.2 | n/a | 1.5 |
| 1KB | Utility | 19949 | 0.0 | n/a | 0.0 |
| 1KB | Tab | 19954 | 133.1 | n/a | 8.4 |
| 1KB | Utility | 19962 | 13.5 | n/a | 0.9 |
| 1KB | MainHeap | 19906 | 0.6 | 0.3 | 0.0 |
| 10KB | Browser | 19906 | -4.3 | n/a | 0.3 |
| 10KB | GPU | 19947 | -0.1 | n/a | 1.6 |
| 10KB | Utility | 19949 | 0.0 | n/a | 0.0 |
| 10KB | Tab | 19954 | 7.8 | n/a | 8.1 |
| 10KB | Utility | 19962 | -5.8 | n/a | 1.3 |
| 10KB | MainHeap | 19906 | -4.0 | -0.6 | 0.0 |
| 100KB | Browser | 19906 | -0.5 | n/a | 0.3 |
| 100KB | GPU | 19947 | 8.1 | n/a | 1.5 |
| 100KB | Utility | 19949 | 0.0 | n/a | 0.0 |
| 100KB | Tab | 19954 | 22.4 | n/a | 8.0 |
| 100KB | Utility | 19962 | 16.6 | n/a | 1.5 |
| 100KB | MainHeap | 19906 | -0.6 | 0.6 | 0.0 |
| 100KB-math | Browser | 19906 | 0.8 | n/a | 0.3 |
| 100KB-math | GPU | 19947 | 0.4 | n/a | 1.3 |
| 100KB-math | Utility | 19949 | 0.0 | n/a | 0.0 |
| 100KB-math | Tab | 19954 | 5.8 | n/a | 7.7 |
| 100KB-math | Utility | 19962 | -0.2 | n/a | 1.4 |
| 100KB-math | MainHeap | 19906 | 0.6 | -0.7 | 0.0 |
| 100KB-media | Browser | 19906 | -0.2 | n/a | 0.3 |
| 100KB-media | GPU | 19947 | 4.3 | n/a | 1.3 |
| 100KB-media | Utility | 19949 | 0.0 | n/a | 0.0 |
| 100KB-media | Tab | 19954 | 1.8 | n/a | 7.8 |
| 100KB-media | Utility | 19962 | 0.2 | n/a | 1.3 |
| 100KB-media | MainHeap | 19906 | 0.2 | 0.4 | 0.0 |
| 100KB-table | Browser | 19906 | 0.5 | n/a | 0.3 |
| 100KB-table | GPU | 19947 | 8.2 | n/a | 1.0 |
| 100KB-table | Utility | 19949 | 0.0 | n/a | 0.0 |
| 100KB-table | Tab | 19954 | -26.9 | n/a | 7.4 |
| 100KB-table | Utility | 19962 | 22.4 | n/a | 1.2 |
| 100KB-table | MainHeap | 19906 | 0.6 | -0.2 | 0.0 |
| 500KB | Browser | 19906 | 0.7 | n/a | 0.4 |
| 500KB | GPU | 19947 | 0.1 | n/a | 1.2 |
| 500KB | Utility | 19949 | 0.0 | n/a | 0.0 |
| 500KB | Tab | 19954 | 35.5 | n/a | 7.5 |
| 500KB | Utility | 19962 | -5.8 | n/a | 1.3 |
| 500KB | MainHeap | 19906 | 0.2 | 1.7 | 0.0 |
| 1MB | Browser | 19906 | 3.9 | n/a | 0.4 |
| 1MB | GPU | 19947 | 0.1 | n/a | 1.4 |
| 1MB | Utility | 19949 | 0.4 | n/a | 0.0 |
| 1MB | Tab | 19954 | 9.0 | n/a | 7.9 |
| 1MB | Utility | 19962 | -2.2 | n/a | 1.8 |
| 1MB | MainHeap | 19906 | 4.4 | 3.1 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 1KB:start | Browser | 19906 | 185.9 | n/a | 0.0 |
| 1KB:start | GPU | 19947 | 271.0 | n/a | 0.0 |
| 1KB:start | Utility | 19949 | 84.8 | n/a | 0.0 |
| 1KB:start | Tab | 19954 | 232.2 | n/a | 0.0 |
| 1KB:start | Utility | 19962 | 201.8 | n/a | 0.0 |
| 1KB:start | MainHeap | 19906 | 184.6 | 6.5 | 0.0 |
| 1KB:end | Browser | 19906 | 186.7 | n/a | 0.3 |
| 1KB:end | GPU | 19947 | 278.2 | n/a | 1.5 |
| 1KB:end | Utility | 19949 | 84.8 | n/a | 0.0 |
| 1KB:end | Tab | 19954 | 365.3 | n/a | 8.4 |
| 1KB:end | Utility | 19962 | 215.3 | n/a | 0.9 |
| 1KB:end | MainHeap | 19906 | 185.2 | 6.7 | 0.0 |
| 10KB:start | Browser | 19906 | 186.7 | n/a | 0.0 |
| 10KB:start | GPU | 19947 | 278.2 | n/a | 0.0 |
| 10KB:start | Utility | 19949 | 84.8 | n/a | 0.0 |
| 10KB:start | Tab | 19954 | 365.3 | n/a | 0.0 |
| 10KB:start | Utility | 19962 | 215.4 | n/a | 0.0 |
| 10KB:start | MainHeap | 19906 | 185.2 | 6.7 | 0.0 |
| 10KB:end | Browser | 19906 | 182.4 | n/a | 0.3 |
| 10KB:end | GPU | 19947 | 278.1 | n/a | 1.6 |
| 10KB:end | Utility | 19949 | 84.8 | n/a | 0.0 |
| 10KB:end | Tab | 19954 | 373.1 | n/a | 8.1 |
| 10KB:end | Utility | 19962 | 209.6 | n/a | 1.3 |
| 10KB:end | MainHeap | 19906 | 181.2 | 6.1 | 0.0 |
| 100KB:start | Browser | 19906 | 182.4 | n/a | 0.0 |
| 100KB:start | GPU | 19947 | 278.1 | n/a | 0.0 |
| 100KB:start | Utility | 19949 | 84.8 | n/a | 0.0 |
| 100KB:start | Tab | 19954 | 373.1 | n/a | 0.0 |
| 100KB:start | Utility | 19962 | 209.7 | n/a | 38.9 |
| 100KB:start | MainHeap | 19906 | 181.2 | 6.1 | 0.0 |
| 100KB:end | Browser | 19906 | 181.8 | n/a | 0.3 |
| 100KB:end | GPU | 19947 | 286.2 | n/a | 1.5 |
| 100KB:end | Utility | 19949 | 84.8 | n/a | 0.0 |
| 100KB:end | Tab | 19954 | 395.5 | n/a | 8.0 |
| 100KB:end | Utility | 19962 | 226.3 | n/a | 1.5 |
| 100KB:end | MainHeap | 19906 | 180.7 | 6.7 | 0.0 |
| 100KB-math:start | Browser | 19906 | 181.8 | n/a | 0.0 |
| 100KB-math:start | GPU | 19947 | 286.2 | n/a | 0.0 |
| 100KB-math:start | Utility | 19949 | 84.8 | n/a | 0.0 |
| 100KB-math:start | Tab | 19954 | 395.5 | n/a | 0.0 |
| 100KB-math:start | Utility | 19962 | 226.3 | n/a | 0.0 |
| 100KB-math:start | MainHeap | 19906 | 180.7 | 6.7 | 0.0 |
| 100KB-math:end | Browser | 19906 | 182.6 | n/a | 0.3 |
| 100KB-math:end | GPU | 19947 | 286.5 | n/a | 1.3 |
| 100KB-math:end | Utility | 19949 | 84.8 | n/a | 0.0 |
| 100KB-math:end | Tab | 19954 | 401.4 | n/a | 7.7 |
| 100KB-math:end | Utility | 19962 | 226.1 | n/a | 1.4 |
| 100KB-math:end | MainHeap | 19906 | 181.3 | 6.0 | 0.0 |
| 100KB-media:start | Browser | 19906 | 182.4 | n/a | 35.3 |
| 100KB-media:start | GPU | 19947 | 286.5 | n/a | 0.0 |
| 100KB-media:start | Utility | 19949 | 84.8 | n/a | 0.0 |
| 100KB-media:start | Tab | 19954 | 401.4 | n/a | 0.0 |
| 100KB-media:start | Utility | 19962 | 226.1 | n/a | 0.0 |
| 100KB-media:start | MainHeap | 19906 | 181.4 | 6.0 | 0.0 |
| 100KB-media:end | Browser | 19906 | 182.2 | n/a | 0.3 |
| 100KB-media:end | GPU | 19947 | 290.8 | n/a | 1.3 |
| 100KB-media:end | Utility | 19949 | 84.8 | n/a | 0.0 |
| 100KB-media:end | Tab | 19954 | 403.2 | n/a | 7.8 |
| 100KB-media:end | Utility | 19962 | 226.3 | n/a | 1.3 |
| 100KB-media:end | MainHeap | 19906 | 181.5 | 6.4 | 0.0 |
| 100KB-table:start | Browser | 19906 | 182.2 | n/a | 0.0 |
| 100KB-table:start | GPU | 19947 | 290.8 | n/a | 0.0 |
| 100KB-table:start | Utility | 19949 | 84.8 | n/a | 0.0 |
| 100KB-table:start | Tab | 19954 | 403.1 | n/a | 0.0 |
| 100KB-table:start | Utility | 19962 | 226.4 | n/a | 44.3 |
| 100KB-table:start | MainHeap | 19906 | 181.5 | 6.4 | 0.0 |
| 100KB-table:end | Browser | 19906 | 182.8 | n/a | 0.3 |
| 100KB-table:end | GPU | 19947 | 299.0 | n/a | 1.0 |
| 100KB-table:end | Utility | 19949 | 84.8 | n/a | 0.0 |
| 100KB-table:end | Tab | 19954 | 376.2 | n/a | 7.4 |
| 100KB-table:end | Utility | 19962 | 248.8 | n/a | 1.2 |
| 100KB-table:end | MainHeap | 19906 | 182.1 | 6.2 | 0.0 |
| 500KB:start | Browser | 19906 | 182.9 | n/a | 33.2 |
| 500KB:start | GPU | 19947 | 299.0 | n/a | 0.0 |
| 500KB:start | Utility | 19949 | 84.8 | n/a | 0.0 |
| 500KB:start | Tab | 19954 | 376.2 | n/a | 0.0 |
| 500KB:start | Utility | 19962 | 248.9 | n/a | 41.2 |
| 500KB:start | MainHeap | 19906 | 182.3 | 6.2 | 0.0 |
| 500KB:end | Browser | 19906 | 183.6 | n/a | 0.4 |
| 500KB:end | GPU | 19947 | 299.0 | n/a | 1.2 |
| 500KB:end | Utility | 19949 | 84.8 | n/a | 0.0 |
| 500KB:end | Tab | 19954 | 411.7 | n/a | 7.5 |
| 500KB:end | Utility | 19962 | 243.0 | n/a | 1.3 |
| 500KB:end | MainHeap | 19906 | 182.4 | 7.9 | 0.0 |
| 1MB:start | Browser | 19906 | 183.6 | n/a | 0.0 |
| 1MB:start | GPU | 19947 | 299.0 | n/a | 0.0 |
| 1MB:start | Utility | 19949 | 84.8 | n/a | 0.0 |
| 1MB:start | Tab | 19954 | 411.7 | n/a | 0.0 |
| 1MB:start | Utility | 19962 | 243.1 | n/a | 0.0 |
| 1MB:start | MainHeap | 19906 | 182.4 | 7.9 | 0.0 |
| run-end | Browser | 19906 | 187.6 | n/a | 0.4 |
| run-end | GPU | 19947 | 299.1 | n/a | 1.4 |
| run-end | Utility | 19949 | 85.1 | n/a | 0.0 |
| run-end | Tab | 19954 | 420.8 | n/a | 7.9 |
| run-end | Utility | 19962 | 240.9 | n/a | 1.8 |
| run-end | MainHeap | 19906 | 186.8 | 11.0 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 1KB | open-cold | 0 | 122.30 | - | react 29.4ms ×13 → panes 18.8, dock-left 9.4, dock-right 1.2 | script 104.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=47, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 1KB | open-cold | 1 | 43.40 | - | react 13.4ms ×7 → panes 6.9, dock-left 4.6, dock-right 1.9 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 2 | 38.70 | - | react 12.5ms ×6 → dock-left 6.2, panes 5.8, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 3 | 33.20 | - | react 10.9ms ×6 → panes 6.1, dock-left 4.4, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 4 | 33.80 | - | react 9.7ms ×6 → dock-left 5.1, panes 4.0, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 5 | 123.80 | - | react 25.0ms ×8 → dock-left 16.8, panes 7.2, dock-right 1.0 | n/a | profile=heavy-mixed, ranges=66, widgets=4, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 6 | 29.10 | - | react 7.2ms ×6 → panes 4.9, dock-left 1.8, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 7 | 30.30 | - | react 7.9ms ×6 → panes 5.3, dock-left 2.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 8 | 31.30 | - | react 8.3ms ×6 → panes 4.1, dock-left 3.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 9 | 26.00 | - | react 6.6ms ×6 → panes 3.6, dock-left 2.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 10 | 24.70 | - | react 6.5ms ×6 → panes 3.8, dock-left 2.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 11 | 27.40 | - | react 7.0ms ×6 → dock-left 3.8, panes 3.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 12 | 26.80 | - | react 6.9ms ×7 → panes 3.8, dock-left 2.6, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 13 | 25.90 | - | react 6.5ms ×6 → panes 4.1, dock-left 2.2, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 14 | 30.00 | - | react 8.0ms ×6 → panes 4.3, dock-left 3.1, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 15 | 27.80 | - | react 7.9ms ×6 → panes 4.6, dock-left 2.9, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 16 | 28.20 | - | react 6.8ms ×6 → panes 4.4, dock-left 2.2, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 17 | 27.90 | - | react 7.0ms ×6 → panes 4.3, dock-left 2.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 18 | 28.00 | - | react 7.1ms ×6 → panes 4.0, dock-left 2.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 19 | 24.80 | - | react 5.9ms ×6 → panes 3.9, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 20 | 25.50 | - | react 7.2ms ×6 → panes 4.6, dock-left 2.0, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 21 | 25.40 | - | react 6.3ms ×6 → panes 3.8, dock-left 2.1, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | warm-switch | 0 | 22.50 | - | react 5.9ms ×7 → panes 3.8, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 1 | 19.30 | - | react 4.1ms ×7 → panes 2.3, dock-left 1.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 2 | 18.20 | - | react 5.6ms ×7 → panes 3.2, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 3 | 22.00 | - | react 4.2ms ×7 → dock-left 2.1, panes 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 4 | 25.20 | - | react 7.3ms ×7 → dock-left 4.2, panes 3.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 5 | 22.10 | - | react 4.0ms ×7 → panes 2.2, dock-left 1.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 6 | 21.40 | - | react 4.4ms ×7 → panes 2.4, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 7 | 21.00 | - | react 5.1ms ×7 → panes 3.2, dock-left 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 8 | 21.10 | - | react 4.6ms ×7 → panes 2.4, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 9 | 22.70 | - | react 5.5ms ×7 → panes 3.5, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 10 | 23.30 | - | react 4.4ms ×7 → panes 2.5, dock-left 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 11 | 20.60 | - | react 4.5ms ×7 → panes 2.4, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 12 | 25.00 | - | react 5.4ms ×7 → panes 2.9, dock-left 2.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 13 | 21.30 | - | react 4.7ms ×7 → panes 2.5, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 14 | 21.80 | - | react 4.2ms ×7 → panes 2.1, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 15 | 20.30 | - | react 4.4ms ×7 → panes 2.4, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 16 | 22.00 | - | react 5.0ms ×7 → panes 2.8, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 17 | 25.00 | - | react 6.3ms ×7 → panes 4.1, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 18 | 20.60 | - | react 4.4ms ×7 → panes 2.3, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 19 | 23.50 | - | react 6.0ms ×7 → panes 3.2, dock-left 2.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 20 | 24.90 | - | react 6.7ms ×7 → dock-left 3.5, panes 3.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 21 | 22.10 | - | react 4.6ms ×7 → panes 2.4, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | open-cold | 22 | 98.60 | - | react 12.5ms ×12 → dock-left 7.2, panes 4.7, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=145, widgets=11, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 23 | 31.50 | - | react 7.0ms ×6 → panes 3.4, dock-left 3.2, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 24 | 31.90 | - | react 7.8ms ×6 → panes 4.0, dock-left 3.2, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 25 | 29.30 | - | react 7.6ms ×6 → panes 3.9, dock-left 3.3, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 26 | 31.30 | - | react 5.4ms ×6 → panes 3.5, dock-left 1.3, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 27 | 27.70 | - | react 7.6ms ×6 → panes 3.6, dock-left 3.5, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 28 | 28.70 | - | react 7.1ms ×6 → panes 3.3, dock-left 3.3, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 29 | 27.90 | - | react 5.8ms ×6 → dock-left 3.1, panes 2.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 30 | 28.00 | - | react 6.9ms ×6 → panes 3.6, dock-left 3.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 31 | 27.00 | - | react 6.4ms ×6 → panes 3.1, dock-left 2.9, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 32 | 26.50 | - | react 6.7ms ×6 → dock-left 3.7, panes 2.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 33 | 27.50 | - | react 6.4ms ×6 → dock-left 3.4, panes 2.5, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 34 | 25.80 | - | react 6.3ms ×6 → dock-left 3.4, panes 2.5, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 35 | 26.50 | - | react 6.4ms ×6 → dock-left 3.5, panes 2.5, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 36 | 27.10 | - | react 6.3ms ×7 → panes 3.1, dock-left 3.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 37 | 28.10 | - | react 7.6ms ×6 → dock-left 4.0, panes 3.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 38 | 28.40 | - | react 8.1ms ×6 → dock-left 4.1, panes 3.4, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 39 | 29.70 | - | react 7.0ms ×6 → dock-left 3.5, panes 3.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 40 | 37.90 | - | react 8.2ms ×6 → dock-left 3.9, panes 3.7, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 41 | 27.10 | - | react 6.1ms ×6 → dock-left 3.1, panes 2.5, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 42 | 25.80 | - | react 5.7ms ×6 → panes 2.7, dock-left 2.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 43 | 26.40 | - | react 6.6ms ×6 → dock-left 3.5, panes 2.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 10KB | warm-switch | 0 | 22.90 | - | react 5.3ms ×7 → dock-left 2.9, panes 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 1 | 21.10 | - | react 3.9ms ×7 → panes 2.1, dock-left 1.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 2 | 17.50 | - | react 4.1ms ×6 → panes 2.4, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 3 | 18.80 | - | react 3.3ms ×7 → dock-left 1.6, panes 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 4 | 21.40 | - | react 4.5ms ×7 → panes 2.7, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 5 | 18.30 | - | react 3.7ms ×7 → panes 2.0, dock-left 1.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 6 | 21.50 | - | react 4.4ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 7 | 23.30 | - | react 3.6ms ×7 → panes 2.1, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 8 | 19.60 | - | react 4.8ms ×7 → panes 2.5, dock-left 2.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 9 | 20.10 | - | react 3.8ms ×7 → panes 2.1, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 10 | 21.80 | - | react 5.3ms ×7 → dock-left 3.0, panes 2.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 11 | 21.10 | - | react 3.8ms ×7 → panes 2.4, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 12 | 19.50 | - | react 4.0ms ×7 → panes 2.1, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 13 | 36.30 | - | react 9.9ms ×7 → dock-left 5.0, panes 4.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 14 | 21.20 | - | react 4.6ms ×7 → dock-left 2.4, panes 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 15 | 22.00 | - | react 5.8ms ×7 → dock-left 3.1, panes 2.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 16 | 25.20 | - | react 3.8ms ×7 → panes 2.2, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 17 | 21.90 | - | react 5.4ms ×7 → dock-left 2.8, panes 2.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 18 | 17.90 | - | react 3.5ms ×7 → panes 1.9, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 19 | 32.80 | - | react 5.9ms ×7 → panes 3.5, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 20 | 34.60 | - | react 9.7ms ×7 → panes 4.9, dock-left 4.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 21 | 22.60 | - | react 4.9ms ×8 → panes 3.1, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | open-cold | 44 | 125.50 | - | react 15.6ms ×12 → dock-left 9.0, panes 5.6, dock-right 1.0 | script 68.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=145, widgets=11, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 45 | 44.70 | - | react 9.7ms ×7 → panes 4.3, dock-left 4.2, dock-right 1.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 46 | 40.40 | - | react 9.5ms ×6 → dock-left 5.3, panes 3.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 47 | 46.40 | - | react 9.7ms ×6 → panes 5.4, dock-left 3.9, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 48 | 38.60 | - | react 10.8ms ×6 → dock-left 5.3, panes 4.8, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 49 | 41.60 | - | react 8.9ms ×6 → dock-left 4.6, panes 4.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 50 | 32.00 | - | react 6.4ms ×6 → panes 3.2, dock-left 2.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 51 | 31.20 | - | react 5.6ms ×6 → panes 3.1, dock-left 2.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 52 | 27.80 | - | react 6.1ms ×6 → dock-left 3.4, panes 2.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 53 | 30.90 | - | react 5.6ms ×6 → panes 3.1, dock-left 2.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 54 | 33.40 | - | react 6.3ms ×6 → panes 3.1, dock-left 2.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 55 | 28.70 | - | react 6.4ms ×6 → panes 3.2, dock-left 2.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 56 | 43.80 | - | react 7.6ms ×7 → panes 4.5, dock-left 2.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 57 | 36.60 | - | react 11.2ms ×6 → dock-left 6.8, panes 4.1, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 58 | 28.00 | - | react 6.5ms ×6 → panes 3.3, dock-left 2.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 59 | 27.70 | - | react 5.1ms ×6 → panes 2.8, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 60 | 27.40 | - | react 5.9ms ×6 → dock-left 3.1, panes 2.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 61 | 35.10 | - | react 5.2ms ×6 → panes 2.6, dock-left 2.2, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 62 | 25.00 | - | react 5.3ms ×6 → dock-left 2.7, panes 2.4, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 63 | 29.10 | - | react 5.5ms ×6 → panes 2.9, dock-left 2.4, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 64 | 35.50 | - | react 8.4ms ×6 → panes 4.1, dock-left 4.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 65 | 39.90 | - | react 7.2ms ×6 → panes 3.7, dock-left 3.2, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 100KB | warm-switch | 0 | 22.20 | - | react 4.7ms ×7 → dock-left 2.9, panes 1.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 1 | 29.90 | - | react 4.5ms ×7 → panes 2.3, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 2 | 33.60 | - | react 10.3ms ×7 → panes 5.4, dock-left 4.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 3 | 26.30 | - | react 6.8ms ×7 → panes 4.0, dock-left 2.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 4 | 25.00 | - | react 4.8ms ×7 → panes 3.0, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 5 | 20.40 | - | react 4.3ms ×7 → panes 2.3, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 6 | 33.60 | - | react 3.7ms ×7 → panes 2.3, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 7 | 26.30 | - | react 6.1ms ×7 → panes 3.8, dock-left 2.1, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 8 | 19.40 | - | react 3.4ms ×7 → panes 1.7, dock-left 1.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 9 | 20.30 | - | react 3.7ms ×7 → panes 1.8, dock-left 1.7, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 10 | 20.20 | - | react 5.0ms ×7 → panes 2.5, dock-left 2.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 11 | 19.30 | - | react 3.8ms ×7 → dock-left 2.0, panes 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 12 | 20.80 | - | react 5.5ms ×7 → dock-left 2.8, panes 2.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 13 | 21.40 | - | react 4.4ms ×7 → dock-left 2.2, panes 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 14 | 20.30 | - | react 3.6ms ×7 → panes 2.0, dock-left 1.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 15 | 20.70 | - | react 4.6ms ×7 → panes 2.5, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 16 | 37.40 | - | react 5.0ms ×7 → panes 3.1, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 17 | 27.90 | - | react 7.5ms ×7 → panes 3.9, dock-left 3.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 18 | 27.00 | - | react 5.8ms ×7 → panes 3.1, dock-left 2.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 19 | 25.80 | - | react 6.1ms ×7 → dock-left 3.0, panes 3.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 20 | 24.10 | - | react 3.3ms ×7 → panes 1.9, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 21 | 23.00 | - | react 4.5ms ×8 → panes 2.7, dock-left 1.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB-math | open-cold | 66 | 113.80 | - | react 17.6ms ×13 → dock-left 10.2, panes 5.1, dock-right 2.3 | script 54.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=111, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 67 | 43.20 | - | react 7.2ms ×7 → panes 3.2, dock-left 2.8, dock-right 1.2 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 68 | 38.40 | - | react 9.5ms ×6 → dock-left 5.3, panes 4.0, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 69 | 35.80 | - | react 8.3ms ×6 → dock-left 4.6, panes 3.3, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 70 | 31.60 | - | react 5.0ms ×6 → panes 2.4, dock-left 2.3, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 71 | 29.80 | - | react 5.3ms ×6 → panes 2.7, dock-left 2.3, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 72 | 29.60 | - | react 4.9ms ×6 → dock-left 2.5, panes 2.1, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 73 | 28.30 | - | react 4.9ms ×6 → panes 2.5, dock-left 2.2, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 74 | 26.80 | - | react 5.0ms ×6 → panes 2.7, dock-left 1.9, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 75 | 24.80 | - | react 4.0ms ×6 → panes 2.0, dock-left 1.6, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 76 | 25.50 | - | react 4.5ms ×6 → panes 2.4, dock-left 1.8, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 77 | 31.10 | - | react 7.2ms ×6 → dock-left 3.7, panes 3.1, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 78 | 25.20 | - | react 4.3ms ×6 → panes 2.2, dock-left 1.8, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 79 | 26.10 | - | react 4.3ms ×7 → panes 2.9, dock-left 1.2, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 80 | 30.80 | - | react 4.7ms ×6 → panes 2.4, dock-left 2.0, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 81 | 29.60 | - | react 4.3ms ×6 → panes 2.3, dock-left 1.7, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 82 | 29.20 | - | react 5.2ms ×6 → panes 2.7, dock-left 2.3, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 83 | 26.10 | - | react 5.1ms ×6 → panes 2.9, dock-left 1.9, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 84 | 25.00 | - | react 4.1ms ×6 → panes 2.3, dock-left 1.6, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 85 | 28.40 | - | react 4.9ms ×6 → panes 2.7, dock-left 2.1, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 86 | 27.80 | - | react 3.9ms ×6 → panes 2.2, dock-left 1.6, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 87 | 26.80 | - | react 4.2ms ×6 → panes 2.3, dock-left 1.7, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=35, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | warm-switch | 0 | 28.00 | - | react 4.5ms ×7 → panes 2.5, dock-left 2.0, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 1 | 22.80 | - | react 3.4ms ×7 → panes 1.9, dock-left 1.5, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 2 | 21.80 | - | react 4.6ms ×6 → panes 2.4, dock-left 2.1, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 3 | 25.20 | - | react 3.3ms ×7 → panes 2.0, dock-left 1.3, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 4 | 22.90 | - | react 3.4ms ×7 → panes 1.9, dock-left 1.5, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 5 | 23.60 | - | react 5.1ms ×7 → panes 3.2, dock-left 1.9, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 6 | 25.40 | - | react 5.4ms ×7 → dock-left 3.0, panes 2.2, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 7 | 25.30 | - | react 3.4ms ×7 → panes 2.0, dock-left 1.4, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 8 | 23.40 | - | react 3.7ms ×7 → panes 1.9, dock-left 1.8, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 9 | 25.70 | - | react 5.0ms ×7 → panes 2.8, dock-left 2.1, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 10 | 25.20 | - | react 2.9ms ×7 → panes 2.1, dock-left 0.8, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 11 | 23.80 | - | react 3.6ms ×7 → panes 1.8, dock-left 1.7, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 12 | 23.80 | - | react 3.2ms ×7 → panes 1.7, dock-left 1.5, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 13 | 56.20 | - | react 10.8ms ×7 → panes 5.7, dock-left 5.0, dock-right 0.1 | script 55.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 14 | 24.20 | - | react 4.1ms ×7 → panes 2.4, dock-left 1.7, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 15 | 32.40 | - | react 4.0ms ×7 → panes 2.4, dock-left 1.6, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 16 | 28.00 | - | react 3.3ms ×7 → panes 1.8, dock-left 1.5, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 17 | 25.50 | - | react 4.8ms ×7 → panes 2.4, dock-left 2.4, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 18 | 27.30 | - | react 5.3ms ×7 → panes 2.9, dock-left 2.3, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 19 | 27.90 | - | react 6.2ms ×8 → panes 3.2, dock-left 3.0, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 20 | 26.40 | - | react 5.2ms ×7 → dock-left 2.9, panes 2.3, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 21 | 29.90 | - | react 5.8ms ×7 → panes 3.7, dock-left 2.1, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | open-cold | 88 | 103.30 | - | react 13.9ms ×12 → dock-left 8.7, panes 4.3, dock-right 0.9 | script 50.0ms / layout 0.0ms / paint 0.0ms | profile=asset-media-heavy, ranges=151, widgets=13, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 89 | 35.40 | - | react 6.9ms ×7 → panes 3.2, dock-left 2.3, dock-right 1.4 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 90 | 34.00 | - | react 6.1ms ×6 → panes 2.9, dock-left 2.8, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 91 | 37.90 | - | react 6.9ms ×6 → panes 3.8, dock-left 2.6, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 92 | 31.20 | - | react 5.2ms ×6 → panes 2.8, dock-left 2.0, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 93 | 31.60 | - | react 6.1ms ×6 → panes 2.9, dock-left 2.7, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 94 | 33.50 | - | react 6.2ms ×6 → panes 3.2, dock-left 2.7, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 95 | 32.00 | - | react 6.7ms ×6 → dock-left 3.6, panes 2.8, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 96 | 26.40 | - | react 4.7ms ×6 → panes 2.4, dock-left 2.0, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 97 | 30.90 | - | react 5.5ms ×6 → panes 3.3, dock-left 1.7, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 98 | 28.50 | - | react 4.3ms ×6 → panes 2.4, dock-left 1.6, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 99 | 30.10 | - | react 3.9ms ×6 → panes 2.4, dock-left 1.5, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 100 | 27.80 | - | react 4.0ms ×6 → panes 2.2, dock-left 1.6, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 101 | 23.90 | - | react 4.3ms ×7 → panes 2.5, dock-left 1.5, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 102 | 28.00 | - | react 4.1ms ×6 → panes 2.2, dock-left 1.7, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 103 | 24.70 | - | react 3.7ms ×6 → panes 1.9, dock-left 1.6, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 104 | 25.20 | - | react 3.7ms ×6 → panes 1.8, dock-left 1.6, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 105 | 23.40 | - | react 3.6ms ×6 → panes 1.8, dock-left 1.6, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 106 | 24.40 | - | react 3.8ms ×6 → panes 2.0, dock-left 1.5, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 107 | 27.30 | - | react 4.7ms ×6 → panes 2.3, dock-left 2.0, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 108 | 26.20 | - | react 4.6ms ×6 → panes 2.7, dock-left 1.7, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 109 | 29.40 | - | react 4.4ms ×6 → panes 2.2, dock-left 1.9, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=75, widgets=9, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | warm-switch | 0 | 25.10 | - | react 4.9ms ×7 → dock-left 2.5, panes 2.4, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 1 | 23.60 | - | react 4.7ms ×7 → panes 2.7, dock-left 1.9, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 2 | 18.60 | - | react 3.7ms ×7 → panes 1.9, dock-left 1.7, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 3 | 25.20 | - | react 5.5ms ×7 → panes 3.1, dock-left 2.3, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 4 | 26.90 | - | react 7.0ms ×7 → dock-left 4.0, panes 2.9, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 5 | 23.80 | - | react 5.4ms ×7 → panes 3.4, dock-left 1.8, dock-right 0.2 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 6 | 22.70 | - | react 5.3ms ×7 → panes 2.7, dock-left 2.5, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 7 | 21.90 | - | react 3.3ms ×7 → panes 1.9, dock-left 1.4, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 8 | 23.70 | - | react 4.7ms ×7 → panes 2.9, dock-left 1.7, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 9 | 68.20 | - | react 26.4ms ×7 → panes 20.3, dock-left 5.9, dock-right 0.2 | script 67.0ms / layout 0.0ms / paint 0.0ms | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 10 | 22.50 | - | react 5.1ms ×7 → dock-left 2.6, panes 2.4, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 11 | 29.60 | - | react 4.3ms ×7 → panes 2.1, dock-left 2.1, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 12 | 23.90 | - | react 3.9ms ×7 → panes 2.4, dock-left 1.4, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 13 | 20.20 | - | react 4.1ms ×7 → panes 2.3, dock-left 1.7, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 14 | 19.80 | - | react 3.4ms ×7 → panes 1.7, dock-left 1.6, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 15 | 23.90 | - | react 4.5ms ×7 → dock-left 2.8, panes 1.7, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 16 | 20.20 | - | react 3.4ms ×7 → panes 1.8, dock-left 1.6, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 17 | 22.40 | - | react 5.3ms ×7 → dock-left 3.0, panes 2.2, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 18 | 19.70 | - | react 3.1ms ×7 → panes 1.7, dock-left 1.4, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 19 | 30.00 | - | react 6.1ms ×7 → panes 3.2, dock-left 2.8, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 20 | 24.00 | - | react 5.4ms ×8 → panes 3.3, dock-left 2.0, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 21 | 21.70 | - | react 4.0ms ×7 → panes 2.1, dock-left 1.9, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | open-cold | 110 | 157.70 | - | react 15.0ms ×13 → dock-left 8.4, panes 4.5, dock-right 2.1 | script 115.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=102, widgets=6, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 111 | 62.90 | - | react 7.6ms ×6 → panes 3.6, dock-left 3.6, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 112 | 48.90 | - | react 7.5ms ×6 → dock-left 3.6, panes 3.5, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 113 | 38.00 | - | react 4.4ms ×6 → panes 2.5, dock-left 1.7, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 114 | 37.10 | - | react 4.1ms ×6 → panes 2.3, dock-left 1.5, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 115 | 46.90 | - | react 4.6ms ×6 → panes 2.7, dock-left 1.6, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 116 | 40.60 | - | react 4.4ms ×6 → panes 2.6, dock-left 1.6, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 117 | 38.90 | - | react 5.0ms ×6 → panes 2.7, dock-left 2.0, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 118 | 38.70 | - | react 4.0ms ×6 → panes 2.7, dock-left 1.1, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 119 | 39.70 | - | react 5.5ms ×6 → dock-left 2.7, panes 2.5, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 120 | 38.10 | - | react 4.6ms ×7 → panes 2.8, dock-left 1.5, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 121 | 35.80 | - | react 4.8ms ×6 → panes 2.8, dock-left 1.7, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 122 | 43.10 | - | react 5.0ms ×6 → panes 2.8, dock-left 2.0, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 123 | 49.40 | - | react 5.8ms ×6 → panes 2.9, dock-left 2.6, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 124 | 40.90 | - | react 4.7ms ×6 → panes 2.3, dock-left 2.2, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 125 | 37.20 | - | react 4.5ms ×6 → panes 2.8, dock-left 1.6, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 126 | 53.30 | - | react 10.1ms ×6 → dock-left 4.3, panes 4.0, dock-right 1.8 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 127 | 36.20 | - | react 4.9ms ×6 → panes 2.7, dock-left 1.8, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 128 | 49.60 | - | react 5.0ms ×6 → panes 2.7, dock-left 2.1, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 129 | 36.80 | - | react 4.4ms ×6 → panes 2.2, dock-left 1.9, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 130 | 35.80 | - | react 4.1ms ×6 → panes 2.4, dock-left 1.6, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 131 | 36.20 | - | react 4.3ms ×6 → panes 2.2, dock-left 1.6, dock-right 0.5 | n/a | profile=table-callout-dense, ranges=26, widgets=2, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | warm-switch | 0 | 38.60 | - | react 3.7ms ×7 → panes 1.8, dock-left 1.8, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 1 | 50.20 | - | react 6.0ms ×7 → dock-left 3.3, panes 2.6, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 2 | 37.50 | - | react 4.4ms ×6 → panes 2.5, dock-left 1.9, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 3 | 57.50 | - | react 4.9ms ×7 → panes 2.5, dock-left 2.4, dock-right 0.0 | script 100.0ms / layout 41.2ms / paint 7.1ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 4 | 42.60 | - | react 4.0ms ×7 → panes 2.1, dock-left 1.9, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 5 | 40.80 | - | react 4.5ms ×7 → panes 2.6, dock-left 1.8, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 6 | 43.80 | - | react 4.2ms ×7 → panes 2.3, dock-left 1.9, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 7 | 43.60 | - | react 3.8ms ×7 → panes 2.2, dock-left 1.6, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 8 | 45.40 | - | react 5.2ms ×7 → panes 3.4, dock-left 1.8, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 9 | 46.50 | - | react 6.5ms ×7 → dock-left 3.3, panes 3.1, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 10 | 63.60 | - | react 6.1ms ×7 → panes 3.7, dock-left 2.4, dock-right 0.0 | script 79.6ms / layout 35.2ms / paint 1.8ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 11 | 47.20 | - | react 6.3ms ×8 → panes 4.0, dock-left 2.2, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 12 | 42.20 | - | react 4.7ms ×7 → panes 2.6, dock-left 2.1, dock-right 0.0 | script 27.2ms / layout 35.1ms / paint 1.8ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 13 | 45.10 | - | react 3.6ms ×7 → panes 2.2, dock-left 1.4, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 14 | 44.30 | - | react 4.2ms ×7 → panes 2.1, dock-left 2.0, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 15 | 70.40 | - | react 18.4ms ×7 → panes 16.6, dock-left 1.8, dock-right 0.0 | script 88.3ms / layout 33.2ms / paint 1.7ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 16 | 43.90 | - | react 5.0ms ×7 → panes 3.1, dock-left 1.8, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 17 | 44.30 | - | react 4.4ms ×7 → panes 2.6, dock-left 1.7, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 18 | 47.50 | - | react 6.7ms ×7 → dock-left 3.7, panes 2.9, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 19 | 46.20 | - | react 5.5ms ×7 → dock-left 2.8, panes 2.6, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 20 | 45.90 | - | react 5.9ms ×7 → dock-left 3.4, panes 2.5, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 21 | 47.60 | - | react 5.9ms ×7 → panes 3.1, dock-left 2.7, dock-right 0.1 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 500KB | open-cold | 132 | 45.00 | - | react 6.1ms ×10 → panes 3.1, dock-left 2.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=107, widgets=9, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 133 | 42.60 | - | react 5.3ms ×6 → dock-left 2.6, panes 2.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 134 | 38.90 | - | react 5.3ms ×6 → dock-left 2.7, panes 2.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 135 | 44.00 | - | react 6.1ms ×6 → dock-left 3.1, panes 2.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 136 | 41.80 | - | react 5.8ms ×6 → dock-left 3.0, panes 2.6, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 137 | 105.00 | - | react 11.1ms ×8 → dock-left 7.7, panes 2.9, dock-right 0.5 | script 57.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=107, widgets=9, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 138 | 37.50 | - | react 4.3ms ×6 → panes 2.2, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 139 | 35.00 | - | react 4.4ms ×6 → dock-left 2.1, panes 2.1, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 140 | 35.10 | - | react 3.6ms ×6 → panes 1.8, dock-left 1.4, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 141 | 35.20 | - | react 4.3ms ×6 → panes 2.5, dock-left 1.6, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 142 | 36.90 | - | react 4.7ms ×6 → panes 2.6, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 143 | 41.60 | - | react 4.9ms ×6 → panes 2.5, dock-left 2.0, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 144 | 35.50 | - | react 4.0ms ×7 → panes 2.3, dock-left 1.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 145 | 35.10 | - | react 3.6ms ×6 → panes 2.1, dock-left 1.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 146 | 36.80 | - | react 3.8ms ×6 → panes 2.1, dock-left 1.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 147 | 35.80 | - | react 4.6ms ×6 → panes 2.4, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 148 | 35.00 | - | react 3.6ms ×6 → panes 1.9, dock-left 1.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 149 | 35.50 | - | react 4.6ms ×6 → panes 2.2, dock-left 2.0, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 150 | 37.10 | - | react 5.5ms ×6 → panes 3.2, dock-left 2.1, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 151 | 35.10 | - | react 4.0ms ×6 → panes 2.0, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 152 | 35.20 | - | react 4.1ms ×6 → panes 2.1, dock-left 1.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 153 | 36.20 | - | react 4.2ms ×6 → panes 2.0, dock-left 1.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 500KB | warm-switch | 0 | 20.60 | - | react 2.9ms ×7 → panes 1.7, dock-left 1.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 1 | 22.00 | - | react 5.0ms ×7 → dock-left 2.8, panes 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 2 | 17.90 | - | react 3.3ms ×6 → dock-left 1.7, panes 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 3 | 26.70 | - | react 5.5ms ×7 → panes 3.4, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 4 | 20.80 | - | react 3.9ms ×7 → panes 2.0, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 5 | 22.50 | - | react 3.9ms ×7 → dock-left 2.0, panes 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 6 | 21.90 | - | react 4.9ms ×7 → panes 2.7, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 7 | 22.40 | - | react 4.2ms ×7 → panes 2.2, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 8 | 26.40 | - | react 4.2ms ×7 → panes 2.1, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 9 | 41.20 | - | react 21.2ms ×7 → dock-left 17.2, panes 4.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 10 | 21.30 | - | react 3.6ms ×7 → panes 1.9, dock-left 1.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 11 | 21.10 | - | react 4.0ms ×7 → panes 2.2, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 12 | 23.80 | - | react 5.6ms ×7 → panes 3.3, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 13 | 19.90 | - | react 3.2ms ×7 → panes 1.8, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 14 | 20.10 | - | react 3.6ms ×7 → panes 1.9, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 15 | 22.40 | - | react 3.8ms ×7 → panes 1.9, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 16 | 20.00 | - | react 3.6ms ×7 → panes 1.8, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 17 | 23.30 | - | react 3.8ms ×7 → panes 2.2, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 18 | 18.90 | - | react 3.6ms ×7 → panes 2.0, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 19 | 21.80 | - | react 3.4ms ×7 → panes 1.7, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 20 | 19.70 | - | react 3.0ms ×7 → panes 1.6, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 21 | 21.00 | - | react 3.2ms ×8 → panes 2.1, dock-left 1.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | open-cold | 154 | 52.70 | - | react 6.4ms ×9 → panes 3.5, dock-left 2.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 155 | 53.40 | - | react 8.1ms ×8 → panes 3.8, dock-left 2.4, dock-right 1.9 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 156 | 56.70 | - | react 8.7ms ×8 → panes 3.9, dock-right 2.5, dock-left 2.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 157 | 47.90 | - | react 4.0ms ×6 → panes 2.5, dock-left 1.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 158 | 46.40 | - | react 5.4ms ×6 → panes 3.1, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 159 | 46.40 | - | react 4.8ms ×6 → panes 2.7, dock-left 1.8, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 160 | 45.70 | - | react 5.6ms ×6 → panes 3.4, dock-left 1.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 161 | 45.40 | - | react 5.3ms ×6 → panes 3.1, dock-left 1.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 162 | 44.60 | - | react 6.8ms ×6 → panes 4.1, dock-left 2.3, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 163 | 45.20 | - | react 4.5ms ×6 → panes 2.8, dock-left 1.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 164 | 44.10 | - | react 5.6ms ×6 → panes 3.7, dock-left 1.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 165 | 44.50 | - | react 3.9ms ×6 → panes 2.2, dock-left 1.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 166 | 41.80 | - | react 4.4ms ×7 → panes 2.9, dock-left 1.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 167 | 43.30 | - | react 5.8ms ×6 → panes 3.6, dock-left 1.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 168 | 46.50 | - | react 5.2ms ×6 → panes 2.9, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 169 | 41.40 | - | react 5.6ms ×6 → panes 3.3, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 170 | 43.50 | - | react 5.0ms ×6 → panes 3.5, dock-left 1.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 171 | 47.40 | - | react 5.3ms ×6 → panes 3.2, dock-left 1.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 172 | 43.80 | - | react 5.4ms ×6 → panes 3.2, dock-left 1.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 173 | 66.50 | - | react 12.8ms ×6 → panes 7.0, dock-left 5.0, dock-right 0.8 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 174 | 42.40 | - | react 5.8ms ×6 → panes 3.6, dock-left 1.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 175 | 42.10 | - | react 6.2ms ×6 → panes 3.5, dock-left 2.2, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=69, widgets=7, eqMisses=0, toDom=1, measures=0 |
| 1MB | warm-switch | 0 | 22.80 | - | react 4.1ms ×7 → panes 2.4, dock-left 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 1 | 20.90 | - | react 3.3ms ×7 → panes 1.8, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 2 | 19.00 | - | react 4.0ms ×7 → panes 2.1, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 3 | 27.10 | - | react 5.4ms ×7 → panes 3.1, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 4 | 23.40 | - | react 5.4ms ×7 → dock-left 3.0, panes 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 5 | 21.50 | - | react 3.4ms ×7 → panes 1.7, dock-left 1.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 6 | 21.50 | - | react 4.3ms ×7 → panes 2.1, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 7 | 20.50 | - | react 3.4ms ×7 → panes 1.8, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 8 | 21.20 | - | react 3.5ms ×7 → panes 2.1, dock-left 1.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 9 | 25.20 | - | react 3.9ms ×7 → dock-left 2.2, panes 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 10 | 24.00 | - | react 5.4ms ×7 → dock-left 2.8, panes 2.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 11 | 22.40 | - | react 3.3ms ×7 → panes 1.8, dock-left 1.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 12 | 24.30 | - | react 4.6ms ×7 → panes 2.4, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 13 | 22.00 | - | react 3.4ms ×7 → dock-left 1.7, panes 1.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 14 | 29.00 | - | react 3.5ms ×7 → panes 1.9, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 15 | 20.70 | - | react 3.7ms ×7 → panes 2.2, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 16 | 22.60 | - | react 3.7ms ×7 → panes 2.0, dock-left 1.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 17 | 21.50 | - | react 3.9ms ×7 → panes 2.0, dock-left 1.8, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 18 | 22.70 | - | react 4.7ms ×7 → dock-left 2.6, panes 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 19 | 20.40 | - | react 3.1ms ×7 → panes 1.6, dock-left 1.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 20 | 20.30 | - | react 3.5ms ×7 → panes 1.9, dock-left 1.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 21 | 26.50 | - | react 5.3ms ×8 → panes 2.7, dock-left 2.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
