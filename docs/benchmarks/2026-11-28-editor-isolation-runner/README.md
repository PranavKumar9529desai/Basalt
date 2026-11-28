# Canonical runner verification — 25k `editor-isolation` (2026-11-28)

First completed suite run through `bun run bench:editor-isolation`; see the
[canonical run block](../editor-isolation-run.md). The packaged `VITE_BENCH=1`
build, 25,000-note deterministic vault and surface run were all performed by
that one command. No archived number in this folder was edited.

- Command: `bun run bench:editor-isolation -- --out docs/benchmarks/2026-11-28-editor-isolation-runner --label editor-isolation-r1`
- Watched path: `/tmp/basalt-reports/bench-editor-isolation.md`, derived from
  the app's `<TMPDIR>/basalt-reports`. No `BASALT_REPORTS_DIR` override was set.
- Vault manifest: `vault-manifest.json` (25,000 notes, 5,405,903 bytes,
  sha256 `538fcfe751519d1695d5e8540729047e7e0ef705269232d80d4ae6a32161c5ba`).
  Regenerating a fresh 25k vault in a separate directory produced the same
  bytes and hash.
- Report: `bench-editor-isolation.md`, copied verbatim from the derived path.
  It has all 16 stat rows and zero timeouts; the harness logged
  `benchmark finished` and the runner exited 0. `run.json` records the watched
  path and report/manifest hashes.

This is evidence that the runner works end to end, not a performance verdict:
a single run is not a paired scorecard and does not move any gate.
