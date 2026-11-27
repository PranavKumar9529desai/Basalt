# Theme carousel — benchmark

- timestamp: 2026-11-27T12:09:47.171Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 38-themes | open |  | 20 | 88.45 | 83.30 | 116.70 | 133.20 | picker open: card window mount + first painted frame |
| 38-themes | step | 9.40 | 20 | 60.69 | 44.70 | 112.30 | 321.20 | one arrow tap: candidate update + card window slide |
| 38-themes | tap-storm |  | 20 | 363.70 | 358.40 | 469.00 | 531.40 | 10 taps, one per task, nothing settled — budget ≈ 10 frames + gate overhead |
