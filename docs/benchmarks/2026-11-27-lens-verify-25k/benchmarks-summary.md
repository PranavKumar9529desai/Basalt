# Basalt Benchmarks — combined summary

- timestamp: 2026-11-27T12:09:47.172Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## 🔥 Top Bottlenecks

Ranked by severity (median / budget where p95 is the max sample, else p95 / budget); delta compares with the previous snapshot.

| # | surface | phase | p95 | budget | severity | commit | LoAF attribution | Δ prev | n | raw max | severity basis | note |
| ---: | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | --- | --- |
 | 1 | editor-layout | layout:blocks | 49298.70ms | 17ms | 1016.66× | - | n/a | +49271.20ms | 6 | 49298.70 | median 16947.80ms | p95 = max (nearest-rank at n=6); raw max = 49298.70ms | 
 | 2 | canvas | open-cold | 8731.20ms | 150ms | 44.67× | - | script 569.8ms / layout 13.0ms / paint 1.5ms | +5362.80ms | 3 | 8731.20 | median 6700.70ms | p95 = max (nearest-rank at n=3); raw max = 8731.20ms | 
 | 3 | canvas | install | 1190.70ms | 33ms | 33.98× | 522.00 | script 2224.0ms / layout 1827.0ms / paint 1113.7ms | +241.60ms | 8 | 1190.70 | median 1132.80ms | p95 = max (nearest-rank at n=8); raw max = 1190.70ms | 
 | 4 | editor-typing | delete-burst | 31806.40ms | 17ms | 31.57× | - | n/a | +31776.50ms | 15 | 31806.40 | median 526.30ms | p95 = max (nearest-rank at n=15); raw max = 31806.40ms | 
 | 5 | canvas | drag | 717.70ms | 33ms | 16.49× | 323.00 | script 4316.5ms / layout 367.3ms / paint 13.1ms | +163.80ms | 8 | 717.70 | median 549.80ms | p95 = max (nearest-rank at n=8); raw max = 717.70ms | 
 | 6 | canvas | open-cold | 2691.70ms | 150ms | 16.27× | - | script 343.2ms / layout 1.0ms / paint 0.1ms | +755.10ms | 3 | 2691.70 | median 2439.90ms | p95 = max (nearest-rank at n=3); raw max = 2691.70ms | 
 | 7 | search | nav-same-file | 513.40ms | 17ms | 13.11× | 28.40 | script 842.8ms / layout 420.7ms / paint 36.4ms · TimerHandler:setTimeout @ unknown@-1 | +488.00ms | 8 | 513.40 | median 218.50ms | p95 = max (nearest-rank at n=8); raw max = 513.40ms | 
 | 8 | canvas | install | 397.70ms | 33ms | 10.85× | 134.30 | script 81.8ms / layout 543.1ms / paint 555.8ms | -241.10ms | 8 | 397.70 | median 361.70ms | p95 = max (nearest-rank at n=8); raw max = 397.70ms | 
 | 9 | editor-typing | delete-burst | 13185.20ms | 17ms | 10.25× | - | n/a | +12871.60ms | 15 | 13185.20 | median 170.80ms | p95 = max (nearest-rank at n=15); raw max = 13185.20ms | 
 | 10 | editor-typing | prose-type | 1417.20ms | 17ms | 9.96× | - | n/a | +317.60ms | 15 | 1417.20 | median 166.00ms | p95 = max (nearest-rank at n=15); raw max = 1417.20ms | 
 | 11 | note-open | warm-switch | 271.30ms | 33ms | 8.14× | - | script 1227.9ms / layout 479.0ms / paint 13.2ms | +169.70ms | 20 | 275.30 | p95 |  | 
 | 12 | editor-isolation | prose-type | 113.50ms | 17ms | 6.81× | - | n/a | -37.10ms | 25 | 161.00 | p95 |  | 
 | 13 | note-open | warm-switch | 212.10ms | 33ms | 6.36× | - | script 1396.2ms / layout 580.1ms / paint 18.0ms | +82.30ms | 20 | 221.20 | p95 |  | 
 | 14 | editor-isolation | prose-type | 104.60ms | 17ms | 6.27× | - | n/a | -59.10ms | 25 | 112.30 | p95 |  | 
 | 15 | note-open | warm-switch | 197.70ms | 33ms | 5.93× | - | script 295.9ms / layout 125.0ms / paint 2.9ms | +17.10ms | 20 | 209.00 | p95 |  | 
 | 16 | note-open | warm-switch | 192.60ms | 33ms | 5.78× | - | script 1208.2ms / layout 497.7ms / paint 14.1ms | +98.20ms | 20 | 205.10 | p95 |  | 
 | 17 | editor-isolation | prose-type | 92.80ms | 17ms | 5.57× | - | n/a | +41.60ms | 25 | 119.70 | p95 |  | 
 | 18 | note-open | warm-switch | 182.80ms | 33ms | 5.48× | - | script 2082.0ms / layout 730.5ms / paint 33.4ms | -13.10ms | 20 | 219.80 | p95 |  | 
 | 19 | search | nav-cross-file | 153.30ms | 17ms | 4.79× | 44.80 | script 407.1ms / layout 156.2ms / paint 4.2ms | +132.80ms | 8 | 153.30 | median 79.80ms | p95 = max (nearest-rank at n=8); raw max = 153.30ms | 
 | 20 | canvas | drag | 174.50ms | 33ms | 4.75× | 75.60 | script 508.1ms / layout 463.6ms / paint 33.2ms | -11.50ms | 8 | 174.50 | median 158.30ms | p95 = max (nearest-rank at n=8); raw max = 174.50ms | 
 | 21 | canvas | open-cold | 835.00ms | 150ms | 4.68× | - | script 994.8ms / layout 505.5ms / paint 3.5ms | +8.60ms | 8 | 835.00 | median 701.70ms | p95 = max (nearest-rank at n=8); raw max = 835.00ms | 
 | 22 | note-open | warm-switch | 153.70ms | 33ms | 4.61× | - | script 1481.1ms / layout 388.2ms / paint 49.6ms | -1.70ms | 20 | 235.00 | p95 |  | 
 | 23 | editor-isolation | prose-type | 73.40ms | 17ms | 4.40× | - | n/a | +26.30ms | 25 | 104.90 | p95 |  | 
 | 24 | editor-isolation | prose-type | 72.20ms | 17ms | 4.33× | - | n/a | -15.30ms | 25 | 96.70 | p95 |  | 
 | 25 | editor-isolation | prose-type | 68.70ms | 17ms | 4.12× | - | n/a | -0.40ms | 25 | 112.90 | p95 |  | 
 | 26 | canvas | install | 131.00ms | 33ms | 3.68× | 36.40 | script 55.5ms / layout 372.3ms / paint 466.3ms | -23.00ms | 8 | 131.00 | median 122.60ms | p95 = max (nearest-rank at n=8); raw max = 131.00ms | 
 | 27 | note-open | warm-switch | 121.20ms | 33ms | 3.64× | - | script 179.8ms / layout 82.2ms / paint 2.0ms | +12.00ms | 20 | 153.30 | p95 |  | 
 | 28 | theme-carousel | step | 112.30ms | 33ms | 3.37× | 9.40 | script 110.5ms / layout 33.5ms / paint 47.2ms | +75.80ms | 20 | 321.20 | p95 |  | 
 | 29 | editor-isolation | prose-type | 50.60ms | 17ms | 3.04× | - | n/a | -5.30ms | 25 | 78.40 | p95 |  | 
 | 30 | canvas | pan-zoom | 866.30ms | 33ms | 2.96× | 7.60 | script 3034.3ms / layout 1935.3ms / paint 13.9ms | +679.80ms | 8 | 866.30 | median 98.80ms | p95 = max (nearest-rank at n=8); raw max = 866.30ms | 
 | 31 | graph | open-cold | 868.70ms | 150ms | 2.90× | - | script 4316.4ms / layout 592.2ms / paint 15.0ms | +251.70ms | 8 | 868.70 | median 434.60ms | p95 = max (nearest-rank at n=8); raw max = 868.70ms | 
 | 32 | theme-carousel | tap-storm | 469.00ms | 183ms | 2.56× | - | script 1151.6ms / layout 90.7ms / paint 4.3ms · TimerHandler:setTimeout @ unknown@-1 | +29.10ms | 20 | 531.40 | p95 |  | 
 | 33 | editor-layout | layout:blocks | 166.50ms | 17ms | 2.44× | - | n/a | +43.10ms | 6 | 166.50 | median 40.70ms | p95 = max (nearest-rank at n=6); raw max = 166.50ms | 
 | 34 | note-open | open-cold | 352.60ms | 150ms | 2.35× | - | script 647.0ms / layout 0.0ms / paint 0.0ms | new | 20 | 517.30 | p95 |  | 
 | 35 | editor-typing | widget-adjacent | 142.20ms | 17ms | 2.33× | - | n/a | +115.50ms | 15 | 142.20 | median 38.80ms | p95 = max (nearest-rank at n=15); raw max = 142.20ms | 
 | 36 | editor-isolation | prose-type | 37.20ms | 17ms | 2.23× | - | n/a | -86.90ms | 25 | 54.60 | p95 |  | 
 | 37 | editor-typing | widget-adjacent | 80.30ms | 17ms | 2.14× | - | n/a | -16875.00ms | 15 | 80.30 | median 35.60ms | p95 = max (nearest-rank at n=15); raw max = 80.30ms | 
 | 38 | note-open | warm-switch | 65.70ms | 33ms | 1.97× | - | n/a | -25.90ms | 20 | 72.40 | p95 |  | 
 | 39 | editor-layout | layout:prose | 61.30ms | 17ms | 1.80× | - | n/a | -5.20ms | 6 | 61.30 | median 30.00ms | p95 = max (nearest-rank at n=6); raw max = 61.30ms | 
 | 40 | editor-typing | delete-burst | 49.10ms | 17ms | 1.80× | - | n/a | +20.60ms | 15 | 49.10 | median 30.00ms | p95 = max (nearest-rank at n=15); raw max = 49.10ms | 
 | 41 | search | nav-same-file | 60.40ms | 17ms | 1.79× | 19.40 | script 61.8ms / layout 41.1ms / paint 3.7ms | +42.20ms | 8 | 60.40 | median 29.90ms | p95 = max (nearest-rank at n=8); raw max = 60.40ms | 
 | 42 | editor-typing | widget-adjacent | 49.50ms | 17ms | 1.69× | - | n/a | +26.70ms | 15 | 49.50 | median 28.20ms | p95 = max (nearest-rank at n=15); raw max = 49.50ms | 
 | 43 | canvas | drag | 54.40ms | 33ms | 1.60× | 17.30 | n/a | -12.70ms | 8 | 54.40 | median 53.20ms | p95 = max (nearest-rank at n=8); raw max = 54.40ms | 
 | 44 | editor-layout | layout:mixed | 32.10ms | 17ms | 1.54× | - | n/a | -1066.20ms | 6 | 32.10 | median 25.70ms | p95 = max (nearest-rank at n=6); raw max = 32.10ms | 
 | 45 | editor-typing | prose-type | 187.20ms | 17ms | 1.31× | - | n/a | +152.20ms | 15 | 187.20 | median 21.80ms | p95 = max (nearest-rank at n=15); raw max = 187.20ms | 
 | 46 | editor-layout | layout:mixed | 22.40ms | 17ms | 1.24× | - | n/a | -18241.70ms | 6 | 22.40 | median 20.60ms | p95 = max (nearest-rank at n=6); raw max = 22.40ms | 
 | 47 | canvas | open-cold | 242.90ms | 150ms | 1.20× | - | n/a | -320.40ms | 8 | 242.90 | median 180.30ms | p95 = max (nearest-rank at n=8); raw max = 242.90ms | 
 | 48 | editor-layout | layout:mixed | 12073.60ms | 17ms | 1.15× | - | n/a | -4689.70ms | 6 | 12073.60 | median 19.10ms | p95 = max (nearest-rank at n=6); raw max = 12073.60ms | 
 | 49 | editor-isolation | prose-type | 19.10ms | 17ms | 1.15× | - | n/a | -0.90ms | 60 | 21.50 | p95 |  | 
 | 50 | editor-isolation | prose-type | 18.20ms | 17ms | 1.09× | - | n/a | +0.50ms | 60 | 18.80 | p95 |  | 
 | 51 | editor-isolation | prose-type | 18.10ms | 17ms | 1.09× | - | n/a | -6.10ms | 60 | 209.20 | p95 |  | 
 | 52 | editor-isolation | prose-type | 18.10ms | 17ms | 1.09× | - | n/a | +0.20ms | 60 | 81.90 | p95 |  | 
 | 53 | editor-isolation | prose-type | 18.10ms | 17ms | 1.09× | - | n/a | -0.80ms | 60 | 19.90 | p95 |  | 
 | 54 | editor-isolation | prose-type | 17.80ms | 17ms | 1.07× | - | n/a | -1.10ms | 60 | 22.20 | p95 |  | 
 | 55 | search | keystroke | 102.80ms | 17ms | 1.05× | 0.30 | script 162.5ms / layout 1.0ms / paint 0.2ms · TimerHandler:setTimeout @ unknown@-1 | +83.10ms | 8 | 102.80 | median 17.50ms | p95 = max (nearest-rank at n=8); raw max = 102.80ms | 
 | 56 | editor-isolation | prose-type | 17.50ms | 17ms | 1.05× | - | n/a | -0.40ms | 60 | 17.80 | p95 |  | 
 | 57 | graph | drag | 51.50ms | 33ms | 1.05× | - | n/a | -31.90ms | 8 | 51.50 | median 34.90ms | p95 = max (nearest-rank at n=8); raw max = 51.50ms | 
 | 58 | editor-isolation | prose-type | 17.30ms | 17ms | 1.04× | - | n/a | -2.80ms | 60 | 28.10 | p95 |  | 
 | 59 | search | nav-same-file | 34.30ms | 17ms | 1.03× | 7.60 | n/a | +12.60ms | 8 | 34.30 | median 17.20ms | p95 = max (nearest-rank at n=8); raw max = 34.30ms | 
 | 60 | editor-typing | prose-type | 1440.20ms | 17ms | 1.02× | - | n/a | +1382.50ms | 15 | 1440.20 | median 17.00ms | p95 = max (nearest-rank at n=15); raw max = 1440.20ms | 
 | 61 | editor-layout | layout:prose | 120.00ms | 17ms | 1.02× | - | n/a | -62.00ms | 6 | 120.00 | median 17.00ms | p95 = max (nearest-rank at n=6); raw max = 120.00ms | 
 | 62 | editor-layout | layout:blocks | 27.30ms | 17ms | 1.01× | - | n/a | -9.30ms | 6 | 27.30 | median 16.80ms | p95 = max (nearest-rank at n=6); raw max = 27.30ms | 
 | 63 | canvas | pan-zoom | 534.20ms | 33ms | 0.98× | 3.20 | script 1194.0ms / layout 985.8ms / paint 7.8ms | +297.70ms | 8 | 534.20 | median 32.80ms | p95 = max (nearest-rank at n=8); raw max = 534.20ms | 
 | 64 | editor-layout | layout:prose | 17.70ms | 17ms | 0.98× | - | n/a | -0.70ms | 6 | 17.70 | median 16.30ms | p95 = max (nearest-rank at n=6); raw max = 17.70ms | 
 | 65 | canvas | install | 37.30ms | 33ms | 0.87× | 7.00 | n/a | -159.30ms | 8 | 37.30 | median 29.00ms | p95 = max (nearest-rank at n=8); raw max = 37.30ms | 
 | 66 | search | nav-cross-file | 21.50ms | 17ms | 0.82× | 6.00 | n/a | -0.10ms | 8 | 21.50 | median 13.70ms | p95 = max (nearest-rank at n=8); raw max = 21.50ms | 
 | 67 | search | nav-cross-file | 17.90ms | 17ms | 0.74× | 5.30 | n/a | -2.20ms | 8 | 17.90 | median 12.30ms | p95 = max (nearest-rank at n=8); raw max = 17.90ms | 
 | 68 | search | open-cold | 306.40ms | 150ms | 0.57× | - | n/a | new | 8 | 306.40 | median 85.40ms | p95 = max (nearest-rank at n=8); raw max = 306.40ms | 
 | 69 | graph | pan | 37.40ms | 33ms | 0.50× | 1.10 | script 121.1ms / layout 8.6ms / paint 1.1ms | new | 8 | 37.40 | median 16.80ms | p95 = max (nearest-rank at n=8); raw max = 37.40ms | 
 | 70 | canvas | pan-zoom | 131.70ms | 33ms | 0.45× | 1.70 | script 179.3ms / layout 12.9ms / paint 0.6ms | +80.00ms | 8 | 131.70 | median 14.90ms | p95 = max (nearest-rank at n=8); raw max = 131.70ms | 
 | 71 | search | open-cold | 635.30ms | 150ms | 0.45× | - | n/a | +286.50ms | 8 | 635.30 | median 66.80ms | p95 = max (nearest-rank at n=8); raw max = 635.30ms | 
 | 72 | search | open-cold | 356.60ms | 150ms | 0.40× | - | n/a | +40.00ms | 8 | 356.60 | median 60.00ms | p95 = max (nearest-rank at n=8); raw max = 356.60ms | 
 | 73 | search | install | 47.20ms | 33ms | 0.36× | 6.90 | n/a | new | 8 | 47.20 | median 12.10ms | p95 = max (nearest-rank at n=8); raw max = 47.20ms | 

