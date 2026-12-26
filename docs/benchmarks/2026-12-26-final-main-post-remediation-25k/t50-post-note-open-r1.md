# Note open — benchmark

- timestamp: 2026-12-26T05:37:11.447Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = synchronous interaction commit only, before deferred effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-100kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-1mb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 726.26 | 33.70 | 2002.30 | 2002.40 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 1951.99 | 2002.40 | 2003.80 | 2004.40 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 1601.63 | 1990.50 | 2003.50 | 2004.00 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 2000.87 | 2002.20 | 2005.50 | 2006.00 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 1456.22 | 1017.20 | 2004.20 | 2004.30 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 1850.38 | 2001.50 | 2004.00 | 2006.70 | re-open from controller.docs LRU cache + setState + first paint |
