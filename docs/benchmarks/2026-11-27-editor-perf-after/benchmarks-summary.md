# Basalt Benchmarks — combined summary

- timestamp: 2026-11-27T16:44:12.305Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## 🔥 Top Bottlenecks

Ranked by severity (median / budget where p95 is the max sample, else p95 / budget); delta compares with the previous snapshot.

| # | surface | phase | p95 | budget | severity | commit | LoAF attribution | Δ prev | n | raw max | severity basis | note |
| ---: | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | --- | --- |
 | 1 | canvas | open-cold | 5606.20ms | 150ms | 36.93× | - | script 1065.2ms / layout 0.0ms / paint 0.7ms | new | 3 | 5606.20 | median 5539.90ms | p95 = max (nearest-rank at n=3); raw max = 5606.20ms | 
 | 2 | canvas | install | 1030.70ms | 33ms | 22.08× | 339.10 | script 1002.8ms / layout 1054.3ms / paint 869.3ms | new | 8 | 1030.70 | median 736.30ms | p95 = max (nearest-rank at n=8); raw max = 1030.70ms | 
 | 3 | canvas | open-cold | 2324.90ms | 150ms | 14.18× | - | script 664.8ms / layout 1850.0ms / paint 6.9ms | new | 3 | 2324.90 | median 2127.10ms | p95 = max (nearest-rank at n=3); raw max = 2324.90ms | 
 | 4 | canvas | drag | 416.70ms | 33ms | 11.51× | 247.20 | script 3028.4ms / layout 893.1ms / paint 27.7ms | new | 8 | 416.70 | median 383.90ms | p95 = max (nearest-rank at n=8); raw max = 416.70ms | 
 | 5 | canvas | install | 341.40ms | 33ms | 9.83× | 123.00 | script 217.9ms / layout 486.4ms / paint 400.4ms | new | 8 | 341.40 | median 327.70ms | p95 = max (nearest-rank at n=8); raw max = 341.40ms | 
 | 6 | editor-layout | layout:mixed | 900.20ms | 17ms | 7.28× | - | n/a | new | 6 | 900.20 | median 121.40ms | p95 = max (nearest-rank at n=6); raw max = 900.20ms | 
 | 7 | editor-typing | delete-burst | 1023.90ms | 17ms | 4.85× | - | n/a | new | 15 | 1023.90 | median 80.90ms | p95 = max (nearest-rank at n=15); raw max = 1023.90ms | 
 | 8 | canvas | open-cold | 742.10ms | 150ms | 4.53× | - | script 661.7ms / layout 487.0ms / paint 2.3ms | new | 8 | 742.10 | median 679.70ms | p95 = max (nearest-rank at n=8); raw max = 742.10ms | 
 | 9 | editor-typing | prose-type | 1044.30ms | 17ms | 4.17× | - | n/a | new | 15 | 1044.30 | median 69.50ms | p95 = max (nearest-rank at n=15); raw max = 1044.30ms | 
 | 10 | canvas | drag | 166.90ms | 33ms | 4.00× | 68.30 | script 739.7ms / layout 352.2ms / paint 28.4ms | new | 8 | 166.90 | median 133.50ms | p95 = max (nearest-rank at n=8); raw max = 166.90ms | 
 | 11 | editor-isolation | prose-type | 65.10ms | 17ms | 3.91× | - | n/a | new | 25 | 69.60 | p95 |  | 
 | 12 | editor-typing | widget-adjacent | 870.30ms | 17ms | 3.70× | - | n/a | new | 15 | 870.30 | median 61.60ms | p95 = max (nearest-rank at n=15); raw max = 870.30ms | 
 | 13 | canvas | install | 204.50ms | 33ms | 3.64× | 37.00 | script 65.7ms / layout 445.2ms / paint 451.5ms | new | 8 | 204.50 | median 121.20ms | p95 = max (nearest-rank at n=8); raw max = 204.50ms | 
 | 14 | editor-isolation | prose-type | 51.50ms | 17ms | 3.09× | - | n/a | new | 25 | 54.80 | p95 |  | 
 | 15 | canvas | pan-zoom | 775.20ms | 33ms | 2.77× | 7.10 | script 1362.4ms / layout 765.8ms / paint 19.0ms | new | 8 | 775.20 | median 92.50ms | p95 = max (nearest-rank at n=8); raw max = 775.20ms | 
 | 16 | note-open | warm-switch | 92.00ms | 33ms | 2.76× | - | script 169.4ms / layout 36.0ms / paint 2.1ms | new | 20 | 140.10 | p95 |  | 
 | 17 | graph | open-cold | 451.50ms | 150ms | 2.68× | - | script 4674.4ms / layout 517.3ms / paint 15.8ms | new | 8 | 451.50 | median 401.40ms | p95 = max (nearest-rank at n=8); raw max = 451.50ms | 
 | 18 | note-open | warm-switch | 82.50ms | 33ms | 2.47× | - | script 251.5ms / layout 139.6ms / paint 16.1ms | new | 20 | 100.70 | p95 |  | 
 | 19 | note-open | warm-switch | 67.00ms | 33ms | 2.01× | - | n/a | new | 20 | 90.90 | p95 |  | 
 | 20 | graph | drag | 83.90ms | 33ms | 1.99× | - | n/a | new | 8 | 83.90 | median 66.30ms | p95 = max (nearest-rank at n=8); raw max = 83.90ms | 
 | 21 | note-open | warm-switch | 65.40ms | 33ms | 1.96× | - | script 59.0ms / layout 0.0ms / paint 0.0ms | new | 20 | 85.80 | p95 |  | 
 | 22 | editor-isolation | prose-type | 31.10ms | 17ms | 1.87× | - | n/a | new | 25 | 34.80 | p95 |  | 
 | 23 | note-open | warm-switch | 59.10ms | 33ms | 1.77× | - | n/a | new | 20 | 59.50 | p95 |  | 
 | 24 | note-open | warm-switch | 56.70ms | 33ms | 1.70× | - | n/a | new | 20 | 60.20 | p95 |  | 
 | 25 | note-open | warm-switch | 56.20ms | 33ms | 1.69× | - | n/a | new | 20 | 57.80 | p95 |  | 
 | 26 | note-open | warm-switch | 56.00ms | 33ms | 1.68× | - | n/a | new | 20 | 86.00 | p95 |  | 
 | 27 | editor-isolation | prose-type | 27.40ms | 17ms | 1.64× | - | n/a | new | 25 | 37.70 | p95 |  | 
 | 28 | editor-layout | layout:blocks | 39.50ms | 17ms | 1.61× | - | n/a | new | 6 | 39.50 | median 26.90ms | p95 = max (nearest-rank at n=6); raw max = 39.50ms | 
 | 29 | canvas | pan-zoom | 505.90ms | 33ms | 1.59× | 3.50 | script 914.9ms / layout 948.3ms / paint 17.0ms | new | 8 | 505.90 | median 52.90ms | p95 = max (nearest-rank at n=8); raw max = 505.90ms | 
 | 30 | canvas | drag | 50.20ms | 33ms | 1.50× | 16.10 | n/a | new | 8 | 50.20 | median 50.00ms | p95 = max (nearest-rank at n=8); raw max = 50.20ms | 
 | 31 | theme-carousel | tap-storm | 263.30ms | 183ms | 1.44× | - | n/a | new | 20 | 294.10 | p95 |  | 
 | 32 | editor-isolation | prose-type | 23.70ms | 17ms | 1.42× | - | n/a | new | 25 | 35.10 | p95 |  | 
 | 33 | editor-isolation | prose-type | 23.00ms | 17ms | 1.38× | - | n/a | new | 25 | 36.00 | p95 |  | 
 | 34 | search | nav-same-file | 25.70ms | 17ms | 1.31× | 6.70 | n/a | new | 8 | 25.70 | median 21.90ms | p95 = max (nearest-rank at n=8); raw max = 25.70ms | 
 | 35 | editor-isolation | prose-type | 19.90ms | 17ms | 1.19× | - | n/a | new | 25 | 33.30 | p95 |  | 
 | 36 | editor-typing | widget-adjacent | 904.40ms | 17ms | 1.18× | - | n/a | new | 15 | 904.40 | median 19.60ms | p95 = max (nearest-rank at n=15); raw max = 904.40ms | 
 | 37 | canvas | open-cold | 216.90ms | 150ms | 1.15× | - | script 0.7ms / layout 180.7ms / paint 1.3ms | new | 8 | 216.90 | median 172.50ms | p95 = max (nearest-rank at n=8); raw max = 216.90ms | 
 | 38 | editor-typing | widget-adjacent | 33.50ms | 17ms | 1.15× | - | n/a | new | 15 | 33.50 | median 19.10ms | p95 = max (nearest-rank at n=15); raw max = 33.50ms | 
 | 39 | editor-typing | prose-type | 20.90ms | 17ms | 1.14× | - | n/a | new | 15 | 20.90 | median 19.00ms | p95 = max (nearest-rank at n=15); raw max = 20.90ms | 
 | 40 | editor-isolation | prose-type | 18.50ms | 17ms | 1.11× | - | n/a | new | 25 | 33.40 | p95 |  | 
 | 41 | search | nav-same-file | 17.80ms | 17ms | 1.06× | 7.10 | n/a | new | 8 | 17.80 | median 17.60ms | p95 = max (nearest-rank at n=8); raw max = 17.80ms | 
 | 42 | editor-isolation | prose-type | 17.50ms | 17ms | 1.05× | - | n/a | new | 60 | 18.20 | p95 |  | 
 | 43 | editor-isolation | prose-type | 17.50ms | 17ms | 1.05× | - | n/a | new | 60 | 18.00 | p95 |  | 
 | 44 | editor-isolation | prose-type | 17.40ms | 17ms | 1.04× | - | n/a | new | 60 | 130.30 | p95 |  | 
 | 45 | editor-isolation | prose-type | 17.30ms | 17ms | 1.04× | - | n/a | new | 60 | 18.20 | p95 |  | 
 | 46 | editor-isolation | prose-type | 17.20ms | 17ms | 1.03× | - | n/a | new | 60 | 18.40 | p95 |  | 
 | 47 | editor-isolation | prose-type | 17.10ms | 17ms | 1.03× | - | n/a | new | 60 | 18.60 | p95 |  | 
 | 48 | editor-isolation | prose-type | 17.10ms | 17ms | 1.03× | - | n/a | new | 60 | 18.00 | p95 |  | 
 | 49 | editor-isolation | prose-type | 17.10ms | 17ms | 1.03× | - | n/a | new | 60 | 18.40 | p95 |  | 
 | 50 | search | nav-same-file | 17.60ms | 17ms | 1.00× | 3.60 | n/a | new | 8 | 17.60 | median 16.70ms | p95 = max (nearest-rank at n=8); raw max = 17.60ms | 
 | 51 | editor-typing | delete-burst | 22.40ms | 17ms | 1.00× | - | n/a | new | 15 | 22.40 | median 16.70ms | p95 = max (nearest-rank at n=15); raw max = 22.40ms | 
 | 52 | editor-layout | layout:blocks | 16.80ms | 17ms | 1.00× | - | n/a | new | 6 | 16.80 | median 16.70ms | p95 = max (nearest-rank at n=6); raw max = 16.80ms | 
 | 53 | editor-typing | prose-type | 16.90ms | 17ms | 1.00× | - | n/a | new | 15 | 16.90 | median 16.60ms | p95 = max (nearest-rank at n=15); raw max = 16.90ms | 
 | 54 | editor-layout | layout:prose | 16.70ms | 17ms | 1.00× | - | n/a | new | 6 | 16.70 | median 16.60ms | p95 = max (nearest-rank at n=6); raw max = 16.70ms | 
 | 55 | editor-typing | delete-burst | 30.10ms | 17ms | 1.00× | - | n/a | new | 15 | 30.10 | median 16.60ms | p95 = max (nearest-rank at n=15); raw max = 30.10ms | 
 | 56 | editor-layout | layout:mixed | 22.50ms | 17ms | 0.99× | - | n/a | new | 6 | 22.50 | median 16.50ms | p95 = max (nearest-rank at n=6); raw max = 22.50ms | 
 | 57 | editor-layout | layout:blocks | 20.00ms | 17ms | 0.98× | - | n/a | new | 6 | 20.00 | median 16.40ms | p95 = max (nearest-rank at n=6); raw max = 20.00ms | 
 | 58 | editor-layout | layout:prose | 17.50ms | 17ms | 0.98× | - | n/a | new | 6 | 17.50 | median 16.40ms | p95 = max (nearest-rank at n=6); raw max = 17.50ms | 
 | 59 | editor-layout | layout:mixed | 92.10ms | 17ms | 0.93× | - | n/a | new | 6 | 92.10 | median 15.50ms | p95 = max (nearest-rank at n=6); raw max = 92.10ms | 
 | 60 | canvas | install | 34.30ms | 33ms | 0.91× | 9.30 | n/a | new | 8 | 34.30 | median 30.50ms | p95 = max (nearest-rank at n=8); raw max = 34.30ms | 
 | 61 | search | nav-cross-file | 16.90ms | 17ms | 0.79× | 2.50 | n/a | new | 8 | 16.90 | median 13.10ms | p95 = max (nearest-rank at n=8); raw max = 16.90ms | 
 | 62 | search | keystroke | 16.70ms | 17ms | 0.67× | 0.10 | n/a | new | 8 | 16.70 | median 11.10ms | p95 = max (nearest-rank at n=8); raw max = 16.70ms | 
 | 63 | editor-layout | layout:prose | 50.80ms | 17ms | 0.65× | - | n/a | new | 6 | 50.80 | median 10.80ms | p95 = max (nearest-rank at n=6); raw max = 50.80ms | 