## Worst p95 per surface

| surface | phase → p95 |
|---|---|
| search | nav-same-file → 513.40ms ⚠ over budget (17ms) |
| note-open | warm-switch → 271.30ms ⚠ over budget (33ms) |
| graph | drag → 51.50ms ⚠ over budget (33ms) |
| canvas | install → 1190.70ms ⚠ over budget (33ms) |
| drawing | install → 22.30ms |
| theme-carousel | tap-storm → 469.00ms ⚠ over budget (183ms) |
| tti | TTI (webview): nav start → painted → 3401.20ms |
| editor-typing | delete-burst → 31806.40ms ⚠ over budget (17ms) |
| editor-layout | layout:blocks → 49298.70ms ⚠ over budget (17ms) |
| editor-isolation | prose-type → 113.50ms ⚠ over budget (17ms) |


## Search modal (`search`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|---|--- |
| 4KB | open-cold |  | 8 | 193.53 | 66.80 | 635.30 | 635.30 |
| 4KB | install | 6.90 | 8 | 20.68 | 12.10 | 47.20 | 47.20 |
| 4KB | nav-same-file | 28.40 | 8 | 255.11 | 218.50 | 513.40 | 513.40 |
| 4KB | nav-cross-file | 44.80 | 8 | 90.70 | 79.80 | 153.30 | 153.30 |
| 4KB | keystroke | 0.30 | 8 | 29.32 | 17.50 | 102.80 | 102.80 |
| 40KB | open-cold |  | 8 | 100.85 | 60.00 | 356.60 | 356.60 |
| 40KB | install | 2.70 | 8 | 13.55 | 12.90 | 16.70 | 16.70 |
| 40KB | nav-same-file | 19.40 | 8 | 36.25 | 29.90 | 60.40 | 60.40 |
| 40KB | nav-cross-file | 6.00 | 8 | 14.45 | 13.70 | 21.50 | 21.50 |
| 40KB | keystroke | 0.10 | 8 | 9.36 | 9.40 | 12.00 | 12.00 |
| 100KB | open-cold |  | 8 | 131.74 | 85.40 | 306.40 | 306.40 |
| 100KB | install | 2.00 | 8 | 14.21 | 13.10 | 16.60 | 16.60 |
| 100KB | nav-same-file | 7.60 | 8 | 21.32 | 17.20 | 34.30 | 34.30 |
| 100KB | nav-cross-file | 5.30 | 8 | 12.89 | 12.30 | 17.90 | 17.90 |
| 100KB | keystroke | 0.10 | 8 | 10.00 | 10.30 | 11.20 | 11.20 |

