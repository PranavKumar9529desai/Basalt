# Basalt Benchmark Statistics

Recorded run timestamp: `2026-10-14T18:56:36.408Z`  
Environment: Linux x86_64, Chrome/152.0.0.0 (CEF runtime)  
Vault size: 879 notes (loaded from cache)

---

## 1. Worst p95 per Surface

| Surface | Phase | p95 (ms) | Status | Budget / Target |
|---|---|---|---|---|
| theme-carousel | tap-storm | 508.90 | ⚠ Over budget | ≤ 160ms (10 frames) |
| canvas | install | 239.40 | ⚠ Over budget | ≤ 50ms |
| note-open | open-cold (100KB) | 71.80 | OK | ≤ 100ms |
| search | nav-same-file (4KB) | 30.40 | ⚠ Over budget | ≤ 16ms |
| graph | zoom | 26.90 | ⚠ Over budget | ≤ 16.7ms |
| drawing | zoom | 17.50 | ⚠ Over budget | ≤ 16.7ms |

---

## 2. Note Open (`note-open`)

End-to-end breakdown: read IPC + parse + mount + CM setDoc + first paint.

| Tier | Phase | Samples ($n$) | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|---|---|---|
| 1KB | open-cold | 20 | 55.65 | 54.10 | 69.40 | 70.30 |
| 10KB | open-cold | 20 | 61.78 | 60.80 | 63.80 | 89.00 |
| 100KB | open-cold | 20 | 66.49 | 66.00 | 71.80 | 74.40 |

---

## 3. Search Modal (`search`)

| Tier | Phase | Commit p50 (ms) | Samples ($n$) | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|
| 4KB | open-cold | 8 | 18.23 | 18.20 | 18.90 | 18.90 | — |
| 4KB | install | 1.30 | 8 | 16.48 | 16.30 | 16.90 | 16.90 |
| 4KB | nav-same-file | 6.60 | 8 | 27.07 | 29.30 | 30.40 | 30.40 |
| 4KB | nav-cross-file | 5.20 | 8 | 19.24 | 17.90 | 29.10 | 29.10 |
| 4KB | keystroke | 1.50 | 8 | 18.11 | 17.10 | 24.70 | 24.70 |
| 40KB | open-cold | 8 | 33.99 | 32.50 | 43.30 | 43.30 | — |
| 40KB | install | 1.10 | 8 | 16.24 | 16.20 | 16.50 | 16.50 |
| 40KB | nav-same-file | 6.90 | 8 | 22.26 | 21.80 | 25.20 | 25.20 |
| 40KB | nav-cross-file | 2.70 | 8 | 22.33 | 20.70 | 25.50 | 25.50 |
| 40KB | keystroke | 2.00 | 8 | 17.09 | 16.90 | 17.90 | 17.90 |
| 100KB | open-cold | 8 | 37.45 | 36.20 | 43.10 | 43.10 | — |
| 100KB | install | 1.00 | 8 | 17.38 | 16.60 | 21.80 | 21.80 |
| 100KB | nav-same-file | 4.20 | 8 | 21.54 | 20.60 | 23.50 | 23.50 |
| 100KB | nav-cross-file | 3.50 | 8 | 22.65 | 20.00 | 28.00 | 28.00 |
| 100KB | keystroke | 1.50 | 8 | 16.92 | 16.80 | 17.50 | 17.50 |

---

## 4. Graph View (`graph`)

| Tier | Phase | Commit p50 (ms) | Samples ($n$) | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) | Note |
|---|---|---|---|---|---|---|---|---|
| vault | open-cold | 8 | 269.55 | 267.60 | 282.40 | 282.40 | — | worker boot + snapshot reload + first paint |
| vault | pan | 0.60 | 8 | 16.83 | 16.80 | 17.10 | 17.10 | camera pan + 25k re-raster |
| vault | zoom | 0.20 | 8 | 18.46 | 16.60 | 26.90 | 26.90 | wheel zoom + 25k re-raster |
| vault | drag | 0 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | ERROR: frame timeout after 30000ms |

---

## 5. Infinite Canvas (`canvas`)

| Tier | Phase | Commit p50 (ms) | Samples ($n$) | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) | Note |
|---|---|---|---|---|---|---|---|---|
| small-200 | open-cold | 8 | 391.28 | 375.40 | 444.10 | 444.10 | — | open_canvas parse + mapToXYFlow + fitView |
| small-200 | install | 36.00 | 8 | 210.49 | 204.10 | 239.40 | 239.40 | addNodes batch commit |
| small-200 | drag | 6.10 | 8 | 33.17 | 22.80 | 99.00 | 99.00 | onNodesChange position + snap scan |
| small-200 | pan-zoom | 1.70 | 8 | 50.73 | 48.50 | 58.30 | 58.30 | viewport pan + zoom re-raster |