## Worst p95 per surface

| surface | phase → p95 |
|---|---|
| search | nav-same-file → 25.70ms ⚠ over budget (17ms) |
| note-open | warm-switch → 92.00ms ⚠ over budget (33ms) |
| graph | drag → 83.90ms ⚠ over budget (33ms) |
| canvas | install → 1030.70ms ⚠ over budget (33ms) |
| drawing | pan → 17.20ms |
| theme-carousel | tap-storm → 263.30ms ⚠ over budget (183ms) |
| tti | TTI (webview): nav start → painted → 1340.70ms |
| editor-typing | prose-type → 1044.30ms ⚠ over budget (17ms) |
| editor-layout | layout:mixed → 900.20ms ⚠ over budget (17ms) |
| editor-isolation | prose-type → 65.10ms ⚠ over budget (17ms) |


## Search modal (`search`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|---|--- |
| 4KB | open-cold |  | 8 | 28.00 | 28.60 | 31.70 | 31.70 |
| 4KB | install | 1.50 | 8 | 14.51 | 14.10 | 16.50 | 16.50 |
| 4KB | nav-same-file | 6.70 | 8 | 22.64 | 21.90 | 25.70 | 25.70 |
| 4KB | nav-cross-file | 6.30 | 8 | 14.27 | 13.80 | 16.30 | 16.30 |
| 4KB | keystroke | 0.10 | 8 | 11.07 | 10.80 | 12.50 | 12.50 |
| 40KB | open-cold |  | 8 | 29.74 | 29.00 | 34.00 | 34.00 |
| 40KB | install | 1.40 | 8 | 14.48 | 14.00 | 16.80 | 16.80 |
| 40KB | nav-same-file | 7.10 | 8 | 17.60 | 17.60 | 17.80 | 17.80 |
| 40KB | nav-cross-file | 3.80 | 8 | 12.54 | 13.10 | 14.80 | 14.80 |
| 40KB | keystroke | 0.10 | 8 | 11.61 | 11.10 | 16.70 | 16.70 |
| 100KB | open-cold |  | 8 | 30.05 | 28.50 | 39.10 | 39.10 |
| 100KB | install | 1.00 | 8 | 14.39 | 13.80 | 16.70 | 16.70 |
| 100KB | nav-same-file | 3.60 | 8 | 16.91 | 16.70 | 17.60 | 17.60 |
| 100KB | nav-cross-file | 2.50 | 8 | 13.55 | 13.10 | 16.90 | 16.90 |
| 100KB | keystroke | 0.10 | 8 | 10.61 | 10.30 | 12.50 | 12.50 |