## Note open (`note-open`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 98.47 | 75.50 | 102.90 | 549.80 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 124.84 | 110.80 | 192.60 | 205.10 | re-open from controller.docs LRU cache + setState + first paint |
| 10KB | open-cold | 20 | 123.94 | 85.70 | 352.60 | 517.30 | read IPC + parse + mount + CM setDoc + first paint |
| 10KB | warm-switch | 20 | 131.79 | 107.40 | 271.30 | 275.30 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 89.09 | 85.70 | 103.60 | 118.50 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 133.47 | 111.70 | 212.10 | 221.20 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-math | open-cold | 20 | 108.54 | 98.20 | 132.50 | 304.90 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-math | warm-switch | 20 | 124.65 | 116.10 | 153.70 | 235.00 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-media | open-cold | 20 | 70.04 | 57.70 | 110.10 | 124.30 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-media | warm-switch | 20 | 60.50 | 59.80 | 65.70 | 72.40 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-table | open-cold | 20 | 99.51 | 84.40 | 114.60 | 335.00 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-table | warm-switch | 20 | 137.61 | 129.60 | 182.80 | 219.80 | re-open from controller.docs LRU cache + setState + first paint |
| 500KB | open-cold | 20 | 76.92 | 66.90 | 102.70 | 235.70 | read IPC + parse + mount + CM setDoc + first paint |
| 500KB | warm-switch | 20 | 93.36 | 84.60 | 121.20 | 153.30 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 69.72 | 68.50 | 76.70 | 79.30 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 116.40 | 114.20 | 197.70 | 209.00 | re-open from controller.docs LRU cache + setState + first paint |

