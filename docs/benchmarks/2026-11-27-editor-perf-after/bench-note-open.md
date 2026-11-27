# Note open — benchmark

- timestamp: 2026-11-27T16:44:12.304Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 43.89 | 36.20 | 49.40 | 165.80 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 47.31 | 46.20 | 59.10 | 59.50 | re-open from controller.docs LRU cache + setState + first paint |
| 10KB | open-cold | 20 | 41.01 | 35.10 | 46.20 | 135.60 | read IPC + parse + mount + CM setDoc + first paint |
| 10KB | warm-switch | 20 | 45.40 | 44.00 | 56.70 | 60.20 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 43.16 | 36.90 | 43.10 | 159.20 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 46.26 | 44.70 | 56.20 | 57.80 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-math | open-cold | 20 | 50.57 | 41.80 | 58.90 | 165.90 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-math | warm-switch | 20 | 69.51 | 66.30 | 82.50 | 100.70 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-media | open-cold | 20 | 41.72 | 41.60 | 51.20 | 56.60 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-media | warm-switch | 20 | 48.68 | 46.00 | 56.00 | 86.00 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-table | open-cold | 20 | 65.42 | 57.60 | 75.60 | 198.60 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-table | warm-switch | 20 | 88.14 | 84.50 | 92.00 | 140.10 | re-open from controller.docs LRU cache + setState + first paint |
| 500KB | open-cold | 20 | 41.43 | 39.40 | 51.20 | 58.50 | read IPC + parse + mount + CM setDoc + first paint |
| 500KB | warm-switch | 20 | 50.80 | 47.80 | 65.40 | 85.80 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 59.41 | 51.20 | 63.10 | 199.20 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 55.42 | 51.50 | 67.00 | 90.90 | re-open from controller.docs LRU cache + setState + first paint |