## Note open (`note-open`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 43.89 | 36.20 | 49.40 | 165.80 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 47.31 | 46.20 | 59.10 | 59.50 | re-open from controller.docs LRU cache + setState + first paint |
| 10KB | open-cold | 20 | 41.01 | 35.10 | 46.20 | 135.60 | read IPC + parse + mount + CM setDoc + first paint |
| 10KB | warm-switch | 20 | 45.40 | 44.00 | 56.70 | 60.20 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 43.16 | 36.90 | 43.10 | 159.20 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 46.26 | 44.70 | 56.20 | 57.80 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-math | open-cold | 20 | 50.57 | 41.80 | 58.90 | 165.90 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-math | warm-switch | 20 | 69.51 | 66.30 | 82.50 | 100.70 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-media | open-cold | 20 | 41.72 | 41.60 | 51.20 | 56.60 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-media | warm-switch | 20 | 48.68 | 46.00 | 56.00 | 86.00 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-table | open-cold | 20 | 65.42 | 57.60 | 75.60 | 198.60 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-table | warm-switch | 20 | 88.14 | 84.50 | 92.00 | 140.10 | re-open from controller.docs LRU cache + setState + first paint |
| 500KB | open-cold | 20 | 41.43 | 39.40 | 51.20 | 58.50 | read IPC + parse + mount + CM setDoc + first paint |
| 500KB | warm-switch | 20 | 50.80 | 47.80 | 65.40 | 85.80 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 59.41 | 51.20 | 63.10 | 199.20 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 55.42 | 51.50 | 67.00 | 90.90 | re-open from controller.docs LRU cache + setState + first paint |