---

## 6. Native Drawing (`drawing`)

| Tier | Phase | Commit p50 (ms) | Samples ($n$) | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) | Note |
|---|---|---|---|---|---|---|---|---|
| small-200 | open-cold | 8 | 168.59 | 166.50 | 196.30 | 196.30 | — | read_drawing parse + Excalidraw bootstrap + first paint |
| small-200 | install | 4.70 | 8 | 15.66 | 16.80 | 17.30 | 17.30 | updateScene install + debounced save serialize |
| small-200 | pan | 1.20 | 8 | 16.66 | 16.50 | 17.40 | 17.40 | appState scroll camera re-raster |
| small-200 | zoom | 2.80 | 8 | 16.84 | 17.10 | 17.50 | 17.50 | appState zoom camera re-raster |

---

## 7. Theme Carousel (`theme-carousel`)

| Tier | Phase | Commit p50 (ms) | Samples ($n$) | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) | Note |
|---|---|---|---|---|---|---|---|---|
| 76-themes | open | 20 | 55.79 | 52.30 | 66.60 | 67.10 | — | card window mount + first paint |
| 76-themes | step | 3.50 | 20 | 31.97 | 31.40 | 36.60 | 36.70 | arrow tap: candidate update + slide |
| 76-themes | tap-storm | 20 | 370.95 | 356.30 | 508.90 | 520.20 | — | 10 rapid taps unsettled |

---

## 8. Boot & TTI (`tti-report.md`)

Target: < 800ms TTI (AGENTS.md)  
Latest run: `2026-10-20T12:17:36.327Z` (ADR-081 Zero-Leak Entry & Early Zero-Wait IPC)  
Environment: Linux x86_64, Chrome/152.0.0.0 (Tauri CEF runtime), 900 notes

| Phase / Metric | Historical (Oct 14) | Pre-Opt Baseline (Oct 20) | Optimized (ADR-081) | Delta vs Baseline |
|---|---|---|---|---|
| Rust boot total | 44.32 ms | 76.90 ms | 347.05 ms | +270.15 ms (vault DB check) |
| Rust workspace DB open | 22.87 ms | — | 220.25 ms | — |
| Rust cache header check | 21.11 ms | — | 126.20 ms | — |
| **`invoke("boot")` IPC round-trip** | — | **79.70 ms** | **1.30 ms** | **-78.40 ms (-98.4%)** |
| Webview nav → JS entry (fetch + eval) | 222.60 ms | 160.70 ms | 314.60 ms | +153.90 ms (debug unbundled assets) |
| React boot resolved → Shell committed | 150.70 ms | 131.50 ms | 143.50 ms | +12.00 ms (includes CSS parse wait) |
| Window: Shell committed → first painted frame | 1,498.30 ms | 34.10 ms | 33.20 ms | -0.90 ms |
| **Frame 1 $\to$ 2 inter-arrival** | — | **45.00 ms** | **15.60 ms** | **-29.40 ms (-65.3%)** (60fps) |
| **Frame 2 $\to$ 3 inter-arrival** | — | **267.00 ms** | **16.70 ms** | **-250.30 ms (-93.7%)** (60fps) |
| Frame 3 $\to$ 4 inter-arrival (editor mount) | — | 27.60 ms | 190.20 ms | +162.60 ms (isolated editor commit) |
| Loader visible: splash → painted | 1,958.50 ms | 436.30 ms | 518.20 ms | +81.90 ms |
| **TTI (webview): nav start → painted** | **2,092.60 ms** | **570.20 ms** | **650.10 ms** | +79.90 ms |
| **TTI (process est.): spawn → painted** | **2,994.70 ms** | **1,096.30 ms** | **723.00 ms** | **-373.30 ms (-34.0%)** (Target Met) |
---

## 9. Main-Thread Watchdog (`watchdog-report.md`)

Threshold: 100ms

| Metric | Value |
|---|---|
| Total blocks (>100ms) | 26 |
| Maximum block duration | 666.90ms |
| Total blocked time | 5,336.30ms |
| Average frame gap | 19.20ms |
| Max frame gap | 666.90ms |
| Total frame samples | 6,469 |
