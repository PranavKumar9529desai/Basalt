# Graph — benchmark

- timestamp: 2026-11-27T12:09:47.171Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| vault | open-cold |  | 8 | 495.30 | 434.60 | 868.70 | 868.70 | worker boot + snapshot reload + first painted frame |
| vault | pan | 1.10 | 8 | 20.60 | 16.80 | 37.40 | 37.40 | camera pan + vault-wide re-raster |
| vault | zoom | 0.20 | 8 | 16.59 | 16.70 | 17.30 | 17.30 | wheel zoom + vault-wide re-raster |
| vault | drag |  | 8 | 38.75 | 34.90 | 51.50 | 51.50 | GPU pick + worker pin round-trip |
| vault | layout-settle |  | 1 | 16.30 | 16.30 | 16.30 | 16.30 |  |