## Graph (`graph`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| vault | open-cold |  | 8 | 409.60 | 401.40 | 451.50 | 451.50 | worker boot + snapshot reload + first painted frame |
| vault | pan | 0.50 | 8 | 16.68 | 16.60 | 17.30 | 17.30 | camera pan + vault-wide re-raster |
| vault | zoom | 0.20 | 8 | 16.65 | 16.70 | 17.60 | 17.60 | wheel zoom + vault-wide re-raster |
| vault | drag |  | 8 | 62.46 | 66.30 | 83.90 | 83.90 | GPU pick + worker pin round-trip |
| vault | layout-settle |  | 1 | 15.70 | 15.70 | 15.70 | 15.70 |  |

## Canvas (`canvas`)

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

## Drawing (`drawing`)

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

## Theme carousel (`theme-carousel`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 38-themes | open |  | 20 | 43.75 | 49.50 | 53.30 | 53.90 | picker open: card window mount + first painted frame |
| 38-themes | step | 5.70 | 20 | 23.08 | 23.10 | 25.50 | 25.90 | one arrow tap: candidate update + card window slide |
| 38-themes | tap-storm |  | 20 | 219.88 | 209.50 | 263.30 | 294.10 | 10 taps, one per task, nothing settled — budget ≈ 10 frames + gate overhead |

