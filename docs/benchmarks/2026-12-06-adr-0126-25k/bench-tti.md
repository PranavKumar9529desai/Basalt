# Boot & TTI — benchmark

- timestamp: 2026-12-06T10:54:37.754Z
- ua: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) desktop/0.9.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36
- frame budget: 16.67ms — p95 (paint) is the number to watch
- paint = interaction dispatch until the next painted frame
- commitP50 = React render+commit only (flushSync), pre-effects
- report written to /home/pranav/Projects/Basalt/target/prod-bench/basalt-reports/tti-report.md

| tier | phase | n | mean | p50 | p95 | max |
| ---|---|---|---|---|---|--- |
| boot | webview: nav → js_entry (fetch + eval) | 1 | 421.10 | 421.10 | 421.10 | 421.10 |
| boot | webview: inline script → js_entry (module graph eval) | 1 | 333.10 | 333.10 | 333.10 | 333.10 |
| boot | nav: start → responseEnd (network to HTML) | 1 | 70.30 | 70.30 | 70.30 | 70.30 |
| boot | nav: responseEnd → js_entry (scripts fetch+eval) | 1 | 350.80 | 350.80 | 350.80 | 350.80 |
| boot | nav: DCL → loadEvent | 1 | 0.20 | 0.20 | 0.20 | 0.20 |
| boot | webview: js entry → loader start | 1 | 21.60 | 21.60 | 21.60 | 21.60 |
| boot | loader: invoke(boot) round-trip | 1 | 0.80 | 0.80 | 0.80 | 0.80 |
| boot | react: boot resolved → Shell committed | 1 | 130.90 | 130.90 | 130.90 | 130.90 |
| boot | react: boot resolved → mount effect | 1 | 151.20 | 151.20 | 151.20 | 151.20 |
| boot | window: Shell committed → first painted frame | 1 | 37.20 | 37.20 | 37.20 | 37.20 |
| boot | ws: Shell committed → next task (main-thread busy?) | 1 | 45.50 | 45.50 | 45.50 | 45.50 |
| boot | ws: Shell committed → frame1 start (vsync wait + sched) | 1 | 36.60 | 36.60 | 36.60 | 36.60 |
| boot | ws: frame1 style+layout (forced flush) | 1 | 0.60 | 0.60 | 0.60 | 0.60 |
| boot | ws: frame1 layout → painted (paint+composite) | 1 | 0.00 | 0.00 | 0.00 | 0.00 |
| boot | window: shown → first painted frame | 1 | 16.90 | 16.90 | 16.90 | 16.90 |
| boot | window: inline script → painted | 1 | 523.60 | 523.60 | 523.60 | 523.60 |
| boot | TTI (webview): nav start → painted | 1 | 611.60 | 611.60 | 611.60 | 611.60 |
| boot | TTI (process, anchored): spawn → painted | 1 | 539.70 | 539.70 | 539.70 | 539.70 |
| boot | main-thread: long-task time inside js_entry → painted | 1 | 249.00 | 249.00 | 249.00 | 249.00 |
| boot | main-thread: long-task share of js_entry → painted (%) | 1 | 130.71 | 130.71 | 130.71 | 130.71 |
