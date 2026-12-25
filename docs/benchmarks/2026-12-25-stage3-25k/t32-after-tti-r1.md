# Boot & TTI — benchmark

- timestamp: 2026-12-25T17:40:42.627Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- report written to /tmp/basalt-pb-549429/basalt-reports/tti-report.md

| tier | phase | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|--- |
| boot | webview: nav → js_entry (fetch + eval) | 1 | 192.70 | 192.70 | 192.70 | 192.70 |
| boot | webview: inline script → js_entry (module graph eval) | 1 | 125.00 | 125.00 | 125.00 | 125.00 |
| boot | nav: start → responseEnd (network to HTML) | 1 | 54.00 | 54.00 | 54.00 | 54.00 |
| boot | nav: responseEnd → js_entry (scripts fetch+eval) | 1 | 138.70 | 138.70 | 138.70 | 138.70 |
| boot | nav: DCL → loadEvent | 1 | 4.50 | 4.50 | 4.50 | 4.50 |
| boot | webview: js entry → loader start | 1 | 2.70 | 2.70 | 2.70 | 2.70 |
| boot | loader: invoke(boot) round-trip | 1 | 31.10 | 31.10 | 31.10 | 31.10 |
| boot | react: boot resolved → Shell committed | 1 | 557.30 | 557.30 | 557.30 | 557.30 |
| boot | react: boot resolved → mount effect | 1 | 505.90 | 505.90 | 505.90 | 505.90 |
| boot | window: Shell committed → first painted frame | 1 | 155.10 | 155.10 | 155.10 | 155.10 |
| boot | ws: Shell committed → next task (main-thread busy?) | 1 | 1.60 | 1.60 | 1.60 | 1.60 |
| boot | ws: Shell committed → frame1 start (vsync wait + sched) | 1 | 155.10 | 155.10 | 155.10 | 155.10 |
| boot | ws: mount effect → layout done (forced flush) | 1 | 0.10 | 0.10 | 0.10 | 0.10 |
| boot | ws: layout done → frame1 start (vsync wait + sched) | 1 | 206.40 | 206.40 | 206.40 | 206.40 |
| boot | ws: document unfocused at layout (1=yes) | 1 | 1.00 | 1.00 | 1.00 | 1.00 |
| boot | window: shown → first painted frame | 1 | 206.50 | 206.50 | 206.50 | 206.50 |
| boot | react: Shell committed → editor chunk loaded | 1 | 32.60 | 32.60 | 32.60 | 32.60 |
| boot | react: Shell committed → editor committed | 1 | 287.00 | 287.00 | 287.00 | 287.00 |
| boot | react: workspace painted → editor committed | 1 | 131.90 | 131.90 | 131.90 | 131.90 |
| boot | window: inline script → painted | 1 | 871.20 | 871.20 | 871.20 | 871.20 |
| boot | TTI (webview): nav start → painted | 1 | 938.90 | 938.90 | 938.90 | 938.90 |
| boot | TTI (work): nav start → layout done | 1 | 732.50 | 732.50 | 732.50 | 732.50 |
| boot | TTI (process, anchored): spawn → painted | 1 | 884.20 | 884.20 | 884.20 | 884.20 |
| boot | main-thread: long-task time inside js_entry → painted | 1 | 370.00 | 370.00 | 370.00 | 370.00 |
| boot | main-thread: long-task share of js_entry → painted (%) | 1 | 49.58 | 49.58 | 49.58 | 49.58 |
