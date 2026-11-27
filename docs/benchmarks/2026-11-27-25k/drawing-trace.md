# Drawing — End-to-End Trace

- **Generated**: 2026-11-27T06:38:18.194Z
- **Windows**: 86
- **Surface**: drawing
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 50-elements | open-cold | 5 | 66.40 / 738.80 / 738.80 | 0.06 / 0.11 / 0.01 / 0.00 | 8.48 / 20.27 | 44407 (json) | JSON.parse:0.10 | 13.70 | 125.00 | 4254.9 | n/a |
| 50-elements | install | 8 | 33.40 / 33.70 / 33.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.20 | 0.00 | 0.0 | n/a |
| 50-elements | pan | 8 | 31.00 / 33.30 / 33.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 50-elements | zoom | 8 | 31.20 / 33.40 / 33.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-elements | open-cold | 5 | 70.90 / 83.10 / 83.10 | 0.08 / 0.37 / 0.02 / 0.00 | 8.73 / 11.10 | 177931 (json) | JSON.parse:0.40 | 14.30 | 0.00 | 5328.8 | n/a |
| 200-elements | install | 8 | 33.20 / 33.80 / 33.80 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.20 | 0.00 | 0.0 | n/a |
| 200-elements | pan | 8 | 31.20 / 33.40 / 33.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-elements | zoom | 8 | 31.40 / 31.70 / 31.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 500-elements | open-cold | 4 | 70.20 / 187.00 / 187.00 | 0.41 / 1.11 / 0.04 / 0.00 | 9.51 / 130.04 | 445811 (json) | JSON.parse:1.00 | 16.90 | 116.00 | 0.0 | n/a |
| 500-elements | install | 8 | 33.40 / 33.50 / 33.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 0.0 | n/a |
| 500-elements | pan | 8 | 31.30 / 33.10 / 33.10 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 500-elements | zoom | 8 | 31.40 / 33.90 / 33.90 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 50-elements | open-cold | 3 | 337.80 | 335.30 | 2.20 | 0.30 |
| 200-elements | open-cold | 1 | 115.00 | 114.70 | 0.30 | 0.00 |
| 500-elements | open-cold | 1 | 116.00 | 116.00 | 0.00 | 0.00 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-elements | Browser | 82624 | 9.5 | n/a | 0.5 |
| 50-elements | GPU | 82670 | 2.2 | n/a | 0.8 |
| 50-elements | Utility | 82672 | 0.0 | n/a | 0.0 |
| 50-elements | Tab | 82678 | -320.6 | n/a | 3.9 |
| 50-elements | Utility | 82686 | 10.4 | n/a | 0.8 |
| 50-elements | MainHeap | 82624 | 9.8 | -4.5 | 0.0 |
| 200-elements | Browser | 82624 | -0.1 | n/a | 0.3 |
| 200-elements | GPU | 82670 | -0.1 | n/a | 0.8 |
| 200-elements | Utility | 82672 | 0.0 | n/a | 0.0 |
| 200-elements | Tab | 82678 | 3.8 | n/a | 3.8 |
| 200-elements | Utility | 82686 | 15.1 | n/a | 1.5 |
| 200-elements | MainHeap | 82624 | -0.0 | 0.1 | 0.0 |
| 500-elements | Browser | 82624 | -16.4 | n/a | 0.4 |
| 500-elements | GPU | 82670 | -0.1 | n/a | 0.7 |
| 500-elements | Utility | 82672 | 0.0 | n/a | 0.0 |
| 500-elements | Tab | 82678 | -0.6 | n/a | 5.1 |
| 500-elements | Utility | 82686 | 2.8 | n/a | 1.7 |
| 500-elements | MainHeap | 82624 | -16.4 | -0.5 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-elements:start | Browser | 82624 | 221.0 | n/a | 0.0 |
| 50-elements:start | GPU | 82670 | 232.5 | n/a | 0.5 |
| 50-elements:start | Utility | 82672 | 87.5 | n/a | 0.0 |
| 50-elements:start | Tab | 82678 | 843.3 | n/a | 0.5 |
| 50-elements:start | Utility | 82686 | 308.1 | n/a | 0.0 |
| 50-elements:start | MainHeap | 82624 | 220.2 | 10.0 | 0.0 |
| 50-elements:end | Browser | 82624 | 230.5 | n/a | 0.5 |
| 50-elements:end | GPU | 82670 | 234.7 | n/a | 0.8 |
| 50-elements:end | Utility | 82672 | 87.6 | n/a | 0.0 |
| 50-elements:end | Tab | 82678 | 522.8 | n/a | 3.9 |
| 50-elements:end | Utility | 82686 | 318.5 | n/a | 0.8 |
| 50-elements:end | MainHeap | 82624 | 230.1 | 5.5 | 0.0 |
| 200-elements:start | Browser | 82624 | 230.6 | n/a | 0.0 |
| 200-elements:start | GPU | 82670 | 234.7 | n/a | 0.0 |
| 200-elements:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 200-elements:start | Tab | 82678 | 522.8 | n/a | 0.0 |
| 200-elements:start | Utility | 82686 | 314.4 | n/a | 0.0 |
| 200-elements:start | MainHeap | 82624 | 230.3 | 5.5 | 0.0 |
| 200-elements:end | Browser | 82624 | 230.5 | n/a | 0.3 |
| 200-elements:end | GPU | 82670 | 234.6 | n/a | 0.8 |
| 200-elements:end | Utility | 82672 | 87.6 | n/a | 0.0 |
| 200-elements:end | Tab | 82678 | 526.5 | n/a | 3.8 |
| 200-elements:end | Utility | 82686 | 329.5 | n/a | 1.5 |
| 200-elements:end | MainHeap | 82624 | 230.2 | 5.6 | 0.0 |
| 500-elements:start | Browser | 82624 | 230.9 | n/a | 0.0 |
| 500-elements:start | GPU | 82670 | 234.6 | n/a | 0.0 |
| 500-elements:start | Utility | 82672 | 87.6 | n/a | 0.0 |
| 500-elements:start | Tab | 82678 | 526.5 | n/a | 0.0 |
| 500-elements:start | Utility | 82686 | 329.9 | n/a | 0.0 |
| 500-elements:start | MainHeap | 82624 | 230.6 | 5.6 | 0.0 |
| run-end | Browser | 82624 | 214.5 | n/a | 0.4 |
| run-end | GPU | 82670 | 234.6 | n/a | 0.7 |
| run-end | Utility | 82672 | 87.6 | n/a | 0.0 |
| run-end | Tab | 82678 | 526.0 | n/a | 5.1 |
| run-end | Utility | 82686 | 332.6 | n/a | 1.7 |
| run-end | MainHeap | 82624 | 214.3 | 5.1 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 50-elements | open-cold | 0 | 738.80 | JSON.parse:0.20 | react 41.7ms ×31 → panes 29.3, dock-left 9.5, dock-right 2.9 | script 250.5ms / layout 0.3ms / paint 0.0ms | elements=50, moduleState=cold |
| 50-elements | open-cold | 1 | 66.40 | JSON.parse:0.20 | react 15.0ms ×18 → panes 10.9, dock-left 3.9, dock-right 0.2 | script 84.8ms / layout 1.9ms / paint 0.3ms | elements=50, moduleState=warm |
| 50-elements | open-cold | 2 | 67.50 | JSON.parse:0.10 | react 15.5ms ×18 → panes 10.6, dock-left 4.6, dock-right 0.3 | n/a | elements=50, moduleState=warm |
| 50-elements | open-cold | 3 | 56.50 | JSON.parse:0.10 | react 13.0ms ×21 → panes 9.2, dock-left 3.5, dock-right 0.3 | n/a | elements=50, moduleState=warm |
| 50-elements | open-cold | 4 | 49.40 | JSON.parse:0.10 | react 13.8ms ×18 → panes 9.2, dock-left 4.2, dock-right 0.4 | n/a | elements=50, moduleState=warm |
| 50-elements | install | 2 | 33.40 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 50-elements | install | 3 | 33.40 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 50-elements | install | 4 | 33.60 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 50-elements | install | 5 | 33.70 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 50-elements | install | 6 | 33.10 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 50-elements | install | 7 | 33.40 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 50-elements | install | 8 | 33.20 | - | react 1.3ms ×2 → panes 1.3 | n/a | - |
| 50-elements | install | 9 | 33.30 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | pan | 2 | 33.30 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-elements | pan | 3 | 30.60 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 4 | 31.60 | - | react 0.8ms ×3 → panes 0.8 | n/a | - |
| 50-elements | pan | 5 | 30.90 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 6 | 30.70 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 7 | 31.00 | - | react 0.0ms ×2 → panes 0.0 | n/a | - |
| 50-elements | pan | 8 | 31.10 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 9 | 31.30 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | zoom | 2 | 33.40 | - | react 3.1ms ×7 → panes 1.6, dock-left 1.4, dock-right 0.1 | n/a | - |
| 50-elements | zoom | 3 | 30.60 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 50-elements | zoom | 4 | 31.50 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 50-elements | zoom | 5 | 30.50 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | zoom | 6 | 31.30 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 50-elements | zoom | 7 | 31.20 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 50-elements | zoom | 8 | 31.40 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 50-elements | zoom | 9 | 31.00 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 200-elements | open-cold | 5 | 75.60 | JSON.parse:0.60 | react 19.4ms ×23 → panes 13.4, dock-left 4.1, dock-right 1.9 | script 114.7ms / layout 0.3ms / paint 0.0ms | elements=200, moduleState=warm |
| 200-elements | open-cold | 6 | 70.90 | JSON.parse:0.40 | react 17.7ms ×18 → panes 12.1, dock-left 5.3, dock-right 0.3 | n/a | elements=200, moduleState=warm |
| 200-elements | open-cold | 7 | 83.10 | JSON.parse:0.60 | react 18.9ms ×18 → panes 13.1, dock-left 5.6, dock-right 0.2 | n/a | elements=200, moduleState=warm |
| 200-elements | open-cold | 8 | 63.20 | JSON.parse:0.40 | react 14.5ms ×18 → panes 10.1, dock-left 4.0, dock-right 0.4 | n/a | elements=200, moduleState=warm |
| 200-elements | open-cold | 9 | 57.00 | JSON.parse:0.40 | react 13.6ms ×18 → panes 9.8, dock-left 3.6, dock-right 0.2 | n/a | elements=200, moduleState=warm |
| 200-elements | install | 2 | 33.20 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 200-elements | install | 3 | 33.10 | - | react 1.5ms ×2 → panes 1.5 | n/a | - |
| 200-elements | install | 4 | 33.80 | - | react 1.5ms ×2 → panes 1.5 | n/a | - |
| 200-elements | install | 5 | 33.60 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 200-elements | install | 6 | 33.30 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
| 200-elements | install | 7 | 33.10 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 200-elements | install | 8 | 33.40 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 200-elements | install | 9 | 33.20 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 200-elements | pan | 2 | 33.40 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 200-elements | pan | 3 | 31.20 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 200-elements | pan | 4 | 31.20 | - | react 1.1ms ×3 → panes 1.1 | n/a | - |
| 200-elements | pan | 5 | 30.70 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 200-elements | pan | 6 | 31.90 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 200-elements | pan | 7 | 31.20 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 200-elements | pan | 8 | 31.10 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 200-elements | pan | 9 | 31.50 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 200-elements | zoom | 2 | 31.70 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 200-elements | zoom | 3 | 31.20 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | zoom | 4 | 31.40 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 200-elements | zoom | 5 | 31.10 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | zoom | 6 | 31.40 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | zoom | 7 | 30.90 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 200-elements | zoom | 8 | 31.70 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | zoom | 9 | 31.50 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 500-elements | open-cold | 10 | 187.00 | JSON.parse:1.00 | react 24.3ms ×26 → panes 12.9, dock-left 9.6, dock-right 1.8 | script 116.0ms / layout 0.0ms / paint 0.0ms | elements=500, moduleState=warm |
| 500-elements | open-cold | 11 | 70.20 | JSON.parse:1.10 | react 16.4ms ×19 → panes 10.8, dock-left 5.3, dock-right 0.3 | n/a | elements=500, moduleState=warm |
| 500-elements | open-cold | 12 | 80.00 | JSON.parse:1.30 | react 18.6ms ×18 → panes 12.6, dock-left 5.6, dock-right 0.4 | n/a | elements=500, moduleState=warm |
| 500-elements | open-cold | 13 | 50.00 | JSON.parse:0.90 | react 13.3ms ×18 → panes 9.1, dock-left 3.9, dock-right 0.3 | n/a | elements=500, moduleState=warm |
| 500-elements | install | 2 | 33.40 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 500-elements | install | 3 | 33.20 | - | react 1.3ms ×2 → panes 1.3 | n/a | - |
| 500-elements | install | 4 | 33.40 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
| 500-elements | install | 5 | 32.90 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 500-elements | install | 6 | 33.40 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 500-elements | install | 7 | 33.00 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 500-elements | install | 8 | 33.40 | - | react 2.1ms ×2 → panes 2.1 | n/a | - |
| 500-elements | install | 9 | 33.50 | - | react 1.1ms ×2 → panes 1.1 | n/a | - |
| 500-elements | pan | 2 | 33.10 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 500-elements | pan | 3 | 31.50 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 500-elements | pan | 4 | 31.40 | - | react 1.0ms ×3 → panes 1.0 | n/a | - |
| 500-elements | pan | 5 | 31.60 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 500-elements | pan | 6 | 31.20 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 500-elements | pan | 7 | 31.30 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 500-elements | pan | 8 | 31.20 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 500-elements | pan | 9 | 31.30 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 500-elements | zoom | 2 | 33.90 | - | react 1.1ms ×2 → panes 1.1 | n/a | - |
| 500-elements | zoom | 3 | 31.60 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 500-elements | zoom | 4 | 31.50 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 500-elements | zoom | 5 | 30.90 | - | react 1.1ms ×2 → panes 1.1 | n/a | - |
| 500-elements | zoom | 6 | 31.70 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 500-elements | zoom | 7 | 30.50 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 500-elements | zoom | 8 | 31.20 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 500-elements | zoom | 9 | 31.40 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
