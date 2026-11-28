# Falsification probe — 2026-11-28

Evidence for ticket #167. The paired-scorecard tool is proven against real archived report bytes. **This folder is a tooling verification, not a gate result.**

## Runner defects found and fixed

The first two attempts exposed two real defects in the canonical runner, both fixed and covered by filesystem-seam tests:

- `0d7e61fc` — the app did not inherit the runner's `TMPDIR`, so it wrote the bench report to `/tmp/basalt-reports` while the runner watched `<TMPDIR>/basalt-reports`. The runner now passes `TMPDIR` to the app through the harness `--env` seam.
- `11479073` — the runner never passed `--port` to the harness, so CDP connected to the default 9222 instead of the chosen port. The runner now forwards its port.
- `8bcabac4` — added `--chrome-arg` passthrough so a GPU-constrained host can run with `--disable-gpu`.

An earlier attempt also crashed with `[FATAL] GPU process isn't usable`, and an intermediate run could not find a CDP page target; those runs produced no bench report and are not archived.

## Completed runs

| folder | outcome |
| --- | --- |
| `r1/` | Real 16-row report from the pre-fix runner, written to `/tmp/basalt-reports` and copied verbatim. sha256 `873ee31df01262931b7385b84978e88008355d8edfafa68a4520c0fee864d23f`. |
| `r2/` | Real 16-row report from the fixed runner with `--disable-gpu`, archived by the canonical runner with vault manifest sha256 `538fcfe751519d1695d5e8540729047e7e0ef705269232d80d4ae6a32161c5ba`. |

Both reports are verbatim harness copies; no number was edited.

## Paired scorecard

`scorecard.json` and `scorecard.md` pair the two runs with the runner's own variant ladder: baseline tier `+live-preview:1MB` (cost present), probe tier `base:1MB` (cost neutralized). `bun scripts/bench/scorecard.ts --check` confirms the artifact matches the archived report bytes.

The scorecard records five paired metric ranges, per-run report hashes, and `gate.verdict: "unchanged"`. It demonstrates that a neutralized cost is reported with its full paired scorecard rather than as a one-metric win.

**Do not read the absolute numbers as a product result.** Both runs used a packaged binary from before several later commits, and `r2` ran with GPU disabled on a host with another Electron instance active. The tier comparison is a demonstration of the tool, not a measurement of the current editor or a gate verdict. No gate was weakened or edited.

## Static checks

`bun run lint`, desktop typecheck, and 18 bench-tools tests pass on the integration tree.
