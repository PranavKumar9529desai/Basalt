---
status: closed
assignee:
blocked_by:
created: 2026-09-16
map: ../plugin-system-map.md
---

# T5 — Plugin host performance benchmark (wasmtime microbenchmark)

## Question

At the super-large-vault bar (AGENTS.md §6): what are the real numbers for the PluginHost stack?

Research + build a standalone throwaway bench crate against wasmtime directly (no full PluginHost needed — the host is Phase 0):

- Cold component compile, N = 10 components
- Warm compile with incremental compilation cache
- Store instantiation cost (pooling allocator)
- Epoch-timer overhead on the main thread (`increment_epoch` at ~100ms)
- Host-call round-trip (WIT call → host function → registry adapter path)
- Cumulative boot for 10 plugins, 5k vs 25k vault scale

Compare against the app's boot budget (ADR-046 two-tier boot: warm boot targets — the plugin load must not blow it).

**Resolve:** whether Phase 0 numbers meet the boot budget, and whether AOT precompilation (`wasmtime compile` at build time) is required before shipping.

**Resolved 2026-09-16.** Full report: `docs/research/plugin-systems/plugin-host-benchmark.md`.

**Verdict: Phase 0 meets the boot budget; AOT recommended, not required.**

- Warm load of 10 plugins = 13.97 ms (1.4 ms/plugin) vs ADR-046 warm TTI < 20 ms —
  fits, but is 70% of the budget, so plugin load stays off the interactive hot
  path (ADR-054 tokio-blocking-task rule confirmed as a hard requirement).
- Cold load = 470 ms (one-time per install/version; disk cache absorbs from 2nd launch).
- Host-call round trip = 1.38 µs — negligible vs invoke()/editor latency.
- Epoch interruption at 100 ms ticker: no measurable overhead (1.32 vs 1.39 ms).
- AOT: deserialize 3.58 ms/10 plugins — 2.7× faster than warm-compile-from-cache,
  removes cache dependency; ~37 ms/component build-time cost. Version-stamped:
  must regenerate on wasmtime upgrades. Phase 0 default: compile during
  install/first-run background pass, JIT fallback.
- wasmtime 48 host API notes recorded (versioned instance names, export drill-down,
  tuple results, WASI linking via wasmtime_wasi::p2 — resources can't be trap-stubbed).

## Context pointer

- 2026-09-16: T5 closed — warm 10-plugin load 14 ms vs < 20 ms warm TTI budget (fits; keep load off hot path), cold 470 ms one-time, call round trip 1.38 µs, epoch free. AOT recommended not required (2.7×, version-stamped). Report: `docs/research/plugin-systems/plugin-host-benchmark.md`.
