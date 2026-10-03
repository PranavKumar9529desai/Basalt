---
sidebar_position: 6
---

# Performance

Desktop-tier targets: sub-16ms input latency, &lt;800ms TTI, &lt;150ms search
on 5k notes — measured at ≥25k-note fixture scale, because small-vault
numbers are marketing, not evidence.

This guide will cover the benchmark infrastructure, the editor bottleneck
hunting flow (`dev:watchdog`, editor benchmarks), and the standing
optimizations (zero-AST scanners, two-tier boot, parallel indexing).

- **Why:** [ADR-020 — Desktop-Tier Performance](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/020-desktop-tier-performance.md) · [ADR-017 — Benchmark Infrastructure](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/017-benchmark-infrastructure.md)
- **Recipe:** [`docs/performance-baseline.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/performance-baseline.md)
