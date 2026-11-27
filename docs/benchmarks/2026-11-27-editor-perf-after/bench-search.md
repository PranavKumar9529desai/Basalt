# Search modal — benchmark

- timestamp: 2026-11-27T16:44:12.304Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|---|--- |
| 4KB | open-cold |  | 8 | 28.00 | 28.60 | 31.70 | 31.70 |
| 4KB | install | 1.50 | 8 | 14.51 | 14.10 | 16.50 | 16.50 |
| 4KB | nav-same-file | 6.70 | 8 | 22.64 | 21.90 | 25.70 | 25.70 |
| 4KB | nav-cross-file | 6.30 | 8 | 14.27 | 13.80 | 16.30 | 16.30 |
| 4KB | keystroke | 0.10 | 8 | 11.07 | 10.80 | 12.50 | 12.50 |
| 40KB | open-cold |  | 8 | 29.74 | 29.00 | 34.00 | 34.00 |
| 40KB | install | 1.40 | 8 | 14.48 | 14.00 | 16.80 | 16.80 |
| 40KB | nav-same-file | 7.10 | 8 | 17.60 | 17.60 | 17.80 | 17.80 |
| 40KB | nav-cross-file | 3.80 | 8 | 12.54 | 13.10 | 14.80 | 14.80 |
| 40KB | keystroke | 0.10 | 8 | 11.61 | 11.10 | 16.70 | 16.70 |
| 100KB | open-cold |  | 8 | 30.05 | 28.50 | 39.10 | 39.10 |
| 100KB | install | 1.00 | 8 | 14.39 | 13.80 | 16.70 | 16.70 |
| 100KB | nav-same-file | 3.60 | 8 | 16.91 | 16.70 | 17.60 | 17.60 |
| 100KB | nav-cross-file | 2.50 | 8 | 13.55 | 13.10 | 16.90 | 16.90 |
| 100KB | keystroke | 0.10 | 8 | 10.61 | 10.30 | 12.50 | 12.50 |
