# Basalt Benchmarks — combined summary

- timestamp: 2026-11-27T06:40:45.697Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36

## 🔥 Top Bottlenecks

Ranked by severity (p95 / budget); delta compares with the previous snapshot.

| # | surface | phase | p95 | budget | severity | commit | LoAF attribution | Δ prev |
| ---: | --- | --- | ---: | ---: | ---: | ---: | --- | ---: |
 | 1 | editor-layout | layout:mixed | 18264.10ms | 17ms | 1095.63× | - | n/a | new | 
 | 2 | editor-typing | widget-adjacent | 16955.30ms | 17ms | 1017.11× | - | n/a | new | 
 | 3 | editor-layout | layout:mixed | 16763.30ms | 17ms | 1005.60× | - | n/a | new | 
 | 4 | editor-typing | prose-type | 1099.60ms | 17ms | 65.96× | - | n/a | new | 
 | 5 | editor-layout | layout:mixed | 1098.30ms | 17ms | 65.88× | - | n/a | new | 
 | 6 | canvas | install | 949.10ms | 33ms | 28.47× | 400.50 | script 262.4ms / layout 505.4ms / paint 373.0ms | new | 
 | 7 | canvas | open-cold | 3368.40ms | 150ms | 22.46× | - | script 2042.0ms / layout 0.8ms / paint 0.1ms | new | 
 | 8 | canvas | install | 638.80ms | 33ms | 19.16× | 171.90 | script 238.6ms / layout 689.8ms / paint 720.8ms | new | 
 | 9 | editor-typing | delete-burst | 313.60ms | 17ms | 18.81× | - | n/a | new | 
 | 10 | canvas | drag | 553.90ms | 33ms | 16.61× | 267.90 | script 3003.9ms / layout 576.7ms / paint 17.9ms | new | 
 | 11 | canvas | open-cold | 1936.60ms | 150ms | 12.91× | - | script 1965.8ms / layout 11.7ms / paint 1.4ms | new | 
 | 12 | editor-layout | layout:prose | 182.00ms | 17ms | 10.92× | - | n/a | new | 
 | 13 | editor-isolation | prose-type | 163.70ms | 17ms | 9.82× | - | n/a | new | 
 | 14 | editor-isolation | prose-type | 150.60ms | 17ms | 9.03× | - | n/a | new | 
 | 15 | editor-isolation | prose-type | 124.10ms | 17ms | 7.44× | - | n/a | new | 
 | 16 | editor-layout | layout:blocks | 123.40ms | 17ms | 7.40× | - | n/a | new | 
 | 17 | canvas | pan-zoom | 236.50ms | 33ms | 7.09× | 4.30 | script 485.2ms / layout 333.4ms / paint 11.6ms | new | 
 | 18 | canvas | install | 196.60ms | 33ms | 5.90× | 18.60 | script 96.9ms / layout 102.1ms / paint 156.8ms | new | 
 | 19 | note-open | warm-switch | 195.90ms | 33ms | 5.88× | - | script 2226.4ms / layout 601.8ms / paint 24.8ms | new | 
 | 20 | canvas | pan-zoom | 186.50ms | 33ms | 5.59× | 6.40 | script 1834.6ms / layout 116.1ms / paint 11.9ms | new | 
 | 21 | canvas | drag | 186.00ms | 33ms | 5.58× | 86.90 | script 1016.6ms / layout 473.5ms / paint 31.8ms | new | 
 | 22 | canvas | open-cold | 826.40ms | 150ms | 5.51× | - | script 773.2ms / layout 493.5ms / paint 2.3ms | new | 
 | 23 | note-open | warm-switch | 180.60ms | 33ms | 5.42× | - | script 951.0ms / layout 46.1ms / paint 0.9ms | new | 
 | 24 | editor-isolation | prose-type | 87.50ms | 17ms | 5.25× | - | n/a | new | 
 | 25 | note-open | warm-switch | 155.40ms | 33ms | 4.66× | - | script 1382.1ms / layout 351.5ms / paint 45.0ms | new | 
 | 26 | canvas | install | 154.00ms | 33ms | 4.62× | 38.40 | script 26.0ms / layout 328.2ms / paint 498.0ms | new | 
 | 27 | editor-isolation | prose-type | 69.10ms | 17ms | 4.15× | - | n/a | new | 
 | 28 | graph | open-cold | 617.00ms | 150ms | 4.11× | - | script 3559.6ms / layout 584.2ms / paint 19.2ms | new | 
 | 29 | editor-layout | layout:prose | 66.50ms | 17ms | 3.99× | - | n/a | new | 
 | 30 | note-open | warm-switch | 129.80ms | 33ms | 3.89× | - | script 458.0ms / layout 157.7ms / paint 4.8ms | new | 
 | 31 | canvas | open-cold | 563.30ms | 150ms | 3.76× | - | script 550.4ms / layout 47.6ms / paint 7.6ms | new | 
 | 32 | editor-typing | prose-type | 57.70ms | 17ms | 3.46× | - | n/a | new | 
 | 33 | editor-isolation | prose-type | 55.90ms | 17ms | 3.35× | - | n/a | new | 
 | 34 | canvas | drag | 110.30ms | 33ms | 3.31× | 9.80 | script 207.9ms / layout 104.1ms / paint 19.3ms | new | 
 | 35 | note-open | warm-switch | 109.20ms | 33ms | 3.28× | - | script 125.5ms / layout 74.9ms / paint 1.7ms | new | 
 | 36 | editor-isolation | prose-type | 51.20ms | 17ms | 3.07× | - | n/a | new | 
 | 37 | note-open | warm-switch | 101.60ms | 33ms | 3.05× | - | script 127.8ms / layout 31.8ms / paint 1.0ms | new | 
 | 38 | note-open | warm-switch | 94.40ms | 33ms | 2.83× | - | n/a | new | 
 | 39 | editor-isolation | prose-type | 47.10ms | 17ms | 2.83× | - | n/a | new | 
 | 40 | note-open | warm-switch | 91.60ms | 33ms | 2.75× | - | script 50.0ms / layout 0.0ms / paint 0.0ms | new | 
 | 41 | note-open | open-cold | 379.40ms | 150ms | 2.53× | - | script 1086.3ms / layout 139.2ms / paint 7.5ms | new | 
 | 42 | graph | drag | 83.40ms | 33ms | 2.50× | - | n/a | new | 
 | 43 | theme-carousel | tap-storm | 439.90ms | 183ms | 2.40× | - | script 415.7ms / layout 26.1ms / paint 3.5ms · TimerHandler:setTimeout @ unknown@-1 | new | 
 | 44 | search | open-cold | 348.80ms | 150ms | 2.33× | - | n/a | new | 
 | 45 | editor-layout | layout:blocks | 36.60ms | 17ms | 2.20× | - | n/a | new | 
 | 46 | note-open | open-cold | 325.80ms | 150ms | 2.17× | - | script 213.0ms / layout 0.0ms / paint 0.0ms | new | 
 | 47 | search | open-cold | 316.60ms | 150ms | 2.11× | - | n/a | new | 
 | 48 | editor-typing | prose-type | 35.00ms | 17ms | 2.10× | - | n/a | new | 
 | 49 | note-open | open-cold | 308.80ms | 150ms | 2.06× | - | script 196.0ms / layout 0.0ms / paint 0.0ms | new | 
 | 50 | canvas | drag | 67.10ms | 33ms | 2.01× | 18.50 | script 161.0ms / layout 0.0ms / paint 0.0ms | new | 
 | 51 | editor-typing | delete-burst | 29.90ms | 17ms | 1.79× | - | n/a | new | 
 | 52 | editor-typing | delete-burst | 28.50ms | 17ms | 1.71× | - | n/a | new | 
 | 53 | note-open | open-cold | 253.20ms | 150ms | 1.69× | - | script 313.0ms / layout 0.0ms / paint 0.0ms | new | 
 | 54 | editor-layout | layout:blocks | 27.50ms | 17ms | 1.65× | - | n/a | new | 
 | 55 | editor-typing | widget-adjacent | 26.70ms | 17ms | 1.60× | - | n/a | new | 
 | 56 | canvas | pan-zoom | 51.70ms | 33ms | 1.55× | 1.80 | script 434.4ms / layout 27.8ms / paint 2.2ms | new | 
 | 57 | search | nav-same-file | 25.40ms | 17ms | 1.52× | 7.60 | n/a | new | 
 | 58 | editor-isolation | prose-type | 24.20ms | 17ms | 1.45× | - | n/a | new | 
 | 59 | editor-typing | widget-adjacent | 22.80ms | 17ms | 1.37× | - | n/a | new | 
 | 60 | search | keystroke | 22.40ms | 17ms | 1.34× | 0.10 | n/a | new | 
 | 61 | search | nav-same-file | 21.70ms | 17ms | 1.30× | 3.80 | n/a | new | 
 | 62 | search | nav-cross-file | 21.60ms | 17ms | 1.30× | 3.50 | n/a | new | 
 | 63 | search | nav-cross-file | 20.50ms | 17ms | 1.23× | 7.20 | n/a | new | 
 | 64 | search | nav-cross-file | 20.10ms | 17ms | 1.21× | 3.50 | n/a | new | 
 | 65 | editor-isolation | prose-type | 20.10ms | 17ms | 1.21× | - | n/a | new | 
 | 66 | search | keystroke | 20.00ms | 17ms | 1.20× | 0.10 | n/a | new | 
 | 67 | editor-isolation | prose-type | 20.00ms | 17ms | 1.20× | - | n/a | new | 
 | 68 | search | keystroke | 19.70ms | 17ms | 1.18× | 0.10 | n/a | new | 
 | 69 | editor-isolation | prose-type | 18.90ms | 17ms | 1.13× | - | n/a | new | 
 | 70 | editor-isolation | prose-type | 18.90ms | 17ms | 1.13× | - | n/a | new | 
 | 71 | editor-layout | layout:prose | 18.40ms | 17ms | 1.10× | - | n/a | new | 
 | 72 | theme-carousel | step | 36.50ms | 33ms | 1.09× | 5.40 | script 129.4ms / layout 10.3ms / paint 12.6ms | new | 
 | 73 | search | nav-same-file | 18.20ms | 17ms | 1.09× | 6.40 | n/a | new | 
 | 74 | editor-isolation | prose-type | 17.90ms | 17ms | 1.07× | - | n/a | new | 
 | 75 | editor-isolation | prose-type | 17.90ms | 17ms | 1.07× | - | n/a | new | 
 | 76 | editor-isolation | prose-type | 17.70ms | 17ms | 1.06× | - | n/a | new | 

