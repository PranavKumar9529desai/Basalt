# 25k packaged baseline — 2026-11-27

- Run: `pkg-bench-25k-v4`, `dev:bench:all` on the packaged bench binary
- Timestamp: 2026-11-27T06:40:45Z
- Commit: `b0b75123` (local `main`)
- Binary: `apps/desktop/dist-packages/linux-unpacked/desktop` (`VITE_BENCH=1`, prod-minified)
- Vault: `/tmp/basalt-bench-vault-25k` (25,000 synthetic notes)
- Environment: Linux x86_64, Electron 45.2.1, Chrome 156, 16 threads
- Result: **10/10 surfaces passed, 0 failed, 0 contaminated**

## Memory curve

| Phase | PSS mean | PSS peak | RSS mean |
| --- | ---: | ---: | ---: |
| idle | 634.5 MB | 634.8 MB | 1148.5 MB |
| bench | 1657.1 MB | 5100.9 MB | 2180.7 MB |
| post | 867.7 MB | 867.7 MB | 1393.4 MB |

## Headline bottlenecks (p95, 17ms frame budget)

| Surface / phase | Tier | p50 | p95 |
| --- | --- | ---: | ---: |
| editor-layout / layout:mixed | 10KB | 33.6 ms | 16,763.3 ms |
| editor-layout / layout:mixed | 100KB | 107.0 ms | 18,264.1 ms |
| editor-layout / layout:mixed | 1MB | 148.1 ms | 1,098.3 ms |
| editor-typing / widget-adjacent | 1MB | 377.4 ms | 16,955.3 ms |
| editor-typing / prose-type | 1MB | 25.3 ms | 1,099.6 ms |
| editor-typing / delete-burst | 1MB | 127.2 ms | 313.6 ms |
| editor-isolation / prose-type (full) | 1MB | 31.6 ms | 163.7 ms |

Read with care: these are small-n maxima (6 layout keys, 15 typing keys) and
`p95 == max` on the spiking rows. `layout:mixed` is worse at 10KB than at 1MB,
which points at a one-off rebuild, GC, or measurement loop rather than document
size. The editor architecture investigation owns distinguishing benchmark
artifact from product stall; do not optimize against these numbers alone.

## Files

- `benchmarks-summary.md` — combined verdict, ranked bottlenecks, per-surface tables.
- `benchmarks-latest.json` — machine-readable snapshot.
- `bench-*.md` — per-surface reports (`bench-editor-*.md` for typing/layout/isolation).
- `*-trace.md` — BenchTrace/LoAF companions for graph, canvas, drawing, note-open.
- `tti-report.md`, `bench-tti.md` — boot TTI rows.
- `memory-attribution.md`, `memory-attribution.json` — process-tree PSS/RSS/CPU curve around the run.
