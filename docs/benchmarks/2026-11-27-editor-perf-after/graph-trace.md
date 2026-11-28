# Graph — End-to-End Trace

- **Generated**: 2026-11-27T16:41:39.551Z
- **Windows**: 35
- **Surface**: graph
- **UserAgent**: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## Tier Summary (p50 / p95 / max)

| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| vault | open-cold | 10 | 389.30 / 1676.20 / 1676.20 | 0.00 / 0.00 / 0.00 / 0.00 | 44.10 / 54.70 | 6037520 (binary) | - | 61.00 | 302.00 | 33277.0 | n/a |
| vault | pan | 8 | 33.40 / 33.90 / 33.90 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.00 | 0.00 | 0.0 | n/a |
| vault | zoom | 8 | 33.30 / 34.20 / 34.20 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.00 | 0.00 | 0.0 | n/a |
| vault | drag | 8 | 66.40 / 83.90 / 83.90 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 8.80 | 0.00 | 1576.5 | n/a |
| vault | layout-settle | 1 | 15.90 / 15.90 / 15.90 | 0.00 / 0.00 / 0.00 / 0.00 | 0.00 / 0.00 | - | - | 1.30 | 0.00 | 0.0 | n/a |

## Long Animation Frames (script / layout / paint)

| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| vault | open-cold | 40 | 5207.50 | 4674.40 | 517.30 | 15.80 |

## OS Resource Deltas (Per Tier)

| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| vault | Browser | 509509 | 1.0 | n/a | 0.2 |
| vault | GPU | 509553 | 11.8 | n/a | 1.0 |
| vault | Utility | 509556 | 0.1 | n/a | 0.0 |
| vault | Tab | 509564 | -171.8 | n/a | 6.7 |
| vault | Utility | 509572 | -21.5 | n/a | 0.4 |
| vault | MainHeap | 509509 | 1.3 | 0.8 | 0.0 |

## OS Process Metrics

| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |
| --- | --- | ---: | ---: | ---: | ---: |
| vault:start | Browser | 509509 | 218.0 | n/a | 0.0 |
| vault:start | GPU | 509553 | 204.9 | n/a | 0.0 |
| vault:start | Utility | 509556 | 84.4 | n/a | 0.0 |
| vault:start | Tab | 509564 | 473.6 | n/a | 2.4 |
| vault:start | Utility | 509572 | 271.3 | n/a | 11.3 |
| vault:start | MainHeap | 509509 | 216.5 | 8.7 | 0.0 |
| run-end | Browser | 509509 | 219.0 | n/a | 0.2 |
| run-end | GPU | 509553 | 216.7 | n/a | 1.0 |
| run-end | Utility | 509556 | 84.5 | n/a | 0.0 |
| run-end | Tab | 509564 | 301.9 | n/a | 6.7 |
| run-end | Utility | 509572 | 249.8 | n/a | 0.4 |
| run-end | MainHeap | 509509 | 217.7 | 9.4 | 0.0 |

## Raw Per-Rep Trace

| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| vault | open-cold | 0 | 1676.20 | - | react 21.1ms ×20 → panes 13.5, dock-left 7.4, dock-right 0.2 | script 1075.3ms / layout 2.9ms / paint 1.1ms | - |
| vault | open-cold | 1 | 388.60 | - | react 9.5ms ×13 → panes 7.6, dock-left 1.9, dock-right 0.0 | script 425.7ms / layout 59.2ms / paint 1.3ms | - |
| vault | open-cold | 2 | 373.20 | - | react 7.8ms ×10 → panes 5.7, dock-left 2.1, dock-right 0.0 | script 421.2ms / layout 48.9ms / paint 1.6ms | - |
| vault | open-cold | 3 | 409.90 | - | react 8.0ms ×10 → panes 6.0, dock-left 1.9, dock-right 0.1 | script 435.7ms / layout 58.1ms / paint 1.9ms | - |
| vault | open-cold | 4 | 439.90 | - | react 11.5ms ×13 → panes 8.6, dock-left 2.7, dock-right 0.2 | script 292.0ms / layout 58.8ms / paint 1.2ms | - |
| vault | open-cold | 5 | 388.80 | - | react 8.8ms ×10 → panes 6.6, dock-left 2.2, dock-right 0.0 | script 412.8ms / layout 69.2ms / paint 1.8ms | - |
| vault | open-cold | 6 | 406.20 | - | react 7.8ms ×10 → panes 5.7, dock-left 2.0, dock-right 0.1 | script 418.7ms / layout 55.3ms / paint 1.4ms | - |
| vault | open-cold | 7 | 388.90 | - | react 9.2ms ×13 → panes 7.2, dock-left 1.9, dock-right 0.1 | script 418.1ms / layout 58.1ms / paint 2.2ms | - |
| vault | open-cold | 8 | 389.30 | - | react 7.5ms ×10 → panes 5.5, dock-left 1.9, dock-right 0.1 | script 385.9ms / layout 56.3ms / paint 1.5ms | - |
| vault | open-cold | 9 | 393.10 | - | react 8.4ms ×10 → panes 6.7, dock-left 1.7, dock-right 0.0 | script 389.0ms / layout 50.5ms / paint 1.8ms | - |
| vault | pan | 2 | 33.40 | - | - | n/a | - |
| vault | pan | 3 | 32.90 | - | - | n/a | - |
| vault | pan | 4 | 33.40 | - | - | n/a | - |
| vault | pan | 5 | 33.80 | - | react 1.9ms ×3 → panes 1.8, dock-right 0.1, dock-left 0.0 | n/a | - |
| vault | pan | 6 | 33.60 | - | - | n/a | - |
| vault | pan | 7 | 33.60 | - | - | n/a | - |
| vault | pan | 8 | 33.90 | - | - | n/a | - |
| vault | pan | 9 | 32.90 | - | - | n/a | - |
| vault | zoom | 2 | 33.00 | - | - | n/a | - |
| vault | zoom | 3 | 32.60 | - | - | n/a | - |
| vault | zoom | 4 | 33.80 | - | - | n/a | - |
| vault | zoom | 5 | 32.90 | - | - | n/a | - |
| vault | zoom | 6 | 33.30 | - | - | n/a | - |
| vault | zoom | 7 | 33.30 | - | - | n/a | - |
| vault | zoom | 8 | 34.20 | - | - | n/a | - |
| vault | zoom | 9 | 34.00 | - | - | n/a | - |
| vault | drag | 2 | 18.10 | - | - | n/a | - |
| vault | drag | 3 | 66.70 | - | - | n/a | - |
| vault | drag | 4 | 66.80 | - | - | n/a | - |
| vault | drag | 5 | 66.10 | - | - | n/a | - |
| vault | drag | 6 | 66.50 | - | - | n/a | - |
| vault | drag | 7 | 83.90 | - | - | n/a | - |
| vault | drag | 8 | 66.40 | - | - | n/a | - |
| vault | drag | 9 | 66.10 | - | react 1.1ms ×3 → panes 1.1, dock-left 0.0, dock-right 0.0 | n/a | - |
| vault | layout-settle | 2 | 15.90 | - | - | n/a | - |
