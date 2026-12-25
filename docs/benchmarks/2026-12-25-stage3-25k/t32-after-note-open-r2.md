# Note open — benchmark

- timestamp: 2026-12-25T17:50:44.661Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-100kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-1mb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 1014.16 | 1003.50 | 2003.80 | 2006.20 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 2001.87 | 2001.90 | 2004.80 | 2007.70 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 1254.03 | 1008.80 | 2003.10 | 2003.70 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 2002.57 | 2003.20 | 2004.30 | 2006.10 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 944.93 | 1013.10 | 2002.10 | 2003.70 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 129.47 | 123.70 | 158.10 | 202.10 | re-open from controller.docs LRU cache + setState + first paint |
