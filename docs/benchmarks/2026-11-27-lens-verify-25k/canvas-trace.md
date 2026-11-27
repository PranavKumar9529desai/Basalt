# Canvas — End-to-End Trace

- **Generated**: 2026-11-27T12:04:45.464Z
- **Windows**: 124
- **Surface**: canvas
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 50-cards | open-cold | 10 | 84.50 / 417.80 / 417.80 | 0.10 / 0.00 / 0.00 / 0.00 | 13.30 / 17.45 | 6848 (text) | JSON.parse:0.10, mapToXYFlow:0.10 | 25.30 | 0.00 | 5539.1 | n/a |
| 50-cards | install | 8 | 45.70 / 53.90 / 53.90 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 0.0 | n/a |
| 50-cards | drag | 8 | 34.10 / 35.60 / 35.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 0.0 | n/a |
| 50-cards | pan-zoom | 8 | 29.50 / 34.70 / 34.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-cards | open-cold | 10 | 155.40 / 791.40 / 791.40 | 0.09 / 0.00 / 0.00 / 0.00 | 10.82 / 16.41 | 28043 (text) | JSON.parse:0.20, mapToXYFlow:0.10 | 20.10 | 143.00 | 11625.1 | n/a |
| 200-cards | install | 8 | 131.50 / 139.00 / 139.00 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 20535.3 | n/a |
| 200-cards | drag | 8 | 59.80 / 61.00 / 61.00 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | -12690.5 | n/a |
| 200-cards | pan-zoom | 8 | 70.40 / 158.10 / 158.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 40.20 | 71.00 | 1464.7 | n/a |
| 500-cards | open-cold | 4 | 376.10 / 2474.10 / 2474.10 | 0.14 / 0.00 / 0.00 / 0.00 | 10.66 / 16.96 | 71128 (text) | JSON.parse:0.40, mapToXYFlow:0.10 | 23.90 | 295.00 | 4817.9 | n/a |
| 500-cards | install | 8 | 376.20 / 443.60 / 443.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.60 | 53.00 | 7407.8 | n/a |
| 500-cards | drag | 8 | 172.60 / 182.70 / 182.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.80 | 154.00 | -11765.9 | n/a |
| 500-cards | pan-zoom | 8 | 101.70 / 587.10 / 587.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 41.80 | 474.00 | 1293.5 | n/a |
| 1000-cards | open-cold | 4 | 794.30 / 5533.20 / 5533.20 | 0.12 / 0.00 / 0.00 / 0.00 | 10.98 / 22.26 | 143103 (text) | JSON.parse:0.80, mapToXYFlow:0.30 | 20.00 | 698.00 | 8475.6 | n/a |
| 1000-cards | install | 8 | 1191.20 / 1331.50 / 1331.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 104.70 | 1111.00 | 4303.7 | n/a |
| 1000-cards | drag | 8 | 555.90 / 720.20 / 720.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.70 | 619.00 | -2634.1 | n/a |
| 1000-cards | pan-zoom | 8 | 194.30 / 939.30 / 939.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 56.70 | 813.00 | 1664.6 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 200-cards | open-cold | 6 | 1503.80 | 994.80 | 505.50 | 3.50 |
| 200-cards | install | 8 | 894.10 | 55.50 | 372.30 | 466.30 |
| 200-cards | pan-zoom | 2 | 192.80 | 179.30 | 12.90 | 0.60 |
| 500-cards | open-cold | 4 | 344.30 | 343.20 | 1.00 | 0.10 |
| 500-cards | install | 5 | 1180.70 | 81.80 | 543.10 | 555.80 |
| 500-cards | drag | 9 | 1004.90 | 508.10 | 463.60 | 33.20 |
| 500-cards | pan-zoom | 8 | 2187.60 | 1194.00 | 985.80 | 7.80 |
| 1000-cards | open-cold | 4 | 584.30 | 569.80 | 13.00 | 1.50 |
| 1000-cards | install | 23 | 5164.70 | 2224.00 | 1827.00 | 1113.70 |
| 1000-cards | drag | 14 | 4696.90 | 4316.50 | 367.30 | 13.10 |
| 1000-cards | pan-zoom | 20 | 4983.50 | 3034.30 | 1935.30 | 13.90 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-cards | Browser | 106063 | -0.4 | n/a | 0.3 |
| 50-cards | GPU | 106129 | 4.4 | n/a | 0.9 |
| 50-cards | Utility | 106133 | 0.0 | n/a | 0.0 |
| 50-cards | Tab | 106140 | 120.8 | n/a | 6.9 |
| 50-cards | Utility | 106148 | 25.0 | n/a | 0.8 |
| 50-cards | MainHeap | 106063 | -0.5 | 0.2 | 0.0 |
| 200-cards | Browser | 106063 | -0.4 | n/a | 0.1 |
| 200-cards | GPU | 106129 | 1.8 | n/a | 0.5 |
| 200-cards | Utility | 106133 | 0.0 | n/a | 0.0 |
| 200-cards | Tab | 106140 | 33.1 | n/a | 7.3 |
| 200-cards | Utility | 106148 | -2.8 | n/a | 0.4 |
| 200-cards | MainHeap | 106063 | -0.4 | -0.2 | 0.0 |
| 500-cards | Browser | 106063 | -0.8 | n/a | 0.1 |
| 500-cards | GPU | 106129 | 1.3 | n/a | 0.4 |
| 500-cards | Utility | 106133 | 0.0 | n/a | 0.0 |
| 500-cards | Tab | 106140 | 48.4 | n/a | 7.5 |
| 500-cards | Utility | 106148 | -5.1 | n/a | 0.3 |
| 500-cards | MainHeap | 106063 | -0.1 | 0.7 | 0.0 |
| 1000-cards | Browser | 106063 | -0.6 | n/a | 0.0 |
| 1000-cards | GPU | 106129 | 0.7 | n/a | 0.3 |
| 1000-cards | Utility | 106133 | -0.0 | n/a | 0.0 |
| 1000-cards | Tab | 106140 | 144.9 | n/a | 7.3 |
| 1000-cards | Utility | 106148 | -16.2 | n/a | 0.1 |
| 1000-cards | MainHeap | 106063 | -1.0 | -0.4 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-cards:start | Browser | 106063 | 218.2 | n/a | 1.5 |
| 50-cards:start | GPU | 106129 | 220.1 | n/a | 0.0 |
| 50-cards:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 50-cards:start | Tab | 106140 | 303.4 | n/a | 1.5 |
| 50-cards:start | Utility | 106148 | 269.0 | n/a | 0.0 |
| 50-cards:start | MainHeap | 106063 | 217.4 | 9.5 | 0.0 |
| 50-cards:end | Browser | 106063 | 217.8 | n/a | 0.3 |
| 50-cards:end | GPU | 106129 | 224.5 | n/a | 0.9 |
| 50-cards:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 50-cards:end | Tab | 106140 | 424.2 | n/a | 6.9 |
| 50-cards:end | Utility | 106148 | 294.0 | n/a | 0.8 |
| 50-cards:end | MainHeap | 106063 | 216.9 | 9.8 | 0.0 |
| 200-cards:start | Browser | 106063 | 218.2 | n/a | 0.0 |
| 200-cards:start | GPU | 106129 | 224.5 | n/a | 0.0 |
| 200-cards:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 200-cards:start | Tab | 106140 | 424.2 | n/a | 0.0 |
| 200-cards:start | Utility | 106148 | 295.6 | n/a | 0.0 |
| 200-cards:start | MainHeap | 106063 | 217.3 | 9.8 | 0.0 |
| 200-cards:end | Browser | 106063 | 217.8 | n/a | 0.1 |
| 200-cards:end | GPU | 106129 | 226.3 | n/a | 0.5 |
| 200-cards:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 200-cards:end | Tab | 106140 | 457.3 | n/a | 7.3 |
| 200-cards:end | Utility | 106148 | 292.8 | n/a | 0.4 |
| 200-cards:end | MainHeap | 106063 | 216.9 | 9.6 | 0.0 |
| 500-cards:start | Browser | 106063 | 217.9 | n/a | 0.0 |
| 500-cards:start | GPU | 106129 | 226.3 | n/a | 0.0 |
| 500-cards:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 500-cards:start | Tab | 106140 | 456.9 | n/a | 0.0 |
| 500-cards:start | Utility | 106148 | 292.9 | n/a | 0.0 |
| 500-cards:start | MainHeap | 106063 | 217.2 | 9.6 | 0.0 |
| 500-cards:end | Browser | 106063 | 217.1 | n/a | 0.1 |
| 500-cards:end | GPU | 106129 | 227.5 | n/a | 0.4 |
| 500-cards:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 500-cards:end | Tab | 106140 | 505.3 | n/a | 7.5 |
| 500-cards:end | Utility | 106148 | 287.8 | n/a | 0.3 |
| 500-cards:end | MainHeap | 106063 | 217.1 | 10.3 | 0.0 |
| 1000-cards:start | Browser | 106063 | 217.6 | n/a | 0.0 |
| 1000-cards:start | GPU | 106129 | 227.5 | n/a | 0.0 |
| 1000-cards:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 1000-cards:start | Tab | 106140 | 505.3 | n/a | 0.0 |
| 1000-cards:start | Utility | 106148 | 287.9 | n/a | 0.0 |
| 1000-cards:start | MainHeap | 106063 | 217.6 | 10.3 | 0.0 |
| run-end | Browser | 106063 | 216.9 | n/a | 0.0 |
| run-end | GPU | 106129 | 228.3 | n/a | 0.3 |
| run-end | Utility | 106133 | 87.6 | n/a | 0.0 |
| run-end | Tab | 106140 | 650.2 | n/a | 7.3 |
| run-end | Utility | 106148 | 271.7 | n/a | 0.1 |
| run-end | MainHeap | 106063 | 216.5 | 9.9 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 50-cards | open-cold | 0 | 417.80 | JSON.parse:0.20, mapToXYFlow:0.60 | react 63.4ms ×21 → panes 40.0, dock-right 14.9, dock-left 8.5 | n/a | nodes=50 |
| 50-cards | open-cold | 1 | 99.90 | JSON.parse:0.10, mapToXYFlow:0.10 | react 25.4ms ×14 → panes 21.7, dock-left 3.2, dock-right 0.5 | n/a | nodes=50 |
| 50-cards | open-cold | 2 | 87.20 | JSON.parse:0.10, mapToXYFlow:0.10 | react 22.5ms ×11 → panes 17.5, dock-left 4.4, dock-right 0.6 | n/a | nodes=50 |
| 50-cards | open-cold | 3 | 84.50 | JSON.parse:0.10, mapToXYFlow:0.00 | react 20.3ms ×11 → panes 16.6, dock-left 3.2, dock-right 0.5 | n/a | nodes=50 |
| 50-cards | open-cold | 4 | 69.20 | JSON.parse:0.10, mapToXYFlow:0.10 | react 17.3ms ×11 → panes 14.2, dock-left 2.8, dock-right 0.3 | n/a | nodes=50 |
| 50-cards | open-cold | 5 | 61.40 | JSON.parse:0.00, mapToXYFlow:0.10 | react 13.8ms ×14 → panes 11.8, dock-left 1.8, dock-right 0.2 | n/a | nodes=50 |
| 50-cards | open-cold | 6 | 60.70 | JSON.parse:0.10, mapToXYFlow:0.10 | react 14.0ms ×11 → panes 11.7, dock-left 1.9, dock-right 0.4 | n/a | nodes=50 |
| 50-cards | open-cold | 7 | 88.20 | JSON.parse:0.00, mapToXYFlow:0.20 | react 26.6ms ×11 → panes 23.1, dock-left 3.1, dock-right 0.4 | n/a | nodes=50 |
| 50-cards | open-cold | 8 | 86.00 | JSON.parse:0.10, mapToXYFlow:0.10 | react 18.9ms ×11 → panes 16.0, dock-left 2.4, dock-right 0.5 | n/a | nodes=50 |
| 50-cards | open-cold | 9 | 62.40 | JSON.parse:0.10, mapToXYFlow:0.10 | react 15.4ms ×14 → panes 12.8, dock-left 2.4, dock-right 0.2 | n/a | nodes=50 |
| 50-cards | install | 2 | 53.90 | - | react 9.7ms ×3 → panes 9.7 | n/a | - |
| 50-cards | install | 3 | 47.60 | - | react 6.1ms ×3 → panes 6.1 | n/a | - |
| 50-cards | install | 4 | 47.70 | - | react 6.1ms ×3 → panes 6.1 | n/a | - |
| 50-cards | install | 5 | 44.10 | - | react 5.1ms ×3 → panes 5.1 | n/a | - |
| 50-cards | install | 6 | 47.00 | - | react 5.0ms ×3 → panes 5.0 | n/a | - |
| 50-cards | install | 7 | 45.70 | - | react 6.1ms ×3 → panes 6.1 | n/a | - |
| 50-cards | install | 8 | 43.00 | - | react 4.6ms ×3 → panes 4.6 | n/a | - |
| 50-cards | install | 9 | 43.20 | - | react 4.8ms ×3 → panes 4.8 | n/a | - |
| 50-cards | drag | 2 | 34.10 | - | react 1.9ms ×2 → panes 1.9 | n/a | - |
| 50-cards | drag | 3 | 34.30 | - | react 1.5ms ×2 → panes 1.5 | n/a | - |
| 50-cards | drag | 4 | 34.10 | - | react 1.7ms ×2 → panes 1.7 | n/a | - |
| 50-cards | drag | 5 | 34.10 | - | react 1.7ms ×2 → panes 1.7 | n/a | - |
| 50-cards | drag | 6 | 33.80 | - | react 1.7ms ×2 → panes 1.7 | n/a | - |
| 50-cards | drag | 7 | 35.60 | - | react 2.3ms ×2 → panes 2.3 | n/a | - |
| 50-cards | drag | 8 | 33.80 | - | react 2.1ms ×2 → panes 2.1 | n/a | - |
| 50-cards | drag | 9 | 34.40 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
| 50-cards | pan-zoom | 2 | 30.20 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-cards | pan-zoom | 3 | 33.00 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-cards | pan-zoom | 4 | 34.70 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-cards | pan-zoom | 5 | 33.50 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-cards | pan-zoom | 6 | 27.70 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-cards | pan-zoom | 7 | 27.70 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-cards | pan-zoom | 8 | 29.50 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-cards | pan-zoom | 9 | 29.20 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 200-cards | open-cold | 10 | 764.50 | JSON.parse:0.20, mapToXYFlow:0.20 | react 38.0ms ×16 → panes 34.1, dock-left 2.7, dock-right 1.2 | script 110.0ms / layout 0.2ms / paint 0.1ms | nodes=200 |
| 200-cards | open-cold | 11 | 201.40 | JSON.parse:0.20, mapToXYFlow:0.10 | react 44.6ms ×14 → panes 41.8, dock-left 2.4, dock-right 0.4 | n/a | nodes=200 |
| 200-cards | open-cold | 12 | 152.80 | JSON.parse:0.20, mapToXYFlow:0.10 | react 38.0ms ×11 → panes 35.8, dock-left 1.9, dock-right 0.3 | n/a | nodes=200 |
| 200-cards | open-cold | 13 | 155.40 | JSON.parse:0.30, mapToXYFlow:0.00 | react 32.1ms ×14 → panes 29.9, dock-left 1.9, dock-right 0.3 | n/a | nodes=200 |
| 200-cards | open-cold | 14 | 251.50 | JSON.parse:0.20, mapToXYFlow:0.10 | react 83.4ms ×11 → panes 80.1, dock-left 3.0, dock-right 0.3 | script 538.3ms / layout 40.3ms / paint 1.2ms | nodes=200 |
| 200-cards | open-cold | 15 | 152.80 | JSON.parse:0.30, mapToXYFlow:0.10 | react 37.3ms ×14 → panes 35.1, dock-left 1.9, dock-right 0.3 | script 0.5ms / layout 465.0ms / paint 2.2ms | nodes=200 |
| 200-cards | open-cold | 16 | 134.70 | JSON.parse:0.30, mapToXYFlow:0.00 | react 28.5ms ×11 → panes 26.3, dock-left 1.8, dock-right 0.4 | n/a | nodes=200 |
| 200-cards | open-cold | 17 | 151.20 | JSON.parse:0.20, mapToXYFlow:0.00 | react 31.5ms ×14 → panes 29.0, dock-left 2.1, dock-right 0.4 | script 103.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 18 | 611.60 | JSON.parse:0.20, mapToXYFlow:0.10 | react 38.8ms ×12 → panes 36.8, dock-left 1.7, dock-right 0.3 | script 100.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 19 | 791.40 | JSON.parse:0.20, mapToXYFlow:0.00 | react 44.7ms ×15 → panes 41.8, dock-left 2.6, dock-right 0.3 | script 143.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | install | 2 | 139.00 | - | react 30.6ms ×3 → panes 30.6 | script 4.3ms / layout 109.7ms / paint 62.3ms | - |
| 200-cards | install | 3 | 132.70 | - | react 26.0ms ×3 → panes 26.0 | script 10.9ms / layout 39.4ms / paint 58.5ms | - |
| 200-cards | install | 4 | 133.60 | - | react 24.0ms ×3 → panes 24.0 | script 10.3ms / layout 35.6ms / paint 57.0ms | - |
| 200-cards | install | 5 | 128.50 | - | react 28.1ms ×3 → panes 28.1 | script 13.1ms / layout 34.0ms / paint 56.6ms | - |
| 200-cards | install | 6 | 130.80 | - | react 27.4ms ×3 → panes 27.4 | script 2.0ms / layout 38.2ms / paint 59.2ms | - |
| 200-cards | install | 7 | 129.40 | - | react 27.6ms ×3 → panes 27.6 | script 11.5ms / layout 36.5ms / paint 54.1ms | - |
| 200-cards | install | 8 | 131.50 | - | react 31.6ms ×3 → panes 31.6 | script 3.3ms / layout 36.8ms / paint 59.1ms | - |
| 200-cards | install | 9 | 133.80 | - | react 25.0ms ×3 → panes 25.0 | script 0.1ms / layout 42.1ms / paint 59.5ms | - |
| 200-cards | drag | 2 | 60.50 | - | react 9.9ms ×2 → panes 9.9 | n/a | - |
| 200-cards | drag | 3 | 60.30 | - | react 10.6ms ×2 → panes 10.6 | n/a | - |
| 200-cards | drag | 4 | 61.00 | - | react 10.0ms ×2 → panes 10.0 | n/a | - |
| 200-cards | drag | 5 | 59.50 | - | react 10.2ms ×2 → panes 10.2 | n/a | - |
| 200-cards | drag | 6 | 60.60 | - | react 10.2ms ×2 → panes 10.2 | n/a | - |
| 200-cards | drag | 7 | 59.80 | - | react 10.9ms ×2 → panes 10.9 | n/a | - |
| 200-cards | drag | 8 | 55.30 | - | react 10.1ms ×2 → panes 10.1 | n/a | - |
| 200-cards | drag | 9 | 54.90 | - | react 9.8ms ×2 → panes 9.8 | n/a | - |
| 200-cards | pan-zoom | 2 | 158.10 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 200-cards | pan-zoom | 3 | 127.20 | - | react 0.0ms ×1 → panes 0.0 | script 179.3ms / layout 12.9ms / paint 0.6ms | - |
| 200-cards | pan-zoom | 4 | 97.70 | - | react 6.7ms ×8 → panes 4.3, dock-left 2.3, dock-right 0.1 | n/a | - |
| 200-cards | pan-zoom | 5 | 106.10 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 200-cards | pan-zoom | 6 | 66.70 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 200-cards | pan-zoom | 7 | 70.40 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 200-cards | pan-zoom | 8 | 57.40 | - | react 0.0ms ×1 → panes 0.0 | n/a | - |
| 200-cards | pan-zoom | 9 | 55.80 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 500-cards | open-cold | 20 | 350.70 | JSON.parse:0.40, mapToXYFlow:0.30 | react 99.9ms ×15 → panes 96.4, dock-left 2.0, dock-right 1.5 | script 115.6ms / layout 0.2ms / paint 0.0ms | nodes=500 |
| 500-cards | open-cold | 21 | 2474.10 | JSON.parse:0.40, mapToXYFlow:0.10 | react 96.4ms ×15 → panes 93.3, dock-left 2.7, dock-right 0.4 | script 66.9ms / layout 0.2ms / paint 0.1ms | nodes=500 |
| 500-cards | open-cold | 22 | 376.10 | JSON.parse:0.40, mapToXYFlow:0.20 | react 99.2ms ×14 → panes 96.2, dock-left 2.6, dock-right 0.4 | script 55.1ms / layout 0.3ms / paint 0.0ms | nodes=500 |
| 500-cards | open-cold | 23 | 403.30 | JSON.parse:0.50, mapToXYFlow:0.10 | react 108.0ms ×14 → panes 105.4, dock-left 2.2, dock-right 0.4 | script 105.6ms / layout 0.3ms / paint 0.0ms | nodes=500 |
| 500-cards | install | 2 | 376.20 | - | react 114.0ms ×6 → panes 112.2, dock-left 1.7, dock-right 0.1 | n/a | - |
| 500-cards | install | 3 | 398.10 | - | react 115.4ms ×9 → panes 113.1, dock-left 2.2, dock-right 0.1 | script 5.2ms / layout 143.3ms / paint 150.9ms | - |
| 500-cards | install | 4 | 363.50 | - | react 123.4ms ×6 → panes 121.2, dock-left 2.2, dock-right 0.0 | n/a | - |
| 500-cards | install | 5 | 387.20 | - | react 116.1ms ×9 → panes 113.6, dock-left 2.4, dock-right 0.1 | script 2.0ms / layout 149.5ms / paint 134.0ms | - |
| 500-cards | install | 6 | 341.10 | - | react 100.1ms ×6 → panes 98.4, dock-left 1.7, dock-right 0.0 | n/a | - |
| 500-cards | install | 7 | 405.00 | - | react 115.9ms ×9 → panes 113.6, dock-left 2.2, dock-right 0.1 | script 8.4ms / layout 125.7ms / paint 136.4ms | - |
| 500-cards | install | 8 | 341.40 | - | react 99.0ms ×6 → panes 97.3, dock-left 1.6, dock-right 0.1 | n/a | - |
| 500-cards | install | 9 | 443.60 | - | react 114.7ms ×12 → panes 110.6, dock-left 3.8, dock-right 0.3 | script 66.2ms / layout 124.6ms / paint 134.5ms | - |
| 500-cards | drag | 2 | 172.60 | - | react 57.4ms ×2 → panes 57.4 | script 5.3ms / layout 82.5ms / paint 5.0ms | - |
| 500-cards | drag | 3 | 156.90 | - | react 58.5ms ×2 → panes 58.5 | script 14.2ms / layout 73.7ms / paint 5.3ms | - |
| 500-cards | drag | 4 | 179.50 | - | react 60.8ms ×2 → panes 60.8 | script 154.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | drag | 5 | 172.70 | - | react 60.1ms ×2 → panes 60.1 | script 150.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | drag | 6 | 182.70 | - | react 61.0ms ×2 → panes 61.0 | script 13.0ms / layout 76.8ms / paint 5.8ms | - |
| 500-cards | drag | 7 | 173.20 | - | react 58.6ms ×2 → panes 58.6 | script 7.6ms / layout 79.0ms / paint 5.6ms | - |
| 500-cards | drag | 8 | 168.60 | - | react 58.9ms ×2 → panes 58.9 | script 13.6ms / layout 75.6ms / paint 6.0ms | - |
| 500-cards | drag | 9 | 158.80 | - | react 56.0ms ×2 → panes 56.0 | script 150.4ms / layout 76.0ms / paint 5.5ms | - |
| 500-cards | pan-zoom | 2 | 587.10 | - | react 6.7ms ×8 → panes 4.7, dock-left 2.0, dock-right 0.0 | script 544.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | pan-zoom | 3 | 474.10 | - | react 1.0ms ×2 → panes 1.0 | script 302.5ms / layout 949.8ms / paint 5.9ms | - |
| 500-cards | pan-zoom | 4 | 81.50 | - | react 0.1ms ×1 → panes 0.1 | script 250.6ms / layout 18.3ms / paint 1.0ms | - |
| 500-cards | pan-zoom | 5 | 212.10 | - | react 0.7ms ×2 → panes 0.7 | script 96.9ms / layout 17.7ms / paint 0.9ms | - |
| 500-cards | pan-zoom | 6 | 103.80 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 500-cards | pan-zoom | 7 | 101.70 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 500-cards | pan-zoom | 8 | 81.50 | - | react 0.2ms ×1 → panes 0.2 | n/a | - |
| 500-cards | pan-zoom | 9 | 70.40 | - | react 0.2ms ×1 → panes 0.2 | n/a | - |
| 1000-cards | open-cold | 24 | 5533.20 | JSON.parse:0.80, mapToXYFlow:0.30 | react 231.7ms ×18 → panes 227.0, dock-right 2.8, dock-left 1.9 | script 107.0ms / layout 0.2ms / paint 0.0ms | nodes=1000 |
| 1000-cards | open-cold | 25 | 922.10 | JSON.parse:1.00, mapToXYFlow:0.40 | react 323.9ms ×15 → panes 320.3, dock-left 3.3, dock-right 0.3 | script 133.7ms / layout 12.4ms / paint 1.5ms | nodes=1000 |
| 1000-cards | open-cold | 26 | 794.30 | JSON.parse:1.00, mapToXYFlow:0.30 | react 261.8ms ×15 → panes 259.5, dock-left 1.9, dock-right 0.4 | script 173.7ms / layout 0.2ms / paint 0.0ms | nodes=1000 |
| 1000-cards | open-cold | 27 | 695.70 | JSON.parse:0.80, mapToXYFlow:0.30 | react 231.7ms ×15 → panes 229.3, dock-left 2.3, dock-right 0.1 | script 155.4ms / layout 0.2ms / paint 0.0ms | nodes=1000 |
| 1000-cards | install | 2 | 1026.30 | - | react 375.3ms ×3 → panes 375.3 | script 974.2ms / layout 1432.0ms / paint 1091.3ms | - |
| 1000-cards | install | 3 | 1305.40 | - | react 447.2ms ×6 → panes 443.7, dock-left 3.4, dock-right 0.1 | script 239.1ms / layout 59.4ms / paint 3.4ms | - |
| 1000-cards | install | 4 | 1172.40 | - | react 395.5ms ×6 → panes 391.8, dock-left 3.6, dock-right 0.1 | script 193.2ms / layout 30.6ms / paint 2.2ms | - |
| 1000-cards | install | 5 | 1259.00 | - | react 413.0ms ×6 → panes 410.0, dock-left 3.0, dock-right 0.0 | script 241.2ms / layout 133.2ms / paint 6.6ms | - |
| 1000-cards | install | 6 | 1182.20 | - | react 527.6ms ×6 → panes 524.6, dock-left 2.9, dock-right 0.1 | script 98.3ms / layout 32.8ms / paint 2.0ms | - |
| 1000-cards | install | 7 | 1230.10 | - | react 387.8ms ×6 → panes 385.1, dock-left 2.6, dock-right 0.1 | script 237.3ms / layout 88.6ms / paint 4.7ms | - |
| 1000-cards | install | 8 | 1191.20 | - | react 481.7ms ×6 → panes 479.3, dock-left 2.3, dock-right 0.1 | n/a | - |
| 1000-cards | install | 9 | 1331.50 | - | react 431.3ms ×6 → panes 427.8, dock-left 3.4, dock-right 0.1 | script 240.7ms / layout 50.4ms / paint 3.5ms | - |
| 1000-cards | drag | 2 | 555.90 | - | react 272.0ms ×8 → panes 270.2, dock-left 1.7, dock-right 0.1 | script 479.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 3 | 521.70 | - | react 272.0ms ×2 → panes 272.0 | script 481.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 4 | 706.50 | - | react 342.2ms ×3 → panes 342.1, dock-right 0.1 | script 527.5ms / layout 367.3ms / paint 13.1ms | - |
| 1000-cards | drag | 5 | 506.30 | - | react 262.7ms ×2 → panes 262.7 | script 466.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 6 | 605.20 | - | react 300.9ms ×8 → panes 297.9, dock-left 2.9, dock-right 0.1 | script 576.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 7 | 703.40 | - | react 378.3ms ×8 → panes 375.5, dock-left 2.8, dock-right 0.0 | script 674.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 8 | 720.20 | - | react 337.4ms ×8 → panes 333.9, dock-left 3.5, dock-right 0.0 | script 685.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 9 | 489.40 | - | react 249.1ms ×8 → panes 247.1, dock-left 2.0, dock-right 0.0 | script 428.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | pan-zoom | 2 | 939.30 | - | react 2.2ms ×2 → panes 2.2 | script 932.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | pan-zoom | 3 | 751.40 | - | react 1.1ms ×2 → panes 1.1 | script 579.8ms / layout 1855.8ms / paint 9.6ms | - |
| 1000-cards | pan-zoom | 4 | 191.30 | - | react 0.1ms ×1 → panes 0.1 | script 550.1ms / layout 35.9ms / paint 1.6ms | - |
| 1000-cards | pan-zoom | 5 | 472.80 | - | react 1.0ms ×2 → panes 1.0 | script 455.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | pan-zoom | 6 | 178.10 | - | react 0.7ms ×2 → panes 0.7 | script 375.4ms / layout 43.6ms / paint 2.7ms | - |
| 1000-cards | pan-zoom | 7 | 100.30 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 1000-cards | pan-zoom | 8 | 221.00 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 1000-cards | pan-zoom | 9 | 194.30 | - | react 0.0ms ×1 → panes 0.0 | script 142.0ms / layout 0.0ms / paint 0.0ms | - |
