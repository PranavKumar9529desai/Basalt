# Search modal — benchmark

- timestamp: 2026-12-06T10:54:13.425Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|---|--- |
| 4KB | open-cold |  | 8 | 18.95 | 18.40 | 29.40 | 29.40 |
| 4KB | install | 1.00 | 8 | 13.81 | 13.60 | 15.10 | 15.10 |
| 4KB | nav-same-file | 6.40 | 8 | 20.94 | 20.80 | 22.00 | 22.00 |
| 4KB | nav-cross-file | 5.10 | 8 | 14.19 | 13.80 | 15.50 | 15.50 |
| 4KB | keystroke | 0.00 | 8 | 11.65 | 10.90 | 16.90 | 16.90 |
| 40KB | open-cold |  | 8 | 42.16 | 33.30 | 118.70 | 118.70 |
| 40KB | install | 0.70 | 8 | 14.24 | 13.90 | 15.50 | 15.50 |
| 40KB | nav-same-file | 4.40 | 8 | 17.04 | 16.90 | 17.60 | 17.60 |
| 40KB | nav-cross-file | 1.80 | 8 | 14.58 | 14.50 | 17.40 | 17.40 |
| 40KB | keystroke | 0.10 | 8 | 11.66 | 11.00 | 17.10 | 17.10 |
| 100KB | open-cold |  | 8 | 39.36 | 32.30 | 87.60 | 87.60 |
| 100KB | install | 0.70 | 8 | 14.26 | 13.90 | 15.70 | 15.70 |
| 100KB | nav-same-file | 2.50 | 8 | 16.85 | 16.80 | 17.40 | 17.40 |
| 100KB | nav-cross-file | 2.10 | 8 | 14.25 | 14.10 | 16.20 | 16.20 |
| 100KB | keystroke | 0.10 | 8 | 10.73 | 10.80 | 12.00 | 12.00 |