## Worst p95 per surface

| surface | phase → p95 |
|---|---|
| search | install → 31.30ms |
| note-open | warm-switch → 195.90ms ⚠ over budget (33ms) |
| graph | drag → 83.40ms ⚠ over budget (33ms) |
| canvas | install → 949.10ms ⚠ over budget (33ms) |
| drawing | install → 17.10ms |
| theme-carousel | tap-storm → 439.90ms ⚠ over budget (183ms) |
| tti | TTI (webview): nav start → painted → 1070.40ms |
| editor-typing | widget-adjacent → 16955.30ms ⚠ over budget (17ms) |
| editor-layout | layout:mixed → 18264.10ms ⚠ over budget (17ms) |
| editor-isolation | prose-type → 163.70ms ⚠ over budget (17ms) |


## Search modal (`search`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|---|--- |
| 4KB | open-cold |  | 8 | 73.51 | 32.00 | 348.80 | 348.80 |
| 4KB | install | 1.50 | 8 | 17.11 | 13.60 | 24.90 | 24.90 |
| 4KB | nav-same-file | 7.60 | 8 | 22.67 | 22.00 | 25.40 | 25.40 |
| 4KB | nav-cross-file | 7.20 | 8 | 18.36 | 18.30 | 20.50 | 20.50 |
| 4KB | keystroke | 0.10 | 8 | 16.09 | 16.70 | 19.70 | 19.70 |
| 40KB | open-cold |  | 8 | 89.82 | 49.10 | 316.60 | 316.60 |
| 40KB | install | 1.50 | 8 | 16.99 | 16.80 | 30.80 | 30.80 |
| 40KB | nav-same-file | 6.40 | 8 | 16.76 | 17.40 | 18.20 | 18.20 |
| 40KB | nav-cross-file | 3.50 | 8 | 16.75 | 16.50 | 21.60 | 21.60 |
| 40KB | keystroke | 0.10 | 8 | 17.69 | 16.50 | 22.40 | 22.40 |
| 100KB | open-cold |  | 8 | 63.09 | 59.60 | 80.60 | 80.60 |
| 100KB | install | 3.40 | 8 | 18.65 | 16.70 | 31.30 | 31.30 |
| 100KB | nav-same-file | 3.80 | 8 | 17.96 | 17.00 | 21.70 | 21.70 |
| 100KB | nav-cross-file | 3.50 | 8 | 16.21 | 16.20 | 20.10 | 20.10 |
| 100KB | keystroke | 0.10 | 8 | 17.94 | 16.80 | 20.00 | 20.00 |