## Graph (`graph`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| vault | open-cold |  | 8 | 495.30 | 434.60 | 868.70 | 868.70 | worker boot + snapshot reload + first painted frame |
| vault | pan | 1.10 | 8 | 20.60 | 16.80 | 37.40 | 37.40 | camera pan + vault-wide re-raster |
| vault | zoom | 0.20 | 8 | 16.59 | 16.70 | 17.30 | 17.30 | wheel zoom + vault-wide re-raster |
| vault | drag |  | 8 | 38.75 | 34.90 | 51.50 | 51.50 | GPU pick + worker pin round-trip |
| vault | layout-settle |  | 1 | 16.30 | 16.30 | 16.30 | 16.30 |  |

## Canvas (`canvas`)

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

## Drawing (`drawing`)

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

## Theme carousel (`theme-carousel`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 38-themes | open |  | 20 | 88.45 | 83.30 | 116.70 | 133.20 | picker open: card window mount + first painted frame |
| 38-themes | step | 9.40 | 20 | 60.69 | 44.70 | 112.30 | 321.20 | one arrow tap: candidate update + card window slide |
| 38-themes | tap-storm |  | 20 | 363.70 | 358.40 | 469.00 | 531.40 | 10 taps, one per task, nothing settled — budget ≈ 10 frames + gate overhead |

