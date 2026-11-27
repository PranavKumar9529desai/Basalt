# Graph — End-to-End Trace

- **Generated**: 2026-11-27T12:02:49.243Z
- **Windows**: 35
- **Surface**: graph
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| vault | open-cold | 10 | 440.60 / 1742.40 / 1742.40 | 0.00 / 0.00 / 0.00 / 0.00 | 36.89 / 49.90 | 6037520 (binary) | - | 61.50 | 332.00 | 32546.1 | n/a |
| vault | pan | 8 | 33.50 / 90.40 / 90.40 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.70 | 0.00 | 0.0 | n/a |
| vault | zoom | 8 | 33.50 / 34.20 / 34.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.00 | 0.00 | 0.0 | n/a |
| vault | drag | 8 | 35.10 / 51.60 / 51.60 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 5.70 | 0.00 | 0.0 | n/a |
| vault | layout-settle | 1 | 16.50 / 16.50 / 16.50 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 0.50 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| vault | open-cold | 36 | 4923.60 | 4316.40 | 592.20 | 15.00 |
| vault | pan | 2 | 130.80 | 121.10 | 8.60 | 1.10 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| vault | Browser | 106063 | 1.7 | n/a | 0.2 |
| vault | GPU | 106129 | 11.3 | n/a | 1.0 |
| vault | Utility | 106133 | 0.1 | n/a | 0.0 |
| vault | Tab | 106140 | -156.2 | n/a | 7.0 |
| vault | Utility | 106148 | -14.2 | n/a | 0.4 |
| vault | MainHeap | 106063 | 1.2 | 0.8 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| vault:start | Browser | 106063 | 221.7 | n/a | 0.3 |
| vault:start | GPU | 106129 | 208.8 | n/a | 0.0 |
| vault:start | Utility | 106133 | 87.6 | n/a | 0.0 |
| vault:start | Tab | 106140 | 460.4 | n/a | 2.8 |
| vault:start | Utility | 106148 | 283.1 | n/a | 7.2 |
| vault:start | MainHeap | 106063 | 221.2 | 9.6 | 0.0 |
| run-end | Browser | 106063 | 223.4 | n/a | 0.2 |
| run-end | GPU | 106129 | 220.1 | n/a | 1.0 |
| run-end | Utility | 106133 | 87.6 | n/a | 0.0 |
| run-end | Tab | 106140 | 304.2 | n/a | 7.0 |
| run-end | Utility | 106148 | 268.9 | n/a | 0.4 |
| run-end | MainHeap | 106063 | 222.4 | 10.4 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| vault | open-cold | 0 | 1742.40 | - | react 29.5ms ×20 → panes 21.4, dock-left 7.6, dock-right 0.5 | script 881.9ms / layout 2.8ms / paint 1.7ms | - |
| vault | open-cold | 1 | 456.60 | - | react 13.6ms ×13 → panes 11.0, dock-left 2.5, dock-right 0.1 | script 296.8ms / layout 80.7ms / paint 1.2ms | - |
| vault | open-cold | 2 | 406.30 | - | react 8.6ms ×10 → panes 6.5, dock-left 2.0, dock-right 0.1 | script 254.2ms / layout 66.5ms / paint 1.1ms | - |
| vault | open-cold | 3 | 542.80 | - | react 14.6ms ×10 → panes 12.2, dock-left 2.3, dock-right 0.1 | script 543.5ms / layout 80.0ms / paint 2.1ms | - |
| vault | open-cold | 4 | 440.60 | - | react 10.7ms ×13 → panes 8.4, dock-left 2.1, dock-right 0.2 | script 271.6ms / layout 57.4ms / paint 1.1ms | - |
| vault | open-cold | 5 | 422.70 | - | react 9.8ms ×10 → panes 7.3, dock-left 2.5, dock-right 0.0 | script 253.3ms / layout 54.4ms / paint 1.2ms | - |
| vault | open-cold | 6 | 441.40 | - | react 7.7ms ×10 → panes 5.9, dock-left 1.8, dock-right 0.0 | script 267.8ms / layout 56.4ms / paint 1.3ms | - |
| vault | open-cold | 7 | 389.30 | - | react 8.6ms ×13 → panes 6.6, dock-left 2.0, dock-right 0.0 | script 395.9ms / layout 69.1ms / paint 1.5ms | - |
| vault | open-cold | 8 | 372.90 | - | react 7.9ms ×10 → panes 5.9, dock-left 2.0, dock-right 0.0 | script 401.5ms / layout 54.6ms / paint 1.6ms | - |
| vault | open-cold | 9 | 848.80 | - | react 11.4ms ×10 → panes 8.9, dock-left 2.5, dock-right 0.0 | script 749.9ms / layout 70.3ms / paint 2.2ms | - |
| vault | pan | 2 | 33.50 | - | - | n/a | - |
| vault | pan | 3 | 34.60 | - | - | n/a | - |
| vault | pan | 4 | 54.60 | - | - | n/a | - |
| vault | pan | 5 | 90.40 | - | - | n/a | - |
| vault | pan | 6 | 33.00 | - | - | script 121.1ms / layout 8.6ms / paint 1.1ms | - |
| vault | pan | 7 | 33.30 | - | - | n/a | - |
| vault | pan | 8 | 33.60 | - | - | n/a | - |
| vault | pan | 9 | 32.20 | - | react 3.6ms ×4 → panes 3.4, dock-left 0.1, dock-right 0.1 | n/a | - |
| vault | zoom | 2 | 33.50 | - | - | n/a | - |
| vault | zoom | 3 | 33.50 | - | - | n/a | - |
| vault | zoom | 4 | 33.00 | - | - | n/a | - |
| vault | zoom | 5 | 33.60 | - | - | n/a | - |
| vault | zoom | 6 | 33.10 | - | - | n/a | - |
| vault | zoom | 7 | 33.50 | - | - | n/a | - |
| vault | zoom | 8 | 34.20 | - | - | n/a | - |
| vault | zoom | 9 | 33.80 | - | - | n/a | - |
| vault | drag | 2 | 50.90 | - | - | n/a | - |
| vault | drag | 3 | 34.20 | - | - | n/a | - |
| vault | drag | 4 | 51.60 | - | - | n/a | - |
| vault | drag | 5 | 35.20 | - | - | n/a | - |
| vault | drag | 6 | 35.10 | - | - | n/a | - |
| vault | drag | 7 | 35.30 | - | - | n/a | - |
| vault | drag | 8 | 34.80 | - | - | n/a | - |
| vault | drag | 9 | 33.90 | - | - | n/a | - |
| vault | layout-settle | 2 | 16.50 | - | - | n/a | - |