## Note open (`note-open`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 1KB | open-cold | 20 | 94.67 | 61.60 | 253.20 | 278.70 | read IPC + parse + mount + CM setDoc + first paint |
| 1KB | warm-switch | 20 | 80.29 | 77.80 | 94.40 | 110.20 | re-open from controller.docs LRU cache + setState + first paint |
| 10KB | open-cold | 20 | 68.13 | 63.40 | 80.60 | 133.30 | read IPC + parse + mount + CM setDoc + first paint |
| 10KB | warm-switch | 20 | 88.63 | 88.20 | 101.60 | 108.50 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB | open-cold | 20 | 78.84 | 60.70 | 89.40 | 346.80 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB | warm-switch | 20 | 103.86 | 100.70 | 129.80 | 145.00 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-math | open-cold | 20 | 110.41 | 94.70 | 118.80 | 384.80 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-math | warm-switch | 20 | 127.08 | 114.20 | 155.40 | 257.80 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-media | open-cold | 20 | 106.09 | 78.90 | 325.80 | 388.80 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-media | warm-switch | 20 | 81.65 | 81.60 | 91.60 | 93.80 | re-open from controller.docs LRU cache + setState + first paint |
| 100KB-table | open-cold | 20 | 131.12 | 114.50 | 138.50 | 380.10 | read IPC + parse + mount + CM setDoc + first paint |
| 100KB-table | warm-switch | 20 | 159.26 | 149.20 | 195.90 | 249.70 | re-open from controller.docs LRU cache + setState + first paint |
| 500KB | open-cold | 20 | 106.98 | 81.20 | 308.80 | 349.00 | read IPC + parse + mount + CM setDoc + first paint |
| 500KB | warm-switch | 20 | 100.94 | 100.10 | 109.20 | 142.60 | re-open from controller.docs LRU cache + setState + first paint |
| 1MB | open-cold | 20 | 148.51 | 129.00 | 379.40 | 399.50 | read IPC + parse + mount + CM setDoc + first paint |
| 1MB | warm-switch | 20 | 140.97 | 133.90 | 180.60 | 228.30 | re-open from controller.docs LRU cache + setState + first paint |

