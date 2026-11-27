# Editor Lens verification baseline — 2026-11-27

- Run: `lens-verify-25k`, `dev:bench:all` on the packaged bench binary
- Timestamp: 2026-11-27T12:09:47Z
- Commit: `03c48ad9` plus the `write_dev_report` fix (branch `t3/editor-lens-instrumentation`)
- Binary: `apps/desktop/dist-packages/linux-unpacked/desktop` (`VITE_BENCH=1`, prod-minified)
- Vault: `/tmp/opencode/basalt-bench-vault-t134` (25,000 generated notes, reflink copy, no `.basalt` cache)
- Environment: Linux x86_64, Electron 45.2.1, Chrome 156, CDP port 9344
- Result: **10/10 surfaces passed, 0 failed, 0 contaminated**

## Run

```bash
TMPDIR="$PWD/target/bench-reports" bun scripts/bench/memory-attribution.ts \
  --vault /tmp/opencode/basalt-bench-vault-t134 --label lens-verify-25k \
  --bench all --binary apps/desktop/dist-packages/linux-unpacked/desktop \
  --port 9344 --arg --no-sandbox --arg --remote-debugging-port=9344
# live reports: target/bench-reports/basalt-reports/
```

Every surface report was written through `write_dev_report`, confirming the
`file_name` contract fix on the bench binary. In particular `bench-search.md`,
`bench-note-open.md` and `tti-report.md` appeared in the stable report directory
during the run; TTI's section notes contain its written path.

## Comparison column

`dev:bench:all` deliberately does not read the temp report directory over IPC,
so its live summary starts every delta at `new`. This archive computes the
comparison at capture time with the canonical `buildSummarySnapshot` /
`formatBenchmarkSummary` pair, using `docs/benchmarks/2026-11-27-25k/benchmarks-latest.json`
as `previous`. **69 of 73** bottleneck findings carry a real signed delta.
The unmodified live artifacts are kept as `benchmarks-summary.live.md` and
`benchmarks-latest.live.json`; the raw rows in the compared JSON are unchanged.
No archived numbers were edited in place.

Selected deltas against the 25k snapshot (p95, single maxima at small n):

| Surface / tier / phase | p95 | Δ prev |
| --- | ---: | ---: |
| editor-layout / 100KB / layout:blocks | 49,298.70 ms | +49,271.20 ms |
| editor-typing / 100KB / delete-burst | 31,806.40 ms | +31,776.50 ms |
| editor-typing / 1MB / delete-burst | 13,185.20 ms | +12,871.60 ms |
| canvas / 1000-cards / open-cold | 8,731.20 ms | +5,362.80 ms |
| editor-typing / 1MB / prose-type | 1,417.20 ms | +317.60 ms |
| editor-isolation / full:1MB / prose-type | 104.60 ms | −59.10 ms |

The large maxima are single worst samples (`p95 == max` at n=6/15); the
summary marks their severity basis as the median. They are not evidence of a
new product regression from the instrumentation change.

## Files

- `benchmarks-summary.md` — combined verdict with real deltas.
- `benchmarks-summary.live.md`, `benchmarks-latest.live.json` — untouched live output.
- `benchmarks-latest.json` — compared snapshot (same raw rows, deltas on findings).
- `bench-*.md`, `*-trace.md`, `tti-report.md` — per-surface and trace companions.
- `memory-attribution.md`, `memory-attribution.json`, `result.json` — process attribution.
