# Canvas — End-to-End Trace

- **Generated**: 2026-11-27T16:43:10.980Z
- **Windows**: 124
- **Surface**: canvas
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 50-cards | open-cold | 10 | 100.10 / 378.00 / 378.00 | 0.09 / 0.00 / 0.00 / 0.00 | 11.61 / 28.06 | 6848 (text) | JSON.parse:0.10, mapToXYFlow:0.10 | 23.00 | 0.00 | -2436.5 | n/a |
| 50-cards | install | 8 | 45.70 / 49.60 / 49.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.40 | 0.00 | 0.0 | n/a |
| 50-cards | drag | 8 | 33.30 / 34.30 / 34.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 0.0 | n/a |
| 50-cards | pan-zoom | 8 | 27.90 / 31.30 / 31.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-cards | open-cold | 10 | 185.60 / 806.40 / 806.40 | 0.12 / 0.00 / 0.00 / 0.00 | 16.39 / 127.90 | 28043 (text) | JSON.parse:0.30, mapToXYFlow:0.20 | 35.10 | 114.00 | -12002.6 | n/a |
| 200-cards | install | 8 | 130.50 / 214.70 / 214.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 20543.7 | n/a |
| 200-cards | drag | 8 | 57.10 / 61.10 / 61.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.40 | 0.00 | -12719.0 | n/a |
| 200-cards | pan-zoom | 8 | 65.70 / 126.40 / 126.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 36.30 | 95.00 | 2248.0 | n/a |
| 500-cards | open-cold | 4 | 326.70 / 339.40 / 339.40 | 0.10 / 0.00 / 0.00 / 0.00 | 11.65 / 12.80 | 71128 (text) | JSON.parse:0.50, mapToXYFlow:0.20 | 21.20 | 252.00 | 17413.2 | n/a |
| 500-cards | install | 8 | 337.90 / 374.50 / 374.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.00 | 0.00 | 8761.1 | n/a |
| 500-cards | drag | 8 | 143.70 / 177.00 / 177.00 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.80 | 162.00 | -11774.8 | n/a |
| 500-cards | pan-zoom | 8 | 73.00 / 531.10 / 531.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 234.00 | 1305.3 | n/a |
| 1000-cards | open-cold | 4 | 687.80 / 5166.40 / 5166.40 | 0.18 / 0.00 / 0.00 / 0.00 | 12.19 / 15.49 | 143103 (text) | JSON.parse:0.90, mapToXYFlow:0.40 | 22.90 | 528.00 | 35742.0 | n/a |
| 1000-cards | install | 8 | 760.60 / 1136.30 / 1136.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.10 | 711.00 | 27837.3 | n/a |
| 1000-cards | drag | 8 | 398.40 / 433.30 / 433.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.20 | 407.00 | -7935.1 | n/a |
| 1000-cards | pan-zoom | 8 | 95.30 / 807.30 / 807.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.20 | 310.00 | 1686.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 50-cards | open-cold | 2 | 182.70 | 0.70 | 180.70 | 1.30 |
| 200-cards | open-cold | 9 | 1151.00 | 661.70 | 487.00 | 2.30 |
| 200-cards | install | 8 | 962.40 | 65.70 | 445.20 | 451.50 |
| 200-cards | pan-zoom | 3 | 214.00 | 214.00 | 0.00 | 0.00 |
| 500-cards | open-cold | 7 | 2521.70 | 664.80 | 1850.00 | 6.90 |
| 500-cards | install | 5 | 1104.70 | 217.90 | 486.40 | 400.40 |
| 500-cards | drag | 10 | 1120.30 | 739.70 | 352.20 | 28.40 |
| 500-cards | pan-zoom | 10 | 1880.20 | 914.90 | 948.30 | 17.00 |
| 1000-cards | open-cold | 5 | 1065.90 | 1065.20 | 0.00 | 0.70 |
| 1000-cards | install | 11 | 2926.40 | 1002.80 | 1054.30 | 869.30 |
| 1000-cards | drag | 11 | 3949.20 | 3028.40 | 893.10 | 27.70 |
| 1000-cards | pan-zoom | 11 | 2147.20 | 1362.40 | 765.80 | 19.00 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-cards | Browser | 509509 | -0.7 | n/a | 0.3 |
| 50-cards | GPU | 509553 | 4.3 | n/a | 0.9 |
| 50-cards | Utility | 509556 | -0.1 | n/a | 0.0 |
| 50-cards | Tab | 509564 | 60.2 | n/a | 9.5 |
| 50-cards | Utility | 509572 | 19.4 | n/a | 0.4 |
| 50-cards | MainHeap | 509509 | -0.4 | 0.2 | 0.0 |
| 200-cards | Browser | 509509 | -0.5 | n/a | 0.1 |
| 200-cards | GPU | 509553 | 1.2 | n/a | 0.5 |
| 200-cards | Utility | 509556 | -0.1 | n/a | 0.0 |
| 200-cards | Tab | 509564 | 51.8 | n/a | 10.1 |
| 200-cards | Utility | 509572 | 9.1 | n/a | 0.4 |
| 200-cards | MainHeap | 509509 | -0.8 | 0.5 | 0.0 |
| 500-cards | Browser | 509509 | -1.2 | n/a | 0.1 |
| 500-cards | GPU | 509553 | 1.7 | n/a | 0.4 |
| 500-cards | Utility | 509556 | -0.1 | n/a | 0.0 |
| 500-cards | Tab | 509564 | 167.7 | n/a | 7.6 |
| 500-cards | Utility | 509572 | -21.6 | n/a | 0.2 |
| 500-cards | MainHeap | 509509 | -0.6 | -0.3 | 0.0 |
| 1000-cards | Browser | 509509 | -0.2 | n/a | 0.0 |
| 1000-cards | GPU | 509553 | 0.0 | n/a | 0.2 |
| 1000-cards | Utility | 509556 | -0.2 | n/a | 0.0 |
| 1000-cards | Tab | 509564 | 29.6 | n/a | 7.4 |
| 1000-cards | Utility | 509572 | 3.7 | n/a | 0.1 |
| 1000-cards | MainHeap | 509509 | -0.2 | 0.3 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-cards:start | Browser | 509509 | 215.5 | n/a | 0.5 |
| 50-cards:start | GPU | 509553 | 216.8 | n/a | 0.0 |
| 50-cards:start | Utility | 509556 | 84.5 | n/a | 0.0 |
| 50-cards:start | Tab | 509564 | 302.0 | n/a | 1.0 |
| 50-cards:start | Utility | 509572 | 249.8 | n/a | 0.0 |
| 50-cards:start | MainHeap | 509509 | 214.3 | 8.6 | 0.0 |
| 50-cards:end | Browser | 509509 | 214.8 | n/a | 0.3 |
| 50-cards:end | GPU | 509553 | 221.0 | n/a | 0.9 |
| 50-cards:end | Utility | 509556 | 84.4 | n/a | 0.0 |
| 50-cards:end | Tab | 509564 | 362.2 | n/a | 9.5 |
| 50-cards:end | Utility | 509572 | 269.2 | n/a | 0.4 |
| 50-cards:end | MainHeap | 509509 | 213.9 | 8.8 | 0.0 |
| 200-cards:start | Browser | 509509 | 215.2 | n/a | 0.0 |
| 200-cards:start | GPU | 509553 | 221.0 | n/a | 0.0 |
| 200-cards:start | Utility | 509556 | 84.4 | n/a | 0.0 |
| 200-cards:start | Tab | 509564 | 362.2 | n/a | 0.0 |
| 200-cards:start | Utility | 509572 | 269.3 | n/a | 0.0 |
| 200-cards:start | MainHeap | 509509 | 214.4 | 8.8 | 0.0 |
| 200-cards:end | Browser | 509509 | 214.7 | n/a | 0.1 |
| 200-cards:end | GPU | 509553 | 222.2 | n/a | 0.5 |
| 200-cards:end | Utility | 509556 | 84.3 | n/a | 0.0 |
| 200-cards:end | Tab | 509564 | 414.0 | n/a | 10.1 |
| 200-cards:end | Utility | 509572 | 278.4 | n/a | 0.4 |
| 200-cards:end | MainHeap | 509509 | 213.6 | 9.4 | 0.0 |
| 500-cards:start | Browser | 509509 | 214.9 | n/a | 0.0 |
| 500-cards:start | GPU | 509553 | 222.2 | n/a | 0.0 |
| 500-cards:start | Utility | 509556 | 84.3 | n/a | 0.0 |
| 500-cards:start | Tab | 509564 | 414.0 | n/a | 0.0 |
| 500-cards:start | Utility | 509572 | 278.4 | n/a | 0.0 |
| 500-cards:start | MainHeap | 509509 | 213.9 | 9.4 | 0.0 |
| 500-cards:end | Browser | 509509 | 213.7 | n/a | 0.1 |
| 500-cards:end | GPU | 509553 | 223.9 | n/a | 0.4 |
| 500-cards:end | Utility | 509556 | 84.2 | n/a | 0.0 |
| 500-cards:end | Tab | 509564 | 581.8 | n/a | 7.6 |
| 500-cards:end | Utility | 509572 | 256.9 | n/a | 0.2 |
| 500-cards:end | MainHeap | 509509 | 213.3 | 9.1 | 0.0 |
| 1000-cards:start | Browser | 509509 | 214.2 | n/a | 0.0 |
| 1000-cards:start | GPU | 509553 | 223.9 | n/a | 0.0 |
| 1000-cards:start | Utility | 509556 | 84.2 | n/a | 0.0 |
| 1000-cards:start | Tab | 509564 | 581.8 | n/a | 0.0 |
| 1000-cards:start | Utility | 509572 | 256.9 | n/a | 0.0 |
| 1000-cards:start | MainHeap | 509509 | 213.8 | 9.1 | 0.0 |
| run-end | Browser | 509509 | 214.0 | n/a | 0.0 |
| run-end | GPU | 509553 | 223.9 | n/a | 0.2 |
| run-end | Utility | 509556 | 84.0 | n/a | 0.0 |
| run-end | Tab | 509564 | 611.4 | n/a | 7.4 |
| run-end | Utility | 509572 | 260.5 | n/a | 0.1 |
| run-end | MainHeap | 509509 | 213.6 | 9.4 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 50-cards | open-cold | 0 | 378.00 | JSON.parse:0.10, mapToXYFlow:0.40 | react 32.8ms ×22 → panes 24.0, dock-right 4.6, dock-left 4.2 | n/a | nodes=50 |
| 50-cards | open-cold | 1 | 65.40 | JSON.parse:0.10, mapToXYFlow:0.10 | react 20.9ms ×11 → panes 18.3, dock-left 2.3, dock-right 0.3 | n/a | nodes=50 |
| 50-cards | open-cold | 2 | 109.00 | JSON.parse:0.10, mapToXYFlow:0.10 | react 46.5ms ×11 → panes 37.0, dock-left 8.8, dock-right 0.7 | n/a | nodes=50 |
| 50-cards | open-cold | 3 | 63.60 | JSON.parse:0.10, mapToXYFlow:0.10 | react 15.3ms ×14 → panes 13.1, dock-left 1.8, dock-right 0.4 | n/a | nodes=50 |
| 50-cards | open-cold | 4 | 101.40 | JSON.parse:0.10, mapToXYFlow:0.20 | react 28.1ms ×11 → panes 23.1, dock-left 4.5, dock-right 0.5 | n/a | nodes=50 |
| 50-cards | open-cold | 5 | 62.70 | JSON.parse:0.10, mapToXYFlow:0.10 | react 15.2ms ×11 → panes 12.7, dock-left 2.1, dock-right 0.4 | n/a | nodes=50 |
| 50-cards | open-cold | 6 | 100.10 | JSON.parse:0.10, mapToXYFlow:0.10 | react 42.1ms ×11 → panes 36.8, dock-left 4.9, dock-right 0.4 | script 0.5ms / layout 89.2ms / paint 0.7ms | nodes=50 |
| 50-cards | open-cold | 7 | 155.10 | JSON.parse:0.00, mapToXYFlow:0.10 | react 13.2ms ×12 → panes 10.7, dock-left 2.3, dock-right 0.2 | script 0.2ms / layout 91.5ms / paint 0.6ms | nodes=50 |
| 50-cards | open-cold | 8 | 176.20 | JSON.parse:0.10, mapToXYFlow:0.10 | react 21.8ms ×15 → panes 18.2, dock-left 3.0, dock-right 0.6 | n/a | nodes=50 |
| 50-cards | open-cold | 9 | 60.70 | JSON.parse:0.00, mapToXYFlow:0.10 | react 13.8ms ×11 → panes 11.5, dock-left 1.8, dock-right 0.5 | n/a | nodes=50 |
| 50-cards | install | 2 | 47.50 | - | react 6.5ms ×3 → panes 6.5 | n/a | - |
| 50-cards | install | 3 | 47.60 | - | react 6.8ms ×3 → panes 6.8 | n/a | - |
| 50-cards | install | 4 | 45.70 | - | react 6.8ms ×3 → panes 6.8 | n/a | - |
| 50-cards | install | 5 | 49.60 | - | react 7.2ms ×3 → panes 7.2 | n/a | - |
| 50-cards | install | 6 | 36.00 | - | react 8.9ms ×3 → panes 8.9 | n/a | - |
| 50-cards | install | 7 | 39.50 | - | react 5.7ms ×3 → panes 5.7 | n/a | - |
| 50-cards | install | 8 | 47.70 | - | react 5.8ms ×3 → panes 5.8 | n/a | - |
| 50-cards | install | 9 | 43.20 | - | react 5.0ms ×3 → panes 5.0 | n/a | - |
| 50-cards | drag | 2 | 33.40 | - | react 3.5ms ×2 → panes 3.5 | n/a | - |
| 50-cards | drag | 3 | 33.60 | - | react 2.0ms ×2 → panes 2.0 | n/a | - |
| 50-cards | drag | 4 | 33.30 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
| 50-cards | drag | 5 | 33.20 | - | react 2.8ms ×2 → panes 2.8 | n/a | - |
| 50-cards | drag | 6 | 32.80 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
| 50-cards | drag | 7 | 34.30 | - | react 2.0ms ×2 → panes 2.0 | n/a | - |
| 50-cards | drag | 8 | 30.40 | - | react 2.6ms ×2 → panes 2.6 | n/a | - |
| 50-cards | drag | 9 | 33.70 | - | react 1.9ms ×2 → panes 1.9 | n/a | - |
| 50-cards | pan-zoom | 2 | 29.10 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-cards | pan-zoom | 3 | 25.20 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-cards | pan-zoom | 4 | 31.30 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-cards | pan-zoom | 5 | 22.40 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-cards | pan-zoom | 6 | 28.40 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 50-cards | pan-zoom | 7 | 25.50 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-cards | pan-zoom | 8 | 27.90 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 50-cards | pan-zoom | 9 | 29.40 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 200-cards | open-cold | 10 | 806.40 | JSON.parse:0.20, mapToXYFlow:0.30 | react 41.9ms ×21 → panes 34.0, dock-left 5.0, dock-right 2.9 | script 201.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 11 | 163.50 | JSON.parse:0.30, mapToXYFlow:0.10 | react 57.3ms ×15 → panes 54.3, dock-left 2.7, dock-right 0.3 | n/a | nodes=200 |
| 200-cards | open-cold | 12 | 152.00 | JSON.parse:0.30, mapToXYFlow:0.00 | react 37.7ms ×11 → panes 34.8, dock-left 2.6, dock-right 0.3 | n/a | nodes=200 |
| 200-cards | open-cold | 13 | 185.70 | JSON.parse:0.40, mapToXYFlow:0.20 | react 61.1ms ×14 → panes 56.5, dock-left 4.2, dock-right 0.4 | n/a | nodes=200 |
| 200-cards | open-cold | 14 | 670.70 | JSON.parse:0.30, mapToXYFlow:0.60 | react 57.0ms ×12 → panes 52.0, dock-left 4.4, dock-right 0.6 | script 0.7ms / layout 487.0ms / paint 2.3ms | nodes=200 |
| 200-cards | open-cold | 15 | 171.20 | JSON.parse:0.20, mapToXYFlow:0.20 | react 59.2ms ×14 → panes 54.8, dock-left 4.0, dock-right 0.4 | n/a | nodes=200 |
| 200-cards | open-cold | 16 | 185.60 | JSON.parse:0.30, mapToXYFlow:0.40 | react 62.9ms ×12 → panes 58.5, dock-left 3.9, dock-right 0.5 | script 85.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 17 | 183.40 | JSON.parse:0.20, mapToXYFlow:0.10 | react 69.9ms ×15 → panes 65.4, dock-left 3.8, dock-right 0.7 | script 84.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 18 | 631.00 | JSON.parse:0.30, mapToXYFlow:0.50 | react 54.8ms ×12 → panes 49.3, dock-left 5.0, dock-right 0.5 | script 145.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 19 | 203.20 | JSON.parse:0.60, mapToXYFlow:0.30 | react 57.7ms ×14 → panes 49.8, dock-left 7.1, dock-right 0.8 | script 146.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | install | 2 | 194.80 | - | react 88.0ms ×3 → panes 88.0 | script 9.7ms / layout 32.6ms / paint 50.6ms | - |
| 200-cards | install | 3 | 119.50 | - | react 26.7ms ×3 → panes 26.7 | script 5.3ms / layout 106.9ms / paint 56.3ms | - |
| 200-cards | install | 4 | 133.40 | - | react 29.3ms ×3 → panes 29.3 | script 3.2ms / layout 37.1ms / paint 53.9ms | - |
| 200-cards | install | 5 | 214.70 | - | react 102.5ms ×3 → panes 102.5 | script 9.8ms / layout 36.6ms / paint 60.9ms | - |
| 200-cards | install | 6 | 137.10 | - | react 29.9ms ×3 → panes 29.9 | script 9.9ms / layout 120.2ms / paint 57.9ms | - |
| 200-cards | install | 7 | 130.50 | - | react 24.7ms ×3 → panes 24.7 | script 15.4ms / layout 40.1ms / paint 54.8ms | - |
| 200-cards | install | 8 | 124.00 | - | react 26.7ms ×3 → panes 26.7 | script 7.2ms / layout 34.3ms / paint 62.8ms | - |
| 200-cards | install | 9 | 115.50 | - | react 25.3ms ×3 → panes 25.3 | script 5.2ms / layout 37.4ms / paint 54.3ms | - |
| 200-cards | drag | 2 | 55.70 | - | react 11.2ms ×2 → panes 11.2 | n/a | - |
| 200-cards | drag | 3 | 57.90 | - | react 9.7ms ×2 → panes 9.7 | n/a | - |
| 200-cards | drag | 4 | 56.90 | - | react 8.9ms ×2 → panes 8.9 | n/a | - |
| 200-cards | drag | 5 | 58.50 | - | react 8.9ms ×2 → panes 8.9 | n/a | - |
| 200-cards | drag | 6 | 61.10 | - | react 9.1ms ×2 → panes 9.1 | n/a | - |
| 200-cards | drag | 7 | 52.50 | - | react 10.5ms ×2 → panes 10.5 | n/a | - |
| 200-cards | drag | 8 | 57.30 | - | react 9.4ms ×2 → panes 9.4 | n/a | - |
| 200-cards | drag | 9 | 57.10 | - | react 8.9ms ×2 → panes 8.9 | n/a | - |
| 200-cards | pan-zoom | 2 | 126.40 | - | react 1.0ms ×2 → panes 1.0 | script 95.0ms / layout 0.0ms / paint 0.0ms | - |
| 200-cards | pan-zoom | 3 | 102.60 | - | react 0.1ms ×1 → panes 0.1 | script 61.0ms / layout 0.0ms / paint 0.0ms | - |
| 200-cards | pan-zoom | 4 | 80.60 | - | react 4.3ms ×7 → panes 2.2, dock-left 2.0, dock-right 0.1 | n/a | - |
| 200-cards | pan-zoom | 5 | 77.20 | - | react 0.1ms ×1 → panes 0.1 | script 58.0ms / layout 0.0ms / paint 0.0ms | - |
| 200-cards | pan-zoom | 6 | 54.30 | - | react 0.2ms ×1 → panes 0.2 | n/a | - |
| 200-cards | pan-zoom | 7 | 65.70 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 200-cards | pan-zoom | 8 | 39.60 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 200-cards | pan-zoom | 9 | 36.70 | - | react 0.0ms ×1 → panes 0.0 | n/a | - |
| 500-cards | open-cold | 20 | 329.60 | JSON.parse:0.50, mapToXYFlow:0.30 | react 94.3ms ×15 → panes 91.3, dock-left 2.2, dock-right 0.8 | script 301.0ms / layout 0.0ms / paint 0.0ms | nodes=500 |
| 500-cards | open-cold | 21 | 339.40 | JSON.parse:0.50, mapToXYFlow:0.10 | react 101.1ms ×15 → panes 98.7, dock-left 2.1, dock-right 0.3 | script 183.3ms / layout 10.0ms / paint 1.5ms | nodes=500 |
| 500-cards | open-cold | 22 | 326.70 | JSON.parse:0.50, mapToXYFlow:0.20 | react 101.7ms ×14 → panes 99.0, dock-left 2.4, dock-right 0.3 | script 99.7ms / layout 1840.0ms / paint 5.2ms | nodes=500 |
| 500-cards | open-cold | 23 | 321.80 | JSON.parse:0.40, mapToXYFlow:0.20 | react 95.1ms ×15 → panes 93.0, dock-left 1.7, dock-right 0.4 | script 80.8ms / layout 0.0ms / paint 0.2ms | nodes=500 |
| 500-cards | install | 2 | 374.50 | - | react 98.1ms ×6 → panes 96.4, dock-left 1.7, dock-right 0.0 | n/a | - |
| 500-cards | install | 3 | 347.50 | - | react 98.6ms ×9 → panes 96.3, dock-left 2.3, dock-right 0.0 | script 207.9ms / layout 362.5ms / paint 274.3ms | - |
| 500-cards | install | 4 | 339.60 | - | react 102.5ms ×12 → panes 98.8, dock-left 3.7, dock-right 0.0 | n/a | - |
| 500-cards | install | 5 | 324.70 | - | react 98.4ms ×12 → panes 94.8, dock-left 3.5, dock-right 0.1 | n/a | - |
| 500-cards | install | 6 | 346.20 | - | react 105.1ms ×12 → panes 101.7, dock-left 3.3, dock-right 0.1 | n/a | - |
| 500-cards | install | 7 | 321.80 | - | react 97.9ms ×7 → panes 95.4, dock-left 2.4, dock-right 0.1 | n/a | - |
| 500-cards | install | 8 | 337.90 | - | react 98.1ms ×9 → panes 96.2, dock-left 1.9, dock-right 0.0 | script 10.0ms / layout 123.9ms / paint 126.1ms | - |
| 500-cards | install | 9 | 328.40 | - | react 93.7ms ×7 → panes 91.3, dock-left 2.2, dock-right 0.2 | n/a | - |
| 500-cards | drag | 2 | 147.20 | - | react 52.9ms ×2 → panes 52.9 | script 143.0ms / layout 73.8ms / paint 5.1ms | - |
| 500-cards | drag | 3 | 139.30 | - | react 51.0ms ×2 → panes 51.0 | script 127.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | drag | 4 | 140.10 | - | react 48.9ms ×2 → panes 48.9 | script 4.8ms / layout 68.4ms / paint 4.6ms | - |
| 500-cards | drag | 5 | 143.90 | - | react 47.8ms ×2 → panes 47.8 | script 5.9ms / layout 66.0ms / paint 5.6ms | - |
| 500-cards | drag | 6 | 141.50 | - | react 55.2ms ×2 → panes 55.2 | script 9.7ms / layout 63.1ms / paint 5.1ms | - |
| 500-cards | drag | 7 | 143.70 | - | react 49.6ms ×2 → panes 49.6 | script 125.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | drag | 8 | 177.00 | - | react 60.2ms ×2 → panes 60.2 | script 162.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | drag | 9 | 168.70 | - | react 59.8ms ×2 → panes 59.8 | script 162.3ms / layout 80.9ms / paint 8.0ms | - |
| 500-cards | pan-zoom | 2 | 531.10 | - | react 7.0ms ×8 → panes 5.2, dock-left 1.8, dock-right 0.0 | n/a | - |
| 500-cards | pan-zoom | 3 | 341.70 | - | react 0.1ms ×1 → panes 0.1 | script 283.2ms / layout 902.1ms / paint 9.6ms | - |
| 500-cards | pan-zoom | 4 | 291.70 | - | react 0.9ms ×2 → panes 0.9 | script 316.6ms / layout 13.4ms / paint 1.3ms | - |
| 500-cards | pan-zoom | 5 | 83.30 | - | react 0.5ms ×2 → panes 0.5 | script 82.4ms / layout 11.3ms / paint 1.3ms | - |
| 500-cards | pan-zoom | 6 | 73.00 | - | react 0.5ms ×2 → panes 0.5 | script 138.6ms / layout 9.8ms / paint 1.5ms | - |
| 500-cards | pan-zoom | 7 | 64.60 | - | react 0.5ms ×2 → panes 0.5 | script 48.2ms / layout 6.6ms / paint 1.1ms | - |
| 500-cards | pan-zoom | 8 | 44.20 | - | react 0.3ms ×2 → panes 0.3 | script 45.9ms / layout 5.1ms / paint 2.2ms | - |
| 500-cards | pan-zoom | 9 | 41.90 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 1000-cards | open-cold | 24 | 5166.40 | JSON.parse:0.80, mapToXYFlow:0.40 | react 223.1ms ×18 → panes 217.8, dock-right 2.7, dock-left 2.6 | script 614.0ms / layout 0.0ms / paint 0.0ms | nodes=1000 |
| 1000-cards | open-cold | 25 | 687.80 | JSON.parse:0.90, mapToXYFlow:0.40 | react 247.6ms ×15 → panes 244.3, dock-left 3.0, dock-right 0.3 | script 126.5ms / layout 0.0ms / paint 0.2ms | nodes=1000 |
| 1000-cards | open-cold | 26 | 733.30 | JSON.parse:0.90, mapToXYFlow:0.80 | react 283.7ms ×15 → panes 279.3, dock-left 3.8, dock-right 0.6 | script 156.2ms / layout 0.0ms / paint 0.2ms | nodes=1000 |
| 1000-cards | open-cold | 27 | 685.50 | JSON.parse:1.00, mapToXYFlow:0.30 | react 238.1ms ×14 → panes 234.6, dock-left 3.2, dock-right 0.3 | script 168.5ms / layout 0.0ms / paint 0.3ms | nodes=1000 |
| 1000-cards | install | 2 | 778.00 | - | react 289.4ms ×9 → panes 287.3, dock-left 2.0, dock-right 0.1 | script 578.0ms / layout 703.9ms / paint 559.8ms | - |
| 1000-cards | install | 3 | 725.60 | - | react 280.5ms ×6 → panes 278.3, dock-left 2.1, dock-right 0.1 | n/a | - |
| 1000-cards | install | 4 | 762.60 | - | react 294.4ms ×6 → panes 292.4, dock-left 1.9, dock-right 0.1 | script 57.9ms / layout 0.8ms / paint 7.3ms | - |
| 1000-cards | install | 5 | 728.80 | - | react 272.6ms ×6 → panes 270.8, dock-left 1.7, dock-right 0.1 | script 42.0ms / layout 11.8ms / paint 7.6ms | - |
| 1000-cards | install | 6 | 760.60 | - | react 298.5ms ×6 → panes 295.7, dock-left 2.8, dock-right 0.0 | n/a | - |
| 1000-cards | install | 7 | 747.60 | - | react 280.5ms ×6 → panes 278.6, dock-left 1.8, dock-right 0.1 | script 47.5ms / layout 0.8ms / paint 9.3ms | - |
| 1000-cards | install | 8 | 1136.30 | - | react 322.9ms ×6 → panes 320.8, dock-left 1.9, dock-right 0.2 | script 118.4ms / layout 336.8ms / paint 273.6ms | - |
| 1000-cards | install | 9 | 838.00 | - | react 295.7ms ×6 → panes 293.7, dock-left 2.0, dock-right 0.0 | script 159.0ms / layout 0.2ms / paint 11.7ms | - |
| 1000-cards | drag | 2 | 399.50 | - | react 210.6ms ×2 → panes 210.6 | script 381.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 3 | 401.00 | - | react 204.5ms ×2 → panes 204.5 | script 414.4ms / layout 259.9ms / paint 8.4ms | - |
| 1000-cards | drag | 4 | 398.40 | - | react 209.6ms ×2 → panes 209.6 | script 378.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 5 | 433.30 | - | react 216.8ms ×2 → panes 216.8 | script 447.6ms / layout 300.0ms / paint 8.7ms | - |
| 1000-cards | drag | 6 | 383.60 | - | react 192.2ms ×2 → panes 192.2 | script 354.4ms / layout 333.2ms / paint 10.6ms | - |
| 1000-cards | drag | 7 | 368.00 | - | react 182.8ms ×2 → panes 182.8 | script 347.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 8 | 400.80 | - | react 210.1ms ×2 → panes 210.1 | script 376.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 9 | 354.30 | - | react 182.0ms ×2 → panes 182.0 | script 330.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | pan-zoom | 2 | 807.30 | - | react 1.9ms ×2 → panes 1.9 | script 79.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | pan-zoom | 3 | 489.10 | - | react 1.0ms ×2 → panes 1.0 | script 448.0ms / layout 686.2ms / paint 3.9ms | - |
| 1000-cards | pan-zoom | 4 | 67.20 | - | react 1.2ms ×2 → panes 1.2 | script 310.4ms / layout 21.0ms / paint 1.9ms | - |
| 1000-cards | pan-zoom | 5 | 131.30 | - | react 1.3ms ×2 → panes 1.3 | script 117.3ms / layout 22.0ms / paint 3.4ms | - |
| 1000-cards | pan-zoom | 6 | 95.30 | - | react 1.0ms ×2 → panes 1.0 | script 186.0ms / layout 15.5ms / paint 1.7ms | - |
| 1000-cards | pan-zoom | 7 | 133.00 | - | react 1.0ms ×2 → panes 1.0 | script 85.6ms / layout 11.5ms / paint 1.8ms | - |
| 1000-cards | pan-zoom | 8 | 94.90 | - | react 1.1ms ×2 → panes 1.1 | script 52.9ms / layout 8.6ms / paint 4.0ms | - |
| 1000-cards | pan-zoom | 9 | 61.00 | - | react 1.0ms ×2 → panes 1.0 | script 83.2ms / layout 1.0ms / paint 2.3ms | - |
