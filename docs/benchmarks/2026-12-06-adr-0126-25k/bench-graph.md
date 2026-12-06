# Graph — benchmark

- timestamp: 2026-12-06T10:53:23.514Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| vault | open-cold |  | 8 | 667.10 | 655.40 | 738.10 | 738.10 | worker boot + snapshot reload + first painted frame |
| vault | pan | 0.50 | 8 | 16.91 | 16.50 | 18.00 | 18.00 | camera pan + vault-wide re-raster |
| vault | zoom | 0.20 | 8 | 17.01 | 16.70 | 18.00 | 18.00 | wheel zoom + vault-wide re-raster |
| vault | drag |  | 8 | 50.44 | 50.40 | 66.40 | 66.40 | GPU pick + worker pin round-trip |
| vault | layout-settle |  | 1 | 16.70 | 16.70 | 16.70 | 16.70 |  |
