# Drawing — benchmark

- timestamp: 2026-11-27T16:44:12.304Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 50-elements | open-cold |  | 3 | 67.13 | 66.70 | 68.20 | 68.20 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 50-elements | install | 3.30 | 8 | 16.50 | 16.50 | 16.80 | 16.80 | updateScene install + debounced save serialize |
| 50-elements | pan | 1.10 | 8 | 16.66 | 16.60 | 17.00 | 17.00 | appState scroll camera re-raster |
| 50-elements | zoom | 1.70 | 8 | 16.60 | 16.70 | 16.80 | 16.80 | appState zoom camera re-raster |
| 200-elements | open-cold |  | 3 | 64.47 | 65.80 | 72.80 | 72.80 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 200-elements | install | 2.60 | 8 | 16.51 | 16.50 | 16.70 | 16.70 | updateScene install + debounced save serialize |
| 200-elements | pan | 1.20 | 8 | 16.66 | 16.60 | 16.90 | 16.90 | appState scroll camera re-raster |
| 200-elements | zoom | 2.30 | 8 | 16.74 | 16.80 | 17.00 | 17.00 | appState zoom camera re-raster |
| 500-elements | open-cold |  | 3 | 72.13 | 74.10 | 75.10 | 75.10 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 500-elements | install | 4.50 | 8 | 16.64 | 16.60 | 17.00 | 17.00 | updateScene install + debounced save serialize |
| 500-elements | pan | 1.60 | 8 | 16.70 | 16.60 | 17.20 | 17.20 | appState scroll camera re-raster |
| 500-elements | zoom | 2.40 | 8 | 16.69 | 16.70 | 17.00 | 17.00 | appState zoom camera re-raster |
