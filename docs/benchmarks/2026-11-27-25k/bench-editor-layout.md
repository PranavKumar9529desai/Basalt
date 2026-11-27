# Editor layout probe — dispatch vs frame, by content shape

- timestamp: 2026-11-27T06:40:16.504Z
- frame budget: 16.67ms
- "frame" spans dispatch + the next rAF, so CM measure/layout land inside it

| shape | sizeKB | dispatch p50 | dispatch p95 | frame p50 | frame p95 | measures/keystroke | builds/keystroke | widgets/keystroke | toDom/keystroke | DOM reuse | eq hits/keystroke | eq misses/keystroke | ranges/keystroke | widget ranges/keystroke | nodes/keystroke | bytes/keystroke | sanitize/keystroke | frame timeouts |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| prose | 10.0 | 2.40 | 4.40 | 16.70 | 18.40 | 6.00 | 1.00 | 0.00 | 0.00 | n/a | 0.00 | 0.00 | 0.0 | 0.00 | 40.0 | 15163 | 0.00 | 0 |
| prose | 100.0 | 2.50 | 4.40 | 16.20 | 182.00 | 6.50 | 1.83 | 0.33 | 0.00 | 1.000 | 0.67 | 0.00 | 4.0 | 0.33 | 68.0 | 23844 | 0.00 | 0 |
| prose | 1024.0 | 39.30 | 42.10 | 46.30 | 66.50 | 6.33 | 1.17 | 0.00 | 0.00 | n/a | 0.00 | 0.00 | 0.0 | 0.00 | 20.5 | 7918 | 0.00 | 0 |
| mixed | 10.0 | 10.10 | 14104.50 | 33.60 | 16763.30 | 11.83 | 1.00 | 80.00 | 2.17 | 0.973 | 84.00 | 6.50 | 130.0 | 80.00 | 130.0 | 22733 | 0.17 | 0 |
| mixed | 100.0 | 9.90 | 1402.80 | 107.00 | 18264.10 | 14.00 | 1.17 | 21.00 | 2.50 | 0.881 | 25.33 | 7.00 | 33.8 | 21.00 | 35.0 | 5983 | 1.00 | 0 |
| mixed | 1024.0 | 50.30 | 615.10 | 148.10 | 1098.30 | 7.83 | 1.00 | 1.50 | 1.83 | -0.222 | 0.00 | 0.00 | 2.7 | 1.50 | 3.0 | 1341 | 0.33 | 2 |
| blocks | 10.0 | 10.30 | 11.00 | 26.60 | 36.60 | 9.00 | 1.00 | 105.00 | 2.00 | 0.981 | 112.00 | 6.00 | 107.0 | 105.00 | 107.0 | 24236 | 0.00 | 0 |
| blocks | 100.0 | 8.60 | 10.10 | 24.50 | 27.50 | 9.00 | 1.00 | 23.00 | 1.00 | 0.957 | 29.00 | 6.00 | 23.0 | 23.00 | 23.0 | 5045 | 1.00 | 0 |
| blocks | 1024.0 | 61.20 | 69.80 | 77.40 | 123.40 | 9.50 | 1.00 | 10.67 | 2.67 | 0.750 | 11.50 | 3.00 | 10.7 | 10.67 | 10.7 | 2927 | 1.00 | 0 |

---

# Editor layout — summary rows — benchmark

- timestamp: 2026-11-27T06:40:16.504Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: prose/mixed/blocks @ 10KB/100KB/1MB, 6 keys; full matrix via dev:editor-benchmark-layout
- Total requestMeasure count: 57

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
