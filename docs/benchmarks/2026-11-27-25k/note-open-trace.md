# Note Open — End-to-End Trace

- **Generated**: 2026-11-27T06:36:21.670Z
- **Windows**: 352
- **Surface**: note-open
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 1KB | open-cold | 22 | 54.30 / 169.20 / 245.70 | 0.02 / 0.00 / 0.00 / 0.00 | 14.99 / 26.27 | 1050 (text) | - | 28.50 | 192.00 | 2850.5 | n/a |
| 1KB | warm-switch | 22 | 41.90 / 54.00 / 54.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 33.10 | 0.00 | 3615.4 | n/a |
| 10KB | open-cold | 22 | 51.80 / 98.70 / 406.40 | 0.02 / 0.00 / 0.00 / 0.00 | 14.09 / 19.38 | 10381 (text) | - | 27.40 | 271.00 | 4279.1 | n/a |
| 10KB | warm-switch | 22 | 47.80 / 58.00 / 66.80 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 38.90 | 55.00 | 4861.9 | n/a |
| 100KB | open-cold | 22 | 52.00 / 73.00 / 328.70 | 0.04 / 0.00 / 0.00 / 0.00 | 14.14 / 21.87 | 102532 (text) | - | 26.90 | 221.00 | 3578.0 | n/a |
| 100KB | warm-switch | 22 | 55.90 / 68.60 / 103.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 44.50 | 80.00 | 5129.9 | n/a |
| 100KB-math | open-cold | 22 | 79.20 / 119.60 / 144.00 | 0.06 / 0.00 / 0.00 / 0.00 | 18.72 / 25.54 | 102472 (text) | - | 37.40 | 77.00 | 3133.3 | n/a |
| 100KB-math | warm-switch | 22 | 62.50 / 88.30 / 99.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 52.30 | 97.00 | 4170.4 | n/a |
| 100KB-media | open-cold | 22 | 65.80 / 102.80 / 312.80 | 0.06 / 0.00 / 0.00 / 0.00 | 16.86 / 29.26 | 102421 (text) | - | 32.80 | 213.00 | 3984.7 | n/a |
| 100KB-media | warm-switch | 22 | 42.40 / 51.20 / 54.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 35.10 | 50.00 | 5022.3 | n/a |
| 100KB-table | open-cold | 22 | 94.80 / 137.30 / 350.60 | 0.06 / 0.00 / 0.00 / 0.00 | 17.02 / 29.22 | 102951 (text) | - | 33.50 | 56.00 | 4450.5 | n/a |
| 100KB-table | warm-switch | 22 | 80.90 / 107.90 / 112.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 69.70 | 131.00 | 4386.9 | n/a |
| 500KB | open-cold | 22 | 69.20 / 130.50 / 297.50 | 0.14 / 0.00 / 0.00 / 0.00 | 15.55 / 40.02 | 513030 (text) | - | 30.60 | 196.00 | 6914.0 | n/a |
| 500KB | warm-switch | 22 | 51.60 / 68.20 / 92.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 44.30 | 70.00 | 0.0 | n/a |
| 1MB | open-cold | 22 | 111.20 / 126.70 / 363.50 | 1.87 / 0.00 / 0.00 / 0.00 | 27.93 / 47.84 | 1049780 (text) | - | 38.30 | 229.00 | 9361.7 | n/a |
| 1MB | warm-switch | 22 | 73.20 / 101.20 / 160.90 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 58.70 | 113.00 | -909.7 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1KB | open-cold | 2 | 313.00 | 313.00 | 0.00 | 0.00 |
| 10KB | open-cold | 2 | 323.00 | 323.00 | 0.00 | 0.00 |
| 10KB | warm-switch | 3 | 160.60 | 127.80 | 31.80 | 1.00 |
| 100KB | open-cold | 1 | 221.00 | 221.00 | 0.00 | 0.00 |
| 100KB | warm-switch | 10 | 620.50 | 458.00 | 157.70 | 4.80 |
| 100KB-math | open-cold | 2 | 133.00 | 133.00 | 0.00 | 0.00 |
| 100KB-math | warm-switch | 25 | 1778.60 | 1382.10 | 351.50 | 45.00 |
| 100KB-media | open-cold | 1 | 213.00 | 213.00 | 0.00 | 0.00 |
| 100KB-media | warm-switch | 0 | 50.00 | 50.00 | 0.00 | 0.00 |
| 100KB-table | open-cold | 5 | 272.50 | 213.40 | 56.30 | 2.80 |
| 100KB-table | warm-switch | 31 | 2853.00 | 2226.40 | 601.80 | 24.80 |
| 500KB | open-cold | 1 | 196.00 | 196.00 | 0.00 | 0.00 |
| 500KB | warm-switch | 3 | 202.10 | 125.50 | 74.90 | 1.70 |
| 1MB | open-cold | 14 | 1233.00 | 1086.30 | 139.20 | 7.50 |
| 1MB | warm-switch | 16 | 998.00 | 951.00 | 46.10 | 0.90 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 1KB | Browser | 82624 | 0.8 | n/a | 0.6 |
| 1KB | GPU | 82670 | 3.4 | n/a | 1.7 |
| 1KB | Utility | 82672 | 0.0 | n/a | 0.0 |
| 1KB | Tab | 82678 | -14.9 | n/a | 12.5 |
| 1KB | Utility | 82686 | -1.2 | n/a | 4.0 |
| 1KB | MainHeap | 82624 | 1.0 | 0.4 | 0.0 |
| 10KB | Browser | 82624 | -1.0 | n/a | 0.6 |
| 10KB | GPU | 82670 | 0.3 | n/a | 1.7 |
| 10KB | Utility | 82672 | 0.0 | n/a | 0.0 |
| 10KB | Tab | 82678 | 23.7 | n/a | 13.6 |
| 10KB | Utility | 82686 | -11.3 | n/a | 3.3 |
| 10KB | MainHeap | 82624 | -0.8 | -1.0 | 0.0 |
| 100KB | Browser | 82624 | 0.5 | n/a | 0.6 |
| 100KB | GPU | 82670 | 0.1 | n/a | 2.0 |
| 100KB | Utility | 82672 | 0.0 | n/a | 0.0 |
| 100KB | Tab | 82678 | 19.7 | n/a | 13.4 |
| 100KB | Utility | 82686 | -5.4 | n/a | 3.6 |
| 100KB | MainHeap | 82624 | 0.5 | 0.3 | 0.0 |
| 100KB-math | Browser | 82624 | 0.0 | n/a | 0.7 |
| 100KB-math | GPU | 82670 | 0.3 | n/a | 2.1 |
| 100KB-math | Utility | 82672 | -0.0 | n/a | 0.0 |
| 100KB-math | Tab | 82678 | -0.1 | n/a | 13.7 |
| 100KB-math | Utility | 82686 | 1.8 | n/a | 3.3 |
| 100KB-math | MainHeap | 82624 | 0.4 | -0.3 | 0.0 |
| 100KB-media | Browser | 82624 | -1.1 | n/a | 0.6 |
| 100KB-media | GPU | 82670 | 0.2 | n/a | 2.0 |
| 100KB-media | Utility | 82672 | -0.0 | n/a | 0.0 |
| 100KB-media | Tab | 82678 | -9.5 | n/a | 13.1 |
| 100KB-media | Utility | 82686 | -5.6 | n/a | 3.7 |
| 100KB-media | MainHeap | 82624 | -1.2 | 0.3 | 0.0 |
| 100KB-table | Browser | 82624 | -0.3 | n/a | 0.5 |
| 100KB-table | GPU | 82670 | 0.3 | n/a | 1.6 |
| 100KB-table | Utility | 82672 | 0.0 | n/a | 0.0 |
| 100KB-table | Tab | 82678 | 3.6 | n/a | 13.6 |
| 100KB-table | Utility | 82686 | -1.5 | n/a | 2.4 |
| 100KB-table | MainHeap | 82624 | -0.2 | -0.6 | 0.0 |
| 500KB | Browser | 82624 | 1.7 | n/a | 0.5 |
| 500KB | GPU | 82670 | 0.3 | n/a | 1.6 |
| 500KB | Utility | 82672 | 0.0 | n/a | 0.0 |
| 500KB | Tab | 82678 | 42.7 | n/a | 13.6 |
| 500KB | Utility | 82686 | 28.1 | n/a | 3.3 |
| 500KB | MainHeap | 82624 | 1.4 | 2.0 | 0.0 |
| 1MB | Browser | 82624 | 2.9 | n/a | 0.6 |
| 1MB | GPU | 82670 | -0.1 | n/a | 1.8 |
| 1MB | Utility | 82672 | 0.0 | n/a | 0.0 |
| 1MB | Tab | 82678 | -39.3 | n/a | 14.5 |
| 1MB | Utility | 82686 | -19.6 | n/a | 2.9 |
| 1MB | MainHeap | 82624 | 2.7 | 3.1 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 1KB:start | Browser | 82624 | 215.7 | n/a | 0.0 |
| 1KB:start | GPU | 82670 | 223.0 | n/a | 0.0 |
| 1KB:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 1KB:start | Tab | 82678 | 536.1 | n/a | 0.0 |
| 1KB:start | Utility | 82686 | 335.4 | n/a | 0.0 |
| 1KB:start | MainHeap | 82624 | 214.7 | 7.3 | 0.0 |
| 1KB:end | Browser | 82624 | 216.5 | n/a | 0.6 |
| 1KB:end | GPU | 82670 | 226.4 | n/a | 1.7 |
| 1KB:end | Utility | 82672 | 87.6 | n/a | 0.0 |
| 1KB:end | Tab | 82678 | 521.2 | n/a | 12.5 |
| 1KB:end | Utility | 82686 | 334.2 | n/a | 4.0 |
| 1KB:end | MainHeap | 82624 | 215.6 | 7.7 | 0.0 |
| 10KB:start | Browser | 82624 | 216.9 | n/a | 13.5 |
| 10KB:start | GPU | 82670 | 226.4 | n/a | 0.0 |
| 10KB:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 10KB:start | Tab | 82678 | 521.2 | n/a | 15.7 |
| 10KB:start | Utility | 82686 | 334.4 | n/a | 16.7 |
| 10KB:start | MainHeap | 82624 | 216.1 | 7.7 | 0.0 |
| 10KB:end | Browser | 82624 | 215.9 | n/a | 0.6 |
| 10KB:end | GPU | 82670 | 226.7 | n/a | 1.7 |
| 10KB:end | Utility | 82672 | 87.6 | n/a | 0.0 |
| 10KB:end | Tab | 82678 | 544.9 | n/a | 13.6 |
| 10KB:end | Utility | 82686 | 323.1 | n/a | 3.3 |
| 10KB:end | MainHeap | 82624 | 215.3 | 6.7 | 0.0 |
| 100KB:start | Browser | 82624 | 216.3 | n/a | 13.6 |
| 100KB:start | GPU | 82670 | 226.7 | n/a | 0.0 |
| 100KB:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 100KB:start | Tab | 82678 | 544.9 | n/a | 0.0 |
| 100KB:start | Utility | 82686 | 323.4 | n/a | 15.5 |
| 100KB:start | MainHeap | 82624 | 215.8 | 6.7 | 0.0 |
| 100KB:end | Browser | 82624 | 216.8 | n/a | 0.6 |
| 100KB:end | GPU | 82670 | 226.8 | n/a | 2.0 |
| 100KB:end | Utility | 82672 | 87.6 | n/a | 0.0 |
| 100KB:end | Tab | 82678 | 564.6 | n/a | 13.4 |
| 100KB:end | Utility | 82686 | 317.9 | n/a | 3.6 |
| 100KB:end | MainHeap | 82624 | 216.3 | 7.0 | 0.0 |
| 100KB-math:start | Browser | 82624 | 217.3 | n/a | 0.0 |
| 100KB-math:start | GPU | 82670 | 226.8 | n/a | 0.0 |
| 100KB-math:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 100KB-math:start | Tab | 82678 | 564.6 | n/a | 11.6 |
| 100KB-math:start | Utility | 82686 | 318.6 | n/a | 12.2 |
| 100KB-math:start | MainHeap | 82624 | 216.8 | 7.0 | 0.0 |
| 100KB-math:end | Browser | 82624 | 217.3 | n/a | 0.7 |
| 100KB-math:end | GPU | 82670 | 227.1 | n/a | 2.1 |
| 100KB-math:end | Utility | 82672 | 87.5 | n/a | 0.0 |
| 100KB-math:end | Tab | 82678 | 564.5 | n/a | 13.7 |
| 100KB-math:end | Utility | 82686 | 320.3 | n/a | 3.3 |
| 100KB-math:end | MainHeap | 82624 | 217.1 | 6.8 | 0.0 |
| 100KB-media:start | Browser | 82624 | 217.7 | n/a | 11.5 |
| 100KB-media:start | GPU | 82670 | 227.1 | n/a | 0.0 |
| 100KB-media:start | Utility | 82672 | 87.5 | n/a | 0.0 |
| 100KB-media:start | Tab | 82678 | 564.5 | n/a | 13.0 |
| 100KB-media:start | Utility | 82686 | 320.6 | n/a | 26.9 |
| 100KB-media:start | MainHeap | 82624 | 217.5 | 6.8 | 0.0 |
| 100KB-media:end | Browser | 82624 | 216.6 | n/a | 0.6 |
| 100KB-media:end | GPU | 82670 | 227.4 | n/a | 2.0 |
| 100KB-media:end | Utility | 82672 | 87.5 | n/a | 0.0 |
| 100KB-media:end | Tab | 82678 | 555.0 | n/a | 13.1 |
| 100KB-media:end | Utility | 82686 | 315.0 | n/a | 3.7 |
| 100KB-media:end | MainHeap | 82624 | 216.4 | 7.1 | 0.0 |
| 100KB-table:start | Browser | 82624 | 217.0 | n/a | 12.6 |
| 100KB-table:start | GPU | 82670 | 227.4 | n/a | 13.3 |
| 100KB-table:start | Utility | 82672 | 87.5 | n/a | 0.0 |
| 100KB-table:start | Tab | 82678 | 555.0 | n/a | 0.0 |
| 100KB-table:start | Utility | 82686 | 315.3 | n/a | 15.5 |
| 100KB-table:start | MainHeap | 82624 | 216.7 | 7.1 | 0.0 |
| 100KB-table:end | Browser | 82624 | 216.7 | n/a | 0.5 |
| 100KB-table:end | GPU | 82670 | 227.6 | n/a | 1.6 |
| 100KB-table:end | Utility | 82672 | 87.5 | n/a | 0.0 |
| 100KB-table:end | Tab | 82678 | 558.6 | n/a | 13.6 |
| 100KB-table:end | Utility | 82686 | 313.7 | n/a | 2.4 |
| 100KB-table:end | MainHeap | 82624 | 216.5 | 6.4 | 0.0 |
| 500KB:start | Browser | 82624 | 217.1 | n/a | 11.0 |
| 500KB:start | GPU | 82670 | 227.6 | n/a | 0.0 |
| 500KB:start | Utility | 82672 | 87.5 | n/a | 0.0 |
| 500KB:start | Tab | 82678 | 558.6 | n/a | 12.6 |
| 500KB:start | Utility | 82686 | 313.8 | n/a | 0.0 |
| 500KB:start | MainHeap | 82624 | 217.0 | 6.4 | 0.0 |
| 500KB:end | Browser | 82624 | 218.8 | n/a | 0.5 |
| 500KB:end | GPU | 82670 | 227.9 | n/a | 1.6 |
| 500KB:end | Utility | 82672 | 87.5 | n/a | 0.0 |
| 500KB:end | Tab | 82678 | 601.4 | n/a | 13.6 |
| 500KB:end | Utility | 82686 | 341.9 | n/a | 3.3 |
| 500KB:end | MainHeap | 82624 | 218.4 | 8.4 | 0.0 |
| 1MB:start | Browser | 82624 | 219.2 | n/a | 24.2 |
| 1MB:start | GPU | 82670 | 227.9 | n/a | 0.0 |
| 1MB:start | Utility | 82672 | 87.5 | n/a | 0.0 |
| 1MB:start | Tab | 82678 | 601.4 | n/a | 0.0 |
| 1MB:start | Utility | 82686 | 341.9 | n/a | 0.0 |
| 1MB:start | MainHeap | 82624 | 218.7 | 8.5 | 0.0 |
| run-end | Browser | 82624 | 222.1 | n/a | 0.6 |
| run-end | GPU | 82670 | 227.8 | n/a | 1.8 |
| run-end | Utility | 82672 | 87.5 | n/a | 0.0 |
| run-end | Tab | 82678 | 562.1 | n/a | 14.5 |
| run-end | Utility | 82686 | 322.2 | n/a | 2.9 |
| run-end | MainHeap | 82624 | 221.4 | 11.5 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 1KB | open-cold | 0 | 169.20 | - | react 33.9ms ×18 → panes 23.4, dock-left 9.1, dock-right 1.4 | script 121.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 1 | 54.30 | - | react 10.5ms ×8 → panes 6.1, dock-left 3.0, dock-right 1.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 2 | 59.10 | - | react 11.2ms ×8 → panes 6.0, dock-left 3.1, dock-right 2.1 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 3 | 55.60 | - | react 9.8ms ×7 → panes 6.1, dock-left 3.2, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 4 | 60.40 | - | react 11.1ms ×7 → panes 6.8, dock-left 3.8, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 5 | 63.20 | - | react 10.7ms ×7 → panes 6.4, dock-left 3.7, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 6 | 39.80 | - | react 7.4ms ×7 → panes 4.4, dock-left 2.7, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 7 | 42.50 | - | react 8.4ms ×10 → panes 5.5, dock-left 2.4, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 8 | 41.50 | - | react 6.9ms ×7 → panes 4.2, dock-left 2.2, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 9 | 245.70 | - | react 7.6ms ×8 → panes 4.7, dock-left 2.6, dock-right 0.3 | script 192.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 10 | 48.80 | - | react 7.9ms ×7 → panes 4.3, dock-left 3.0, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 11 | 72.10 | - | react 12.4ms ×7 → panes 7.2, dock-left 4.3, dock-right 0.9 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 12 | 67.00 | - | react 10.0ms ×7 → panes 5.9, dock-left 3.5, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 13 | 67.60 | - | react 10.6ms ×7 → panes 6.1, dock-left 3.8, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 14 | 44.90 | - | react 8.0ms ×7 → panes 4.9, dock-left 2.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 15 | 57.60 | - | react 9.9ms ×10 → panes 6.3, dock-left 3.1, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 16 | 60.60 | - | react 9.6ms ×7 → panes 5.6, dock-left 3.4, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 17 | 43.80 | - | react 8.5ms ×7 → panes 5.3, dock-left 2.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 18 | 44.20 | - | react 7.7ms ×7 → panes 4.3, dock-left 2.9, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 19 | 43.60 | - | react 8.0ms ×7 → panes 4.8, dock-left 2.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 20 | 41.70 | - | react 6.9ms ×7 → panes 4.1, dock-left 2.4, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | open-cold | 21 | 40.20 | - | react 6.5ms ×7 → panes 3.8, dock-left 2.2, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=28, widgets=2, eqMisses=0, toDom=1, measures=0 |
| 1KB | warm-switch | 0 | 38.40 | - | react 5.4ms ×7 → panes 3.2, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 1 | 42.30 | - | react 5.5ms ×7 → panes 3.3, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 2 | 33.00 | - | react 5.9ms ×6 → panes 3.5, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 3 | 43.70 | - | react 6.7ms ×7 → panes 4.0, dock-left 2.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 4 | 36.40 | - | react 5.7ms ×7 → panes 3.5, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 5 | 33.00 | - | react 5.0ms ×7 → panes 3.0, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 6 | 40.90 | - | react 5.8ms ×7 → panes 3.5, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 7 | 41.50 | - | react 5.9ms ×7 → panes 3.4, dock-left 2.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 8 | 54.00 | - | react 7.9ms ×7 → panes 4.1, dock-left 3.7, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 9 | 43.80 | - | react 6.0ms ×7 → panes 3.7, dock-left 2.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 10 | 48.30 | - | react 7.7ms ×7 → panes 4.5, dock-left 3.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 11 | 47.40 | - | react 6.8ms ×7 → panes 4.3, dock-left 2.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 12 | 53.30 | - | react 11.2ms ×12 → panes 5.6, dock-left 5.4, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 13 | 37.80 | - | react 5.7ms ×7 → panes 3.5, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 14 | 41.90 | - | react 6.1ms ×7 → panes 3.4, dock-left 2.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 15 | 48.60 | - | react 6.9ms ×7 → panes 4.2, dock-left 2.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 16 | 54.50 | - | react 5.8ms ×7 → panes 3.4, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 17 | 35.30 | - | react 5.0ms ×7 → panes 3.0, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 18 | 36.40 | - | react 5.1ms ×7 → panes 3.3, dock-left 1.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 19 | 37.60 | - | react 5.5ms ×7 → panes 3.4, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 20 | 45.40 | - | react 5.8ms ×7 → panes 3.6, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1KB | warm-switch | 21 | 49.80 | - | react 8.0ms ×7 → panes 4.7, dock-left 3.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | open-cold | 22 | 406.40 | - | react 24.5ms ×14 → panes 15.3, dock-left 7.7, dock-right 1.5 | script 323.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 23 | 69.30 | - | react 11.5ms ×7 → panes 8.5, dock-left 2.6, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 24 | 98.70 | - | react 9.5ms ×8 → panes 5.0, dock-left 3.0, dock-right 1.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 25 | 56.10 | - | react 8.5ms ×10 → panes 5.7, dock-left 2.4, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 26 | 60.90 | - | react 7.9ms ×7 → panes 4.9, dock-left 2.6, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 27 | 62.40 | - | react 8.4ms ×7 → panes 5.7, dock-left 2.3, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 28 | 51.80 | - | react 8.9ms ×7 → panes 6.1, dock-left 2.3, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 29 | 49.00 | - | react 7.1ms ×7 → panes 3.9, dock-left 2.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 30 | 53.50 | - | react 7.7ms ×7 → panes 4.7, dock-left 2.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 31 | 53.50 | - | react 7.8ms ×7 → panes 4.5, dock-left 2.9, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 32 | 52.00 | - | react 7.2ms ×7 → panes 4.2, dock-left 2.5, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 33 | 47.90 | - | react 7.6ms ×10 → panes 4.5, dock-left 2.5, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 34 | 50.20 | - | react 6.9ms ×7 → panes 4.2, dock-left 2.3, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 35 | 62.80 | - | react 8.5ms ×7 → panes 4.9, dock-left 3.1, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 36 | 51.50 | - | react 7.5ms ×7 → panes 4.6, dock-left 2.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 37 | 50.30 | - | react 7.7ms ×7 → panes 4.5, dock-left 2.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 38 | 47.30 | - | react 7.4ms ×7 → panes 4.1, dock-left 2.8, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 39 | 47.50 | - | react 7.0ms ×7 → panes 4.1, dock-left 2.5, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 40 | 48.20 | - | react 7.5ms ×7 → panes 4.1, dock-left 2.9, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 41 | 44.60 | - | react 6.5ms ×7 → panes 4.2, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 42 | 50.20 | - | react 8.1ms ×7 → panes 5.2, dock-left 2.5, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | open-cold | 43 | 63.10 | - | react 9.5ms ×10 → panes 6.0, dock-left 3.0, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 10KB | warm-switch | 0 | 39.40 | - | react 6.1ms ×7 → panes 3.7, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 1 | 45.00 | - | react 6.1ms ×7 → panes 3.7, dock-left 2.2, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 2 | 55.50 | - | react 20.3ms ×6 → panes 16.8, dock-left 3.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 3 | 49.00 | - | react 7.4ms ×7 → panes 4.2, dock-left 3.0, dock-right 0.2 | script 72.8ms / layout 31.8ms / paint 1.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 4 | 44.90 | - | react 7.3ms ×7 → panes 4.2, dock-left 2.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 5 | 50.70 | - | react 7.1ms ×7 → panes 4.4, dock-left 2.6, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 6 | 48.70 | - | react 6.9ms ×7 → panes 4.2, dock-left 2.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 7 | 53.50 | - | react 7.9ms ×7 → panes 4.6, dock-left 3.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 8 | 58.00 | - | react 7.9ms ×7 → panes 4.5, dock-left 3.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 9 | 48.10 | - | react 6.8ms ×7 → panes 4.1, dock-left 2.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 10 | 53.70 | - | react 10.6ms ×12 → dock-left 5.3, panes 5.2, dock-right 0.1 | script 55.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 11 | 47.30 | - | react 7.5ms ×7 → panes 4.1, dock-left 3.2, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 12 | 47.80 | - | react 6.9ms ×7 → panes 4.1, dock-left 2.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 13 | 45.60 | - | react 6.6ms ×7 → panes 4.0, dock-left 2.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 14 | 47.90 | - | react 6.8ms ×7 → panes 4.0, dock-left 2.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 15 | 66.80 | - | react 7.6ms ×7 → panes 4.2, dock-left 3.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 16 | 41.70 | - | react 5.7ms ×7 → panes 3.3, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 17 | 40.90 | - | react 5.9ms ×7 → panes 3.4, dock-left 2.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 18 | 36.50 | - | react 5.6ms ×7 → panes 3.4, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 19 | 42.60 | - | react 5.9ms ×7 → panes 3.2, dock-left 2.5, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 20 | 43.20 | - | react 6.3ms ×7 → panes 3.9, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 10KB | warm-switch | 21 | 51.80 | - | react 6.2ms ×7 → panes 3.8, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | open-cold | 44 | 73.00 | - | react 9.8ms ×14 → panes 6.2, dock-left 2.9, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 45 | 65.00 | - | react 9.0ms ×8 → panes 4.5, dock-left 3.0, dock-right 1.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 46 | 70.50 | - | react 9.3ms ×7 → panes 5.2, dock-left 3.4, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 47 | 328.70 | - | react 18.6ms ×10 → dock-left 11.7, panes 6.2, dock-right 0.7 | script 221.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=119, widgets=12, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 48 | 56.70 | - | react 8.7ms ×7 → panes 4.9, dock-left 3.3, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 49 | 51.80 | - | react 7.0ms ×7 → panes 3.8, dock-left 2.9, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 50 | 56.00 | - | react 7.8ms ×7 → panes 4.0, dock-left 3.2, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 51 | 63.80 | - | react 11.0ms ×10 → panes 6.6, dock-left 3.8, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 52 | 64.60 | - | react 7.8ms ×7 → panes 4.6, dock-left 2.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 53 | 63.90 | - | react 8.9ms ×7 → panes 5.1, dock-left 3.2, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 54 | 66.20 | - | react 9.1ms ×7 → panes 5.1, dock-left 3.6, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 55 | 53.50 | - | react 7.5ms ×7 → panes 4.3, dock-left 2.5, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 56 | 50.90 | - | react 7.1ms ×7 → panes 4.3, dock-left 2.4, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 57 | 45.30 | - | react 6.5ms ×7 → panes 3.9, dock-left 2.2, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 58 | 45.40 | - | react 7.3ms ×10 → panes 4.6, dock-left 2.3, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 59 | 43.40 | - | react 6.1ms ×7 → panes 3.4, dock-left 2.4, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 60 | 49.50 | - | react 12.9ms ×7 → panes 9.9, dock-left 2.8, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 61 | 42.90 | - | react 5.9ms ×7 → panes 3.5, dock-left 2.1, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 62 | 43.90 | - | react 6.7ms ×7 → panes 3.8, dock-left 2.5, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 63 | 43.30 | - | react 6.1ms ×7 → panes 3.7, dock-left 2.1, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 64 | 52.00 | - | react 7.2ms ×7 → panes 4.0, dock-left 3.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | open-cold | 65 | 45.30 | - | react 7.0ms ×7 → panes 4.1, dock-left 2.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 100KB | warm-switch | 0 | 32.70 | - | react 5.1ms ×7 → panes 3.1, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 1 | 42.00 | - | react 5.4ms ×7 → panes 3.1, dock-left 2.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 2 | 37.20 | - | react 6.0ms ×6 → panes 3.6, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 3 | 45.40 | - | react 6.2ms ×7 → panes 3.6, dock-left 2.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 4 | 57.70 | - | react 6.5ms ×7 → panes 3.3, dock-left 3.1, dock-right 0.1 | script 51.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 5 | 56.00 | - | react 7.8ms ×7 → panes 4.7, dock-left 3.1, dock-right 0.0 | script 49.2ms / layout 78.8ms / paint 2.2ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 6 | 51.40 | - | react 7.2ms ×7 → panes 4.2, dock-left 2.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 7 | 57.40 | - | react 7.6ms ×7 → panes 4.6, dock-left 2.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 8 | 63.90 | - | react 7.2ms ×7 → panes 4.2, dock-left 2.9, dock-right 0.1 | script 51.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 9 | 103.20 | - | react 7.7ms ×7 → panes 4.4, dock-left 3.3, dock-right 0.0 | script 119.2ms / layout 42.4ms / paint 1.2ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 10 | 56.20 | - | react 9.8ms ×12 → dock-left 5.1, panes 4.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 11 | 54.40 | - | react 7.1ms ×7 → panes 4.0, dock-left 3.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 12 | 57.10 | - | react 7.5ms ×7 → panes 4.3, dock-left 3.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 13 | 51.10 | - | react 7.3ms ×7 → panes 4.2, dock-left 3.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 14 | 58.30 | - | react 7.2ms ×7 → panes 4.1, dock-left 3.0, dock-right 0.1 | script 53.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 15 | 53.60 | - | react 7.5ms ×7 → panes 4.1, dock-left 3.4, dock-right 0.0 | script 53.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 16 | 56.20 | - | react 6.9ms ×7 → panes 3.9, dock-left 2.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 17 | 55.90 | - | react 6.9ms ×7 → panes 4.4, dock-left 2.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 18 | 48.90 | - | react 5.8ms ×7 → panes 3.7, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 19 | 42.60 | - | react 5.3ms ×7 → panes 3.1, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 20 | 67.10 | - | react 7.3ms ×7 → panes 4.5, dock-left 2.8, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB | warm-switch | 21 | 68.60 | - | react 12.3ms ×12 → dock-left 6.1, panes 5.9, dock-right 0.3 | script 81.6ms / layout 36.5ms / paint 1.4ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 100KB-math | open-cold | 66 | 96.10 | - | react 15.8ms ×18 → panes 7.3, dock-right 4.7, dock-left 3.8 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 67 | 119.60 | - | react 10.3ms ×7 → panes 6.1, dock-left 3.6, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 68 | 144.00 | - | react 9.3ms ×7 → panes 5.3, dock-left 3.4, dock-right 0.6 | script 133.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 69 | 73.50 | - | react 10.2ms ×7 → panes 5.9, dock-left 3.8, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 70 | 80.20 | - | react 8.9ms ×7 → panes 5.2, dock-left 3.3, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 71 | 91.30 | - | react 9.9ms ×10 → panes 6.1, dock-left 3.2, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 72 | 82.20 | - | react 9.3ms ×7 → panes 5.5, dock-left 3.2, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 73 | 84.00 | - | react 10.0ms ×7 → panes 5.9, dock-left 3.6, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 74 | 86.50 | - | react 9.8ms ×7 → panes 5.6, dock-left 3.6, dock-right 0.6 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 75 | 67.10 | - | react 7.9ms ×7 → panes 4.7, dock-left 2.8, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 76 | 82.20 | - | react 9.0ms ×7 → panes 5.4, dock-left 3.1, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 77 | 76.00 | - | react 13.9ms ×10 → panes 9.8, dock-left 3.1, dock-right 1.0 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 78 | 75.30 | - | react 7.8ms ×7 → panes 4.7, dock-left 2.7, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 79 | 84.40 | - | react 13.1ms ×7 → panes 9.5, dock-left 3.2, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 80 | 76.20 | - | react 8.9ms ×7 → panes 5.6, dock-left 3.0, dock-right 0.3 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 81 | 79.20 | - | react 9.6ms ×7 → panes 5.4, dock-left 3.5, dock-right 0.7 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 82 | 68.40 | - | react 9.4ms ×7 → panes 5.4, dock-left 3.3, dock-right 0.7 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 83 | 76.90 | - | react 6.8ms ×7 → panes 3.8, dock-left 2.5, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 84 | 75.40 | - | react 12.9ms ×10 → panes 6.6, dock-left 5.6, dock-right 0.7 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 85 | 64.30 | - | react 7.0ms ×7 → panes 4.4, dock-left 2.2, dock-right 0.4 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 86 | 85.90 | - | react 10.1ms ×7 → panes 6.6, dock-left 3.0, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | open-cold | 87 | 74.70 | - | react 9.4ms ×7 → panes 5.7, dock-left 3.2, dock-right 0.5 | n/a | profile=math-physics-storm, ranges=51, widgets=5, eqMisses=0, toDom=2, measures=0 |
| 100KB-math | warm-switch | 0 | 53.10 | - | react 5.6ms ×7 → panes 3.4, dock-left 2.2, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 1 | 66.90 | - | react 6.4ms ×7 → panes 3.7, dock-left 2.6, dock-right 0.1 | script 66.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 2 | 47.70 | - | react 5.4ms ×6 → panes 3.0, dock-left 2.3, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 3 | 76.60 | - | react 7.4ms ×7 → panes 4.3, dock-left 3.0, dock-right 0.1 | script 81.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 4 | 79.20 | - | react 13.8ms ×7 → dock-left 10.1, panes 3.7, dock-right 0.0 | script 104.2ms / layout 60.6ms / paint 6.5ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 5 | 66.50 | - | react 5.9ms ×7 → panes 3.8, dock-left 2.1, dock-right 0.0 | script 66.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 6 | 56.90 | - | react 5.1ms ×7 → panes 3.0, dock-left 2.1, dock-right 0.0 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 7 | 74.70 | - | react 5.9ms ×7 → panes 3.7, dock-left 2.2, dock-right 0.0 | script 93.3ms / layout 38.0ms / paint 5.1ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 8 | 88.30 | - | react 10.1ms ×12 → dock-left 5.1, panes 4.9, dock-right 0.1 | script 109.4ms / layout 42.3ms / paint 5.8ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 9 | 74.10 | - | react 6.1ms ×7 → panes 3.8, dock-left 2.3, dock-right 0.0 | script 102.2ms / layout 50.7ms / paint 6.5ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 10 | 57.40 | - | react 5.6ms ×7 → panes 3.7, dock-left 1.9, dock-right 0.0 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 11 | 58.30 | - | react 5.9ms ×7 → panes 3.4, dock-left 2.4, dock-right 0.1 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 12 | 57.60 | - | react 6.1ms ×7 → panes 3.5, dock-left 2.5, dock-right 0.1 | script 60.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 13 | 59.50 | - | react 5.2ms ×7 → panes 3.0, dock-left 2.1, dock-right 0.1 | script 90.3ms / layout 42.9ms / paint 5.4ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 14 | 60.00 | - | react 6.1ms ×7 → panes 3.6, dock-left 2.5, dock-right 0.0 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 15 | 99.60 | - | react 9.8ms ×7 → panes 5.8, dock-left 3.7, dock-right 0.3 | script 130.8ms / layout 39.4ms / paint 5.3ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 16 | 62.50 | - | react 9.1ms ×12 → panes 4.8, dock-left 4.3, dock-right 0.0 | script 62.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 17 | 65.00 | - | react 6.0ms ×7 → panes 3.5, dock-left 2.4, dock-right 0.1 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 18 | 71.90 | - | react 5.6ms ×7 → panes 3.5, dock-left 2.1, dock-right 0.0 | script 88.4ms / layout 40.3ms / paint 5.1ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 19 | 79.80 | - | react 6.7ms ×7 → panes 4.3, dock-left 2.3, dock-right 0.1 | script 104.5ms / layout 37.3ms / paint 5.3ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 20 | 50.20 | - | react 6.0ms ×7 → panes 3.5, dock-left 2.3, dock-right 0.2 | n/a | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-math | warm-switch | 21 | 57.50 | - | react 6.3ms ×7 → panes 3.8, dock-left 2.4, dock-right 0.1 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=math-physics-storm, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | open-cold | 88 | 102.80 | - | react 14.7ms ×14 → panes 9.5, dock-left 4.4, dock-right 0.8 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 89 | 56.50 | - | react 6.7ms ×7 → panes 4.0, dock-left 2.4, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 90 | 73.00 | - | react 8.1ms ×8 → panes 4.0, dock-left 2.4, dock-right 1.7 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 91 | 312.80 | - | react 17.1ms ×10 → dock-left 10.3, panes 5.9, dock-right 0.9 | script 213.0ms / layout 0.0ms / paint 0.0ms | profile=asset-media-heavy, ranges=126, widgets=14, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 92 | 75.90 | - | react 10.2ms ×7 → panes 5.9, dock-left 3.7, dock-right 0.6 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 93 | 79.10 | - | react 9.6ms ×7 → panes 5.7, dock-left 3.4, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 94 | 77.30 | - | react 11.3ms ×10 → panes 7.1, dock-left 3.6, dock-right 0.6 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 95 | 77.50 | - | react 10.4ms ×7 → panes 6.1, dock-left 3.7, dock-right 0.6 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 96 | 71.70 | - | react 9.2ms ×7 → panes 5.3, dock-left 3.3, dock-right 0.6 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 97 | 65.80 | - | react 8.7ms ×7 → panes 5.3, dock-left 3.0, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 98 | 79.20 | - | react 10.8ms ×7 → panes 6.9, dock-left 3.5, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 99 | 71.40 | - | react 10.3ms ×10 → panes 6.4, dock-left 3.3, dock-right 0.6 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 100 | 58.20 | - | react 8.7ms ×7 → panes 5.0, dock-left 3.2, dock-right 0.5 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 101 | 50.90 | - | react 6.3ms ×7 → panes 3.9, dock-left 2.0, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 102 | 51.70 | - | react 7.9ms ×7 → dock-left 3.9, panes 3.6, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 103 | 51.80 | - | react 7.8ms ×7 → panes 4.8, dock-left 2.7, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 104 | 48.40 | - | react 6.0ms ×7 → panes 3.5, dock-left 2.2, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 105 | 55.30 | - | react 7.1ms ×7 → panes 4.1, dock-left 2.7, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 106 | 52.10 | - | react 7.1ms ×7 → panes 4.3, dock-left 2.5, dock-right 0.3 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 107 | 59.90 | - | react 6.8ms ×7 → panes 4.0, dock-left 2.4, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 108 | 69.30 | - | react 11.0ms ×10 → panes 7.1, dock-left 3.5, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | open-cold | 109 | 58.60 | - | react 7.9ms ×7 → panes 4.8, dock-left 2.7, dock-right 0.4 | n/a | profile=asset-media-heavy, ranges=102, widgets=12, eqMisses=0, toDom=2, measures=0 |
| 100KB-media | warm-switch | 0 | 42.00 | - | react 5.6ms ×7 → panes 3.7, dock-left 1.9, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 1 | 40.70 | - | react 5.5ms ×7 → panes 3.2, dock-left 2.3, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 2 | 39.10 | - | react 5.5ms ×7 → panes 3.3, dock-left 2.1, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 3 | 45.00 | - | react 5.5ms ×7 → panes 3.1, dock-left 2.3, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 4 | 54.70 | - | react 6.1ms ×7 → panes 3.5, dock-left 2.5, dock-right 0.1 | script 50.0ms / layout 0.0ms / paint 0.0ms | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 5 | 48.20 | - | react 6.2ms ×7 → panes 3.5, dock-left 2.7, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 6 | 51.20 | - | react 6.5ms ×7 → panes 3.7, dock-left 2.7, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 7 | 45.60 | - | react 5.8ms ×7 → panes 3.4, dock-left 2.3, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 8 | 46.00 | - | react 6.1ms ×7 → panes 3.3, dock-left 2.7, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 9 | 47.90 | - | react 5.5ms ×7 → panes 3.1, dock-left 2.3, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 10 | 47.60 | - | react 5.6ms ×7 → panes 3.4, dock-left 2.2, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 11 | 49.60 | - | react 8.0ms ×12 → dock-left 4.1, panes 3.8, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 12 | 42.30 | - | react 4.6ms ×7 → panes 2.7, dock-left 1.8, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 13 | 39.70 | - | react 4.9ms ×7 → panes 2.8, dock-left 2.0, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 14 | 47.50 | - | react 4.9ms ×7 → panes 2.9, dock-left 2.0, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 15 | 39.40 | - | react 4.9ms ×7 → panes 2.9, dock-left 2.0, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 16 | 41.40 | - | react 5.6ms ×7 → panes 3.3, dock-left 2.3, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 17 | 42.40 | - | react 4.6ms ×7 → panes 2.6, dock-left 2.0, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 18 | 42.60 | - | react 5.3ms ×7 → panes 3.2, dock-left 2.1, dock-right 0.0 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 19 | 38.70 | - | react 4.8ms ×7 → panes 2.9, dock-left 1.8, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 20 | 39.30 | - | react 5.7ms ×7 → panes 3.5, dock-left 2.1, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-media | warm-switch | 21 | 37.60 | - | react 5.3ms ×7 → panes 3.0, dock-left 2.2, dock-right 0.1 | n/a | profile=asset-media-heavy, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | open-cold | 110 | 137.30 | - | react 14.4ms ×18 → panes 6.3, dock-right 5.0, dock-left 3.1 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 111 | 350.60 | - | react 20.9ms ×10 → panes 10.8, dock-left 9.3, dock-right 0.8 | n/a | profile=table-callout-dense, ranges=207, widgets=11, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 112 | 100.20 | - | react 8.5ms ×7 → panes 5.1, dock-left 3.0, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 113 | 81.80 | - | react 9.6ms ×7 → panes 6.4, dock-left 2.9, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 114 | 110.10 | - | react 13.0ms ×10 → panes 8.7, dock-left 3.4, dock-right 0.9 | script 103.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 115 | 81.90 | - | react 6.7ms ×7 → panes 3.7, dock-left 2.5, dock-right 0.5 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 116 | 97.70 | - | react 9.1ms ×7 → panes 5.2, dock-left 3.5, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 117 | 103.70 | - | react 8.6ms ×7 → panes 5.0, dock-left 3.2, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 118 | 100.90 | - | react 9.3ms ×7 → panes 5.5, dock-left 3.3, dock-right 0.5 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 119 | 106.50 | - | react 10.2ms ×10 → panes 6.6, dock-left 3.0, dock-right 0.6 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 120 | 102.70 | - | react 9.1ms ×7 → panes 5.3, dock-left 3.3, dock-right 0.5 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 121 | 82.10 | - | react 7.9ms ×7 → panes 4.5, dock-left 2.9, dock-right 0.5 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 122 | 98.80 | - | react 7.6ms ×7 → panes 4.6, dock-left 2.7, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 123 | 94.80 | - | react 9.0ms ×7 → panes 5.3, dock-left 3.3, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 124 | 91.70 | - | react 8.6ms ×7 → panes 5.0, dock-left 3.3, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 125 | 115.00 | - | react 12.3ms ×10 → panes 7.7, dock-left 4.0, dock-right 0.6 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 126 | 86.90 | - | react 6.7ms ×7 → panes 3.5, dock-left 2.6, dock-right 0.6 | script 54.4ms / layout 56.3ms / paint 2.8ms | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 127 | 91.00 | - | react 7.9ms ×7 → panes 4.7, dock-left 2.9, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 128 | 85.50 | - | react 7.6ms ×7 → panes 4.5, dock-left 2.8, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 129 | 84.70 | - | react 7.1ms ×7 → panes 4.4, dock-left 2.3, dock-right 0.4 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 130 | 85.10 | - | react 7.2ms ×7 → panes 4.2, dock-left 2.7, dock-right 0.3 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | open-cold | 131 | 75.80 | - | react 6.2ms ×7 → panes 3.6, dock-left 2.4, dock-right 0.2 | n/a | profile=table-callout-dense, ranges=61, widgets=3, eqMisses=0, toDom=2, measures=0 |
| 100KB-table | warm-switch | 0 | 76.80 | - | react 5.8ms ×7 → panes 3.1, dock-left 2.6, dock-right 0.1 | script 67.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 1 | 84.20 | - | react 5.3ms ×7 → panes 3.1, dock-left 2.1, dock-right 0.1 | script 73.8ms / layout 52.5ms / paint 2.8ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 2 | 57.70 | - | react 4.7ms ×6 → panes 2.7, dock-left 2.0, dock-right 0.0 | n/a | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 3 | 81.10 | - | react 5.5ms ×7 → panes 3.3, dock-left 2.1, dock-right 0.1 | script 174.9ms / layout 6.6ms / paint 0.4ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 4 | 84.70 | - | react 5.7ms ×7 → panes 3.3, dock-left 2.4, dock-right 0.0 | script 77.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 5 | 104.40 | - | react 6.4ms ×7 → panes 3.7, dock-left 2.6, dock-right 0.1 | script 88.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 6 | 101.50 | - | react 12.6ms ×12 → panes 6.5, dock-left 6.0, dock-right 0.1 | script 97.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 7 | 112.10 | - | react 7.3ms ×7 → panes 4.3, dock-left 3.0, dock-right 0.0 | script 103.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 8 | 100.20 | - | react 6.5ms ×7 → panes 3.6, dock-left 2.8, dock-right 0.1 | script 156.4ms / layout 82.6ms / paint 3.6ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 9 | 95.90 | - | react 9.3ms ×7 → panes 6.6, dock-left 2.7, dock-right 0.0 | script 194.4ms / layout 69.7ms / paint 3.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 10 | 95.60 | - | react 5.8ms ×7 → panes 3.5, dock-left 2.3, dock-right 0.0 | script 162.4ms / layout 117.5ms / paint 2.3ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 11 | 71.20 | - | react 4.8ms ×7 → panes 2.8, dock-left 1.9, dock-right 0.1 | script 62.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 12 | 80.90 | - | react 8.2ms ×12 → dock-left 4.4, panes 3.8, dock-right 0.0 | script 75.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 13 | 80.90 | - | react 4.9ms ×7 → panes 2.7, dock-left 2.2, dock-right 0.0 | script 117.9ms / layout 60.8ms / paint 2.5ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 14 | 71.40 | - | react 4.9ms ×7 → panes 2.9, dock-left 2.0, dock-right 0.0 | script 64.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 15 | 90.40 | - | react 5.9ms ×7 → panes 3.3, dock-left 2.6, dock-right 0.0 | script 121.0ms / layout 51.0ms / paint 2.5ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 16 | 79.90 | - | react 5.4ms ×7 → panes 3.3, dock-left 2.0, dock-right 0.1 | script 77.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 17 | 107.90 | - | react 6.8ms ×7 → panes 3.8, dock-left 3.0, dock-right 0.0 | script 96.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 18 | 69.10 | - | react 4.8ms ×7 → panes 2.8, dock-left 1.9, dock-right 0.1 | script 67.0ms / layout 0.0ms / paint 0.0ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 19 | 75.10 | - | react 8.2ms ×12 → dock-left 4.1, panes 4.0, dock-right 0.1 | script 131.9ms / layout 54.5ms / paint 2.5ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 20 | 74.20 | - | react 4.7ms ×7 → panes 2.8, dock-left 1.9, dock-right 0.0 | script 108.8ms / layout 56.2ms / paint 2.6ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 100KB-table | warm-switch | 21 | 74.10 | - | react 5.0ms ×7 → panes 2.9, dock-left 2.0, dock-right 0.1 | script 111.9ms / layout 50.4ms / paint 2.6ms | profile=table-callout-dense, ranges=0, widgets=0, eqMisses=0, toDom=2 |
| 500KB | open-cold | 132 | 94.20 | - | react 10.3ms ×14 → panes 6.1, dock-left 3.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 133 | 130.50 | - | react 12.4ms ×8 → panes 6.0, dock-left 3.9, dock-right 2.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 134 | 91.10 | - | react 8.5ms ×7 → panes 5.0, dock-left 3.1, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 135 | 96.20 | - | react 8.7ms ×7 → panes 5.3, dock-left 3.1, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 136 | 80.60 | - | react 8.5ms ×7 → panes 4.9, dock-left 3.1, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 137 | 74.10 | - | react 7.7ms ×10 → panes 4.7, dock-left 2.4, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 138 | 74.10 | - | react 8.9ms ×7 → panes 5.4, dock-left 3.1, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 139 | 65.90 | - | react 6.7ms ×7 → panes 3.6, dock-left 2.7, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 140 | 69.40 | - | react 7.6ms ×7 → panes 4.7, dock-left 2.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 141 | 297.50 | - | react 10.5ms ×8 → panes 7.3, dock-left 3.0, dock-right 0.2 | script 196.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 142 | 60.00 | - | react 5.8ms ×7 → panes 3.7, dock-left 1.9, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 143 | 78.70 | - | react 7.7ms ×7 → panes 4.5, dock-left 2.8, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 144 | 89.70 | - | react 8.8ms ×10 → panes 5.5, dock-left 2.7, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 145 | 69.20 | - | react 8.1ms ×7 → panes 4.7, dock-left 3.0, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 146 | 55.40 | - | react 6.1ms ×7 → panes 3.5, dock-left 2.3, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 147 | 55.50 | - | react 6.3ms ×7 → panes 3.7, dock-left 2.5, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 148 | 61.70 | - | react 7.1ms ×7 → panes 4.2, dock-left 2.6, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 149 | 58.70 | - | react 5.9ms ×7 → panes 3.6, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 150 | 54.10 | - | react 6.8ms ×7 → panes 4.0, dock-left 2.6, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 151 | 56.20 | - | react 6.8ms ×7 → panes 4.0, dock-left 2.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 152 | 66.00 | - | react 6.7ms ×7 → panes 4.0, dock-left 2.3, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | open-cold | 153 | 63.70 | - | react 8.3ms ×10 → panes 5.1, dock-left 2.6, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 500KB | warm-switch | 0 | 41.90 | - | react 5.0ms ×7 → panes 2.6, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 1 | 43.70 | - | react 5.0ms ×7 → panes 2.7, dock-left 2.3, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 2 | 36.40 | - | react 4.9ms ×6 → panes 2.7, dock-left 2.0, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 3 | 44.80 | - | react 5.1ms ×7 → panes 3.1, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 4 | 44.20 | - | react 4.9ms ×7 → panes 2.9, dock-left 1.9, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 5 | 92.60 | - | react 8.3ms ×7 → panes 4.6, dock-left 3.7, dock-right 0.0 | script 97.6ms / layout 37.7ms / paint 0.9ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 6 | 51.60 | - | react 5.2ms ×7 → panes 3.0, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 7 | 49.70 | - | react 4.8ms ×7 → panes 2.7, dock-left 2.1, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 8 | 66.60 | - | react 5.4ms ×7 → panes 2.9, dock-left 2.5, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 9 | 57.30 | - | react 5.2ms ×7 → panes 3.0, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 10 | 61.70 | - | react 8.1ms ×12 → dock-left 4.0, panes 3.9, dock-right 0.2 | script 27.9ms / layout 37.2ms / paint 0.8ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 11 | 68.20 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 12 | 51.00 | - | react 4.8ms ×7 → panes 2.9, dock-left 1.9, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 13 | 61.80 | - | react 5.6ms ×7 → panes 3.2, dock-left 2.3, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 14 | 53.30 | - | react 5.5ms ×7 → panes 3.1, dock-left 2.4, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 15 | 59.70 | - | react 5.3ms ×7 → panes 3.1, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 16 | 51.80 | - | react 5.0ms ×7 → panes 3.0, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 17 | 57.70 | - | react 5.4ms ×7 → panes 3.0, dock-left 2.2, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 18 | 50.80 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.1, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 19 | 51.50 | - | react 5.3ms ×7 → panes 2.8, dock-left 2.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 20 | 57.80 | - | react 7.9ms ×12 → dock-left 4.3, panes 3.6, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 500KB | warm-switch | 21 | 51.30 | - | react 5.4ms ×7 → panes 3.2, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | open-cold | 154 | 122.10 | - | react 9.3ms ×13 → panes 5.8, dock-left 3.3, dock-right 0.2 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 155 | 124.60 | - | react 12.0ms ×9 → panes 5.2, dock-left 3.5, dock-right 3.3 | script 67.2ms / layout 14.2ms / paint 0.4ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 156 | 126.70 | - | react 9.4ms ×7 → panes 5.2, dock-left 3.7, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 157 | 124.00 | - | react 10.4ms ×7 → panes 6.6, dock-left 3.5, dock-right 0.3 | script 206.7ms / layout 2.2ms / paint 0.3ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 158 | 115.00 | - | react 10.6ms ×10 → panes 6.6, dock-left 3.3, dock-right 0.7 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 159 | 126.60 | - | react 11.3ms ×7 → panes 6.2, dock-left 4.5, dock-right 0.6 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 160 | 115.30 | - | react 11.1ms ×7 → panes 6.3, dock-left 4.3, dock-right 0.5 | script 56.2ms / layout 8.1ms / paint 0.5ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 161 | 363.50 | - | react 9.9ms ×8 → panes 6.1, dock-left 3.3, dock-right 0.5 | script 289.6ms / layout 12.0ms / paint 0.6ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 162 | 122.80 | - | react 9.6ms ×10 → panes 6.2, dock-left 2.9, dock-right 0.5 | script 71.1ms / layout 12.1ms / paint 0.4ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 163 | 86.40 | - | react 8.7ms ×7 → panes 5.1, dock-left 3.1, dock-right 0.5 | script 49.3ms / layout 7.1ms / paint 0.6ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 164 | 104.70 | - | react 7.3ms ×7 → panes 4.2, dock-left 2.7, dock-right 0.4 | script 46.9ms / layout 5.5ms / paint 0.3ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 165 | 111.60 | - | react 9.2ms ×7 → panes 5.5, dock-left 3.2, dock-right 0.5 | script 59.5ms / layout 12.9ms / paint 0.5ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 166 | 90.80 | - | react 8.5ms ×7 → panes 5.2, dock-left 2.9, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 167 | 113.50 | - | react 9.3ms ×7 → panes 5.4, dock-left 3.3, dock-right 0.6 | script 70.4ms / layout 39.5ms / paint 2.7ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 168 | 98.20 | - | react 9.6ms ×10 → panes 5.9, dock-left 3.2, dock-right 0.5 | script 50.1ms / layout 7.3ms / paint 0.4ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 169 | 103.60 | - | react 9.5ms ×7 → panes 5.5, dock-left 3.6, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 170 | 100.30 | - | react 8.7ms ×7 → panes 4.8, dock-left 3.4, dock-right 0.5 | script 52.3ms / layout 12.4ms / paint 0.4ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 171 | 111.20 | - | react 8.8ms ×7 → panes 5.2, dock-left 3.1, dock-right 0.5 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 172 | 76.50 | - | react 6.4ms ×7 → panes 3.8, dock-left 2.3, dock-right 0.3 | script 67.0ms / layout 5.9ms / paint 0.4ms | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 173 | 70.90 | - | react 8.7ms ×7 → dock-left 4.4, panes 3.9, dock-right 0.4 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 174 | 79.90 | - | react 6.2ms ×7 → panes 3.4, dock-left 2.5, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | open-cold | 175 | 73.90 | - | react 6.8ms ×10 → panes 4.5, dock-left 2.0, dock-right 0.3 | n/a | profile=heavy-mixed, ranges=95, widgets=10, eqMisses=0, toDom=1, measures=0 |
| 1MB | warm-switch | 0 | 83.00 | - | react 7.8ms ×7 → panes 4.5, dock-left 3.2, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 1 | 77.40 | - | react 6.6ms ×7 → panes 3.5, dock-left 2.9, dock-right 0.2 | script 71.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 2 | 49.50 | - | react 4.8ms ×7 → panes 3.1, dock-left 1.7, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 3 | 71.10 | - | react 5.4ms ×7 → panes 2.7, dock-left 2.6, dock-right 0.1 | script 52.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 4 | 73.60 | - | react 5.2ms ×7 → panes 2.8, dock-left 2.4, dock-right 0.0 | script 98.0ms / layout 46.1ms / paint 0.9ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 5 | 62.40 | - | react 4.8ms ×7 → panes 2.8, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 6 | 69.90 | - | react 5.1ms ×7 → panes 3.0, dock-left 2.1, dock-right 0.0 | script 53.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 7 | 89.80 | - | react 12.9ms ×12 → dock-left 8.9, panes 3.7, dock-right 0.3 | script 63.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 8 | 68.10 | - | react 5.1ms ×7 → panes 2.9, dock-left 2.2, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 9 | 86.30 | - | react 5.2ms ×7 → panes 3.3, dock-left 1.9, dock-right 0.0 | script 53.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 10 | 94.90 | - | react 5.4ms ×7 → panes 2.9, dock-left 2.4, dock-right 0.1 | script 54.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 11 | 77.30 | - | react 5.7ms ×7 → panes 3.1, dock-left 2.4, dock-right 0.2 | script 57.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 12 | 66.90 | - | react 5.1ms ×7 → panes 3.0, dock-left 2.0, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 13 | 64.50 | - | react 5.5ms ×7 → panes 3.3, dock-left 2.1, dock-right 0.1 | script 52.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 14 | 160.90 | - | react 47.6ms ×12 → panes 41.3, dock-left 6.1, dock-right 0.2 | script 113.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 15 | 101.20 | - | react 8.2ms ×7 → dock-left 4.3, panes 3.8, dock-right 0.1 | script 63.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 16 | 82.00 | - | react 6.0ms ×7 → panes 3.5, dock-left 2.3, dock-right 0.2 | script 56.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 17 | 56.00 | - | react 5.2ms ×7 → panes 3.1, dock-left 2.1, dock-right 0.0 | script 54.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 18 | 69.20 | - | react 5.0ms ×7 → panes 3.0, dock-left 2.0, dock-right 0.0 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 19 | 64.50 | - | react 5.2ms ×7 → panes 2.8, dock-left 2.4, dock-right 0.0 | script 51.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 20 | 73.20 | - | react 5.1ms ×7 → panes 2.6, dock-left 2.4, dock-right 0.1 | n/a | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
| 1MB | warm-switch | 21 | 87.10 | - | react 8.9ms ×12 → dock-left 4.6, panes 4.3, dock-right 0.0 | script 61.0ms / layout 0.0ms / paint 0.0ms | profile=heavy-mixed, ranges=0, widgets=0, eqMisses=0, toDom=1 |
