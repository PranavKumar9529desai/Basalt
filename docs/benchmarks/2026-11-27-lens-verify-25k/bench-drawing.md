# Drawing — benchmark

- timestamp: 2026-11-27T12:09:47.171Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 50-elements | open-cold |  | 3 | 66.83 | 66.60 | 67.90 | 67.90 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 50-elements | install | 2.00 | 8 | 16.69 | 16.60 | 16.90 | 16.90 | updateScene install + debounced save serialize |
| 50-elements | pan | 0.90 | 8 | 16.62 | 16.50 | 17.00 | 17.00 | appState scroll camera re-raster |
| 50-elements | zoom | 1.30 | 8 | 16.67 | 16.70 | 16.90 | 16.90 | appState zoom camera re-raster |
| 200-elements | open-cold |  | 3 | 63.40 | 66.20 | 67.40 | 67.40 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 200-elements | install | 3.70 | 8 | 16.91 | 16.80 | 17.90 | 17.90 | updateScene install + debounced save serialize |
| 200-elements | pan | 1.90 | 8 | 16.60 | 16.50 | 16.80 | 16.80 | appState scroll camera re-raster |
| 200-elements | zoom | 3.60 | 8 | 16.03 | 16.40 | 16.90 | 16.90 | appState zoom camera re-raster |
| 500-elements | open-cold |  | 3 | 106.93 | 108.50 | 119.00 | 119.00 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 500-elements | install | 7.70 | 8 | 17.35 | 16.60 | 22.30 | 22.30 | updateScene install + debounced save serialize |
| 500-elements | pan | 2.20 | 8 | 16.50 | 16.40 | 16.70 | 16.70 | appState scroll camera re-raster |
| 500-elements | zoom | 5.40 | 8 | 16.61 | 16.60 | 16.80 | 16.80 | appState zoom camera re-raster |
