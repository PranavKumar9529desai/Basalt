# Boot & TTI — benchmark

- timestamp: 2026-11-27T12:09:47.171Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- report written to /home/pranav/Projects/Basalt/target/bench-reports/basalt-reports/tti-report.md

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