## Graph (`graph`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| vault | open-cold |  | 8 | 431.53 | 400.30 | 617.00 | 617.00 | worker boot + snapshot reload + first painted frame |
| vault | pan | 0.40 | 8 | 16.59 | 16.50 | 19.40 | 19.40 | camera pan + vault-wide re-raster |
| vault | zoom | 0.20 | 8 | 16.96 | 16.50 | 19.50 | 19.50 | wheel zoom + vault-wide re-raster |
| vault | drag |  | 8 | 34.76 | 25.90 | 83.40 | 83.40 | GPU pick + worker pin round-trip |
| vault | layout-settle |  | 1 | 26.00 | 26.00 | 26.00 | 26.00 |  |

## Canvas (`canvas`)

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

## Drawing (`drawing`)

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

## Theme carousel (`theme-carousel`)

| tier | phase | commitP50 | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|---|--- |
| 38-themes | open |  | 20 | 53.26 | 50.50 | 58.10 | 66.70 | picker open: card window mount + first painted frame |
| 38-themes | step | 5.40 | 20 | 27.50 | 23.80 | 36.50 | 37.00 | one arrow tap: candidate update + card window slide |
| 38-themes | tap-storm |  | 20 | 289.05 | 251.20 | 439.90 | 447.00 | 10 taps, one per task, nothing settled — budget ≈ 10 frames + gate overhead |

## Boot & TTI (`tti`)

