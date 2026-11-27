# Graph — benchmark

- timestamp: 2026-11-27T06:40:45.695Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| vault | open-cold |  | 8 | 431.53 | 400.30 | 617.00 | 617.00 | worker boot + snapshot reload + first painted frame |
| vault | pan | 0.40 | 8 | 16.59 | 16.50 | 19.40 | 19.40 | camera pan + vault-wide re-raster |
| vault | zoom | 0.20 | 8 | 16.96 | 16.50 | 19.50 | 19.50 | wheel zoom + vault-wide re-raster |
| vault | drag |  | 8 | 34.76 | 25.90 | 83.40 | 83.40 | GPU pick + worker pin round-trip |
| vault | layout-settle |  | 1 | 26.00 | 26.00 | 26.00 | 26.00 |  |
