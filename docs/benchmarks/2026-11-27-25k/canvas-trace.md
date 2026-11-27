# Canvas — End-to-End Trace

- **Generated**: 2026-11-27T06:38:08.766Z
- **Windows**: 124
- **Surface**: canvas
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 50-cards | open-cold | 10 | 233.00 / 457.80 / 457.80 | 0.14 / 0.00 / 0.00 / 0.00 | 20.67 / 79.47 | 6848 (text) | JSON.parse:0.10, mapToXYFlow:0.10 | 43.60 | 166.00 | 5582.6 | n/a |
| 50-cards | install | 8 | 91.20 / 214.40 / 214.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.50 | 0.00 | 3137.1 | n/a |
| 50-cards | drag | 8 | 47.70 / 114.20 / 114.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.50 | 109.00 | 0.0 | n/a |
| 50-cards | pan-zoom | 8 | 31.50 / 44.20 / 44.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-cards | open-cold | 10 | 649.40 / 763.50 / 763.50 | 0.10 / 0.00 / 0.00 / 0.00 | 12.07 / 20.65 | 28043 (text) | JSON.parse:0.20, mapToXYFlow:0.00 | 21.60 | 115.00 | 13364.9 | n/a |
| 200-cards | install | 8 | 133.00 / 175.60 / 175.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.40 | 134.00 | 20540.9 | n/a |
| 200-cards | drag | 8 | 56.20 / 79.10 / 79.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.40 | 58.00 | -12941.3 | n/a |
| 200-cards | pan-zoom | 8 | 41.70 / 127.60 / 127.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 15.00 | 94.00 | 1616.0 | n/a |
| 500-cards | open-cold | 4 | 482.20 / 2071.40 / 2071.40 | 0.12 / 0.00 / 0.00 / 0.00 | 13.55 / 15.20 | 71128 (text) | JSON.parse:0.50, mapToXYFlow:0.10 | 25.10 | 328.00 | 20174.5 | n/a |
| 500-cards | install | 8 | 496.10 / 655.40 / 655.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.90 | 50.00 | 8798.1 | n/a |
| 500-cards | drag | 8 | 166.80 / 195.40 / 195.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.80 | 184.00 | -12136.6 | n/a |
| 500-cards | pan-zoom | 8 | 77.50 / 284.60 / 284.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 16.90 | 115.00 | 1046.3 | n/a |
| 1000-cards | open-cold | 4 | 927.10 / 3128.00 / 3128.00 | 0.16 / 0.00 / 0.00 / 0.00 | 13.44 / 49.94 | 143103 (text) | JSON.parse:0.90, mapToXYFlow:0.40 | 27.20 | 687.00 | 37351.1 | n/a |
| 1000-cards | install | 8 | 783.00 / 1002.70 / 1002.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.90 | 59.00 | 30514.1 | n/a |
| 1000-cards | drag | 8 | 366.40 / 568.20 / 568.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.00 | 545.00 | -6932.9 | n/a |
| 1000-cards | pan-zoom | 8 | 87.80 / 539.10 / 539.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 26.80 | 386.00 | 1074.2 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 50-cards | open-cold | 6 | 605.60 | 550.40 | 47.60 | 7.60 |
| 50-cards | install | 5 | 355.80 | 96.90 | 102.10 | 156.80 |
| 50-cards | drag | 4 | 331.30 | 207.90 | 104.10 | 19.30 |
| 200-cards | open-cold | 9 | 1269.00 | 773.20 | 493.50 | 2.30 |
| 200-cards | install | 8 | 852.20 | 26.00 | 328.20 | 498.00 |
| 200-cards | drag | 3 | 161.00 | 161.00 | 0.00 | 0.00 |
| 200-cards | pan-zoom | 4 | 464.40 | 434.40 | 27.80 | 2.20 |
| 500-cards | open-cold | 5 | 1978.90 | 1965.80 | 11.70 | 1.40 |
| 500-cards | install | 5 | 1649.20 | 238.60 | 689.80 | 720.80 |
| 500-cards | drag | 12 | 1521.90 | 1016.60 | 473.50 | 31.80 |
| 500-cards | pan-zoom | 7 | 830.20 | 485.20 | 333.40 | 11.60 |
| 1000-cards | open-cold | 7 | 2042.90 | 2042.00 | 0.80 | 0.10 |
| 1000-cards | install | 6 | 1140.80 | 262.40 | 505.40 | 373.00 |
| 1000-cards | drag | 10 | 3598.50 | 3003.90 | 576.70 | 17.90 |
| 1000-cards | pan-zoom | 10 | 1962.60 | 1834.60 | 116.10 | 11.90 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-cards | Browser | 82624 | -2.7 | n/a | 0.3 |
| 50-cards | GPU | 82670 | 1.0 | n/a | 1.1 |
| 50-cards | Utility | 82672 | -0.1 | n/a | 0.0 |
| 50-cards | Tab | 82678 | -18.4 | n/a | 7.5 |
| 50-cards | Utility | 82686 | 22.1 | n/a | 0.9 |
| 50-cards | MainHeap | 82624 | -3.0 | -0.7 | 0.0 |
| 200-cards | Browser | 82624 | 0.2 | n/a | 0.1 |
| 200-cards | GPU | 82670 | 4.6 | n/a | 0.5 |
| 200-cards | Utility | 82672 | 0.0 | n/a | 0.0 |
| 200-cards | Tab | 82678 | 36.7 | n/a | 7.4 |
| 200-cards | Utility | 82686 | 0.5 | n/a | 0.4 |
| 200-cards | MainHeap | 82624 | 0.4 | 0.5 | 0.0 |
| 500-cards | Browser | 82624 | -0.8 | n/a | 0.1 |
| 500-cards | GPU | 82670 | 0.7 | n/a | 0.5 |
| 500-cards | Utility | 82672 | 0.0 | n/a | 0.0 |
| 500-cards | Tab | 82678 | 93.5 | n/a | 7.5 |
| 500-cards | Utility | 82686 | 1.0 | n/a | 0.2 |
| 500-cards | MainHeap | 82624 | -0.7 | 0.1 | 0.0 |
| 1000-cards | Browser | 82624 | -0.4 | n/a | 0.0 |
| 1000-cards | GPU | 82670 | 0.4 | n/a | 0.2 |
| 1000-cards | Utility | 82672 | -0.1 | n/a | 0.0 |
| 1000-cards | Tab | 82678 | 264.2 | n/a | 7.7 |
| 1000-cards | Utility | 82686 | 5.3 | n/a | 0.1 |
| 1000-cards | MainHeap | 82624 | -0.5 | -0.4 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-cards:start | Browser | 82624 | 222.9 | n/a | 0.5 |
| 50-cards:start | GPU | 82670 | 225.8 | n/a | 0.0 |
| 50-cards:start | Utility | 82672 | 87.7 | n/a | 0.0 |
| 50-cards:start | Tab | 82678 | 468.5 | n/a | 0.9 |
| 50-cards:start | Utility | 82686 | 279.0 | n/a | 0.0 |
| 50-cards:start | MainHeap | 82624 | 222.3 | 10.4 | 0.0 |
| 50-cards:end | Browser | 82624 | 220.2 | n/a | 0.3 |
| 50-cards:end | GPU | 82670 | 226.9 | n/a | 1.1 |
| 50-cards:end | Utility | 82672 | 87.6 | n/a | 0.0 |
| 50-cards:end | Tab | 82678 | 450.2 | n/a | 7.5 |
| 50-cards:end | Utility | 82686 | 301.1 | n/a | 0.9 |
| 50-cards:end | MainHeap | 82624 | 219.3 | 9.7 | 0.0 |
| 200-cards:start | Browser | 82624 | 220.6 | n/a | 27.5 |
| 200-cards:start | GPU | 82670 | 226.9 | n/a | 0.0 |
| 200-cards:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 200-cards:start | Tab | 82678 | 450.2 | n/a | 0.0 |
| 200-cards:start | Utility | 82686 | 301.2 | n/a | 0.0 |
| 200-cards:start | MainHeap | 82624 | 219.7 | 9.7 | 0.0 |
| 200-cards:end | Browser | 82624 | 220.8 | n/a | 0.1 |
| 200-cards:end | GPU | 82670 | 231.4 | n/a | 0.5 |
| 200-cards:end | Utility | 82672 | 87.6 | n/a | 0.0 |
| 200-cards:end | Tab | 82678 | 486.8 | n/a | 7.4 |
| 200-cards:end | Utility | 82686 | 301.7 | n/a | 0.4 |
| 200-cards:end | MainHeap | 82624 | 220.1 | 10.2 | 0.0 |
| 500-cards:start | Browser | 82624 | 221.0 | n/a | 0.0 |
| 500-cards:start | GPU | 82670 | 231.4 | n/a | 0.0 |
| 500-cards:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 500-cards:start | Tab | 82678 | 486.8 | n/a | 0.0 |
| 500-cards:start | Utility | 82686 | 301.7 | n/a | 0.0 |
| 500-cards:start | MainHeap | 82624 | 220.3 | 10.2 | 0.0 |
| 500-cards:end | Browser | 82624 | 220.2 | n/a | 0.1 |
| 500-cards:end | GPU | 82670 | 232.1 | n/a | 0.5 |
| 500-cards:end | Utility | 82672 | 87.6 | n/a | 0.0 |
| 500-cards:end | Tab | 82678 | 580.3 | n/a | 7.5 |
| 500-cards:end | Utility | 82686 | 302.7 | n/a | 0.2 |
| 500-cards:end | MainHeap | 82624 | 219.6 | 10.3 | 0.0 |
| 1000-cards:start | Browser | 82624 | 220.6 | n/a | 0.0 |
| 1000-cards:start | GPU | 82670 | 232.1 | n/a | 0.0 |
| 1000-cards:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 1000-cards:start | Tab | 82678 | 580.3 | n/a | 0.0 |
| 1000-cards:start | Utility | 82686 | 302.7 | n/a | 0.0 |
| 1000-cards:start | MainHeap | 82624 | 220.0 | 10.3 | 0.0 |
| run-end | Browser | 82624 | 220.2 | n/a | 0.0 |
| run-end | GPU | 82670 | 232.5 | n/a | 0.2 |
| run-end | Utility | 82672 | 87.5 | n/a | 0.0 |
| run-end | Tab | 82678 | 844.5 | n/a | 7.7 |
| run-end | Utility | 82686 | 307.9 | n/a | 0.1 |
| run-end | MainHeap | 82624 | 219.5 | 9.9 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 50-cards | open-cold | 0 | 457.80 | JSON.parse:0.20, mapToXYFlow:0.80 | react 54.6ms ×22 → panes 39.4, dock-right 10.8, dock-left 4.4 | n/a | nodes=50 |
| 50-cards | open-cold | 1 | 280.90 | JSON.parse:0.10, mapToXYFlow:0.10 | react 33.7ms ×14 → panes 23.6, dock-left 9.2, dock-right 0.9 | script 166.0ms / layout 0.0ms / paint 0.0ms | nodes=50 |
| 50-cards | open-cold | 2 | 266.70 | JSON.parse:0.10, mapToXYFlow:5.60 | react 125.1ms ×14 → panes 100.5, dock-left 22.6, dock-right 2.0 | script 131.0ms / layout 0.0ms / paint 0.0ms | nodes=50 |
| 50-cards | open-cold | 3 | 104.50 | JSON.parse:0.20, mapToXYFlow:0.00 | react 23.2ms ×11 → panes 19.4, dock-left 3.4, dock-right 0.4 | n/a | nodes=50 |
| 50-cards | open-cold | 4 | 104.20 | JSON.parse:0.10, mapToXYFlow:0.10 | react 25.6ms ×11 → panes 21.2, dock-left 3.9, dock-right 0.5 | n/a | nodes=50 |
| 50-cards | open-cold | 5 | 321.50 | JSON.parse:0.20, mapToXYFlow:0.10 | react 30.0ms ×15 → panes 25.8, dock-left 3.3, dock-right 0.9 | n/a | nodes=50 |
| 50-cards | open-cold | 6 | 318.00 | JSON.parse:0.10, mapToXYFlow:0.00 | react 47.0ms ×12 → panes 34.5, dock-left 11.5, dock-right 1.0 | script 86.0ms / layout 0.0ms / paint 0.0ms | nodes=50 |
| 50-cards | open-cold | 7 | 191.00 | JSON.parse:0.20, mapToXYFlow:0.20 | react 60.9ms ×11 → panes 50.8, dock-left 8.9, dock-right 1.2 | script 82.0ms / layout 0.0ms / paint 0.0ms | nodes=50 |
| 50-cards | open-cold | 8 | 151.20 | JSON.parse:0.20, mapToXYFlow:0.30 | react 47.1ms ×15 → panes 34.8, dock-left 11.1, dock-right 1.2 | script 85.4ms / layout 47.6ms / paint 7.6ms | nodes=50 |
| 50-cards | open-cold | 9 | 233.00 | JSON.parse:0.10, mapToXYFlow:0.10 | react 22.4ms ×12 → panes 19.0, dock-left 3.0, dock-right 0.4 | n/a | nodes=50 |
| 50-cards | install | 2 | 91.20 | - | react 11.8ms ×3 → panes 11.8 | script 15.0ms / layout 18.2ms / paint 45.1ms | - |
| 50-cards | install | 3 | 61.00 | - | react 9.2ms ×3 → panes 9.2 | n/a | - |
| 50-cards | install | 4 | 122.30 | - | react 14.1ms ×3 → panes 14.1 | script 14.8ms / layout 14.0ms / paint 21.4ms | - |
| 50-cards | install | 5 | 147.30 | - | react 25.3ms ×3 → panes 25.3 | script 63.5ms / layout 3.8ms / paint 0.8ms | - |
| 50-cards | install | 6 | 214.40 | - | react 43.5ms ×3 → panes 43.5 | script 2.8ms / layout 38.9ms / paint 44.0ms | - |
| 50-cards | install | 7 | 96.50 | - | react 20.3ms ×3 → panes 20.3 | n/a | - |
| 50-cards | install | 8 | 69.70 | - | react 10.9ms ×3 → panes 10.9 | script 0.8ms / layout 27.2ms / paint 45.5ms | - |
| 50-cards | install | 9 | 62.30 | - | react 10.4ms ×3 → panes 10.4 | n/a | - |
| 50-cards | drag | 2 | 48.30 | - | react 5.0ms ×2 → panes 5.0 | script 8.7ms / layout 44.4ms / paint 9.5ms | - |
| 50-cards | drag | 3 | 71.80 | - | react 4.4ms ×2 → panes 4.4 | n/a | - |
| 50-cards | drag | 4 | 98.70 | - | react 9.5ms ×2 → panes 9.5 | script 89.0ms / layout 0.0ms / paint 0.0ms | - |
| 50-cards | drag | 5 | 35.60 | - | react 4.2ms ×2 → panes 4.2 | n/a | - |
| 50-cards | drag | 6 | 47.70 | - | react 4.0ms ×2 → panes 4.0 | n/a | - |
| 50-cards | drag | 7 | 114.20 | - | react 27.4ms ×2 → panes 27.4 | script 109.0ms / layout 0.0ms / paint 0.0ms | - |
| 50-cards | drag | 8 | 35.80 | - | react 2.8ms ×2 → panes 2.8 | script 1.2ms / layout 59.7ms / paint 9.8ms | - |
| 50-cards | drag | 9 | 35.30 | - | react 2.7ms ×2 → panes 2.7 | n/a | - |
| 50-cards | pan-zoom | 2 | 44.20 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 50-cards | pan-zoom | 3 | 17.90 | - | react 0.2ms ×1 → panes 0.2 | n/a | - |
| 50-cards | pan-zoom | 4 | 29.60 | - | react 0.2ms ×1 → panes 0.2 | n/a | - |
| 50-cards | pan-zoom | 5 | 31.50 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 50-cards | pan-zoom | 6 | 31.50 | - | react 0.2ms ×1 → panes 0.2 | n/a | - |
| 50-cards | pan-zoom | 7 | 31.40 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 50-cards | pan-zoom | 8 | 32.00 | - | react 0.2ms ×1 → panes 0.2 | n/a | - |
| 50-cards | pan-zoom | 9 | 31.70 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 200-cards | open-cold | 10 | 698.20 | JSON.parse:0.20, mapToXYFlow:0.20 | react 39.7ms ×18 → panes 35.5, dock-left 2.8, dock-right 1.4 | script 101.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 11 | 293.20 | JSON.parse:0.20, mapToXYFlow:0.10 | react 42.0ms ×14 → panes 35.2, dock-left 6.4, dock-right 0.4 | n/a | nodes=200 |
| 200-cards | open-cold | 12 | 660.50 | JSON.parse:0.20, mapToXYFlow:0.00 | react 34.7ms ×15 → panes 31.9, dock-left 2.4, dock-right 0.4 | script 5.2ms / layout 493.5ms / paint 2.3ms | nodes=200 |
| 200-cards | open-cold | 13 | 649.40 | JSON.parse:0.30, mapToXYFlow:0.00 | react 32.9ms ×12 → panes 30.9, dock-left 1.7, dock-right 0.3 | script 99.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 14 | 763.50 | JSON.parse:0.20, mapToXYFlow:0.00 | react 47.3ms ×15 → panes 45.0, dock-left 2.1, dock-right 0.2 | script 115.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 15 | 696.80 | JSON.parse:0.40, mapToXYFlow:0.20 | react 76.1ms ×12 → panes 69.9, dock-left 5.4, dock-right 0.8 | script 162.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 16 | 155.40 | JSON.parse:0.20, mapToXYFlow:0.00 | react 35.8ms ×14 → panes 33.0, dock-left 2.4, dock-right 0.4 | n/a | nodes=200 |
| 200-cards | open-cold | 17 | 608.60 | JSON.parse:0.20, mapToXYFlow:0.00 | react 30.0ms ×12 → panes 28.0, dock-left 1.8, dock-right 0.2 | script 84.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 18 | 642.50 | JSON.parse:0.30, mapToXYFlow:0.10 | react 39.1ms ×15 → panes 37.0, dock-left 1.9, dock-right 0.2 | script 100.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | open-cold | 19 | 654.30 | JSON.parse:0.20, mapToXYFlow:0.10 | react 35.5ms ×12 → panes 32.9, dock-left 2.2, dock-right 0.4 | script 107.0ms / layout 0.0ms / paint 0.0ms | nodes=200 |
| 200-cards | install | 2 | 134.60 | - | react 33.2ms ×3 → panes 33.2 | script 1.5ms / layout 42.2ms / paint 61.4ms | - |
| 200-cards | install | 3 | 155.20 | - | react 32.3ms ×3 → panes 32.3 | script 0.2ms / layout 42.9ms / paint 62.7ms | - |
| 200-cards | install | 4 | 154.10 | - | react 27.5ms ×3 → panes 27.5 | script 0.3ms / layout 43.7ms / paint 63.7ms | - |
| 200-cards | install | 5 | 175.60 | - | react 34.5ms ×3 → panes 34.5 | script 5.1ms / layout 39.4ms / paint 61.7ms | - |
| 200-cards | install | 6 | 133.00 | - | react 24.1ms ×3 → panes 24.1 | script 0.2ms / layout 51.0ms / paint 69.7ms | - |
| 200-cards | install | 7 | 129.80 | - | react 26.9ms ×3 → panes 26.9 | script 12.6ms / layout 33.7ms / paint 58.8ms | - |
| 200-cards | install | 8 | 127.90 | - | react 27.9ms ×3 → panes 27.9 | script 4.1ms / layout 37.8ms / paint 59.9ms | - |
| 200-cards | install | 9 | 130.20 | - | react 28.1ms ×3 → panes 28.1 | script 2.0ms / layout 37.5ms / paint 60.1ms | - |
| 200-cards | drag | 2 | 71.10 | - | react 12.7ms ×2 → panes 12.7 | script 51.0ms / layout 0.0ms / paint 0.0ms | - |
| 200-cards | drag | 3 | 55.60 | - | react 9.5ms ×2 → panes 9.5 | n/a | - |
| 200-cards | drag | 4 | 56.00 | - | react 9.7ms ×2 → panes 9.7 | n/a | - |
| 200-cards | drag | 5 | 54.60 | - | react 12.4ms ×2 → panes 12.4 | n/a | - |
| 200-cards | drag | 6 | 64.70 | - | react 13.4ms ×2 → panes 13.4 | script 58.0ms / layout 0.0ms / paint 0.0ms | - |
| 200-cards | drag | 7 | 79.10 | - | react 12.0ms ×2 → panes 12.0 | script 52.0ms / layout 0.0ms / paint 0.0ms | - |
| 200-cards | drag | 8 | 56.20 | - | react 10.9ms ×2 → panes 10.9 | n/a | - |
| 200-cards | drag | 9 | 60.40 | - | react 9.0ms ×2 → panes 9.0 | n/a | - |
| 200-cards | pan-zoom | 2 | 127.60 | - | react 1.2ms ×2 → panes 1.2 | script 94.0ms / layout 0.0ms / paint 0.0ms | - |
| 200-cards | pan-zoom | 3 | 123.90 | - | react 6.4ms ×6 → panes 3.7, dock-left 2.6, dock-right 0.1 | script 291.8ms / layout 22.6ms / paint 1.5ms | - |
| 200-cards | pan-zoom | 4 | 14.00 | - | react 0.0ms ×1 → panes 0.0 | n/a | - |
| 200-cards | pan-zoom | 5 | 47.10 | - | react 0.1ms ×1 → panes 0.1 | n/a | - |
| 200-cards | pan-zoom | 6 | 65.60 | - | react 0.0ms ×1 → panes 0.0 | n/a | - |
| 200-cards | pan-zoom | 7 | 30.70 | - | react 0.0ms ×1 → panes 0.0 | n/a | - |
| 200-cards | pan-zoom | 8 | 41.70 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 200-cards | pan-zoom | 9 | 25.30 | - | react 0.1ms ×2 → panes 0.1 | script 48.6ms / layout 5.2ms / paint 0.7ms | - |
| 500-cards | open-cold | 20 | 2071.40 | JSON.parse:0.60, mapToXYFlow:0.10 | react 124.5ms ×17 → panes 120.9, dock-left 2.1, dock-right 1.5 | script 412.0ms / layout 0.0ms / paint 0.0ms | nodes=500 |
| 500-cards | open-cold | 21 | 482.20 | JSON.parse:0.70, mapToXYFlow:0.10 | react 110.8ms ×17 → panes 102.1, dock-left 8.3, dock-right 0.4 | script 65.5ms / layout 0.4ms / paint 0.1ms | nodes=500 |
| 500-cards | open-cold | 22 | 357.80 | JSON.parse:0.50, mapToXYFlow:0.20 | react 104.8ms ×15 → panes 100.7, dock-left 3.7, dock-right 0.4 | script 1373.5ms / layout 10.8ms / paint 1.3ms | nodes=500 |
| 500-cards | open-cold | 23 | 1664.60 | JSON.parse:0.30, mapToXYFlow:0.20 | react 103.4ms ×15 → panes 100.8, dock-left 2.1, dock-right 0.5 | script 114.8ms / layout 0.5ms / paint 0.0ms | nodes=500 |
| 500-cards | install | 2 | 454.60 | - | react 142.1ms ×12 → panes 137.5, dock-left 4.5, dock-right 0.1 | script 111.5ms / layout 135.6ms / paint 159.3ms | - |
| 500-cards | install | 3 | 409.40 | - | react 133.9ms ×6 → panes 131.4, dock-left 2.5, dock-right 0.0 | n/a | - |
| 500-cards | install | 4 | 549.10 | - | react 221.8ms ×9 → panes 216.0, dock-left 5.7, dock-right 0.1 | script 7.5ms / layout 169.2ms / paint 176.5ms | - |
| 500-cards | install | 5 | 655.40 | - | react 269.5ms ×6 → panes 254.3, dock-left 14.9, dock-right 0.3 | n/a | - |
| 500-cards | install | 6 | 395.20 | - | react 123.1ms ×6 → panes 120.8, dock-left 2.2, dock-right 0.1 | n/a | - |
| 500-cards | install | 7 | 625.90 | - | react 174.8ms ×9 → panes 171.7, dock-left 3.0, dock-right 0.1 | script 60.3ms / layout 164.0ms / paint 161.8ms | - |
| 500-cards | install | 8 | 537.20 | - | react 167.3ms ×6 → panes 164.1, dock-left 3.1, dock-right 0.1 | n/a | - |
| 500-cards | install | 9 | 496.10 | - | react 130.1ms ×6 → panes 127.7, dock-left 2.3, dock-right 0.1 | script 59.3ms / layout 221.0ms / paint 223.2ms | - |
| 500-cards | drag | 2 | 152.50 | - | react 66.0ms ×2 → panes 66.0 | script 147.1ms / layout 92.7ms / paint 6.1ms | - |
| 500-cards | drag | 3 | 155.80 | - | react 64.1ms ×2 → panes 64.1 | script 149.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | drag | 4 | 158.10 | - | react 60.2ms ×2 → panes 60.2 | script 142.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | drag | 5 | 166.80 | - | react 66.1ms ×2 → panes 66.1 | script 155.0ms / layout 0.0ms / paint 0.0ms | - |
| 500-cards | drag | 6 | 181.50 | - | react 65.1ms ×2 → panes 65.1 | script 0.2ms / layout 88.1ms / paint 6.1ms | - |
| 500-cards | drag | 7 | 190.10 | - | react 66.2ms ×2 → panes 66.2 | script 267.4ms / layout 91.0ms / paint 6.5ms | - |
| 500-cards | drag | 8 | 187.00 | - | react 81.2ms ×2 → panes 81.2 | script 5.5ms / layout 87.6ms / paint 6.4ms | - |
| 500-cards | drag | 9 | 195.40 | - | react 80.9ms ×2 → panes 80.9 | script 150.4ms / layout 114.1ms / paint 6.7ms | - |
| 500-cards | pan-zoom | 2 | 284.60 | - | react 1.9ms ×2 → panes 1.9 | script 69.1ms / layout 106.0ms / paint 6.7ms | - |
| 500-cards | pan-zoom | 3 | 214.90 | - | react 1.3ms ×2 → panes 1.3 | script 126.5ms / layout 198.1ms / paint 1.5ms | - |
| 500-cards | pan-zoom | 4 | 181.50 | - | react 0.6ms ×2 → panes 0.6 | script 115.4ms / layout 10.3ms / paint 1.1ms | - |
| 500-cards | pan-zoom | 5 | 93.90 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 500-cards | pan-zoom | 6 | 77.50 | - | react 0.3ms ×2 → panes 0.3 | script 125.9ms / layout 10.7ms / paint 1.1ms | - |
| 500-cards | pan-zoom | 7 | 45.90 | - | react 1.0ms ×2 → panes 1.0 | script 48.3ms / layout 8.3ms / paint 1.2ms | - |
| 500-cards | pan-zoom | 8 | 69.70 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 500-cards | pan-zoom | 9 | 68.00 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 1000-cards | open-cold | 24 | 2985.90 | JSON.parse:0.90, mapToXYFlow:0.30 | react 267.5ms ×16 → panes 263.0, dock-left 2.3, dock-right 2.2 | script 771.0ms / layout 0.0ms / paint 0.0ms | nodes=1000 |
| 1000-cards | open-cold | 25 | 927.10 | JSON.parse:3.00, mapToXYFlow:2.10 | react 330.1ms ×14 → panes 315.8, dock-left 13.2, dock-right 1.1 | script 209.5ms / layout 0.4ms / paint 0.0ms | nodes=1000 |
| 1000-cards | open-cold | 26 | 906.40 | JSON.parse:0.90, mapToXYFlow:0.40 | react 314.4ms ×14 → panes 311.4, dock-left 2.8, dock-right 0.2 | script 869.0ms / layout 0.0ms / paint 0.0ms | nodes=1000 |
| 1000-cards | open-cold | 27 | 3128.00 | JSON.parse:1.20, mapToXYFlow:0.40 | react 300.0ms ×15 → panes 296.8, dock-left 2.8, dock-right 0.4 | script 192.5ms / layout 0.4ms / paint 0.1ms | nodes=1000 |
| 1000-cards | install | 2 | 783.00 | - | react 344.7ms ×6 → panes 342.9, dock-left 1.8, dock-right 0.0 | n/a | - |
| 1000-cards | install | 3 | 800.20 | - | react 348.7ms ×6 → panes 346.6, dock-left 2.0, dock-right 0.1 | n/a | - |
| 1000-cards | install | 4 | 742.60 | - | react 323.6ms ×6 → panes 321.8, dock-left 1.8, dock-right 0.0 | script 42.3ms / layout 6.5ms / paint 1.4ms | - |
| 1000-cards | install | 5 | 733.20 | - | react 314.5ms ×6 → panes 313.0, dock-left 1.4, dock-right 0.1 | n/a | - |
| 1000-cards | install | 6 | 764.20 | - | react 306.1ms ×6 → panes 304.1, dock-left 1.9, dock-right 0.1 | n/a | - |
| 1000-cards | install | 7 | 940.30 | - | react 404.1ms ×6 → panes 401.8, dock-left 2.2, dock-right 0.1 | script 48.4ms / layout 7.8ms / paint 1.3ms | - |
| 1000-cards | install | 8 | 1002.70 | - | react 406.8ms ×6 → panes 404.4, dock-left 2.4, dock-right 0.0 | script 125.1ms / layout 483.7ms / paint 369.1ms | - |
| 1000-cards | install | 9 | 827.40 | - | react 344.3ms ×6 → panes 342.2, dock-left 2.1, dock-right 0.0 | script 46.6ms / layout 7.4ms / paint 1.2ms | - |
| 1000-cards | drag | 2 | 366.50 | - | react 231.5ms ×2 → panes 231.5 | script 342.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 3 | 366.30 | - | react 230.0ms ×2 → panes 230.0 | script 373.2ms / layout 288.5ms / paint 7.9ms | - |
| 1000-cards | drag | 4 | 366.40 | - | react 237.1ms ×2 → panes 237.1 | script 347.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 5 | 371.60 | - | react 234.0ms ×2 → panes 234.0 | script 347.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 6 | 568.20 | - | react 249.1ms ×2 → panes 249.1 | script 545.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 7 | 369.80 | - | react 238.0ms ×2 → panes 238.0 | script 345.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | drag | 8 | 364.60 | - | react 231.5ms ×2 → panes 231.5 | script 375.7ms / layout 288.2ms / paint 10.0ms | - |
| 1000-cards | drag | 9 | 351.20 | - | react 224.4ms ×2 → panes 224.4 | script 329.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | pan-zoom | 2 | 539.10 | - | react 0.0ms ×1 → panes 0.0 | script 793.6ms / layout 31.4ms / paint 1.6ms | - |
| 1000-cards | pan-zoom | 3 | 420.90 | - | react 1.3ms ×2 → panes 1.3 | script 526.2ms / layout 24.6ms / paint 1.6ms | - |
| 1000-cards | pan-zoom | 4 | 110.60 | - | react 1.3ms ×2 → panes 1.3 | script 140.4ms / layout 18.1ms / paint 1.5ms | - |
| 1000-cards | pan-zoom | 5 | 38.10 | - | react 0.1ms ×1 → panes 0.1 | script 144.7ms / layout 21.2ms / paint 3.8ms | - |
| 1000-cards | pan-zoom | 6 | 132.50 | - | react 1.1ms ×2 → panes 1.1 | script 80.0ms / layout 0.0ms / paint 0.0ms | - |
| 1000-cards | pan-zoom | 7 | 79.20 | - | react 1.0ms ×2 → panes 1.0 | script 85.7ms / layout 13.6ms / paint 2.1ms | - |
| 1000-cards | pan-zoom | 8 | 87.80 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 1000-cards | pan-zoom | 9 | 37.10 | - | react 0.1ms ×1 → panes 0.1 | script 64.0ms / layout 7.2ms / paint 1.3ms | - |
