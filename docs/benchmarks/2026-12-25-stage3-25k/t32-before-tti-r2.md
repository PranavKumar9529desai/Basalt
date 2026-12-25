# Boot & TTI — benchmark

- timestamp: 2026-12-25T17:19:12.759Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- report written to /tmp/basalt-pb-526234/basalt-reports/tti-report.md

| tier | phase | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|--- |
| boot | webview: nav → js_entry (fetch + eval) | 1 | 201.30 | 201.30 | 201.30 | 201.30 |
| boot | webview: inline script → js_entry (module graph eval) | 1 | 133.30 | 133.30 | 133.30 | 133.30 |
| boot | nav: start → responseEnd (network to HTML) | 1 | 52.70 | 52.70 | 52.70 | 52.70 |
| boot | nav: responseEnd → js_entry (scripts fetch+eval) | 1 | 148.60 | 148.60 | 148.60 | 148.60 |
| boot | nav: DCL → loadEvent | 1 | 8.80 | 8.80 | 8.80 | 8.80 |
| boot | webview: js entry → loader start | 1 | 2.40 | 2.40 | 2.40 | 2.40 |
| boot | loader: invoke(boot) round-trip | 1 | 20.30 | 20.30 | 20.30 | 20.30 |
| boot | react: boot resolved → Shell committed | 1 | 556.60 | 556.60 | 556.60 | 556.60 |
| boot | react: boot resolved → mount effect | 1 | 478.00 | 478.00 | 478.00 | 478.00 |
| boot | window: Shell committed → first painted frame | 1 | 207.10 | 207.10 | 207.10 | 207.10 |
| boot | ws: Shell committed → next task (main-thread busy?) | 1 | 3.20 | 3.20 | 3.20 | 3.20 |
| boot | ws: Shell committed → frame1 start (vsync wait + sched) | 1 | 207.10 | 207.10 | 207.10 | 207.10 |
| boot | ws: mount effect → layout done (forced flush) | 1 | 0.00 | 0.00 | 0.00 | 0.00 |
| boot | ws: layout done → frame1 start (vsync wait + sched) | 1 | 285.70 | 285.70 | 285.70 | 285.70 |
| boot | ws: document unfocused at layout (1=yes) | 1 | 1.00 | 1.00 | 1.00 | 1.00 |
| boot | window: shown → first painted frame | 1 | 285.70 | 285.70 | 285.70 | 285.70 |
| boot | react: Shell committed → editor chunk loaded | 1 | 40.30 | 40.30 | 40.30 | 40.30 |
| boot | react: Shell committed → editor committed | 1 | 272.00 | 272.00 | 272.00 | 272.00 |
| boot | react: workspace painted → editor committed | 1 | 64.90 | 64.90 | 64.90 | 64.90 |
| boot | window: inline script → painted | 1 | 919.70 | 919.70 | 919.70 | 919.70 |
| boot | TTI (webview): nav start → painted | 1 | 987.70 | 987.70 | 987.70 | 987.70 |
| boot | TTI (work): nav start → layout done | 1 | 702.00 | 702.00 | 702.00 | 702.00 |
| boot | TTI (process, anchored): spawn → painted | 1 | 923.70 | 923.70 | 923.70 | 923.70 |
| boot | main-thread: long-task time inside js_entry → painted | 1 | 360.00 | 360.00 | 360.00 | 360.00 |
| boot | main-thread: long-task share of js_entry → painted (%) | 1 | 45.78 | 45.78 | 45.78 | 45.78 |
