# Canvas — benchmark

- timestamp: 2026-11-27T12:09:47.171Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 50-cards | open-cold |  | 8 | 200.68 | 180.30 | 242.90 | 242.90 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 50-cards | install | 7.00 | 8 | 29.95 | 29.00 | 37.30 | 37.30 | addNodes batch commit |
| 50-cards | drag | 3.80 | 8 | 17.54 | 17.30 | 18.80 | 18.80 | onNodesChange position + snap scan |
| 50-cards | pan-zoom | 1.10 | 8 | 19.70 | 18.60 | 25.90 | 25.90 | viewport pan + zoom re-raster |
| 200-cards | open-cold |  | 8 | 721.44 | 701.70 | 835.00 | 835.00 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 200-cards | install | 36.40 | 8 | 124.34 | 122.60 | 131.00 | 131.00 | addNodes batch commit |
| 200-cards | drag | 17.30 | 8 | 51.86 | 53.20 | 54.40 | 54.40 | onNodesChange position + snap scan |
| 200-cards | pan-zoom | 1.70 | 8 | 42.58 | 14.90 | 131.70 | 131.70 | viewport pan + zoom re-raster |
| 500-cards | open-cold |  | 3 | 2480.80 | 2439.90 | 2691.70 | 2691.70 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 500-cards | install | 134.30 | 8 | 364.98 | 361.70 | 397.70 | 397.70 | addNodes batch commit |
| 500-cards | drag | 75.60 | 8 | 161.78 | 158.30 | 174.50 | 174.50 | onNodesChange position + snap scan |
| 500-cards | pan-zoom | 3.20 | 8 | 124.04 | 32.80 | 534.20 | 534.20 | viewport pan + zoom re-raster |
| 1000-cards | open-cold |  | 3 | 7161.40 | 6700.70 | 8731.20 | 8731.20 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 1000-cards | install | 522.00 | 8 | 1127.74 | 1132.80 | 1190.70 | 1190.70 | addNodes batch commit |
| 1000-cards | drag | 323.00 | 8 | 576.16 | 549.80 | 717.70 | 717.70 | onNodesChange position + snap scan |
| 1000-cards | pan-zoom | 7.60 | 8 | 206.51 | 98.80 | 866.30 | 866.30 | viewport pan + zoom re-raster |
