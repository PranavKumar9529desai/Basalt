# Canvas — benchmark

- timestamp: 2026-11-27T16:44:12.304Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 50-cards | open-cold |  | 8 | 188.23 | 172.50 | 216.90 | 216.90 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 50-cards | install | 9.30 | 8 | 30.40 | 30.50 | 34.30 | 34.30 | addNodes batch commit |
| 50-cards | drag | 4.30 | 8 | 16.88 | 16.90 | 17.60 | 17.60 | onNodesChange position + snap scan |
| 50-cards | pan-zoom | 1.40 | 8 | 17.98 | 16.90 | 22.60 | 22.60 | viewport pan + zoom re-raster |
| 200-cards | open-cold |  | 8 | 689.30 | 679.70 | 742.10 | 742.10 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 200-cards | install | 37.00 | 8 | 138.37 | 121.20 | 204.50 | 204.50 | addNodes batch commit |
| 200-cards | drag | 16.10 | 8 | 49.05 | 50.00 | 50.20 | 50.20 | onNodesChange position + snap scan |
| 200-cards | pan-zoom | 1.90 | 8 | 17.20 | 14.90 | 27.50 | 27.50 | viewport pan + zoom re-raster |
| 500-cards | open-cold |  | 3 | 2185.03 | 2127.10 | 2324.90 | 2324.90 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 500-cards | install | 123.00 | 8 | 326.95 | 327.70 | 341.40 | 341.40 | addNodes batch commit |
| 500-cards | drag | 68.30 | 8 | 143.39 | 133.50 | 166.90 | 166.90 | onNodesChange position + snap scan |
| 500-cards | pan-zoom | 3.50 | 8 | 121.11 | 52.90 | 505.90 | 505.90 | viewport pan + zoom re-raster |
| 1000-cards | open-cold |  | 3 | 3970.70 | 5539.90 | 5606.20 | 5606.20 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 1000-cards | install | 339.10 | 8 | 777.28 | 736.30 | 1030.70 | 1030.70 | addNodes batch commit |
| 1000-cards | drag | 247.20 | 8 | 377.40 | 383.90 | 416.70 | 416.70 | onNodesChange position + snap scan |
| 1000-cards | pan-zoom | 7.10 | 8 | 173.96 | 92.50 | 775.20 | 775.20 | viewport pan + zoom re-raster |
