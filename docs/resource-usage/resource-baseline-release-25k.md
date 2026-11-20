# Release Resource + Benchmark Baseline — 25k Vault

- **Date:** 2026-10-25
- **Binary:** the old host binary, 41 MB, `bun run build:bench`
- **Runtime:** Chromium 154 (pre-Electron host), Linux x86_64
- **Vault:** 25,029 notes, 137.41 MB Markdown
- **Harness:** `scripts/bench/resource-report.ts` + `dev:bench:all`

## Resources

| State | Processes | PSS | RSS | CPU (one core) | JS heap |
|---|---:|---:|---:|---:|---:|
| Idle before benchmark | 10 | **825.6 MB** | 1652.4 MB | 0.8% | — |
| During `dev:bench:all` (180 s) | 10 | **1027.3 MB** | 1861.3 MB | 97.5 s (54.2%) | — |
| Idle after benchmark | 10 | **1026.5 MB** | 1860.5 MB | 0.4% | — |

Memory did **not** return to the pre-benchmark idle level after the run.

Process split during the benchmark:

| Type | Processes | PSS | CPU time |
|---|---:|---:|---:|
| browser | 1 | 393.5 MB | 10.57 s |
| renderer | 2 | 311.6 MB | 63.11 s |
| GPU | 1 | 163.4 MB | 23.61 s |
| chromium-child | 4 | 81.8 MB | 0.00 s |
| network service | 1 | 63.9 MB | 0.22 s |
| storage service | 1 | 13.1 MB | 0.00 s |

## Benchmarks — all surfaces completed

| Surface | Worst p95 | Budget | Verdict |
|---|---:|---:|---|
| search / nav-same-file | 30.10 ms | 17 ms | over |
| note-open / open-cold | 85.70 ms | — | measured |
| graph / drag | 34.70 ms | 33 ms | marginally over |
| canvas / install | 119.90 ms | 33 ms | over |
| drawing / pan | 17.70 ms | 16.67 ms | ~frame |
| theme-carousel / tap-storm | 342.50 ms | 183 ms | over |
| TTI | no rows | — | not captured |

No failed surfaces in this run. The earlier graph timeout and note-open failure
did not reproduce on the release binary.

## Comparison with the debug run (same 25k vault)

| Metric | Debug | Release |
|---|---:|---:|
| Idle PSS | 1177 MB | **826 MB** |
| Benchmark PSS | 1180 MB | **1027 MB** |
| Processes | 10 | 10 |
| Graph open-cold | timeout / 2218 ms p50 | passed |
| Note open | failed | 85.7 ms p95 |

Release removes ~350 MB from idle and makes graph/note-open measurable, but
the ~1 GB peak and non-returning idle remain.

## Caveats

- Summed PSS spans pre-Electron Chromium processes in different cgroups when launched from tmux;
  cgroup alone undercounts. Treat PSS as total and compare like-for-like.
- Only the 25k vault was measured on release; the 891-note vault has debug
  numbers only.
- JS heap was not sampled in the release resource runs.
