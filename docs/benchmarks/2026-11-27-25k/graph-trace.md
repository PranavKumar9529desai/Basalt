# Graph — End-to-End Trace

- **Generated**: 2026-11-27T06:36:43.097Z
- **Windows**: 35
- **Surface**: graph
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| vault | open-cold | 10 | 390.70 / 1560.80 / 1560.80 | 0.00 / 0.00 / 0.00 / 0.00 | 34.10 / 43.90 | 6019516 (binary) | - | 61.30 | 295.00 | 33703.5 | n/a |
| vault | pan | 8 | 33.40 / 36.20 / 36.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.90 | 0.00 | 0.0 | n/a |
| vault | zoom | 8 | 33.30 / 36.20 / 36.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.90 | 0.00 | 0.0 | n/a |
| vault | drag | 8 | 26.00 / 83.50 / 83.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 4.80 | 0.00 | 0.0 | n/a |
| vault | layout-settle | 1 | 26.20 / 26.20 / 26.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.60 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| vault | open-cold | 34 | 4163.00 | 3559.60 | 584.20 | 19.20 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| vault | Browser | 82624 | 0.4 | n/a | 0.2 |
| vault | GPU | 82670 | -2.0 | n/a | 0.8 |
| vault | Utility | 82672 | 0.1 | n/a | 0.0 |
| vault | Tab | 82678 | -110.2 | n/a | 6.7 |
| vault | Utility | 82686 | -47.0 | n/a | 0.5 |
| vault | MainHeap | 82624 | 0.3 | 0.7 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| vault:start | Browser | 82624 | 222.0 | n/a | 0.6 |
| vault:start | GPU | 82670 | 227.8 | n/a | 2.1 |
| vault:start | Utility | 82672 | 87.5 | n/a | 0.0 |
| vault:start | Tab | 82678 | 578.9 | n/a | 11.2 |
| vault:start | Utility | 82686 | 326.0 | n/a | 9.7 |
| vault:start | MainHeap | 82624 | 221.3 | 9.6 | 0.0 |
| run-end | Browser | 82624 | 222.4 | n/a | 0.2 |
| run-end | GPU | 82670 | 225.8 | n/a | 0.8 |
| run-end | Utility | 82672 | 87.7 | n/a | 0.0 |
| run-end | Tab | 82678 | 468.7 | n/a | 6.7 |
| run-end | Utility | 82686 | 278.9 | n/a | 0.5 |
| run-end | MainHeap | 82624 | 221.6 | 10.3 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| vault | open-cold | 0 | 35.30 | - | react 5.5ms ×7 → panes 3.3, dock-left 2.0, dock-right 0.2 | n/a | - |
| vault | open-cold | 1 | 1560.80 | - | react 20.1ms ×15 → panes 13.2, dock-left 6.7, dock-right 0.2 | script 309.9ms / layout 110.2ms / paint 2.4ms | - |
| vault | open-cold | 2 | 375.60 | - | react 9.6ms ×13 → panes 7.5, dock-left 1.9, dock-right 0.2 | script 390.0ms / layout 66.7ms / paint 1.8ms | - |
| vault | open-cold | 3 | 458.30 | - | react 7.9ms ×10 → panes 6.2, dock-left 1.7, dock-right 0.0 | script 481.8ms / layout 57.0ms / paint 2.3ms | - |
| vault | open-cold | 4 | 390.70 | - | react 12.1ms ×10 → panes 8.2, dock-left 3.9, dock-right 0.0 | script 243.4ms / layout 68.8ms / paint 1.5ms | - |
| vault | open-cold | 5 | 390.70 | - | react 10.4ms ×13 → panes 7.8, dock-left 2.5, dock-right 0.1 | script 396.7ms / layout 62.1ms / paint 2.5ms | - |
| vault | open-cold | 6 | 372.50 | - | react 7.2ms ×10 → panes 5.5, dock-left 1.7, dock-right 0.0 | script 399.9ms / layout 49.3ms / paint 2.2ms | - |
| vault | open-cold | 7 | 407.10 | - | react 8.6ms ×10 → panes 6.7, dock-left 1.8, dock-right 0.1 | script 289.6ms / layout 61.8ms / paint 1.3ms | - |
| vault | open-cold | 8 | 608.20 | - | react 11.7ms ×13 → panes 9.2, dock-left 2.4, dock-right 0.1 | script 660.7ms / layout 54.2ms / paint 3.5ms | - |
| vault | open-cold | 9 | 373.00 | - | react 8.7ms ×10 → panes 6.5, dock-left 2.2, dock-right 0.0 | script 387.6ms / layout 54.1ms / paint 1.7ms | - |
| vault | pan | 2 | 36.20 | - | - | n/a | - |
| vault | pan | 3 | 33.40 | - | - | n/a | - |
| vault | pan | 4 | 30.80 | - | - | n/a | - |
| vault | pan | 5 | 30.60 | - | - | n/a | - |
| vault | pan | 6 | 30.10 | - | react 1.6ms ×3 → panes 1.6, dock-left 0.0, dock-right 0.0 | n/a | - |
| vault | pan | 7 | 33.40 | - | - | n/a | - |
| vault | pan | 8 | 35.90 | - | - | n/a | - |
| vault | pan | 9 | 33.50 | - | - | n/a | - |
| vault | zoom | 2 | 29.50 | - | - | n/a | - |
| vault | zoom | 3 | 33.50 | - | - | n/a | - |
| vault | zoom | 4 | 33.50 | - | - | n/a | - |
| vault | zoom | 5 | 36.20 | - | - | n/a | - |
| vault | zoom | 6 | 30.50 | - | - | n/a | - |
| vault | zoom | 7 | 30.20 | - | - | n/a | - |
| vault | zoom | 8 | 33.50 | - | - | n/a | - |
| vault | zoom | 9 | 33.30 | - | - | n/a | - |
| vault | drag | 2 | 36.40 | - | - | n/a | - |
| vault | drag | 3 | 36.40 | - | - | n/a | - |
| vault | drag | 4 | 26.00 | - | - | n/a | - |
| vault | drag | 5 | 38.30 | - | - | n/a | - |
| vault | drag | 6 | 19.60 | - | - | n/a | - |
| vault | drag | 7 | 83.50 | - | - | n/a | - |
| vault | drag | 8 | 19.60 | - | - | n/a | - |
| vault | drag | 9 | 19.30 | - | - | n/a | - |
| vault | layout-settle | 2 | 26.20 | - | - | n/a | - |