## Boot & TTI (`tti`)

| tier | phase | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|--- |
| boot | webview: nav → js_entry (fetch + eval) | 1 | 1358.40 | 1358.40 | 1358.40 | 1358.40 |
| boot | webview: inline script → js_entry (module graph eval) | 1 | 883.20 | 883.20 | 883.20 | 883.20 |
| boot | nav: start → responseEnd (network to HTML) | 1 | 440.10 | 440.10 | 440.10 | 440.10 |
| boot | nav: responseEnd → js_entry (scripts fetch+eval) | 1 | 918.30 | 918.30 | 918.30 | 918.30 |
| boot | nav: DCL → loadEvent | 1 | 627.00 | 627.00 | 627.00 | 627.00 |
| boot | webview: js entry → loader start | 1 | 59.50 | 59.50 | 59.50 | 59.50 |
| boot | loader: invoke(boot) round-trip | 1 | 1.90 | 1.90 | 1.90 | 1.90 |
| boot | react: boot resolved → Shell committed | 1 | 1119.60 | 1119.60 | 1119.60 | 1119.60 |
| boot | react: boot resolved → mount effect | 1 | 1151.10 | 1151.10 | 1151.10 | 1151.10 |
| boot | window: Shell committed → first painted frame | 1 | 861.80 | 861.80 | 861.80 | 861.80 |
| boot | ws: Shell committed → next task (main-thread busy?) | 1 | 963.70 | 963.70 | 963.70 | 963.70 |
| boot | ws: Shell committed → frame1 start (vsync wait + sched) | 1 | 861.20 | 861.20 | 861.20 | 861.20 |
| boot | ws: frame1 style+layout (forced flush) | 1 | 0.50 | 0.50 | 0.50 | 0.50 |
| boot | ws: frame1 layout → painted (paint+composite) | 1 | 0.10 | 0.10 | 0.10 | 0.10 |
| boot | ws: rAF frame1→2 inter-arrival | 1 | 162.50 | 162.50 | 162.50 | 162.50 |
| boot | ws: rAF frame2→3 inter-arrival | 1 | 193.80 | 193.80 | 193.80 | 193.80 |
| boot | ws: rAF frame3→4 inter-arrival | 1 | 682.60 | 682.60 | 682.60 | 682.60 |
| boot | ws: rAF frame4→5 inter-arrival | 1 | 283.90 | 283.90 | 283.90 | 283.90 |
| boot | window: shown → first painted frame | 1 | 830.30 | 830.30 | 830.30 | 830.30 |
| boot | window: Shell committed → fonts ready | 1 | 491.00 | 491.00 | 491.00 | 491.00 |
| boot | window: inline script → painted | 1 | 2926.00 | 2926.00 | 2926.00 | 2926.00 |
| boot | TTI (webview): nav start → painted | 1 | 3401.20 | 3401.20 | 3401.20 | 3401.20 |
| boot | TTI (process, anchored): spawn → painted | 1 | 2931.30 | 2931.30 | 2931.30 | 2931.30 |
| boot | main-thread: long-task time inside js_entry → painted | 1 | 2082.00 | 2082.00 | 2082.00 | 2082.00 |
| boot | main-thread: long-task share of js_entry → painted (%) | 1 | 101.92 | 101.92 | 101.92 | 101.92 |

