# Note open — benchmark

- timestamp: 2026-12-25T17:28:05.201Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-100kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-1mb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 670.63 | 101.90 | 2001.30 | 2001.70 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 2002.33 | 2002.80 | 2004.60 | 2004.80 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 1449.92 | 1006.70 | 2003.40 | 2003.50 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 2002.28 | 2002.40 | 2005.40 | 2006.80 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 153.01 | 103.20 | 141.70 | 1009.10 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 128.92 | 123.20 | 174.80 | 191.90 | re-open from controller.docs LRU cache + setState + first paint |
