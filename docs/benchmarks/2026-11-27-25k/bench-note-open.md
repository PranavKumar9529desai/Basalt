# Note open — benchmark

- timestamp: 2026-11-27T06:40:45.695Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 94.67 | 61.60 | 253.20 | 278.70 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 80.29 | 77.80 | 94.40 | 110.20 | re-open from controller.docs LRU cache + setState + first paint |
| 10KB | open-cold | 20 | 68.13 | 63.40 | 80.60 | 133.30 | read IPC + parse + mount + CM setDoc + first paint |
| 10KB | warm-switch | 20 | 88.63 | 88.20 | 101.60 | 108.50 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 78.84 | 60.70 | 89.40 | 346.80 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 103.86 | 100.70 | 129.80 | 145.00 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-math | open-cold | 20 | 110.41 | 94.70 | 118.80 | 384.80 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-math | warm-switch | 20 | 127.08 | 114.20 | 155.40 | 257.80 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-media | open-cold | 20 | 106.09 | 78.90 | 325.80 | 388.80 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-media | warm-switch | 20 | 81.65 | 81.60 | 91.60 | 93.80 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-table | open-cold | 20 | 131.12 | 114.50 | 138.50 | 380.10 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-table | warm-switch | 20 | 159.26 | 149.20 | 195.90 | 249.70 | re-open from controller.docs LRU cache + setState + first paint |
| 500KB | open-cold | 20 | 106.98 | 81.20 | 308.80 | 349.00 | read IPC + parse + mount + CM setDoc + first paint |
| 500KB | warm-switch | 20 | 100.94 | 100.10 | 109.20 | 142.60 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 148.51 | 129.00 | 379.40 | 399.50 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 140.97 | 133.90 | 180.60 | 228.30 | re-open from controller.docs LRU cache + setState + first paint |
