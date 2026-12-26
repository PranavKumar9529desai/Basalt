# Note open — benchmark

- timestamp: 2026-12-26T05:37:53.645Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = synchronous interaction commit only, before deferred effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-100kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-1mb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 69.20 | 57.00 | 102.40 | 156.30 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 57.38 | 55.90 | 66.60 | 72.60 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 83.21 | 65.50 | 88.00 | 385.90 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 77.79 | 71.90 | 85.30 | 147.00 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 192.96 | 178.40 | 286.40 | 304.40 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 233.66 | 205.20 | 359.60 | 361.80 | re-open from controller.docs LRU cache + setState + first paint |
