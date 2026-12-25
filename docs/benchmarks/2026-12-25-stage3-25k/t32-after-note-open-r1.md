# Note open — benchmark

- timestamp: 2026-12-25T17:46:18.251Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-100kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash
- deleteFixtureTab "bench-note-1mb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 1015.20 | 1001.40 | 2003.50 | 2004.00 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 2002.35 | 2002.80 | 2004.20 | 2006.60 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 1449.26 | 1008.50 | 2002.30 | 2002.60 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 2002.15 | 2002.70 | 2004.10 | 2005.20 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 1307.38 | 1014.30 | 2002.90 | 2002.90 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 1951.19 | 2002.80 | 2004.30 | 2005.40 | re-open from controller.docs LRU cache + setState + first paint |
