# Performance work — falsification probe and paired scorecard

> Lazy doc reached from AGENTS.md §1. Read before any performance stage.
> Review-time enforcement of the scorecard and the other three performance
> rules lives in [review-standards.md](./review-standards.md).

For finding a UI bottleneck first — frame gaps, phase attribution, forced
layout, mutations, React commits and flicker evidence on a live instance — use
the `ui-bottleneck-diagnosis` skill and the probe tools it maps. This document
governs the falsification proof that follows; a diagnosis is not a stage.

A suspected cost is not established by a profile, a reading of the code, or a
green typecheck. It is established only after a cheap **falsification probe**
neutralizes that cost in a bench build and the same benchmark surface is re-run
against the same gates. Every later claim in the ticket cites the probe's
**paired scorecard**, not a flattering single number.

## Terms

- **suspected cost** — the specific work the stage proposes to remove.
- **neutralization** — removing that work from a bench build without changing
  the benchmark surface, its phases, its sampling or its gates.
- **baseline side** — the stat rows where the cost is present.
- **probe side** — the same stat rows where the cost is neutralized.
- **paired scorecard** — both sides' five metrics as min–max ranges over at
  least two real suite runs, with a result and a gate verdict.

Run everything through the [canonical `editor-isolation` run](../benchmarks/editor-isolation-run.md).
The probe uses that benchmark surface and the harness's own stat rows; it adds
no measurement surface, phase, stat row or gate.

## Required step

1. Write the hypothesis: the suspected cost, the tier it shows up in, and the
   gate it is supposed to move.
2. Neutralize it. Prefer an isolation tier already in the bench build that omits
   the suspected extension group (for example `base:1MB` against
   `+live-preview:1MB`). If no tier isolates it, make one throwaway
   `VITE_BENCH=1` build with the cost disabled and never merge that build change
   into product code. The neutralized build is the only extra cost the probe
   adds: one bench-only build and run.
3. Re-run `bun run bench:editor-isolation` into a new folder for each repetition.
   Two distinct suite runs per side are the minimum; a repeated path is not a
   second sample.
4. Produce the artifact:
   `bun run bench:scorecard -- --run <r1> --run <r2> --baseline-tier <tier> --probe-tier <tier> --label <label> --out <archive>`.
5. Archive the verbatim reports, the vault manifests, `scorecard.json` and
   `scorecard.md` in **one new folder** under `docs/benchmarks/`, update the
   snapshot table, and commit it.

## Checkable completion criterion

A performance stage is accepted only when a new committed archive folder has:

- at least two distinct run folders with verbatim `bench-editor-isolation.md`
  reports plus their `vault-manifest.json` and `run.json`;
- a `scorecard.json` with `complete: true`, both sides listing at least two
  runs, all five per-keystroke metrics, and `gate.verdict: "unchanged"`;
- a `scorecard.md` face of that same artifact;
- `bun run bench:scorecard --check <archive>/scorecard.json` exiting 0. The check
  hashes every report byte and recomputes every range, so a fabricated scorecard
  cannot pass.

No archive means the stage is not accepted. "We believe this is the bottleneck"
is not a completion record, and a comment recording a deviation is not approval.

## Scorecard rules

The five metrics are dispatch p95, frame p95, builds per keystroke, ranges per
keystroke and visited document bytes per keystroke. All five are costs: lower is
better. Publish each as a min–max range over at least two runs; a single value
is never quoted as an invariant.

A metric is `improved` when the probe's whole range is below the baseline's,
`worsened` when it is wholly above, `unchanged` when the ranges are identical,
and `mixed` when they overlap. A result with at least one `improved` and at
least one `worsened` metric is a **trade**, never an improvement. The gate
verdict is carried through from the harness and is unchanged by the probe:
no threshold, phase, sampling rule or assertion is edited to make a stage pass.

If the probe does not move the gate, the stage stops. Record the trade or the
regression with the same scorecard and do not build an architecture on an
unfalsified cost.
