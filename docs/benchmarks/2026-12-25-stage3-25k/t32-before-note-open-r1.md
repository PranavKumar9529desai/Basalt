# Note open — benchmark

- timestamp: 2026-12-25T17:24:30.873Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-100kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-1mb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 964.24 | 1007.20 | 2003.30 | 2003.60 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 2002.12 | 2002.20 | 2004.30 | 2005.90 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 1601.39 | 1988.50 | 2002.50 | 2004.30 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 2001.92 | 2002.90 | 2004.40 | 2005.70 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 1256.93 | 1012.00 | 2002.40 | 2002.70 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 1950.34 | 2002.20 | 2004.40 | 2004.70 | re-open from controller.docs LRU cache + setState + first paint |
