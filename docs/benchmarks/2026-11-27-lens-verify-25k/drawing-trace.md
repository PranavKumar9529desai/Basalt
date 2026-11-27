# Drawing — End-to-End Trace

- **Generated**: 2026-11-27T12:04:55.465Z
- **Windows**: 86
- **Surface**: drawing
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 50-elements | open-cold | 5 | 52.90 / 735.90 / 735.90 | 0.04 / 0.13 / 0.00 / 0.00 | 6.25 / 21.06 | 44407 (json) | JSON.parse:0.20 | 11.70 | 110.00 | 4227.8 | n/a |
| 50-elements | install | 8 | 33.20 / 33.60 / 33.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.20 | 0.00 | 0.0 | n/a |
| 50-elements | pan | 8 | 31.60 / 33.00 / 33.00 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 50-elements | zoom | 8 | 31.30 / 33.50 / 33.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-elements | open-cold | 5 | 60.50 / 207.10 / 207.10 | 0.28 / 0.43 / 0.00 / 0.00 | 7.85 / 146.84 | 177931 (json) | JSON.parse:0.40 | 14.50 | 133.00 | 5419.8 | n/a |
| 200-elements | install | 8 | 33.60 / 34.70 / 34.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 0.0 | n/a |
| 200-elements | pan | 8 | 31.60 / 33.20 / 33.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 200-elements | zoom | 8 | 31.70 / 33.30 / 33.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 500-elements | open-cold | 4 | 103.60 / 291.30 / 291.30 | 0.55 / 1.87 / 0.00 / 0.00 | 13.19 / 189.98 | 445811 (json) | JSON.parse:1.20 | 23.00 | 172.00 | 7390.8 | n/a |
| 500-elements | install | 8 | 33.30 / 39.30 / 39.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.30 | 0.00 | 0.0 | n/a |
| 500-elements | pan | 8 | 31.30 / 33.20 / 33.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.10 | 0.00 | 0.0 | n/a |
| 500-elements | zoom | 8 | 31.70 / 33.30 / 33.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.20 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 50-elements | open-cold | 3 | 308.80 | 305.90 | 2.20 | 0.70 |
| 200-elements | open-cold | 1 | 133.00 | 133.00 | 0.00 | 0.00 |
| 500-elements | open-cold | 3 | 422.20 | 417.20 | 3.40 | 1.60 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-elements | Browser | 106063 | 4.7 | n/a | 0.5 |
| 50-elements | GPU | 106129 | 2.1 | n/a | 0.8 |
| 50-elements | Utility | 106133 | 0.0 | n/a | 0.0 |
| 50-elements | Tab | 106140 | 17.0 | n/a | 3.6 |
| 50-elements | Utility | 106148 | 9.5 | n/a | 0.9 |
| 50-elements | MainHeap | 106063 | 4.7 | -4.5 | 0.0 |
| 200-elements | Browser | 106063 | 1.2 | n/a | 0.3 |
| 200-elements | GPU | 106129 | 0.3 | n/a | 1.0 |
| 200-elements | Utility | 106133 | -0.0 | n/a | 0.0 |
| 200-elements | Tab | 106140 | 3.4 | n/a | 4.7 |
| 200-elements | Utility | 106148 | 23.1 | n/a | 2.1 |
| 200-elements | MainHeap | 106063 | 1.6 | 0.1 | 0.0 |
| 500-elements | Browser | 106063 | 0.8 | n/a | 0.4 |
| 500-elements | GPU | 106129 | -0.2 | n/a | 1.2 |
| 500-elements | Utility | 106133 | -0.1 | n/a | 0.0 |
| 500-elements | Tab | 106140 | 0.1 | n/a | 6.5 |
| 500-elements | Utility | 106148 | -6.2 | n/a | 3.0 |
| 500-elements | MainHeap | 106063 | 0.7 | 0.7 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| 50-elements:start | Browser | 106063 | 217.8 | n/a | 0.0 |
| 50-elements:start | GPU | 106129 | 228.3 | n/a | 0.0 |
| 50-elements:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 50-elements:start | Tab | 106140 | 650.1 | n/a | 0.5 |
| 50-elements:start | Utility | 106148 | 271.9 | n/a | 0.0 |
| 50-elements:start | MainHeap | 106063 | 217.4 | 10.0 | 0.0 |
| 50-elements:end | Browser | 106063 | 222.5 | n/a | 0.5 |
| 50-elements:end | GPU | 106129 | 230.4 | n/a | 0.8 |
| 50-elements:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 50-elements:end | Tab | 106140 | 667.1 | n/a | 3.6 |
| 50-elements:end | Utility | 106148 | 281.4 | n/a | 0.9 |
| 50-elements:end | MainHeap | 106063 | 222.1 | 5.5 | 0.0 |
| 200-elements:start | Browser | 106063 | 222.9 | n/a | 20.7 |
| 200-elements:start | GPU | 106129 | 230.4 | n/a | 0.0 |
| 200-elements:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 200-elements:start | Tab | 106140 | 667.1 | n/a | 0.0 |
| 200-elements:start | Utility | 106148 | 281.6 | n/a | 24.7 |
| 200-elements:start | MainHeap | 106063 | 222.6 | 5.5 | 0.0 |
| 200-elements:end | Browser | 106063 | 224.1 | n/a | 0.3 |
| 200-elements:end | GPU | 106129 | 230.7 | n/a | 1.0 |
| 200-elements:end | Utility | 106133 | 87.6 | n/a | 0.0 |
| 200-elements:end | Tab | 106140 | 670.6 | n/a | 4.7 |
| 200-elements:end | Utility | 106148 | 304.7 | n/a | 2.1 |
| 200-elements:end | MainHeap | 106063 | 224.2 | 5.5 | 0.0 |
| 500-elements:start | Browser | 106063 | 224.1 | n/a | 7.1 |
| 500-elements:start | GPU | 106129 | 230.7 | n/a | 0.0 |
| 500-elements:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| 500-elements:start | Tab | 106140 | 670.6 | n/a | 0.0 |
| 500-elements:start | Utility | 106148 | 304.9 | n/a | 14.4 |
| 500-elements:start | MainHeap | 106063 | 224.2 | 5.5 | 0.0 |
| run-end | Browser | 106063 | 224.9 | n/a | 0.4 |
| run-end | GPU | 106129 | 230.4 | n/a | 1.2 |
| run-end | Utility | 106133 | 87.4 | n/a | 0.0 |
| run-end | Tab | 106140 | 670.7 | n/a | 6.5 |
| run-end | Utility | 106148 | 298.7 | n/a | 3.0 |
| run-end | MainHeap | 106063 | 224.8 | 6.3 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| 50-elements | open-cold | 0 | 735.90 | JSON.parse:0.30 | react 41.4ms ×31 → panes 28.4, dock-left 8.0, dock-right 5.0 | script 221.4ms / layout 0.2ms / paint 0.0ms | elements=50, moduleState=cold |
| 50-elements | open-cold | 1 | 69.00 | JSON.parse:0.30 | react 17.0ms ×18 → panes 12.3, dock-left 4.4, dock-right 0.3 | script 84.5ms / layout 2.0ms / paint 0.7ms | elements=50, moduleState=warm |
| 50-elements | open-cold | 2 | 52.30 | JSON.parse:0.10 | react 11.4ms ×18 → panes 7.7, dock-left 3.3, dock-right 0.4 | n/a | elements=50, moduleState=warm |
| 50-elements | open-cold | 3 | 52.90 | JSON.parse:0.20 | react 13.3ms ×21 → panes 9.4, dock-left 3.6, dock-right 0.3 | n/a | elements=50, moduleState=warm |
| 50-elements | open-cold | 4 | 50.50 | JSON.parse:0.10 | react 11.0ms ×18 → panes 7.4, dock-left 3.4, dock-right 0.2 | n/a | elements=50, moduleState=warm |
| 50-elements | install | 2 | 33.60 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 50-elements | install | 3 | 33.40 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 50-elements | install | 4 | 32.90 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | install | 5 | 33.20 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 50-elements | install | 6 | 33.30 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | install | 7 | 33.10 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | install | 8 | 33.20 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 50-elements | install | 9 | 33.50 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 50-elements | pan | 2 | 33.00 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 3 | 31.70 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 50-elements | pan | 4 | 30.80 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-elements | pan | 5 | 31.80 | - | react 0.2ms ×2 → panes 0.2 | n/a | - |
| 50-elements | pan | 6 | 31.70 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 7 | 31.20 | - | react 0.1ms ×2 → panes 0.1 | n/a | - |
| 50-elements | pan | 8 | 31.60 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-elements | pan | 9 | 31.20 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 50-elements | zoom | 2 | 33.50 | - | react 0.8ms ×2 → panes 0.8 | n/a | - |
| 50-elements | zoom | 3 | 31.00 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | zoom | 4 | 31.40 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | zoom | 5 | 31.30 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | zoom | 6 | 31.50 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 50-elements | zoom | 7 | 31.50 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | zoom | 8 | 31.10 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 50-elements | zoom | 9 | 30.40 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | open-cold | 5 | 207.10 | JSON.parse:0.40 | react 25.5ms ×27 → panes 14.0, dock-left 8.9, dock-right 2.6 | script 133.0ms / layout 0.0ms / paint 0.0ms | elements=200, moduleState=warm |
| 200-elements | open-cold | 6 | 60.00 | JSON.parse:0.40 | react 14.1ms ×18 → panes 10.0, dock-left 3.9, dock-right 0.2 | n/a | elements=200, moduleState=warm |
| 200-elements | open-cold | 7 | 64.10 | JSON.parse:0.50 | react 15.2ms ×18 → panes 10.2, dock-left 4.6, dock-right 0.4 | n/a | elements=200, moduleState=warm |
| 200-elements | open-cold | 8 | 60.50 | JSON.parse:0.40 | react 15.4ms ×18 → panes 9.9, dock-left 5.2, dock-right 0.3 | n/a | elements=200, moduleState=warm |
| 200-elements | open-cold | 9 | 52.60 | JSON.parse:0.40 | react 16.4ms ×18 → panes 9.4, dock-left 6.7, dock-right 0.3 | n/a | elements=200, moduleState=warm |
| 200-elements | install | 2 | 33.70 | - | react 2.4ms ×2 → panes 2.4 | n/a | - |
| 200-elements | install | 3 | 33.30 | - | react 1.1ms ×2 → panes 1.1 | n/a | - |
| 200-elements | install | 4 | 33.70 | - | react 1.1ms ×2 → panes 1.1 | n/a | - |
| 200-elements | install | 5 | 33.30 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 200-elements | install | 6 | 33.60 | - | react 1.4ms ×2 → panes 1.4 | n/a | - |
| 200-elements | install | 7 | 33.60 | - | react 1.7ms ×2 → panes 1.7 | n/a | - |
| 200-elements | install | 8 | 33.40 | - | react 2.5ms ×2 → panes 2.5 | n/a | - |
| 200-elements | install | 9 | 34.70 | - | react 2.2ms ×2 → panes 2.2 | n/a | - |
| 200-elements | pan | 2 | 33.20 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 200-elements | pan | 3 | 31.90 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 200-elements | pan | 4 | 31.30 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | pan | 5 | 31.50 | - | react 0.3ms ×2 → panes 0.3 | n/a | - |
| 200-elements | pan | 6 | 32.20 | - | react 0.4ms ×2 → panes 0.4 | n/a | - |
| 200-elements | pan | 7 | 31.50 | - | react 0.5ms ×2 → panes 0.5 | n/a | - |
| 200-elements | pan | 8 | 31.60 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 200-elements | pan | 9 | 31.70 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 200-elements | zoom | 2 | 33.30 | - | react 1.5ms ×2 → panes 1.5 | n/a | - |
| 200-elements | zoom | 3 | 31.70 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
| 200-elements | zoom | 4 | 31.70 | - | react 1.2ms ×2 → panes 1.2 | n/a | - |
| 200-elements | zoom | 5 | 32.00 | - | react 2.7ms ×2 → panes 2.7 | n/a | - |
| 200-elements | zoom | 6 | 31.00 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 200-elements | zoom | 7 | 31.70 | - | react 1.9ms ×2 → panes 1.9 | n/a | - |
| 200-elements | zoom | 8 | 31.50 | - | react 1.5ms ×2 → panes 1.5 | n/a | - |
| 200-elements | zoom | 9 | 31.80 | - | react 1.8ms ×2 → panes 1.8 | n/a | - |
| 500-elements | open-cold | 10 | 291.30 | JSON.parse:1.20 | react 45.5ms ×28 → panes 26.9, dock-left 13.8, dock-right 4.8 | script 172.0ms / layout 0.0ms / paint 0.0ms | elements=500, moduleState=warm |
| 500-elements | open-cold | 11 | 112.40 | JSON.parse:1.60 | react 27.2ms ×18 → panes 16.6, dock-left 9.9, dock-right 0.7 | script 245.2ms / layout 3.4ms / paint 1.6ms | elements=500, moduleState=warm |
| 500-elements | open-cold | 12 | 88.80 | JSON.parse:1.10 | react 20.3ms ×18 → panes 14.3, dock-left 5.6, dock-right 0.4 | n/a | elements=500, moduleState=warm |
| 500-elements | open-cold | 13 | 103.60 | JSON.parse:1.90 | react 22.0ms ×18 → panes 14.8, dock-left 6.8, dock-right 0.4 | n/a | elements=500, moduleState=warm |
| 500-elements | install | 2 | 33.30 | - | react 3.0ms ×2 → panes 3.0 | n/a | - |
| 500-elements | install | 3 | 33.40 | - | react 5.1ms ×2 → panes 5.1 | n/a | - |
| 500-elements | install | 4 | 33.40 | - | react 2.5ms ×2 → panes 2.5 | n/a | - |
| 500-elements | install | 5 | 33.30 | - | react 1.8ms ×2 → panes 1.8 | n/a | - |
| 500-elements | install | 6 | 33.30 | - | react 3.9ms ×2 → panes 3.9 | n/a | - |
| 500-elements | install | 7 | 33.40 | - | react 3.5ms ×2 → panes 3.5 | n/a | - |
| 500-elements | install | 8 | 33.10 | - | react 5.8ms ×2 → panes 5.8 | n/a | - |
| 500-elements | install | 9 | 39.30 | - | react 8.5ms ×2 → panes 8.5 | n/a | - |
| 500-elements | pan | 2 | 33.20 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 500-elements | pan | 3 | 31.20 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 500-elements | pan | 4 | 31.20 | - | react 0.6ms ×2 → panes 0.6 | n/a | - |
| 500-elements | pan | 5 | 31.30 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 500-elements | pan | 6 | 31.80 | - | react 0.9ms ×2 → panes 0.9 | n/a | - |
| 500-elements | pan | 7 | 31.40 | - | react 1.4ms ×2 → panes 1.4 | n/a | - |
| 500-elements | pan | 8 | 31.30 | - | react 0.7ms ×2 → panes 0.7 | n/a | - |
| 500-elements | pan | 9 | 31.60 | - | react 1.0ms ×2 → panes 1.0 | n/a | - |
| 500-elements | zoom | 2 | 33.30 | - | react 3.2ms ×2 → panes 3.2 | n/a | - |
| 500-elements | zoom | 3 | 30.60 | - | react 3.1ms ×2 → panes 3.1 | n/a | - |
| 500-elements | zoom | 4 | 31.70 | - | react 2.3ms ×2 → panes 2.3 | n/a | - |
| 500-elements | zoom | 5 | 31.00 | - | react 3.6ms ×2 → panes 3.6 | n/a | - |
| 500-elements | zoom | 6 | 31.80 | - | react 1.8ms ×2 → panes 1.8 | n/a | - |
| 500-elements | zoom | 7 | 32.10 | - | react 2.2ms ×2 → panes 2.2 | n/a | - |
| 500-elements | zoom | 8 | 31.80 | - | react 2.3ms ×2 → panes 2.3 | n/a | - |
| 500-elements | zoom | 9 | 31.30 | - | react 1.6ms ×2 → panes 1.6 | n/a | - |
