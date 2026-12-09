# Bombadil — property-based testing of the running app

[Bombadil](https://github.com/antithesishq/bombadil) explores the live UI and
checks temporal properties on every state it captures. It finds bugs without a
model in the loop, so a regression sweep costs no agent tokens.

```bash
bun run test:pbt                       # isolated instance over a copy of your configured vault, 60s, exit 2 on violation
bun run test:pbt:calibrate             # expect exit 2: proves the reporter works
bombadil browser inspect scripts/pbt/runs/<run-id>/trace  # scrub the trace, before/after each action
```

The runner owns launch and teardown: it launches a scoped dev instance on free ports over a throwaway reflink copy of your configured vault (the same copy agent:dev uses for interactive instances; --fixture selects the deterministic 3-file fixture vault instead), verifies notes are searchable, runs Bombadil with `--exit-on-violation`, and writes `summary.json` plus the trace under `scripts/pbt/runs/<run-id>/` (gitignored). Exit codes: 0 pass, 2 Bombadil violation, 1 infrastructure failure (launch, fixture verification, or driver/target errors). One fresh instance per run — back-to-back runs on a single instance proved unreliable in the measured baseline below. Captures are window-native at the default window size; Bombadil's per-state screenshots may visibly flicker on the desktop during a run. The first run in a fresh worktree also builds the native addon and host bundles (minutes); they are incremental after that. Auto-shrink is opt-in (`--shrink`): upstream shrink launches its own Chromium and cannot faithfully replay Electron traces in 0.7.10.

## Why the spec looks the way it does

- **No default action generators.** Bombadil's `clicks`/`inputs` click at random
  coordinates. Against a real vault that deletes notes and triggers shortcuts.
  Every action in `specification.ts` is a named app operation routed through the
  agent tool registry (`window.__basaltAgent`), so it is the same
  store-delegating surface `scripts/agent` uses — validated, reversible, and
  addressable by path instead of by pixel.
- **No `closeTab` action.** It was reachable and closed three of the user's tabs
  in a 25-second run. Reopening is not free, and the law it exercised was worth
  little. Adding a destructive action back needs a reason.
- **Async tool calls, synchronous extractors.** `extract` cannot await, so the
  `probe` action mirrors registry output into `window.__pbt` and the extractors
  read it. The mirror survives between runs, so the extractor returns `null`
  while `state.lastAction` is null — the state captured before this run's first
  action must not be judged by a previous run's leftovers.
- **Reach is asserted, not assumed.** A law whose trigger never fired passes.
  `probeRan` fails the run when the probe never armed, `reachedTabs` and
  `reachedNoteEditor` fail it when exploration never left an empty workspace,
  and a note that conceals nothing fails the reveal scenario rather than
  passing vacuously.
- **The run seeds itself.** An empty workspace makes every law trivially true,
  so `seedNote` opens the first note the vault index returns when there are no
  tabs. That leaves one note tab open at the end of a run — the cost of not
  passing vacuously.

## Properties

| Property | Catches |
|---|---|
| `noUncaughtExceptions`, `noUnhandledPromiseRejections`, `noConsoleErrors` | the renderer throwing or logging errors during exploration |
| `probeRan` | a suite that never actually looked at the app |
| `reachedTabs`, `reachedNoteEditor` | a run that never opened a tab or never landed in a note editor |
| `probeHealthy` | an agent tool that failed — every agent verification depends on these |
| `noOverlappingReplaces` | two replace decorations over one range (a broken line) |
| `tabCountsAgree` | the workspace tab count disagreeing with its per-pane counts |
| `activeNoteAgrees` | the editor and the workspace disagreeing about the active note |
| `openNoteHasContent` | a note reported open with zero lines |

## Measured baseline (2026-12-10, ticket #356)

Method: scoped dev instance `pbt-measure` against a throwaway fixture vault (3 notes: plain, frontmatter/tasks, long), verified usable via `agent:doctor` (44 tools, mutate enabled) and `search` before any Bombadil run. Machine load was high throughout (load average 6–11, other worktrees active), so absolute numbers are a loaded-machine baseline, not a quiet-machine best case. Each run below is a 60s time-limit unless it failed earlier. Actions are counted from Bombadil's own log lines; in the corrected round every action produced exactly one screenshot, so actions ≈ states.

Calibration (deliberately false law): exit 2 in both rounds (2s in round B) — the reporter works.

Round A (shared output directory; trace sizes not separable per run):

| Run | Wall | Exit | Actions | Violations |
| --- | --- | --- | --- | --- |
| 1 | 61s | 0 (time limit) | 1144 | 0 |
| 2 | 60s | 0 (time limit) | 763 | 0 |
| 3 | 8s | 1 | 0 logged | — (driver error) |
| 4 | 9s | 1 | 0 logged | — (driver error) |
| 5 | 6s | 1 | 0 logged | — (driver error) |

Runs 3–5 died on `Page.captureScreenshot` timeouts; no action lines were recorded for them. Round B (per-run output directories):

| Run | Wall | Exit | Actions | Violations | Trace bytes | Screenshots |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 57s | 1 (target destroyed) | 973 | 0 | 15,275,481 | 973 |
| 2–5 | 3–4s each | 1 | 0 | — | 0 | 0 |

Round B run 1 ended when the app force-closed its window (`Renderer flush timed out` in the instance log, at 55s of Bombadil actions); runs 2–5 then failed to attach. Cause is not isolated — coinciding with renderer saturation from per-state evaluates/screenshots is a hypothesis, not a finding.

Derived numbers (healthy runs only):

- Throughput: 763–1144 states per 60s (≈13–19/s).
- Trace cost: ≈15.7 KB per screenshot; a full 60s run is ≈12–18 MB on disk.
- False positives: 0 violations in 2,880 actions across the three healthy runs.
- Reach: both exit-0 runs satisfied the reach laws (probe ran, tabs and a note editor were reached) — the suite was not vacuous in those runs.
- Cost: fixed 60s per run plus launch; zero model tokens (no agent in the loop).

Reliability conclusion for the runner (ticket #358): back-to-back runs against one instance are unreliable in this environment — screenshot timeouts in round A, app exit in round B. The runner must launch a fresh instance per run (as planned), treat driver/target errors as infrastructure failures distinct from violations, and expect occasional launch retries under load. Do not raise the time limit to compensate; a shorter healthy run beats a longer dying one.

## Limits worth knowing

- Bombadil sees the renderer only. Rust-side state (index, cache, bytes on disk)
  needs its own check.
- There is no `--seed`. Reproduction is `--reproduce <trace>`; `browser shrink`
  minimises a violating trace.
- A green run is evidence about the properties above, not proof the app is
  correct. Score the suite by planting faults, not by watching it pass.
