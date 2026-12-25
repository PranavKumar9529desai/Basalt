# Note open — benchmark

- timestamp: 2026-12-25T22:54:02.050Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash

## ⛔ FAILED — no measurement for these phases

| phase | error |
|---|---|
| open-cold | ERROR: editor did not load 1024B note in time |

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 0 | 0.00 | 0.00 | 0.00 | 0.00 | ERROR: editor did not load 1024B note in time |
