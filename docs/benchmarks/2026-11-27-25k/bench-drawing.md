# Drawing — benchmark

- timestamp: 2026-11-27T06:40:45.695Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 50-elements | open-cold |  | 3 | 67.53 | 65.20 | 83.50 | 83.50 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 50-elements | install | 2.40 | 8 | 16.70 | 16.60 | 17.10 | 17.10 | updateScene install + debounced save serialize |
| 50-elements | pan | 0.70 | 8 | 16.59 | 16.50 | 16.90 | 16.90 | appState scroll camera re-raster |
| 50-elements | zoom | 1.70 | 8 | 16.41 | 16.40 | 16.60 | 16.60 | appState zoom camera re-raster |
| 200-elements | open-cold |  | 3 | 73.50 | 67.30 | 87.80 | 87.80 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 200-elements | install | 2.80 | 8 | 16.66 | 16.60 | 16.90 | 16.90 | updateScene install + debounced save serialize |
| 200-elements | pan | 0.80 | 8 | 16.80 | 16.80 | 17.00 | 17.00 | appState scroll camera re-raster |
| 200-elements | zoom | 1.90 | 8 | 16.69 | 16.70 | 17.00 | 17.00 | appState zoom camera re-raster |
| 500-elements | open-cold |  | 3 | 70.93 | 74.10 | 84.30 | 84.30 | read_drawing IPC + JSON.parse + Excalidraw bootstrap + first paint |
| 500-elements | install | 3.20 | 8 | 16.61 | 16.60 | 16.80 | 16.80 | updateScene install + debounced save serialize |
| 500-elements | pan | 1.20 | 8 | 16.66 | 16.70 | 16.80 | 16.80 | appState scroll camera re-raster |
| 500-elements | zoom | 2.10 | 8 | 16.58 | 16.50 | 16.90 | 16.90 | appState zoom camera re-raster |
