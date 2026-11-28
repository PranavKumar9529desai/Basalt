# Falsification probe attempt — 2026-11-28

Evidence for ticket #167. **No scorecard was produced and no gate verdict is claimed.**

## What was attempted

Two real `editor-isolation` suite runs through the canonical runner, to prove the paired-scorecard tool against actual report bytes and to archive a falsification probe. The runner at the time derived the watched report path from `TMPDIR`, but the benchmarked app wrote its report to `/tmp/basalt-reports/bench-editor-isolation.md` instead. That path-contract bug is fixed in `0d7e61fc` by passing `TMPDIR` explicitly to the app through the harness's `--env` seam, with a filesystem-seam test asserting the argument.

## r1 — real report, wrong watched path

The app completed and wrote a 16-row report at `2026-11-28T12:02:52Z`. The runner watched `<TMPDIR>/basalt-reports` and hit its 900 s watchdog. The report is archived verbatim as `r1/bench-editor-isolation.md`, sha256 `873ee31df01262931b7385b84978e88008355d8edfafa68a4520c0fee864d23f`. Its numbers are real but were produced by the pre-fix runner and are not a gate result.

## r2 — app crash, no report

After the path fix, a single rerun launched with `--skip-build` against the packaged `VITE_BENCH=1` binary. The app reached `[index] complete`, then crashed before writing a bench report:

```
[FATAL:content/browser/gpu/gpu_data_manager_impl_private.cc:389] GPU process isn't usable. Goodbye.
```

The harness exited with `CDP socket closed`; no `bench-editor-isolation.md` was written for this run. An Electron dev instance was already running on this host for over an hour, so GPU resource contention is the likely cause. No second rerun was started: the always-loaded rules say a failed probe stops the work.

## Consequences

- Ticket #167 stays open; its real-probe acceptance criterion is unmet.
- No `scorecard.json` or `scorecard.md` is archived, so no paired metric claim can be made from this folder.
- No benchmark gate, assertion or archived number was weakened or edited.
- Static checks for the tooling are green: `bun run lint`, desktop typecheck, and 18 bench-tools tests.
