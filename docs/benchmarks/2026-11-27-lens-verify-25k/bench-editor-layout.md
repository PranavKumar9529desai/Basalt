# Editor layout probe — dispatch vs frame, by content shape

- timestamp: 2026-11-27T12:09:20.288Z
- frame budget: 16.67ms
- "frame" spans dispatch + the next rAF, so CM measure/layout land inside it

| shape | sizeKB | dispatch p50 | dispatch p95 | frame p50 | frame p95 | measures/keystroke | builds/keystroke | widgets/keystroke | toDom/keystroke | DOM reuse | eq hits/keystroke | eq misses/keystroke | ranges/keystroke | widget ranges/keystroke | nodes/keystroke | bytes/keystroke | sanitize/keystroke | frame timeouts |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| prose | 10.0 | 1.50 | 2.10 | 16.30 | 17.70 | 6.00 | 1.00 | 0.00 | 0.00 | n/a | 0.00 | 0.00 | 0.0 | 0.00 | 42.0 | 15947 | 0.00 | 0 |
| prose | 100.0 | 2.70 | 4.00 | 17.00 | 120.00 | 6.50 | 1.83 | 0.33 | 0.00 | 1.000 | 0.67 | 0.00 | 4.0 | 0.33 | 69.5 | 24358 | 0.00 | 0 |
| prose | 1024.0 | 4.60 | 39.60 | 30.00 | 61.30 | 6.50 | 1.17 | 0.00 | 0.00 | n/a | 0.00 | 0.00 | 0.0 | 0.00 | 35.8 | 13817 | 0.00 | 0 |
| mixed | 10.0 | 5.90 | 9453.30 | 19.10 | 12073.60 | 12.67 | 1.00 | 80.00 | 2.50 | 0.969 | 84.17 | 6.67 | 130.0 | 80.00 | 130.0 | 22733 | 0.17 | 0 |
| mixed | 100.0 | 7.90 | 8.90 | 20.60 | 22.40 | 9.00 | 1.00 | 20.00 | 1.00 | 0.950 | 26.00 | 6.00 | 34.0 | 20.00 | 34.0 | 5729 | 1.00 | 0 |
| mixed | 1024.0 | 16.60 | 19.60 | 25.70 | 32.10 | 6.00 | 1.00 | 19.67 | 0.00 | 1.000 | 28.67 | 0.00 | 30.7 | 19.67 | 31.7 | 5857 | 0.00 | 0 |
| blocks | 10.0 | 4.50 | 4.80 | 16.80 | 27.30 | 9.00 | 1.00 | 105.00 | 2.00 | 0.981 | 113.00 | 6.00 | 107.0 | 105.00 | 107.0 | 24236 | 0.00 | 0 |
| blocks | 100.0 | 8.40 | 17764.20 | 16947.80 | 49298.70 | 13.67 | 1.00 | 27.00 | 2.83 | 0.895 | 31.67 | 7.50 | 27.0 | 27.00 | 27.0 | 5955 | 1.17 | 0 |
| blocks | 1024.0 | 26.70 | 72.90 | 40.70 | 166.50 | 11.33 | 1.17 | 23.33 | 3.00 | 0.871 | 26.83 | 5.00 | 23.3 | 23.33 | 23.3 | 5751 | 1.33 | 0 |

---

# Editor layout — summary rows — benchmark

- timestamp: 2026-11-27T12:09:20.288Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: prose/mixed/blocks @ 10KB/100KB/1MB, 6 keys; full matrix via dev:editor-benchmark-layout
- Total requestMeasure count: 68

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
