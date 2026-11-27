# Editor layout probe — dispatch vs frame, by content shape

- timestamp: 2026-11-27T16:43:54.104Z
- frame budget: 16.67ms
- "frame" spans dispatch + the next rAF, so CM measure/layout land inside it

| shape | sizeKB | dispatch p50 | dispatch p95 | frame p50 | frame p95 | measures/keystroke | builds/keystroke | widgets/keystroke | toDom/keystroke | DOM reuse | eq hits/keystroke | eq misses/keystroke | ranges/keystroke | widget ranges/keystroke | nodes/keystroke | bytes/keystroke | sanitize/keystroke | frame timeouts |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| prose | 10.0 | 1.60 | 2.40 | 16.40 | 17.50 | 6.00 | 1.00 | 0.00 | 0.00 | n/a | 0.00 | 0.00 | 0.0 | 0.00 | 42.0 | 15947 | 0.00 | 0 |
| prose | 100.0 | 2.30 | 2.60 | 16.60 | 16.70 | 6.17 | 1.17 | 0.00 | 0.00 | n/a | 0.00 | 0.00 | 0.0 | 0.00 | 50.2 | 18795 | 0.00 | 0 |
| prose | 1024.0 | 4.90 | 48.80 | 10.80 | 50.80 | 6.50 | 1.17 | 0.00 | 0.00 | n/a | 0.00 | 0.00 | 0.0 | 0.00 | 43.0 | 16579 | 0.00 | 0 |
| mixed | 10.0 | 4.40 | 5.70 | 15.50 | 92.10 | 9.83 | 1.00 | 80.00 | 2.50 | 0.969 | 84.83 | 6.67 | 130.0 | 80.00 | 130.0 | 22733 | 0.17 | 0 |
| mixed | 100.0 | 4.80 | 6.20 | 16.50 | 22.50 | 8.17 | 1.17 | 25.33 | 1.00 | 0.961 | 31.50 | 6.00 | 39.3 | 25.33 | 39.3 | 7204 | 1.00 | 0 |
| mixed | 1024.0 | 14.00 | 63.50 | 121.40 | 900.20 | 13.00 | 1.50 | 25.67 | 4.17 | 0.838 | 34.00 | 0.00 | 40.2 | 25.67 | 41.7 | 8214 | 0.67 | 1 |
| blocks | 10.0 | 3.10 | 4.60 | 16.70 | 16.80 | 8.00 | 1.00 | 105.00 | 2.00 | 0.981 | 113.00 | 6.00 | 107.0 | 105.00 | 107.0 | 24236 | 0.00 | 0 |
| blocks | 100.0 | 4.30 | 4.40 | 16.40 | 20.00 | 8.17 | 1.17 | 30.33 | 1.00 | 0.967 | 38.83 | 6.00 | 30.3 | 30.33 | 30.3 | 6682 | 1.00 | 0 |
| blocks | 1024.0 | 8.30 | 11.10 | 26.90 | 39.50 | 9.17 | 1.00 | 31.00 | 1.00 | 0.968 | 37.00 | 6.00 | 31.0 | 31.00 | 31.0 | 7018 | 1.00 | 0 |

---

# Editor layout — summary rows — benchmark

- timestamp: 2026-11-27T16:43:54.105Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- Preset: prose/mixed/blocks @ 10KB/100KB/1MB, 6 keys; full matrix via dev:editor-benchmark-layout
- Total requestMeasure count: 55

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
