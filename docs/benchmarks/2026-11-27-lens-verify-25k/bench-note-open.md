# Note open — benchmark

- timestamp: 2026-11-27T12:09:47.171Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 98.47 | 75.50 | 102.90 | 549.80 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 124.84 | 110.80 | 192.60 | 205.10 | re-open from controller.docs LRU cache + setState + first paint |
| 10KB | open-cold | 20 | 123.94 | 85.70 | 352.60 | 517.30 | read IPC + parse + mount + CM setDoc + first paint |
| 10KB | warm-switch | 20 | 131.79 | 107.40 | 271.30 | 275.30 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 89.09 | 85.70 | 103.60 | 118.50 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 133.47 | 111.70 | 212.10 | 221.20 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-math | open-cold | 20 | 108.54 | 98.20 | 132.50 | 304.90 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-math | warm-switch | 20 | 124.65 | 116.10 | 153.70 | 235.00 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-media | open-cold | 20 | 70.04 | 57.70 | 110.10 | 124.30 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-media | warm-switch | 20 | 60.50 | 59.80 | 65.70 | 72.40 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-table | open-cold | 20 | 99.51 | 84.40 | 114.60 | 335.00 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-table | warm-switch | 20 | 137.61 | 129.60 | 182.80 | 219.80 | re-open from controller.docs LRU cache + setState + first paint |
| 500KB | open-cold | 20 | 76.92 | 66.90 | 102.70 | 235.70 | read IPC + parse + mount + CM setDoc + first paint |
| 500KB | warm-switch | 20 | 93.36 | 84.60 | 121.20 | 153.30 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 69.72 | 68.50 | 76.70 | 79.30 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 116.40 | 114.20 | 197.70 | 209.00 | re-open from controller.docs LRU cache + setState + first paint |
