# Boot & TTI — benchmark

- timestamp: 2026-12-25T17:16:02.987Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- report written to /tmp/basalt-pb-520459/basalt-reports/tti-report.md

| tier | phase | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|--- |
| boot | webview: nav → js_entry (fetch + eval) | 1 | 200.60 | 200.60 | 200.60 | 200.60 |
| boot | webview: inline script → js_entry (module graph eval) | 1 | 136.50 | 136.50 | 136.50 | 136.50 |
| boot | nav: start → responseEnd (network to HTML) | 1 | 50.50 | 50.50 | 50.50 | 50.50 |
| boot | nav: responseEnd → js_entry (scripts fetch+eval) | 1 | 150.10 | 150.10 | 150.10 | 150.10 |
| boot | nav: DCL → loadEvent | 1 | 8.80 | 8.80 | 8.80 | 8.80 |
| boot | webview: js entry → loader start | 1 | 2.20 | 2.20 | 2.20 | 2.20 |
| boot | loader: invoke(boot) round-trip | 1 | 19.60 | 19.60 | 19.60 | 19.60 |
| boot | react: boot resolved → Shell committed | 1 | 498.00 | 498.00 | 498.00 | 498.00 |
| boot | react: boot resolved → mount effect | 1 | 434.40 | 434.40 | 434.40 | 434.40 |
| boot | window: Shell committed → first painted frame | 1 | 325.70 | 325.70 | 325.70 | 325.70 |
| boot | ws: Shell committed → next task (main-thread busy?) | 1 | 3.80 | 3.80 | 3.80 | 3.80 |
| boot | ws: Shell committed → frame1 start (vsync wait + sched) | 1 | 325.70 | 325.70 | 325.70 | 325.70 |
| boot | ws: mount effect → layout done (forced flush) | 1 | 0.00 | 0.00 | 0.00 | 0.00 |
| boot | ws: layout done → frame1 start (vsync wait + sched) | 1 | 389.30 | 389.30 | 389.30 | 389.30 |
| boot | ws: document unfocused at layout (1=yes) | 1 | 1.00 | 1.00 | 1.00 | 1.00 |
| boot | window: shown → first painted frame | 1 | 389.30 | 389.30 | 389.30 | 389.30 |
| boot | react: Shell committed → editor chunk loaded | 1 | 37.20 | 37.20 | 37.20 | 37.20 |
| boot | react: Shell committed → editor committed | 1 | 272.20 | 272.20 | 272.20 | 272.20 |
| boot | window: inline script → painted | 1 | 982.00 | 982.00 | 982.00 | 982.00 |
| boot | TTI (webview): nav start → painted | 1 | 1046.10 | 1046.10 | 1046.10 | 1046.10 |
| boot | TTI (work): nav start → layout done | 1 | 656.80 | 656.80 | 656.80 | 656.80 |
| boot | TTI (process, anchored): spawn → painted | 1 | 982.40 | 982.40 | 982.40 | 982.40 |
| boot | main-thread: long-task time inside js_entry → painted | 1 | 338.00 | 338.00 | 338.00 | 338.00 |
| boot | main-thread: long-task share of js_entry → painted (%) | 1 | 39.98 | 39.98 | 39.98 | 39.98 |
