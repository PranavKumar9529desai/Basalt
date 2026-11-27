# Drawing — End-to-End Trace

- **Generated**: 2026-11-27T16:43:20.488Z
- **Windows**: 86
- **Surface**: drawing
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 50-elements | open-cold | 5 | 58.50 / 748.00 / 748.00 | 0.04 / 0.16 / 0.00 / 0.00 | 8.76 / 238.26 | 44407 (json) | JSON.parse:0.20 | 15.80 | 129.00 | 4256.0 | n/a |
| 50-elements | install | 8 | 33.30 / 33.40 / 33.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.20 | 0.00 | 0.0 | n/a |
| 50-elements | pan | 8 | 31.10 / 34.10 / 34.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 50-elements | zoom | 8 | 31.40 / 32.70 / 32.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-elements | open-cold | 5 | 59.50 / 182.30 / 182.30 | 0.18 / 0.32 / 0.00 / 0.00 | 7.59 / 12.49 | 177931 (json) | JSON.parse:0.40 | 13.70 | 128.00 | 5333.2 | n/a |
| 200-elements | install | 8 | 33.50 / 33.60 / 33.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 0.0 | n/a |
| 200-elements | pan | 8 | 31.00 / 33.10 / 33.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-elements | zoom | 8 | 31.20 / 33.40 / 33.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 500-elements | open-cold | 4 | 62.90 / 71.50 / 71.50 | 0.17 / 1.09 / 0.00 / 0.00 | 8.22 / 11.30 | 445811 (json) | JSON.parse:0.80 | 13.30 | 0.00 | 7361.9 | n/a |
| 500-elements | install | 8 | 33.30 / 33.60 / 33.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 0.0 | n/a |
| 500-elements | pan | 8 | 31.40 / 33.30 / 33.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 500-elements | zoom | 8 | 31.10 / 34.20 / 34.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 50-elements | open-cold | 2 | 258.70 | 258.60 | 0.00 | 0.10 |
| 200-elements | open-cold | 2 | 260.60 | 259.20 | 0.30 | 1.10 |
| 500-elements | open-cold | 1 | 111.00 | 110.90 | 0.00 | 0.10 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-elements | Browser | 509509 | 6.1 | n/a | 0.5 |
| 50-elements | GPU | 509553 | 2.8 | n/a | 1.0 |
| 50-elements | Utility | 509556 | 0.1 | n/a | 0.0 |
| 50-elements | Tab | 509564 | 13.0 | n/a | 4.0 |
| 50-elements | Utility | 509572 | 12.2 | n/a | 0.9 |
| 50-elements | MainHeap | 509509 | 5.5 | -4.0 | 0.0 |
| 200-elements | Browser | 509509 | -0.0 | n/a | 0.3 |
| 200-elements | GPU | 509553 | 0.3 | n/a | 0.9 |
| 200-elements | Utility | 509556 | 0.0 | n/a | 0.0 |
| 200-elements | Tab | 509564 | -1.1 | n/a | 3.9 |
| 200-elements | Utility | 509572 | 18.5 | n/a | 1.7 |
| 200-elements | MainHeap | 509509 | 0.5 | 0.1 | 0.0 |
| 500-elements | Browser | 509509 | 1.4 | n/a | 0.3 |
| 500-elements | GPU | 509553 | -0.3 | n/a | 0.8 |
| 500-elements | Utility | 509556 | -0.4 | n/a | 0.0 |
| 500-elements | Tab | 509564 | -3.6 | n/a | 5.1 |
| 500-elements | Utility | 509572 | 1.0 | n/a | 1.6 |
| 500-elements | MainHeap | 509509 | 1.6 | 0.7 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-elements:start | Browser | 509509 | 214.9 | n/a | 0.3 |
| 50-elements:start | GPU | 509553 | 223.9 | n/a | 0.0 |
| 50-elements:start | Utility | 509556 | 84.0 | n/a | 0.0 |
| 50-elements:start | Tab | 509564 | 624.5 | n/a | 3.5 |
| 50-elements:start | Utility | 509572 | 267.7 | n/a | 0.3 |
| 50-elements:start | MainHeap | 509509 | 214.3 | 9.5 | 0.0 |
| 50-elements:end | Browser | 509509 | 221.0 | n/a | 0.5 |
| 50-elements:end | GPU | 509553 | 226.7 | n/a | 1.0 |
| 50-elements:end | Utility | 509556 | 84.0 | n/a | 0.0 |
| 50-elements:end | Tab | 509564 | 637.5 | n/a | 4.0 |
| 50-elements:end | Utility | 509572 | 280.0 | n/a | 0.9 |
| 50-elements:end | MainHeap | 509509 | 219.8 | 5.5 | 0.0 |
| 200-elements:start | Browser | 509509 | 220.9 | n/a | 19.0 |
| 200-elements:start | GPU | 509553 | 226.7 | n/a | 0.0 |
| 200-elements:start | Utility | 509556 | 84.0 | n/a | 0.0 |
| 200-elements:start | Tab | 509564 | 637.5 | n/a | 0.0 |
| 200-elements:start | Utility | 509572 | 276.8 | n/a | 0.0 |
| 200-elements:start | MainHeap | 509509 | 219.8 | 5.5 | 0.0 |
| 200-elements:end | Browser | 509509 | 220.9 | n/a | 0.3 |
| 200-elements:end | GPU | 509553 | 227.1 | n/a | 0.9 |
| 200-elements:end | Utility | 509556 | 84.0 | n/a | 0.0 |
| 200-elements:end | Tab | 509564 | 636.4 | n/a | 3.9 |
| 200-elements:end | Utility | 509572 | 295.3 | n/a | 1.7 |
| 200-elements:end | MainHeap | 509509 | 220.4 | 5.5 | 0.0 |
| 500-elements:start | Browser | 509509 | 221.2 | n/a | 0.0 |
| 500-elements:start | GPU | 509553 | 227.1 | n/a | 0.0 |
| 500-elements:start | Utility | 509556 | 84.0 | n/a | 0.0 |
| 500-elements:start | Tab | 509564 | 636.4 | n/a | 0.0 |
| 500-elements:start | Utility | 509572 | 295.7 | n/a | 67.5 |
| 500-elements:start | MainHeap | 509509 | 220.9 | 5.5 | 0.0 |
| run-end | Browser | 509509 | 222.6 | n/a | 0.3 |
| run-end | GPU | 509553 | 226.8 | n/a | 0.8 |
| run-end | Utility | 509556 | 83.6 | n/a | 0.0 |
| run-end | Tab | 509564 | 632.8 | n/a | 5.1 |
| run-end | Utility | 509572 | 296.7 | n/a | 1.6 |
| run-end | MainHeap | 509509 | 222.5 | 6.2 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 50-elements | open-cold | 0 | 748.00 | JSON.parse:0.20 | react 44.4ms ×31 → panes 32.9, dock-left 8.5, dock-right 3.0 | script 258.6ms / layout 0.0ms / paint 0.1ms | elements=50, moduleState=cold |
| 50-elements | open-cold | 1 | 62.20 | JSON.parse:0.20 | react 16.8ms ×18 → panes 12.9, dock-left 3.6, dock-right 0.3 | n/a | elements=50, moduleState=warm |
| 50-elements | open-cold | 2 | 53.60 | JSON.parse:0.20 | react 15.4ms ×18 → panes 9.7, dock-left 5.3, dock-right 0.4 | n/a | elements=50, moduleState=warm |
| 50-elements | open-cold | 3 | 58.50 | JSON.parse:0.30 | react 16.5ms ×21 → panes 11.4, dock-left 4.6, dock-right 0.5 | n/a | elements=50, moduleState=warm |
| 50-elements | open-cold | 4 | 56.90 | JSON.parse:0.10 | react 15.1ms ×18 → panes 10.6, dock-left 4.0, dock-right 0.5 | n/a | elements=50, moduleState=warm |
| 50-elements | install | 2 | 33.30 | - | react 1.3ms ×2 → panes 1.3 | n/a | - |
| 50-elements | install | 3 | 33.40 | - | react 1.3ms ×2 → panes 1.3 | n/a | - |
| 50-elements | install | 4 | 33.20 | - | react 2.0ms ×2 → panes 2.0 | n/a | - |
| 50-elements | install | 5 | 33.30 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 50-elements | install | 6 | 33.30 | - | react 2.0ms ×2 → panes 2.0 | n/a | - |
| 50-elements | install | 7 | 33.20 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 50-elements | install | 8 | 33.30 | - | react 1.3ms ×2 → panes 1.3 | n/a | - |
| 50-elements | install | 9 | 33.20 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 50-elements | pan | 2 | 34.10 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 3 | 30.70 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-elements | pan | 4 | 31.40 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 5 | 31.10 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-elements | pan | 6 | 30.70 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-elements | pan | 7 | 31.70 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 8 | 30.60 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 50-elements | pan | 9 | 31.30 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-elements | zoom | 2 | 32.70 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 50-elements | zoom | 3 | 31.70 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 50-elements | zoom | 4 | 31.80 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 50-elements | zoom | 5 | 30.70 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 50-elements | zoom | 6 | 30.70 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | zoom | 7 | 31.50 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 50-elements | zoom | 8 | 30.60 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 50-elements | zoom | 9 | 31.40 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 200-elements | open-cold | 5 | 182.30 | JSON.parse:0.50 | react 24.8ms ×25 → panes 13.8, dock-left 9.6, dock-right 1.4 | script 128.0ms / layout 0.0ms / paint 0.0ms | elements=200, moduleState=warm |
| 200-elements | open-cold | 6 | 60.90 | JSON.parse:0.30 | react 16.4ms ×19 → panes 11.3, dock-left 4.8, dock-right 0.3 | script 131.2ms / layout 0.3ms / paint 1.1ms | elements=200, moduleState=warm |
| 200-elements | open-cold | 7 | 59.50 | JSON.parse:0.40 | react 14.2ms ×18 → panes 9.8, dock-left 4.0, dock-right 0.4 | n/a | elements=200, moduleState=warm |
| 200-elements | open-cold | 8 | 50.10 | JSON.parse:0.40 | react 13.7ms ×18 → panes 9.3, dock-left 4.1, dock-right 0.3 | n/a | elements=200, moduleState=warm |
| 200-elements | open-cold | 9 | 54.50 | JSON.parse:0.30 | react 15.3ms ×18 → panes 9.4, dock-left 5.3, dock-right 0.6 | n/a | elements=200, moduleState=warm |
| 200-elements | install | 2 | 33.50 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 200-elements | install | 3 | 33.40 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 200-elements | install | 4 | 33.20 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 200-elements | install | 5 | 33.50 | - | react 1.4ms ×2 → panes 1.4 | n/a | - |
| 200-elements | install | 6 | 33.60 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 200-elements | install | 7 | 33.50 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 200-elements | install | 8 | 33.60 | - | react 1.1ms ×2 → panes 1.1 | n/a | - |
| 200-elements | install | 9 | 33.40 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 200-elements | pan | 2 | 33.10 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 200-elements | pan | 3 | 31.30 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 200-elements | pan | 4 | 31.00 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 200-elements | pan | 5 | 30.90 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 200-elements | pan | 6 | 31.20 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 200-elements | pan | 7 | 31.00 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | pan | 8 | 31.10 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | pan | 9 | 30.30 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 200-elements | zoom | 2 | 33.40 | - | react 1.5ms ×2 → panes 1.5 | n/a | - |
| 200-elements | zoom | 3 | 30.20 | - | react 1.7ms ×2 → panes 1.7 | n/a | - |
| 200-elements | zoom | 4 | 32.00 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 200-elements | zoom | 5 | 31.10 | - | react 1.3ms ×2 → panes 1.3 | n/a | - |
| 200-elements | zoom | 6 | 31.60 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 200-elements | zoom | 7 | 31.20 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 200-elements | zoom | 8 | 31.60 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 200-elements | zoom | 9 | 30.60 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 500-elements | open-cold | 10 | 68.10 | JSON.parse:0.80 | react 19.5ms ×23 → panes 13.4, dock-left 4.8, dock-right 1.3 | script 110.9ms / layout 0.0ms / paint 0.1ms | elements=500, moduleState=warm |
| 500-elements | open-cold | 11 | 61.00 | JSON.parse:0.80 | react 15.2ms ×18 → panes 10.0, dock-left 4.7, dock-right 0.5 | n/a | elements=500, moduleState=warm |
| 500-elements | open-cold | 12 | 62.90 | JSON.parse:1.00 | react 13.9ms ×18 → panes 10.3, dock-left 3.4, dock-right 0.2 | n/a | elements=500, moduleState=warm |
| 500-elements | open-cold | 13 | 71.50 | JSON.parse:1.20 | react 24.9ms ×18 → panes 15.2, dock-left 9.0, dock-right 0.7 | n/a | elements=500, moduleState=warm |
| 500-elements | install | 2 | 33.20 | - | react 1.5ms ×2 → panes 1.5 | n/a | - |
| 500-elements | install | 3 | 33.30 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 500-elements | install | 4 | 33.00 | - | react 2.5ms ×2 → panes 2.5 | n/a | - |
| 500-elements | install | 5 | 33.60 | - | react 2.1ms ×2 → panes 2.1 | n/a | - |
| 500-elements | install | 6 | 33.50 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
| 500-elements | install | 7 | 33.60 | - | react 1.4ms ×2 → panes 1.4 | n/a | - |
| 500-elements | install | 8 | 33.20 | - | react 2.0ms ×2 → panes 2.0 | n/a | - |
| 500-elements | install | 9 | 33.40 | - | react 2.0ms ×2 → panes 2.0 | n/a | - |
| 500-elements | pan | 2 | 33.30 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 500-elements | pan | 3 | 31.60 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 500-elements | pan | 4 | 31.20 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 500-elements | pan | 5 | 31.40 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 500-elements | pan | 6 | 31.20 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 500-elements | pan | 7 | 31.70 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 500-elements | pan | 8 | 31.50 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 500-elements | pan | 9 | 31.00 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 500-elements | zoom | 2 | 34.20 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
| 500-elements | zoom | 3 | 30.20 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 500-elements | zoom | 4 | 32.10 | - | react 1.3ms ×2 → panes 1.3 | n/a | - |
| 500-elements | zoom | 5 | 31.10 | - | react 1.9ms ×2 → panes 1.9 | n/a | - |
| 500-elements | zoom | 6 | 31.00 | - | react 1.1ms ×2 → panes 1.1 | n/a | - |
| 500-elements | zoom | 7 | 30.40 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 500-elements | zoom | 8 | 31.30 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 500-elements | zoom | 9 | 31.40 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
