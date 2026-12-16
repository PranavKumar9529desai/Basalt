# Review-time performance standards

> Lazy doc reached from the code-review skill's Standards axis and from
> [performance-work.md](./performance-work.md). Read it when a diff makes a
> performance claim. **This file is the single source of truth for the six
> rules below.** None of them is copied into the always-loaded `AGENTS.md`.

The review Standards axis enforces these rules against the diff — Rules 1–4
against its performance claims. It cites this file (path and rule number) for
every breach. Vocabulary
follows [`GLOSSARY.md`](../../GLOSSARY.md): **benchmark surface**, **suite run**,
**stat row**, **point row**, **preview window**, **decoration walk**, **agent
tool**, **probe** and **scenario**. A "surface" alone never means a benchmark
surface.

The falsification probe, its completion criterion and the gate-invariant
background are defined in [performance-work.md](./performance-work.md). This
document owns only what a *reviewer* enforces; it adds no new gate, phase,
sampling rule or stat row.

## Rule 1 — Full paired scorecard

A performance claim about a benchmark surface is reported as a **paired
scorecard**, not as a one-sided improvement:

- both sides of the comparison (cost present and cost neutralized, or before
  and after) list the same five per-keystroke metrics: dispatch p95, frame p95,
  builds per keystroke, ranges per keystroke and visited document bytes per
  keystroke;
- every metric is a **min–max range over at least two distinct suite runs** per
  side; a single value or a `point row`'s `n = 1` reading is never quoted as an
  invariant;
- the `result` and the `gate verdict` are in the headline. A metric is
  `improved`, `worsened`, `unchanged` or `mixed` as defined in
  [performance-work.md](./performance-work.md); at least one `improved` and one
  `worsened` metric is a **trade**, never an improvement;
- report paths and byte hashes for every observation are archived beside the
  scorecard. The worked shape is
  [`docs/benchmarks/2026-11-28-falsification-probe/scorecard.md`](../benchmarks/2026-11-28-falsification-probe/scorecard.md)
  and its `scorecard.json`.

A claim that names only the metric that improved, omits a side, or quotes a
single run breaches this rule.

## Rule 2 — Evidence tags on causal and design claims

Every causal or design claim in the change carries an inline evidence tag:

- `[measured]` — backed by a committed scorecard or probe whose bytes can be
  re-hashed;
- `[derived]` — follows mechanically from a measured result or an accepted
  [ADR](../adr/README.md), with the source named;
- `[hypothesis]` — a plausible explanation that has not been measured yet.

A claim may not use confirmed, settled, proven or right-target wording until
its tag is `[measured]`. An untagged causal or design claim is read as
`[hypothesis]` and flagged. Measurement is the only upgrade path; a comment
recording a deviation is documentation, not evidence.

## Rule 3 — Termination proof for bounded work

Any bound placed on externally driven work must show the caller's termination
condition and how the bound satisfies it. A passing unit suite alone is not a
proof.

For a wrapper of a third-party incremental API, the proof is a deterministic
test with an **instrumented fake delegate**: assert the host's completion signal
and a bounded advance count, following the editor's real-view tests in
`packages/editor/tests/preview/`. ADR-0123
([`docs/adr/editor/0123-viewport-bounded-syntax-parse.md`](../adr/editor/0123-viewport-bounded-syntax-parse.md))
names the bounded frontier; the test must show that the wrapper stops at it and
that the caller's re-parse or viewport-growth signal resumes progress. Without
both assertions the bound is a spin waiting to happen, not a termination proof.

## Rule 4 — A/B comparison before environmental attribution

An anomaly is attributed to the host or environment only after an **A/B
comparison**: run the same benchmark surface with the change reverted and
compare the two paired scorecards. Record the comparison (report paths and
hashes) beside the attribution so a later agent can audit why the environment
was or was not blamed. Attribution without the reverted-side comparison is a
breach; so is blaming the host for a result that the change's own scorecard
shows as `worsened`.

## Rule 5 — Consumer suites for primitive and shared-module changes

A change to a primitive or shared module runs the affected **consumer** suites
alongside its own: preview the affected selection (`test:affected` on the
change range) or include the direct consumers by name in the bounded run.
New interface tests cover the new surface; they say nothing about breakage in
existing consumers.

Evidence: a UI migration broke the FileTreeNode and Bases picker suites that
no ticket's bounded list included — each ticket reported green on its own
list, and the push hook's affected selection caught the breakage instead.

## Rule 6 — Harness and docs claims match execution

Comments and docs describing what a tool, scenario or harness can do are
audited against what they actually execute: every claimed capability carries
its executing step in the same change, and the claim is updated or deleted in
the change that removes the step. A capability claim with no executing step
behind it is a review finding, not documentation.

Evidence: smoke-scenario comments stated that no tool could press controls by
name after the agent bridge (`ui_snapshot` / `ui_act`) had landed and could.

## Gate invariant

None of these rules edits, relaxes or renegotiates a benchmark gate, assertion,
phase, sampling rule, stat-row format or archived number. A review finding that
asks for a threshold change is out of scope and must be rejected.
