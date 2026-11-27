# Boot & TTI — benchmark

- timestamp: 2026-11-27T06:40:45.696Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.75 Electron/45.2.1 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- report written to /tmp/basalt-bench-reports-25k/basalt-reports/tti-report.md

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