## Editor typing (`editor-typing`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 21.80 | 21.80 | 187.20 | 187.20 | dispatch p95=20.40ms, builds=1.33, measures=6.13 |
| heavy-mixed:10KB | widget-adjacent | 15 | 28.20 | 28.20 | 49.50 | 49.50 | dispatch p95=9.90ms, builds=1.00, measures=7.13 |
| heavy-mixed:10KB | delete-burst | 15 | 30.00 | 30.00 | 49.10 | 49.10 | dispatch p95=15.90ms, builds=1.00, measures=6.07 |
| heavy-mixed:100KB | prose-type | 15 | 17.00 | 17.00 | 1440.20 | 1440.20 | dispatch p95=12.10ms, builds=1.27, measures=6.07 |
| heavy-mixed:100KB | widget-adjacent | 15 | 38.80 | 38.80 | 142.20 | 142.20 | dispatch p95=33.80ms, builds=1.07, measures=6.07 |
| heavy-mixed:100KB | delete-burst | 15 | 526.30 | 526.30 | 31806.40 | 31806.40 | dispatch p95=63.30ms, builds=1.07, measures=8.13 |
| heavy-mixed:1MB | prose-type | 15 | 166.00 | 166.00 | 1417.20 | 1417.20 | dispatch p95=386.00ms, builds=1.07, measures=14.40 |
| heavy-mixed:1MB | widget-adjacent | 15 | 35.60 | 35.60 | 80.30 | 80.30 | dispatch p95=46.00ms, builds=1.07, measures=6.67 |
| heavy-mixed:1MB | delete-burst | 15 | 170.80 | 170.80 | 13185.20 | 13185.20 | dispatch p95=61.60ms, builds=1.20, measures=8.00 |

