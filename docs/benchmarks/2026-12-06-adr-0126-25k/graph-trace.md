# Graph — End-to-End Trace

- **Generated**: 2026-12-06T10:53:23.461Z
- **Windows**: 35
- **Surface**: graph
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| vault | open-cold | 10 | 483.00 / 1436.50 / 1436.50 | 0.00 / 0.00 / 0.00 / 0.00 | 20.50 / 42.60 | 3600840 (binary) | - | 140.00 | 361.00 | 38389.2 | n/a |
| vault | pan | 8 | 33.50 / 34.30 / 34.30 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.80 | 0.00 | 0.0 | n/a |
| vault | zoom | 8 | 33.30 / 34.50 / 34.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.80 | 0.00 | 0.0 | n/a |
| vault | drag | 8 | 50.60 / 66.50 / 66.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 4.70 | 0.00 | 1636.9 | n/a |
| vault | layout-settle | 1 | 16.70 / 16.70 / 16.70 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.20 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| vault | open-cold | 39 | 5294.50 | 3598.30 | 1685.50 | 10.70 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| vault | Browser | 20746 | -6.2 | n/a | 0.1 |
| vault | GPU | 20809 | 28.9 | n/a | 1.9 |
| vault | Utility | 20811 | 0.2 | n/a | 0.0 |
| vault | Tab | 20815 | 93.8 | n/a | 7.5 |
| vault | Utility | 20823 | 27.5 | n/a | 0.2 |
| vault | MainHeap | 20746 | -5.4 | -0.5 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| vault:start | Browser | 20746 | 186.8 | n/a | 0.0 |
| vault:start | GPU | 20809 | 271.4 | n/a | 0.0 |
| vault:start | Utility | 20811 | 84.7 | n/a | 0.0 |
| vault:start | Tab | 20815 | 230.9 | n/a | 0.0 |
| vault:start | Utility | 20823 | 201.7 | n/a | 0.0 |
| vault:start | MainHeap | 20746 | 185.1 | 6.5 | 0.0 |
| run-end | Browser | 20746 | 180.6 | n/a | 0.1 |
| run-end | GPU | 20809 | 300.2 | n/a | 1.9 |
| run-end | Utility | 20811 | 84.9 | n/a | 0.0 |
| run-end | Tab | 20815 | 324.7 | n/a | 7.5 |
| run-end | Utility | 20823 | 229.2 | n/a | 0.2 |
| run-end | MainHeap | 20746 | 179.7 | 5.9 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| vault | open-cold | 0 | 1436.50 | - | react 41.7ms ×17 → panes 26.8, dock-left 14.1, dock-right 0.8 | script 1001.3ms / layout 3.2ms / paint 1.0ms | - |
| vault | open-cold | 1 | 603.10 | - | react 14.2ms ×10 → panes 10.2, dock-left 4.0, dock-right 0.0 | script 449.7ms / layout 194.7ms / paint 1.2ms | - |
| vault | open-cold | 2 | 437.90 | - | react 11.9ms ×8 → panes 7.6, dock-left 4.2, dock-right 0.1 | script 275.9ms / layout 89.4ms / paint 1.0ms | - |
| vault | open-cold | 3 | 539.70 | - | react 34.9ms ×9 → panes 29.1, dock-left 5.7, dock-right 0.1 | script 285.9ms / layout 244.2ms / paint 1.7ms | - |
| vault | open-cold | 4 | 451.70 | - | react 10.9ms ×8 → panes 7.2, dock-left 3.6, dock-right 0.1 | script 227.6ms / layout 194.2ms / paint 1.0ms | - |
| vault | open-cold | 5 | 475.90 | - | react 7.7ms ×9 → panes 5.6, dock-left 2.0, dock-right 0.1 | script 142.0ms / layout 206.3ms / paint 1.0ms | - |
| vault | open-cold | 6 | 483.00 | - | react 7.9ms ×9 → panes 4.8, dock-left 2.9, dock-right 0.2 | script 326.8ms / layout 144.9ms / paint 0.8ms | - |
| vault | open-cold | 7 | 531.30 | - | react 10.0ms ×9 → panes 6.2, dock-left 3.7, dock-right 0.1 | script 296.8ms / layout 248.4ms / paint 1.2ms | - |
| vault | open-cold | 8 | 534.60 | - | react 7.7ms ×9 → panes 5.5, dock-left 2.2, dock-right 0.0 | script 347.7ms / layout 140.1ms / paint 1.0ms | - |
| vault | open-cold | 9 | 470.90 | - | react 9.3ms ×9 → panes 6.6, dock-left 2.6, dock-right 0.1 | script 244.6ms / layout 220.1ms / paint 0.8ms | - |
| vault | pan | 2 | 32.30 | - | - | n/a | - |
| vault | pan | 3 | 32.70 | - | - | n/a | - |
| vault | pan | 4 | 33.90 | - | - | n/a | - |
| vault | pan | 5 | 34.30 | - | - | n/a | - |
| vault | pan | 6 | 32.70 | - | - | n/a | - |
| vault | pan | 7 | 33.50 | - | - | n/a | - |
| vault | pan | 8 | 33.80 | - | - | n/a | - |
| vault | pan | 9 | 34.30 | - | - | n/a | - |
| vault | zoom | 2 | 33.00 | - | - | n/a | - |
| vault | zoom | 3 | 33.50 | - | - | n/a | - |
| vault | zoom | 4 | 33.90 | - | - | n/a | - |
| vault | zoom | 5 | 33.30 | - | - | n/a | - |
| vault | zoom | 6 | 33.30 | - | - | n/a | - |
| vault | zoom | 7 | 34.50 | - | - | n/a | - |
| vault | zoom | 8 | 33.40 | - | - | n/a | - |
| vault | zoom | 9 | 32.70 | - | - | n/a | - |
| vault | drag | 2 | 50.20 | - | - | n/a | - |
| vault | drag | 3 | 49.80 | - | - | n/a | - |
| vault | drag | 4 | 66.50 | - | - | n/a | - |
| vault | drag | 5 | 50.90 | - | - | n/a | - |
| vault | drag | 6 | 50.60 | - | - | n/a | - |
| vault | drag | 7 | 51.00 | - | - | n/a | - |
| vault | drag | 8 | 50.80 | - | - | n/a | - |
| vault | drag | 9 | 34.70 | - | react 0.7ms ×1 → panes 0.7 | n/a | - |
| vault | layout-settle | 2 | 16.70 | - | - | n/a | - |
