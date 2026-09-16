---
id: T5
type: research
status: open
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

## Resolution

*(filled when worked — AFK research subagent calling the research skill)*

## Context pointer

*(one-line gist appended to map Decisions so far upon close)*