| tier | phase | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|--- |
| boot | webview: nav → js_entry (fetch + eval) | 1 | 376.80 | 376.80 | 376.80 | 376.80 |
| boot | webview: inline script → js_entry (module graph eval) | 1 | 298.80 | 298.80 | 298.80 | 298.80 |
| boot | nav: start → responseEnd (network to HTML) | 1 | 58.30 | 58.30 | 58.30 | 58.30 |
| boot | nav: responseEnd → js_entry (scripts fetch+eval) | 1 | 318.50 | 318.50 | 318.50 | 318.50 |
| boot | nav: DCL → loadEvent | 1 | 253.30 | 253.30 | 253.30 | 253.30 |
| boot | webview: js entry → loader start | 1 | 47.30 | 47.30 | 47.30 | 47.30 |
| boot | loader: invoke(boot) round-trip | 1 | 1.00 | 1.00 | 1.00 | 1.00 |
| boot | react: boot resolved → Shell committed | 1 | 360.90 | 360.90 | 360.90 | 360.90 |
| boot | react: boot resolved → mount effect | 1 | 371.60 | 371.60 | 371.60 | 371.60 |
| boot | window: Shell committed → first painted frame | 1 | 284.40 | 284.40 | 284.40 | 284.40 |
| boot | ws: Shell committed → next task (main-thread busy?) | 1 | 53.00 | 53.00 | 53.00 | 53.00 |
| boot | ws: Shell committed → frame1 start (vsync wait + sched) | 1 | 284.40 | 284.40 | 284.40 | 284.40 |
| boot | ws: frame1 style+layout (forced flush) | 1 | 0.00 | 0.00 | 0.00 | 0.00 |
| boot | ws: frame1 layout → painted (paint+composite) | 1 | 0.00 | 0.00 | 0.00 | 0.00 |
| boot | ws: rAF frame1→2 inter-arrival | 1 | 11.80 | 11.80 | 11.80 | 11.80 |
| boot | ws: rAF frame2→3 inter-arrival | 1 | 20.10 | 20.10 | 20.10 | 20.10 |
| boot | ws: rAF frame3→4 inter-arrival | 1 | 83.40 | 83.40 | 83.40 | 83.40 |
| boot | ws: rAF frame4→5 inter-arrival | 1 | 755.40 | 755.40 | 755.40 | 755.40 |
| boot | window: shown → first painted frame | 1 | 273.70 | 273.70 | 273.70 | 273.70 |
| boot | react: Shell committed → editor chunk loaded | 1 | 63.70 | 63.70 | 63.70 | 63.70 |
| boot | react: Shell committed → editor committed | 1 | 419.90 | 419.90 | 419.90 | 419.90 |
| boot | window: Shell committed → fonts ready | 1 | 35.80 | 35.80 | 35.80 | 35.80 |
| boot | react: workspace painted → editor committed | 1 | 135.50 | 135.50 | 135.50 | 135.50 |
| boot | window: inline script → painted | 1 | 992.40 | 992.40 | 992.40 | 992.40 |
| boot | TTI (webview): nav start → painted | 1 | 1070.40 | 1070.40 | 1070.40 | 1070.40 |
| boot | TTI (process, anchored): spawn → painted | 1 | 982.60 | 982.60 | 982.60 | 982.60 |
| boot | main-thread: long-task time inside js_entry → painted | 1 | 545.00 | 545.00 | 545.00 | 545.00 |
| boot | main-thread: long-task share of js_entry → painted (%) | 1 | 78.58 | 78.58 | 78.58 | 78.58 |

## Editor typing (`editor-typing`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| heavy-mixed:10KB | prose-type | 15 | 16.90 | 16.90 | 35.00 | 35.00 | dispatch p95=12.70ms, builds=1.00, measures=6.07 |
| heavy-mixed:10KB | widget-adjacent | 15 | 20.10 | 20.10 | 22.80 | 22.80 | dispatch p95=6.10ms, builds=1.00, measures=6.13 |
| heavy-mixed:10KB | delete-burst | 15 | 16.80 | 16.80 | 28.50 | 28.50 | dispatch p95=9.50ms, builds=1.00, measures=6.47 |
| heavy-mixed:100KB | prose-type | 15 | 16.30 | 16.30 | 57.70 | 57.70 | dispatch p95=8.40ms, builds=1.07, measures=6.07 |
| heavy-mixed:100KB | widget-adjacent | 15 | 23.80 | 23.80 | 26.70 | 26.70 | dispatch p95=10.00ms, builds=1.00, measures=6.00 |
| heavy-mixed:100KB | delete-burst | 15 | 21.20 | 21.20 | 29.90 | 29.90 | dispatch p95=13.90ms, builds=1.00, measures=6.27 |
| heavy-mixed:1MB | prose-type | 15 | 25.30 | 25.30 | 1099.60 | 1099.60 | dispatch p95=42.00ms, builds=1.07, measures=6.87 |
| heavy-mixed:1MB | widget-adjacent | 15 | 377.40 | 377.40 | 16955.30 | 16955.30 | dispatch p95=233.40ms, builds=1.47, measures=9.00 |
| heavy-mixed:1MB | delete-burst | 15 | 127.20 | 127.20 | 313.60 | 313.60 | dispatch p95=155.50ms, builds=1.13, measures=8.20 |

