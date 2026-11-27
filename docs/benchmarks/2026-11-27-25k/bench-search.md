# Search modal — benchmark

- timestamp: 2026-11-27T06:40:45.695Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|---|--- |
| 4KB | open-cold |  | 8 | 73.51 | 32.00 | 348.80 | 348.80 |
| 4KB | install | 1.50 | 8 | 17.11 | 13.60 | 24.90 | 24.90 |
| 4KB | nav-same-file | 7.60 | 8 | 22.67 | 22.00 | 25.40 | 25.40 |
| 4KB | nav-cross-file | 7.20 | 8 | 18.36 | 18.30 | 20.50 | 20.50 |
| 4KB | keystroke | 0.10 | 8 | 16.09 | 16.70 | 19.70 | 19.70 |
| 40KB | open-cold |  | 8 | 89.82 | 49.10 | 316.60 | 316.60 |
| 40KB | install | 1.50 | 8 | 16.99 | 16.80 | 30.80 | 30.80 |
| 40KB | nav-same-file | 6.40 | 8 | 16.76 | 17.40 | 18.20 | 18.20 |
| 40KB | nav-cross-file | 3.50 | 8 | 16.75 | 16.50 | 21.60 | 21.60 |
| 40KB | keystroke | 0.10 | 8 | 17.69 | 16.50 | 22.40 | 22.40 |
| 100KB | open-cold |  | 8 | 63.09 | 59.60 | 80.60 | 80.60 |
| 100KB | install | 3.40 | 8 | 18.65 | 16.70 | 31.30 | 31.30 |
| 100KB | nav-same-file | 3.80 | 8 | 17.96 | 17.00 | 21.70 | 21.70 |
| 100KB | nav-cross-file | 3.50 | 8 | 16.21 | 16.20 | 20.10 | 20.10 |
| 100KB | keystroke | 0.10 | 8 | 17.94 | 16.80 | 20.00 | 20.00 |
