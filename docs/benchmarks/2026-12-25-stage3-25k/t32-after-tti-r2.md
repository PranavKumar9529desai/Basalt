# Boot & TTI — benchmark

- timestamp: 2026-12-25T17:41:01.107Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- report written to /tmp/basalt-pb-549913/basalt-reports/tti-report.md

| tier | phase | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|--- |
| boot | webview: nav → js_entry (fetch + eval) | 1 | 216.90 | 216.90 | 216.90 | 216.90 |
| boot | webview: inline script → js_entry (module graph eval) | 1 | 142.00 | 142.00 | 142.00 | 142.00 |
| boot | nav: start → responseEnd (network to HTML) | 1 | 54.40 | 54.40 | 54.40 | 54.40 |
| boot | nav: responseEnd → js_entry (scripts fetch+eval) | 1 | 162.50 | 162.50 | 162.50 | 162.50 |
| boot | nav: DCL → loadEvent | 1 | 6.00 | 6.00 | 6.00 | 6.00 |
| boot | webview: js entry → loader start | 1 | 2.30 | 2.30 | 2.30 | 2.30 |
| boot | loader: invoke(boot) round-trip | 1 | 50.30 | 50.30 | 50.30 | 50.30 |
| boot | react: boot resolved → Shell committed | 1 | 461.80 | 461.80 | 461.80 | 461.80 |
| boot | react: boot resolved → mount effect | 1 | 407.70 | 407.70 | 407.70 | 407.70 |
| boot | window: Shell committed → first painted frame | 1 | 188.50 | 188.50 | 188.50 | 188.50 |
| boot | ws: Shell committed → next task (main-thread busy?) | 1 | 3.40 | 3.40 | 3.40 | 3.40 |
| boot | ws: Shell committed → frame1 start (vsync wait + sched) | 1 | 188.50 | 188.50 | 188.50 | 188.50 |
| boot | ws: mount effect → layout done (forced flush) | 1 | 0.10 | 0.10 | 0.10 | 0.10 |
| boot | ws: layout done → frame1 start (vsync wait + sched) | 1 | 242.50 | 242.50 | 242.50 | 242.50 |
| boot | ws: document unfocused at layout (1=yes) | 1 | 1.00 | 1.00 | 1.00 | 1.00 |
| boot | window: shown → first painted frame | 1 | 242.60 | 242.60 | 242.60 | 242.60 |
| boot | react: Shell committed → editor chunk loaded | 1 | 40.00 | 40.00 | 40.00 | 40.00 |
| boot | react: Shell committed → editor committed | 1 | 279.80 | 279.80 | 279.80 | 279.80 |
| boot | react: workspace painted → editor committed | 1 | 91.30 | 91.30 | 91.30 | 91.30 |
| boot | window: inline script → painted | 1 | 844.90 | 844.90 | 844.90 | 844.90 |
| boot | TTI (webview): nav start → painted | 1 | 919.80 | 919.80 | 919.80 | 919.80 |
| boot | TTI (work): nav start → layout done | 1 | 677.30 | 677.30 | 677.30 | 677.30 |
| boot | TTI (process, anchored): spawn → painted | 1 | 842.70 | 842.70 | 842.70 | 842.70 |
| boot | main-thread: long-task time inside js_entry → painted | 1 | 271.00 | 271.00 | 271.00 | 271.00 |
| boot | main-thread: long-task share of js_entry → painted (%) | 1 | 38.55 | 38.55 | 38.55 | 38.55 |
