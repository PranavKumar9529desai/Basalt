# Theme carousel — benchmark

- timestamp: 2026-11-27T06:40:45.695Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 38-themes | open |  | 20 | 53.26 | 50.50 | 58.10 | 66.70 | picker open: card window mount + first painted frame |
| 38-themes | step | 5.40 | 20 | 27.50 | 23.80 | 36.50 | 37.00 | one arrow tap: candidate update + card window slide |
| 38-themes | tap-storm |  | 20 | 289.05 | 251.20 | 439.90 | 447.00 | 10 taps, one per task, nothing settled — budget ≈ 10 frames + gate overhead |
