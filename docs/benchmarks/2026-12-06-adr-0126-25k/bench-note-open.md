# Note open — benchmark

- timestamp: 2026-12-06T10:52:36.400Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 40.35 | 33.70 | 44.70 | 127.70 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 43.11 | 41.20 | 53.20 | 55.40 | re-open from controller.docs LRU cache + setState + first paint |
| 10KB | open-cold | 20 | 35.61 | 33.70 | 42.20 | 42.50 | read IPC + parse + mount + CM setDoc + first paint |
| 10KB | warm-switch | 20 | 44.30 | 39.70 | 71.70 | 73.30 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 44.47 | 38.40 | 53.00 | 133.00 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 44.33 | 43.60 | 55.20 | 56.90 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-math | open-cold | 20 | 38.40 | 34.50 | 42.80 | 100.20 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-math | warm-switch | 20 | 50.69 | 47.70 | 55.90 | 81.20 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-media | open-cold | 20 | 38.39 | 34.70 | 41.50 | 97.50 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-media | warm-switch | 20 | 45.88 | 42.30 | 54.00 | 88.00 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-table | open-cold | 20 | 53.81 | 48.20 | 67.90 | 109.20 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-table | warm-switch | 20 | 86.91 | 83.90 | 106.30 | 107.30 | re-open from controller.docs LRU cache + setState + first paint |
| 500KB | open-cold | 20 | 53.17 | 50.10 | 51.80 | 110.20 | read IPC + parse + mount + CM setDoc + first paint |
| 500KB | warm-switch | 20 | 44.58 | 42.90 | 61.50 | 67.30 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 52.71 | 50.20 | 61.50 | 70.30 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 44.09 | 43.10 | 49.10 | 49.20 | re-open from controller.docs LRU cache + setState + first paint |