## Boot & TTI (`tti`)

| tier | phase | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|--- |
| boot | webview: nav → js_entry (fetch + eval) | 1 | 537.90 | 537.90 | 537.90 | 537.90 |
| boot | webview: inline script → js_entry (module graph eval) | 1 | 455.30 | 455.30 | 455.30 | 455.30 |
| boot | nav: start → responseEnd (network to HTML) | 1 | 64.70 | 64.70 | 64.70 | 64.70 |
| boot | nav: responseEnd → js_entry (scripts fetch+eval) | 1 | 473.20 | 473.20 | 473.20 | 473.20 |
| boot | nav: DCL → loadEvent | 1 | 455.20 | 455.20 | 455.20 | 455.20 |
| boot | webview: js entry → loader start | 1 | 55.00 | 55.00 | 55.00 | 55.00 |
| boot | loader: invoke(boot) round-trip | 1 | 2.80 | 2.80 | 2.80 | 2.80 |
| boot | react: boot resolved → Shell committed | 1 | 597.00 | 597.00 | 597.00 | 597.00 |
| boot | react: boot resolved → mount effect | 1 | 611.60 | 611.60 | 611.60 | 611.60 |
| boot | window: Shell committed → first painted frame | 1 | 148.00 | 148.00 | 148.00 | 148.00 |
| boot | ws: Shell committed → next task (main-thread busy?) | 1 | 219.90 | 219.90 | 219.90 | 219.90 |
| boot | ws: Shell committed → frame1 start (vsync wait + sched) | 1 | 147.90 | 147.90 | 147.90 | 147.90 |
| boot | ws: frame1 style+layout (forced flush) | 1 | 0.10 | 0.10 | 0.10 | 0.10 |
| boot | ws: frame1 layout → painted (paint+composite) | 1 | 0.00 | 0.00 | 0.00 | 0.00 |
| boot | ws: rAF frame1→2 inter-arrival | 1 | 104.50 | 104.50 | 104.50 | 104.50 |
| boot | ws: rAF frame2→3 inter-arrival | 1 | 34.60 | 34.60 | 34.60 | 34.60 |
| boot | ws: rAF frame3→4 inter-arrival | 1 | 13.00 | 13.00 | 13.00 | 13.00 |
| boot | ws: rAF frame4→5 inter-arrival | 1 | 369.50 | 369.50 | 369.50 | 369.50 |
| boot | window: shown → first painted frame | 1 | 133.40 | 133.40 | 133.40 | 133.40 |
| boot | react: Shell committed → editor chunk loaded | 1 | 303.70 | 303.70 | 303.70 | 303.70 |
| boot | react: Shell committed → editor committed | 1 | 548.80 | 548.80 | 548.80 | 548.80 |
| boot | window: Shell committed → fonts ready | 1 | 59.70 | 59.70 | 59.70 | 59.70 |
| boot | react: workspace painted → editor committed | 1 | 400.80 | 400.80 | 400.80 | 400.80 |
| boot | window: inline script → painted | 1 | 1258.10 | 1258.10 | 1258.10 | 1258.10 |
| boot | TTI (webview): nav start → painted | 1 | 1340.70 | 1340.70 | 1340.70 | 1340.70 |
| boot | TTI (process, anchored): spawn → painted | 1 | 1216.60 | 1216.60 | 1216.60 | 1216.60 |
| boot | main-thread: long-task time inside js_entry → painted | 1 | 868.00 | 868.00 | 868.00 | 868.00 |
| boot | main-thread: long-task share of js_entry → painted (%) | 1 | 108.12 | 108.12 | 108.12 | 108.12 |

