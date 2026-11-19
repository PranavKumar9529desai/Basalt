---
name: dual-review
description: >
  Use when the user says "run the code review", "review this change", "review
  the last commit", "review my PR", or asks to review a branch in this repo.
  Runs the code-review skill (Standards + Spec) and the ponytail review as two
  SEPARATE Beam Free subagents, then adjudicates every finding against the code
  before acting. Never applies a finding just because a reviewer said it.
---

# Dual review — code review + ponytail, two Beam Free children

"Run the code review" in this repo means **both** axes, in **two separate
subagents**, on **Beam Free**, then one adjudication pass by the parent. The
parent fixes only findings it has confirmed in the code; the rest are rejected
with a one-line reason.

## 1. Pin the fixed point

- Default: the change under discussion — the last commit (`<sha>^ <sha>`) when
  the user means "the last change"; `git merge-base <base> HEAD...HEAD` when a
  branch is named.
- Resolve it (`git rev-parse`), confirm the diff is non-empty, and collect the
  changed-file list. Pass the exact `git diff` range to both children.
- Find the spec: the user's own brief in the thread, a path they named, or a
  feature doc. If there is genuinely no spec, say so; the spec axis then
  reports "no spec available" and only standards + ponytail run.

## 2. Spawn exactly two children

Use `delegate_task` (T3 MCP). Do **not** use the native `task` tool's
`reviewer` type: it is pinned to a provider that answers 403 TOS in this
environment. Do not use `t3_thread_launch` — these are children, not threads.

Both children, identical target:

```json
{
  "role": "review",
  "isolation": "shared",
  "mode": "async",
  "target": {
    "providerInstanceId": "omp-alt",
    "model": "opencode-go/beam-free",
    "options": [{ "id": "thinking", "value": "auto" }, { "id": "mode", "value": "default" }]
  }
}
```

Why this route: `opencode` / `opencode/beam-free` uses an expired OpenCode API
key; `omp-alt` / `opencode-go/beam-free` is the same Beam Free model and works
(probed 2026-11-15). If it ever fails, try `omp-alt` / `opencode-zen/beam-free`
once, then report the model as unavailable — never silently swap models, and
never fall back to the native reviewer type.

Each child starts blank: the brief must carry the repo path, the diff command,
the changed files, the standards/spec sources, "report only — change no files,
run no mutating git", and its output shape.

**Child A — code review (both axes in one brief).**
1. Standards: `AGENTS.md`, `CONVENTIONS.md`, `docs/conventions/*.md`; state
   machine-enforced rules are already green (`bun run lint`), so skip them. Add
   the Fowler smell baseline (Mysterious Name, Duplicated Code, Feature Envy,
   Data Clumps, Primitive Obsession, Repeated Switches, Shotgun Surgery,
   Divergent Change, Speculative Generality, Message Chains, Middle Man,
   Refused Bequest) as judgement calls only; a documented repo standard wins.
2. Spec: compare the implementation line by line against the spec; report
   missing/partial requirements, scope creep, and requirements that look
   implemented but are wrong. Quote the spec line per finding.
3. Under 400 words, end with per-axis counts.

**Child B — ponytail review (full method).**
Order of importance: correct, safe, holds under load, tested, fast, lean. Trace
the real flow, read the callers of every changed signature, and require a
concrete input or situation for every finding ("no case, no finding"). Output
exactly: `What this change does:` in 2-3 sentences, then **Must fix** /
**Should fix** / **Nice to have** groups, numbered across all groups, each with
**What this is** / **Problem** / **Fix** / **If we skip it**, then `Verdict:`,
`Lean: -N lines possible.`, and `Not checked:` if something mattered.

## 3. Wait for both — then adjudicate

**🚫 Both children MUST complete before any adjudication or code change.**
After spawning, end the turn and wait. The first report landing is not a
signal to start fixing: a fix changes the tree the second child is still
reading, so its report describes a state that no longer exists and its
findings arrive pre-stale (this exact failure produced duplicate and
already-fixed findings). If one child fails, retry it once per §2; only after
both are complete (or one is confirmed unavailable) does the gate open.

If the user asks for a re-review after fixes, both children run again as new
`delegate_task` calls against the current tree — never resume the old ones
with `t3_thread_send`.

For **every** finding, before touching code:

1. Open the cited lines in the current tree. A reviewer's line numbers may
   predate a fix commit; check whether the finding still reproduces.
2. Decide with evidence: **accept** (state the mechanism and the concrete
   failing input), or **reject** (one line: why it is wrong, already fixed, a
   deliberate recorded decision, or a rule only tooling may own).
3. Never apply a finding because a reviewer "is a reviewer". Never apply a
   style preference that contradicts a documented convention or a machine rule.
4. A deviation the user approved before coding is not a finding; say so once.

## 4. Apply

- One follow-up commit for the accepted findings, no trailers, staging only
  this change's files (never `git add -A`).
- Add a regression test for every accepted *bug*; for structural findings, the
  existing suite is the guard.
- Re-run the narrow checks once: package `tsc`, the package test suite,
  `bun run lint`, and app typecheck when app files changed.
- Report accepted vs rejected side by side, with the reason for each rejection.

## Traps this loop already paid for

- A still-capture of a CDP screenshot shows the previous layout unless you wait
  two animation frames after the state change.
- `editor_move` (agent tool) can now rewrite a note (Enter, Backspace/Delete,
  `+ = - 0`); point it at a scratch note, not the user's.
- Reviews that run against an uncommitted tree describe that tree, not the
  commit under review — say which one was reviewed.
