# Search modal — benchmark

- timestamp: 2026-11-27T12:09:47.170Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|---|--- |
| 4KB | open-cold |  | 8 | 193.53 | 66.80 | 635.30 | 635.30 |
| 4KB | install | 6.90 | 8 | 20.68 | 12.10 | 47.20 | 47.20 |
| 4KB | nav-same-file | 28.40 | 8 | 255.11 | 218.50 | 513.40 | 513.40 |
| 4KB | nav-cross-file | 44.80 | 8 | 90.70 | 79.80 | 153.30 | 153.30 |
| 4KB | keystroke | 0.30 | 8 | 29.32 | 17.50 | 102.80 | 102.80 |
| 40KB | open-cold |  | 8 | 100.85 | 60.00 | 356.60 | 356.60 |
| 40KB | install | 2.70 | 8 | 13.55 | 12.90 | 16.70 | 16.70 |
| 40KB | nav-same-file | 19.40 | 8 | 36.25 | 29.90 | 60.40 | 60.40 |
| 40KB | nav-cross-file | 6.00 | 8 | 14.45 | 13.70 | 21.50 | 21.50 |
| 40KB | keystroke | 0.10 | 8 | 9.36 | 9.40 | 12.00 | 12.00 |
| 100KB | open-cold |  | 8 | 131.74 | 85.40 | 306.40 | 306.40 |
| 100KB | install | 2.00 | 8 | 14.21 | 13.10 | 16.60 | 16.60 |
| 100KB | nav-same-file | 7.60 | 8 | 21.32 | 17.20 | 34.30 | 34.30 |
| 100KB | nav-cross-file | 5.30 | 8 | 12.89 | 12.30 | 17.90 | 17.90 |
| 100KB | keystroke | 0.10 | 8 | 10.00 | 10.30 | 11.20 | 11.20 |