## Editor layout probe (`editor-layout`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 10KB | layout:prose | 6 | 16.30 | 16.30 | 17.70 | 17.70 | dispatch p95=2.10ms, measures/key=6.00 |
| 100KB | layout:prose | 6 | 17.00 | 17.00 | 120.00 | 120.00 | dispatch p95=4.00ms, measures/key=6.50 |
| 1MB | layout:prose | 6 | 30.00 | 30.00 | 61.30 | 61.30 | dispatch p95=39.60ms, measures/key=6.50 |
| 10KB | layout:mixed | 6 | 19.10 | 19.10 | 12073.60 | 12073.60 | dispatch p95=9453.30ms, measures/key=12.67 |
| 100KB | layout:mixed | 6 | 20.60 | 20.60 | 22.40 | 22.40 | dispatch p95=8.90ms, measures/key=9.00 |
| 1MB | layout:mixed | 6 | 25.70 | 25.70 | 32.10 | 32.10 | dispatch p95=19.60ms, measures/key=6.00 |
| 10KB | layout:blocks | 6 | 16.80 | 16.80 | 27.30 | 27.30 | dispatch p95=4.80ms, measures/key=9.00 |
| 100KB | layout:blocks | 6 | 16947.80 | 16947.80 | 49298.70 | 49298.70 | dispatch p95=17764.20ms, measures/key=13.67 |
| 1MB | layout:blocks | 6 | 40.70 | 40.70 | 166.50 | 166.50 | dispatch p95=72.90ms, measures/key=11.33 |