## Editor layout probe (`editor-layout`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| 10KB | layout:prose | 6 | 16.70 | 16.70 | 18.40 | 18.40 | dispatch p95=4.40ms, measures/key=6.00 |
| 100KB | layout:prose | 6 | 16.20 | 16.20 | 182.00 | 182.00 | dispatch p95=4.40ms, measures/key=6.50 |
| 1MB | layout:prose | 6 | 46.30 | 46.30 | 66.50 | 66.50 | dispatch p95=42.10ms, measures/key=6.33 |
| 10KB | layout:mixed | 6 | 33.60 | 33.60 | 16763.30 | 16763.30 | dispatch p95=14104.50ms, measures/key=11.83 |
| 100KB | layout:mixed | 6 | 107.00 | 107.00 | 18264.10 | 18264.10 | dispatch p95=1402.80ms, measures/key=14.00 |
| 1MB | layout:mixed | 6 | 148.10 | 148.10 | 1098.30 | 1098.30 | dispatch p95=615.10ms, measures/key=7.83 |
| 10KB | layout:blocks | 6 | 26.60 | 26.60 | 36.60 | 36.60 | dispatch p95=11.00ms, measures/key=9.00 |
| 100KB | layout:blocks | 6 | 24.50 | 24.50 | 27.50 | 27.50 | dispatch p95=10.10ms, measures/key=9.00 |
| 1MB | layout:blocks | 6 | 77.40 | 77.40 | 123.40 | 123.40 | dispatch p95=69.80ms, measures/key=9.50 |

## Editor extension isolation (`editor-isolation`)

| tier | phase | n | mean | p50 | p95 | max | note |
| ---|---|---|---|---|---|---|--- |
| base:100KB | prose-type | 60 | 16.80 | 16.80 | 24.20 | 198.60 | dispatch p95=7.10ms, builds=0.03, measures=6.10 |
| base:1MB | prose-type | 25 | 31.50 | 31.50 | 87.50 | 126.90 | dispatch p95=37.40ms, builds=0.00, measures=6.16 |
| +syntax:100KB | prose-type | 60 | 16.70 | 16.70 | 20.10 | 44.90 | dispatch p95=6.30ms, builds=0.00, measures=6.43 |
| +syntax:1MB | prose-type | 25 | 31.90 | 31.90 | 69.10 | 103.30 | dispatch p95=30.90ms, builds=0.00, measures=6.24 |
| +input:100KB | prose-type | 60 | 16.70 | 16.70 | 17.90 | 21.70 | dispatch p95=6.20ms, builds=0.00, measures=6.03 |
| +input:1MB | prose-type | 25 | 21.10 | 21.10 | 47.10 | 115.30 | dispatch p95=30.30ms, builds=0.00, measures=6.12 |
| +live-preview:100KB | prose-type | 60 | 16.80 | 16.80 | 18.90 | 29.30 | dispatch p95=6.40ms, builds=1.00, measures=6.03 |
| +live-preview:1MB | prose-type | 25 | 61.20 | 61.20 | 150.60 | 186.30 | dispatch p95=67.70ms, builds=1.12, measures=10.84 |
| +suggestions:100KB | prose-type | 60 | 16.70 | 16.70 | 18.90 | 25.40 | dispatch p95=6.10ms, builds=0.00, measures=6.03 |
| +suggestions:1MB | prose-type | 25 | 29.10 | 29.10 | 55.90 | 58.00 | dispatch p95=25.80ms, builds=0.00, measures=6.12 |
| +links:100KB | prose-type | 60 | 16.60 | 16.60 | 17.90 | 22.20 | dispatch p95=3.30ms, builds=0.00, measures=6.03 |
| +links:1MB | prose-type | 25 | 31.00 | 31.00 | 51.20 | 141.00 | dispatch p95=33.60ms, builds=0.00, measures=6.12 |
| +block-widgets:100KB | prose-type | 60 | 16.60 | 16.60 | 17.70 | 20.00 | dispatch p95=4.70ms, builds=0.00, measures=6.03 |
| +block-widgets:1MB | prose-type | 25 | 34.60 | 34.60 | 124.10 | 144.30 | dispatch p95=32.10ms, builds=0.00, measures=6.12 |
| full:100KB | prose-type | 60 | 16.60 | 16.60 | 20.00 | 22.50 | dispatch p95=7.10ms, builds=1.00, measures=6.03 |
| full:1MB | prose-type | 25 | 31.60 | 31.60 | 163.70 | 184.00 | dispatch p95=50.30ms, builds=1.08, measures=7.20 |