## Editor typing (`editor-typing`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 19.00 | 19.00 | 20.90 | 20.90 | dispatch p95=8.40ms, builds=1.00, measures=6.00 |
| heavy-mixed:10KB | widget-adjacent | 15 | 19.10 | 19.10 | 33.50 | 33.50 | dispatch p95=12.50ms, builds=1.00, measures=6.00 |
| heavy-mixed:10KB | delete-burst | 15 | 16.60 | 16.60 | 30.10 | 30.10 | dispatch p95=9.90ms, builds=1.00, measures=6.47 |
| heavy-mixed:100KB | prose-type | 15 | 16.60 | 16.60 | 16.90 | 16.90 | dispatch p95=5.00ms, builds=1.00, measures=6.00 |
| heavy-mixed:100KB | widget-adjacent | 15 | 19.60 | 19.60 | 904.40 | 904.40 | dispatch p95=14.90ms, builds=1.13, measures=7.67 |
| heavy-mixed:100KB | delete-burst | 15 | 16.70 | 16.70 | 22.40 | 22.40 | dispatch p95=12.50ms, builds=1.00, measures=6.33 |
| heavy-mixed:1MB | prose-type | 15 | 69.50 | 69.50 | 1044.30 | 1044.30 | dispatch p95=72.10ms, builds=1.20, measures=8.27 |
| heavy-mixed:1MB | widget-adjacent | 15 | 61.60 | 61.60 | 870.30 | 870.30 | dispatch p95=61.20ms, builds=1.13, measures=6.13 |
| heavy-mixed:1MB | delete-burst | 15 | 80.90 | 80.90 | 1023.90 | 1023.90 | dispatch p95=87.30ms, builds=1.07, measures=6.20 |

