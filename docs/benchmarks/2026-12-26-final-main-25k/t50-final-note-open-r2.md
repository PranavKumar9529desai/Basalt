# Note open — benchmark

- timestamp: 2026-12-26T03:51:24.156Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = synchronous interaction commit only, before deferred effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-100kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-1mb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 33.58 | 33.40 | 34.20 | 39.90 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 35.02 | 33.40 | 42.50 | 53.60 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 44.00 | 35.10 | 41.50 | 200.60 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 43.92 | 40.20 | 49.10 | 92.20 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 102.73 | 101.00 | 110.90 | 122.00 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 115.45 | 110.60 | 142.10 | 169.20 | re-open from controller.docs LRU cache + setState + first paint |
