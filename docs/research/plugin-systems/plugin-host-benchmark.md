# Plugin Host Benchmark — wasmtime 48 Microbenchmarks

> T5 — Plugin host performance benchmark. Throwaway bench crate at `tmp-bench/`
> (gitignored); this report is the permanent deliverable.
> **Verdict: Phase 0 numbers fit the boot budget. AOT precompilation is NOT
> required before shipping — but recommended.** Details below.

## Machine & method

- Host: 12th Gen Intel Core i5-1240P (4P+8E), Arch Linux, wasmtime **48.0.2**
  (component model, cranelift, pooling allocator, disk cache, incremental cache)
- Guest: 10 equal plugins compiled to `wasm32-wasip2` components (~80 KB each),
  each exporting `greet: func(name) -> string` (calls host `log` on the way out)
  and a CPU-bound `busy: func(u32) -> u32` loop
- Host functions: real `wasi:cli@0.2.x` linked via `wasmtime-wasi` (the guest
  pulls WASI std through the wasip2 target), plus one bench `host::log`
- Criterion 0.8, medians reported, 100 samples (30 for epoch)

## Results

| Benchmark                                                              | Median       | Notes                                                 |
| ---------------------------------------------------------------------- | ------------ | ----------------------------------------------------- |
| **Compile, cold**, 10 components, fresh engine                         | **375.9 ms** | Every-launch no-cache cost                            |
| Compile, warm incremental cache, same engine                           | 9.70 ms      | 39× faster than cold                                  |
| Compile, warm disk cache, fresh engine ("restart")                     | 10.27 ms     | Disk cache ≈ in-memory incremental                    |
| AOT: precompile + serialize, 10 components                             | 372.0 ms     | Build-time cost only                                  |
| AOT: deserialize on fresh engine, 10 components                        | 3.58 ms      | 2.7× faster than warm-compile path                    |
| **Instantiate**, 1 plugin, default allocator                           | 27.5 µs      | Store + instantiate                                   |
| Instantiate, 1 plugin, pooling allocator                               | 23.5 µs      | Pooling saves ~15%                                    |
| **Host→guest→host→guest round trip** (`greet` incl. host `log`)        | **1.38 µs**  | Full typed WIT call w/ String lift+lower              |
| Epoch: `busy(3M)` with epoch off, no ticker                            | 1.39 ms      | Baseline CPU-bound work                               |
| Epoch: `busy(3M)` with 100 ms ticker                                   | 1.32 ms      | No measurable overhead                                |
| **Cumulative boot, 10 plugins**, warm (pooling+incremental+disk cache) | **13.97 ms** | Compile-from-cache + instantiate ×10 + one greet each |
| Cumulative boot, 10 plugins, cold (fresh engine, no cache)             | 469.8 ms     | One-time per install/version                          |

## Answers to the ticket's two questions

### 1. Does Phase 0 meet the boot budget? — YES

ADR-046 budgets: warm TTI **< 20 ms**, cold TTI **< 60 ms**.

- **Warm load of 10 plugins = 14 ms** (1.4 ms/plugin). Within the 20 ms warm
  budget at the 10-plugin scale — but it is 70% of it, so the ADR-054 standing
  decision holds hard: **plugin load must stay off the interactive hot path**
  (tokio blocking task, background, contribution registration after shell is
  interactive). Synchronous on-path loading at >14 plugins would breach warm TTI.
- **Cold load, all 10 plugins = 470 ms** — blows the 60 ms cold budget if
  synchronous. Acceptable only because it is (a) a one-time cost per install /
  wasmtime upgrade, and (b) already off the hot path by design. Cold compile is
  never a steady-state cost; the disk cache absorbs it from the second launch on.

Host-call round trip at **1.38 µs** is negligible versus editor/`invoke()`
latency; even the registry-adapter add in Phase 0 won't make plugin calls a
perf concern.

### 2. Is AOT precompilation required before shipping? — NO, but recommended

- Numbers: AOT deserialize = **3.58 ms / 10 plugins** vs 10.27 ms warm-compile
  from disk cache — a **2.7× win on the load path**, and it removes the
  runtime dependency on the compilation cache entirely.
- Sizes are modest: precompiled component ≈ a few hundred KB on disk (a ~80 KB
  component compiles to a small native artifact).
- Cost: `engine.precompile_component(wasm)` at build/install time = ~37 ms per
  component (the 372 ms/10 row); trivial one-time.
- Caveat: serialized artifacts are **version-stamped** (`ModuleVersionStrategy`).
  Regenerate AOT artifacts on any wasmtime major upgrade — stale blobs are
  rejected by `Component::deserialize`, so the failure mode is loud, not silent.

**Recommendation for Phase 0:** ship AOT by default (compile during install or
first-run background pass, load from `.basalt/plugins/<id>/compiled.wasm`).
Fall back to JIT-from-disk-cache if the artifact is missing/stale. This makes
every subsequent boot a ~0.4 ms/plugin load regardless of cache state, and
keeps cold first-install acceptable since that compile already happens off-path.

## Secondary findings

- **Epoch interruption is free in practice.** 100 ms ticking showed no
  measurable overhead (1.32 vs 1.39 ms, within noise). The ADR-054 epoch-timer
  plan (background `increment_epoch`, per-store deadlines) adds no hot-path cost.
- **Pooling allocator** buys ~15% on instantiate (23.5 vs 27.5 µs). Meaningful at
  10+ plugins but not a design hinge; keep it (free with the pooling limits
  already configured; also bounds worst-case memory).
- **Disk cache ≈ in-memory incremental cache** (10.27 vs 9.70 ms). The production
  engine (`pooling + incremental + disk cache`) is redundant in cache tier but
  harmless; the disk tier is what makes _restart_ fast, so keep it.
- **wasmtime 48 API notes** (for Phase 0, recorded from this bench + T6):
  instance names are versioned (`basalt:bench/host@0.1.0`); exports nest under
  the interface instance and need `ComponentExportIndex` drill-down; typed func
  params **and results** are unary tuples; guest components compiled for the
  wasip2 target import WASI std (`wasi:cli`, `wasi:io/poll` …) — resources
  cannot be trap-stubbed, so link real WASI via `wasmtime_wasi::p2::add_to_linker_sync`
  (semver-compatible version matching handles `@0.2.9` guests against the
  bundled `@0.2.12` bindings).

## Residual risk

Single machine (this laptop), single guest shape (~80 KB, 2 exports). Plugin
size/export-count effects on compile time scale roughly linearly with code size;
the 25k-vault rule (AGENTS.md §6) applies to _host_ work (registry registration,
vault adapters) which this microbenchmark does not model — re-measure once
Phase 0's registry adapter is real rather than assuming these numbers transfer.
