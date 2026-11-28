# Boot & TTI — benchmark

- timestamp: 2026-11-27T16:44:12.304Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- report written to /home/pranav/Projects/Basalt/target/bench-reports/basalt-reports/tti-report.md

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
