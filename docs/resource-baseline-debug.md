# Debug Resource Baseline — 2026-10-25

> **Debug-build measurement, not a release baseline.** Binary:
> the old host binary built with `bun run build:debug:quick:bench`,
> `BASALT_CDP=1`, Chromium 154 (pre-Electron host), Linux x86_64.
> These numbers include debug code, the benchmark harness, and CDP.
> Re-run with the release profile before using them as a product target.

## Setup

- Harness: `scripts/bench/resource-report.ts`
- Metric: process-tree **PSS** (shared Chromium pages counted once), plus RSS
- Idle = 5 s after settling; benchmark = 120 s of `dev:bench:all`
- Process types from CDP `SystemInfo.getProcessInfo`; unresolved Chromium helpers
  are grouped as `chromium-child`

## Headline

| State | Processes | PSS total | RSS total | CPU (one core) |
|---|---:|---:|---:|---:|
| Idle, before benchmark | 10 | **845 MB** | 1780 MB | 5.5% |
| During `dev:bench:all` | 10 | **1064 MB** | 2006 MB | 65.7% |
| Idle, after benchmark | 10 | **1064 MB** | 2006 MB | 1.4% |

The post-benchmark idle PSS stayed at **1064 MB**: the run did not return the
memory it allocated. This is the unexpected number.

> **Measurement conflict:** systemd reported the same run's cgroup peak as
> **677.8 MB** (`app-org.chromium.Chromium-55275.scope`), not 1064 MB.
> The PSS sum therefore overcounts relative to the cgroup charge. Reconcile
> the two before treating ~1 GB as the product footprint; PSS summed across
> pre-Electron Chromium processes is not identical to cgroup memory accounting.

## Component breakdown during the benchmark

| Type | Processes | PSS | CPU time |
|---|---:|---:|---:|
| browser | 1 | 407.1 MB | 10.79 s |
| renderer | 2 | 302.3 MB | 48.42 s |
| GPU | 1 | 167.2 MB | 19.43 s |
| chromium-child | 4 | 98.9 MB | 0.00 s |
| network service | 1 | 74.6 MB | 0.21 s |
| storage service | 1 | 13.9 MB | 0.00 s |

CPU over the 120 s window: **78.85 s total**, split mainly between the
renderer (48.42 s) and GPU process (19.43 s).

## Browser metrics during the benchmark

| Metric | Value |
|---|---:|
| JS heap used | 40.4 MB |
| DOM nodes | 2,609 |
| Layouts | 2,255 |
| Style recalcs | 4,188 |
| Script duration | 7.77 s |
| Task duration | 35.75 s |
| Long tasks | 75 |
| Long-task time | 6.40 s |

## Benchmark surfaces over budget (debug build)

From `/tmp/basalt-reports/benchmarks-summary.md`:

| Surface | Worst p95 | Budget |
|---|---:|---:|
| search / nav-same-file | 29.20 ms | 17 ms |
| canvas / install | 179.20 ms | 33 ms |
| theme-carousel / tap-storm | 424.60 ms | 183 ms |
| note-open / open-cold | 77.00 ms | — |

These are debug-build samples and are included only to pair the resource
numbers with the workload that produced them.

## Conclusion to verify next

1. Re-run the same matrix on a **release** binary.
2. Check whether post-benchmark PSS returns to the idle level after GC /
   a fresh window.
3. If release idle is still near 1 GB, investigate the browser process
   (407 MB PSS at idle) and GPU process (167 MB) before blaming the benchmark.