## Editor layout probe (`editor-layout`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 10KB | layout:prose | 6 | 16.40 | 16.40 | 17.50 | 17.50 | dispatch p95=2.40ms, measures/key=6.00 |
| 100KB | layout:prose | 6 | 16.60 | 16.60 | 16.70 | 16.70 | dispatch p95=2.60ms, measures/key=6.17 |
| 1MB | layout:prose | 6 | 10.80 | 10.80 | 50.80 | 50.80 | dispatch p95=48.80ms, measures/key=6.50 |
| 10KB | layout:mixed | 6 | 15.50 | 15.50 | 92.10 | 92.10 | dispatch p95=5.70ms, measures/key=9.83 |
| 100KB | layout:mixed | 6 | 16.50 | 16.50 | 22.50 | 22.50 | dispatch p95=6.20ms, measures/key=8.17 |
| 1MB | layout:mixed | 6 | 121.40 | 121.40 | 900.20 | 900.20 | dispatch p95=63.50ms, measures/key=13.00 |
| 10KB | layout:blocks | 6 | 16.70 | 16.70 | 16.80 | 16.80 | dispatch p95=4.60ms, measures/key=8.00 |
| 100KB | layout:blocks | 6 | 16.40 | 16.40 | 20.00 | 20.00 | dispatch p95=4.40ms, measures/key=8.17 |
| 1MB | layout:blocks | 6 | 26.90 | 26.90 | 39.50 | 39.50 | dispatch p95=11.10ms, measures/key=9.17 |

## Editor extension isolation (`editor-isolation`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.70 | 16.70 | 17.40 | 130.30 | dispatch p95=2.90ms, builds=0.03, measures=6.08 |
| base:1MB | prose-type | 25 | 16.70 | 16.70 | 31.10 | 34.80 | dispatch p95=23.10ms, builds=0.00, measures=6.12 |
| +syntax:100KB | prose-type | 60 | 16.70 | 16.70 | 17.30 | 18.20 | dispatch p95=3.60ms, builds=0.00, measures=6.03 |
| +syntax:1MB | prose-type | 25 | 16.80 | 16.80 | 23.70 | 35.10 | dispatch p95=15.40ms, builds=0.00, measures=6.12 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.20 | 18.40 | dispatch p95=2.60ms, builds=0.00, measures=6.03 |
| +input:1MB | prose-type | 25 | 16.70 | 16.70 | 27.40 | 37.70 | dispatch p95=14.70ms, builds=0.00, measures=6.12 |
| +live-preview:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 18.60 | dispatch p95=2.80ms, builds=1.00, measures=6.03 |
| +live-preview:1MB | prose-type | 25 | 30.60 | 30.60 | 65.10 | 69.60 | dispatch p95=31.00ms, builds=1.04, measures=6.88 |
| +suggestions:100KB | prose-type | 60 | 16.60 | 16.60 | 17.10 | 18.00 | dispatch p95=2.40ms, builds=0.00, measures=6.03 |
| +suggestions:1MB | prose-type | 25 | 16.60 | 16.60 | 19.90 | 33.30 | dispatch p95=14.30ms, builds=0.00, measures=6.12 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 17.10 | 18.40 | dispatch p95=2.10ms, builds=0.00, measures=6.03 |
| +links:1MB | prose-type | 25 | 16.60 | 16.60 | 18.50 | 33.40 | dispatch p95=12.10ms, builds=0.00, measures=6.12 |
| +block-widgets:100KB | prose-type | 60 | 16.70 | 16.70 | 17.50 | 18.20 | dispatch p95=2.40ms, builds=0.00, measures=6.03 |
| +block-widgets:1MB | prose-type | 25 | 16.70 | 16.70 | 23.00 | 36.00 | dispatch p95=11.70ms, builds=0.00, measures=6.12 |
| full:100KB | prose-type | 60 | 16.60 | 16.60 | 17.50 | 18.00 | dispatch p95=3.80ms, builds=1.00, measures=6.03 |
| full:1MB | prose-type | 25 | 20.00 | 20.00 | 51.50 | 54.80 | dispatch p95=45.00ms, builds=1.04, measures=6.32 |

