# Canvas — benchmark

- timestamp: 2026-11-27T06:40:45.695Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 50-cards | open-cold |  | 8 | 344.00 | 286.90 | 563.30 | 563.30 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 50-cards | install | 18.60 | 8 | 91.91 | 80.60 | 196.60 | 196.60 | addNodes batch commit |
| 50-cards | drag | 9.80 | 8 | 48.19 | 28.90 | 110.30 | 110.30 | onNodesChange position + snap scan |
| 50-cards | pan-zoom | 1.00 | 8 | 16.19 | 16.80 | 17.10 | 17.10 | viewport pan + zoom re-raster |
| 200-cards | open-cold |  | 8 | 717.96 | 700.60 | 826.40 | 826.40 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 200-cards | install | 38.40 | 8 | 131.57 | 129.00 | 154.00 | 154.00 | addNodes batch commit |
| 200-cards | drag | 18.50 | 8 | 55.46 | 50.30 | 67.10 | 67.10 | onNodesChange position + snap scan |
| 200-cards | pan-zoom | 1.80 | 8 | 22.11 | 15.20 | 51.70 | 51.70 | viewport pan + zoom re-raster |
| 500-cards | open-cold |  | 3 | 1423.47 | 1819.10 | 1936.60 | 1936.60 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 500-cards | install | 171.90 | 8 | 493.39 | 450.50 | 638.80 | 638.80 | addNodes batch commit |
| 500-cards | drag | 86.90 | 8 | 167.21 | 165.80 | 186.00 | 186.00 | onNodesChange position + snap scan |
| 500-cards | pan-zoom | 4.30 | 8 | 86.71 | 41.20 | 236.50 | 236.50 | viewport pan + zoom re-raster |
| 1000-cards | open-cold |  | 3 | 1781.90 | 999.20 | 3368.40 | 3368.40 | open_canvas IPC + JSON.parse + mapToXYFlow + fitView + first paint |
| 1000-cards | install | 400.50 | 8 | 810.84 | 772.90 | 949.10 | 949.10 | addNodes batch commit |
| 1000-cards | drag | 267.90 | 8 | 375.57 | 350.50 | 553.90 | 553.90 | onNodesChange position + snap scan |
| 1000-cards | pan-zoom | 6.40 | 8 | 72.49 | 43.90 | 186.50 | 186.50 | viewport pan + zoom re-raster |
