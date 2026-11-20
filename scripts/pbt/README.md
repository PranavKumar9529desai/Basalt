# Bombadil — property-based testing of the running app

[Bombadil](https://github.com/antithesishq/bombadil) explores the live UI and
checks temporal properties on every state it captures. It finds bugs without a
model in the loop, so a regression sweep costs no agent tokens.

```bash
DISPLAY=:0 bun run dev                 # the app, with CDP on 9222
bun run test:pbt                       # 60s exploration, exit 2 on a violation
bun run test:pbt:calibrate             # expect exit 2: proves the reporter works
bombadil browser inspect scripts/pbt/runs/pbt      # scrub the trace, before/after each action
```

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

## Limits worth knowing

- Bombadil sees the renderer only. Rust-side state (index, cache, bytes on disk)
  needs its own check.
- There is no `--seed`. Reproduction is `--reproduce <trace>`; `browser shrink`
  minimises a violating trace.
- A green run is evidence about the properties above, not proof the app is
  correct. Score the suite by planting faults, not by watching it pass.