## Editor extension isolation (`editor-isolation`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.70 | 16.70 | 18.10 | 209.20 | dispatch p95=7.00ms, builds=0.03, measures=6.08 |
| base:1MB | prose-type | 25 | 32.00 | 32.00 | 72.20 | 96.70 | dispatch p95=34.10ms, builds=0.00, measures=6.16 |
| +syntax:100KB | prose-type | 60 | 16.60 | 16.60 | 17.30 | 28.10 | dispatch p95=5.50ms, builds=0.00, measures=6.07 |
| +syntax:1MB | prose-type | 25 | 29.70 | 29.70 | 68.70 | 112.90 | dispatch p95=27.20ms, builds=0.00, measures=6.24 |
| +input:100KB | prose-type | 60 | 16.80 | 16.80 | 18.10 | 81.90 | dispatch p95=5.50ms, builds=0.00, measures=6.03 |
| +input:1MB | prose-type | 25 | 34.00 | 34.00 | 73.40 | 104.90 | dispatch p95=29.20ms, builds=0.00, measures=6.16 |
| +live-preview:100KB | prose-type | 60 | 16.80 | 16.80 | 18.10 | 19.90 | dispatch p95=6.00ms, builds=1.00, measures=6.07 |
| +live-preview:1MB | prose-type | 25 | 28.10 | 28.10 | 113.50 | 161.00 | dispatch p95=41.30ms, builds=1.12, measures=8.40 |
| +suggestions:100KB | prose-type | 60 | 16.60 | 16.60 | 17.80 | 22.20 | dispatch p95=4.70ms, builds=0.00, measures=6.03 |
| +suggestions:1MB | prose-type | 25 | 30.40 | 30.40 | 50.60 | 78.40 | dispatch p95=25.90ms, builds=0.00, measures=6.16 |
| +links:100KB | prose-type | 60 | 16.70 | 16.70 | 17.50 | 17.80 | dispatch p95=4.90ms, builds=0.00, measures=6.03 |
| +links:1MB | prose-type | 25 | 35.30 | 35.30 | 92.80 | 119.70 | dispatch p95=32.20ms, builds=0.00, measures=6.16 |
| +block-widgets:100KB | prose-type | 60 | 16.70 | 16.70 | 18.20 | 18.80 | dispatch p95=5.10ms, builds=0.00, measures=6.03 |
| +block-widgets:1MB | prose-type | 25 | 21.40 | 21.40 | 37.20 | 54.60 | dispatch p95=24.50ms, builds=0.00, measures=6.12 |
| full:100KB | prose-type | 60 | 16.60 | 16.60 | 19.10 | 21.50 | dispatch p95=7.50ms, builds=1.00, measures=6.03 |
| full:1MB | prose-type | 25 | 20.50 | 20.50 | 104.60 | 112.30 | dispatch p95=48.20ms, builds=1.04, measures=7.40 |

