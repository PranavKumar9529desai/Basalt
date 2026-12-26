# Note open — benchmark

- timestamp: 2026-12-26T03:50:53.418Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = synchronous interaction commit only, before deferred effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-100kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-1mb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 40.48 | 33.00 | 33.90 | 180.40 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 34.86 | 33.30 | 43.00 | 52.80 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 43.87 | 35.50 | 41.30 | 200.70 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 43.61 | 39.70 | 71.40 | 73.10 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 97.06 | 97.70 | 102.50 | 119.90 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 113.77 | 107.40 | 142.10 | 150.70 | re-open from controller.docs LRU cache + setState + first paint |
