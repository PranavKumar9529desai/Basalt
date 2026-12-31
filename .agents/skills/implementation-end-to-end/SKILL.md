---
name: implementation-end-to-end
description: "Implement a spec end to end: parallel subagents under a bounded verification budget and a finish watchdog, an ordered recovery ladder, witness smoke test, ponytail-review then two code-review rounds, final reconciliation, screenshot and report."
disable-model-invocation: true
argument-hint: "A spec/ticket reference, or a branch name"
---

# Implementation, end to end

One major implementation, from spec to committed, verified, reviewed hand-off. `/implement-spec` stops at the merge; this loop continues through the running app, a **bounded** external review, and a final report.

This brief is the single owner of the run contract: delegation, finish watchdog, recovery ladder, merge gate, completion criteria, the one serial full suite, and the stop step. Verification branches are defined in `docs/conventions/testing.md` §14.0. The generic per-implementer finish contract lives once in `AGENTS.md` §13; a delegated prompt carries only ticket-specific facts (owned paths, read-only paths, integration base, seam) and points at that section and this brief — never a second copy of the rules.

## Fixed rules

**Trigger — explicit invocation only.** This loop starts only when the user directly invokes `/implementation-end-to-end`. Discussing a spec, writing tickets, or exploring the codebase never starts it and never changes code.

**Size the loop to the change.** Documentation/config-only work or a single small file is done directly in the current worktree: bounded checks only, no delegation, no watchdog, no review rounds, no witness/screenshot. State which path was chosen in the final report. The full loop below is for multi-file code changes.

**Commit discipline.** Before any edit, record `git status --porcelain` as the baseline. Implementers work in isolated worktrees off an integration branch, so pre-existing dirty paths never enter a subagent's base. Every commit in this run stages only paths this run produced; pre-existing dirty paths stay unstaged and untouched.

**Harness & model selection.** Call `orchestrator_capabilities` once before spawning any `delegate_task`. When the user specifies a harness/provider, model, or reasoning tier for **implementation** or **review** (for example, *"OpenCode harness with a free model at high variant for implementation, Gemini 4 Hydrogen for review"*), resolve the exact `providerInstanceId`, `model`, and `options` from `orchestrator_capabilities` and pass them via `target` on `delegate_task` (`isolation: "worktree"` for implementers; `role: "review"` for reviewers). If a requested provider or model is unavailable or disabled, report the constraint from `orchestrator_capabilities` and stop rather than substituting silently.

**Reviewer.** Default when unspecified: Antigravity provider `gemini-3.8-flash`, `thought_level: high`, spawned with `delegate_task` and `role: "review"`. There are three rounds: round 1 uses the `ponytail-review` brief, rounds 2 and 3 use the `code-review` brief. Reviewers report only and never edit. No reviewer is ever told what the implementer did. Review runs are awaited by notification, never polled.

**Reviewer preflight.** Every reviewer brief opens with the reviewed head, dependency state and full-suite assertions defined in `.agents/skills/code-review/SKILL.md` §4, before any finding. A stale or unbootstrapped worktree is reported as a worktree-state observation, never as a repository violation.

**Bound.** Exactly three external review rounds: one `ponytail-review`, then two `code-review`. The commit after round three ends the loop: no fourth review, no further changes.

**Completion.** Every step below ends on a checkable **Done** criterion. A failed step stops the loop — fix it in the same change and resume from there. Every Done is answerable yes/no from bytes, signals, or a written report — never from an agent's claim that it is done.

**Verification budget.** Implementers run the bounded verification set; CI and the orchestrator own the one authoritative full suite — defined in `docs/conventions/testing.md` §14.0. Heavy builds, Rust checks and the concurrency-sensitive editor preview suites stay with the orchestrator's serial pass; a flaky preview suite is reported once with its location, never retried across turns. Step 2 holds the orchestrator's single serial run; no second full suite is started.

**Watchdog lifecycle.** One interval automation (every 20 minutes) is created at the start of step 1 and is the only poller in the run. Its state carries task ids, escalation deadlines, and escalation stage. Each tick emits **at most one alert per tick** to the orchestrator: a short line naming the child task, the exact harness signal (a finished turn with a live background command attached), and the single next action from the recovery ladder. Record the automation id at creation; delete it with `automation.delete` at the final stop step (step 16) so no stale alert follows a later run.

**Recovery ladder.** On an alert, act in this fixed order and stop at the first rung that resolves the child:
1. **Answer a pending question** — a child waiting on input is not stuck; answer it before anything else.
2. **Steer live work** — if the turn is still running, send a mid-turn steer (`t3_thread_send`) pointing back to the finish contract.
3. **Send a fresh turn to a completed child** — steering a finished turn fails; open a fresh turn on that child with the same contract pointer.
4. **Take over a clean committed worktree** — if the child stays silent, take over its worktree only when it is clean and fully committed; otherwise record the state in `Obstruction` and do not invent a commit.

The escalation clock is fixed and short: steer at 2 minutes, fresh turn at 5 minutes, takeover at 10 minutes from the child's first alert. Delegates are stopped by **task cancellation** (`task_cancel`), never by interrupting their thread (`t3_thread_interrupt`). One child and one signal per alert.

**Merge gate.** A completion is mergeable only when its final turn carries all four report fields — `SHA`, `Base`, `Checks`, `Obstruction` — each non-placeholder: `SHA` is a full commit sha present in the branch, `Base` equals the integration tip at merge time, `Checks` names the commands actually run with pass/fail and the explicit test files, and `Obstruction` is `none` or one line. A child missing any field is not mergeable regardless of apparent status. On a conflict, apply the deterministic rule: **keep the integration hunk, reapply only the implementer's additive hunk, re-run the bounded verification set, re-check the four report fields, then commit.** A conflict crossing an ownership boundary is not resolved locally; it goes into `Obstruction` for the orchestrator.

## The loop

### 1. Implement all code changes with maximum parallelism

Create the integration branch from the current HEAD, then create the finish watchdog automation with its state and record its id. Read the spec and tickets; build the task graph and its frontier. For every frontier ticket, spawn a fresh implementer in its own worktree, all in parallel. Each delegated prompt carries only ticket-specific facts (owned paths, read-only paths, integration base, seam) and points at `AGENTS.md` §13 and this brief. Each implementer confirms its worktree is based on the integration branch (resets onto it if not), calls the `tdd` Skill at the pre-agreed seams, runs only the bounded verification set, commits, merges the integration tip by the deterministic conflict rule, and ends the same turn with all four report fields. Never end a turn with a running command: wait for it or stop it and report what is already known. The orchestrator awaits by notification and acts on watchdog alerts through the recovery ladder; it never polls children itself. Merge a finished branch back only after the merge gate passes, then refill the frontier with fresh implementers. Start every subagent with a fresh context window and communicate through context pointers to the spec, tickets and commits — not duplicated prose.

**Done:** every ticket is complete on the integration branch, each resolved the way the issue tracker closes work; every merged child had all four report fields with `SHA` present in the branch and `Base` equal to the tip at merge time; the watchdog is active with one recorded automation id; and no implementer turn was left with a running command. Open or mark a PR ready only when the user explicitly asked for one.

### 2. Verify the integration (orchestrator only)

After the implementer frontier is empty and merges settle, run **exactly one serial full suite** with the explicit opt-in — `bun run test:full --opt-in` (or `BASALT_FULL_SUITE_OPT_IN=1`); CI uses `bun run test`. The command runs under `scripts/with-limits.sh`. No implementer runs it and no second full suite is started; its result is the authoritative verification report.

Then run the **live watchdog probe** with the same probe-first discipline as the app tools: deliberately strand a background command on a completed-looking child turn (a child that ends its turn with a still-running long command), wait for one watchdog tick, and assert **one alert** naming that child and the exact harness signal for a finished turn with live background work — neither zero alerts nor a stream. Stop the stranded task with `task_cancel` and assert no further alert is emitted for it. A failed probe stops the loop: add or fix the probe tooling in the same change, update the catalog/README/skill contract, and re-run the probe before continuing.

Finally, smoke-test the running app with the witness tools. Launch an isolated dev instance with `bun run agent:dev` (see `docs/conventions/agent-runtime-modes.md` for `--id`, vault-isolation, and multi-instance flags; each instance gets its own reflinked vault and dynamic ports). Run `bun run agent:doctor` (must report usable; pass `--instance <id>` when multiple instances are active) and `bun run agent:list`; the full tool and recording contract is in `.agents/skills/basalt-agent-tools/SKILL.md` and `scripts/agent/README.md`. **Probe first, record second:** assert store/DOM truth with `bun run agent:run <probe.ts>` scripts against the app's named tools; only then, when the change involves motion, record with `bun run agent:witness --out /tmp/basalt-witness --seconds 5`. Capture the final still with `scripts/agent/screenshot.ts` at an absolute path. A failed probe stops the loop: add the missing probe in the same change, then update the catalog, README and skill together.

**Done:** the one serial full suite has been recorded as the authoritative verification report; the live watchdog probe produced exactly one alert naming the child and the signal, and no repeat after the stranded task was cancelled; `agent:doctor` reports usable; every probe passes against the running app; a witness video exists for any motion change; and a final screenshot exists at an absolute path.

### 3. Commit

Commit the verified integration branch, staging only this run's paths.

**Done:** a new commit contains exactly this run's verified work, and every pre-existing dirty path from the baseline remains unstaged and untouched.

### 4. First external review — ponytail-review

Send the reviewer the fixed point (`git diff <base>...HEAD` plus the commit list from `git log <base>..HEAD --oneline`), a pointer to the spec, and the `ponytail-review` brief: findings only, one line per finding (`location: <tag> <what>. <replacement>.`), tags `delete|stdlib|native|yagni|shrink`, ending with `net: -<N> lines possible.` Add two lines to the brief: "Leave anything the spec requires; if unsure whether a deletion is spec-mandated, keep it." and "Open with the reviewer preflight assertions (reviewed head, dependency state, full-suite status) before any finding." Spawn as described in **Reviewer**; report only, never edit. The reviewer never sees implementer output.

**Done:** the reviewer is running with the fixed point, spec pointer, findings-only brief, spec-mandated caveat and preflight assertions in its prompt.

### 5. Wait for the reviewer

Await completion by notification; never poll. Watchdog alerts during the wait are handled by the recovery ladder; awaiting stays notification-based, never child polling.

**Done:** the reviewer has finished and its feedback is in context.

### 6. Read the feedback and act on the correct suggestions

Understand each finding, then judge it against the spec, the ADRs, and the probe evidence: apply the correct ones, reject the wrong ones with a one-line reason recorded for the final report. Implement all accepted fixes in one fresh implementer subagent, then re-run the bounded verification set (lint, typecheck, targeted tests) and the affected probe.

**Done:** every accepted finding has a corresponding code change, every rejected finding has a one-line reason, and the bounded verification set (lint, typecheck, targeted tests) plus the affected probe pass.

### 7. Commit the updates

Commit the review fixes from step 6, staging only this run's paths.

**Done:** a new commit contains exactly the step-6 fixes, and every pre-existing dirty path remains unstaged and untouched.

### 8. Second external review — code-review

Send the reviewer the fixed point (`git diff <base>...HEAD` plus the commit list from `git log <base>..HEAD --oneline`), a pointer to the spec, the list of standards-source files, and the `code-review` brief: both axes, findings only, under 400 words per axis. Standards covers documented standards plus the Fowler smell baseline; Spec covers missing/partial requirements, scope creep, and wrong implementations, each quoting the spec line. The Standards axis reads `docs/conventions/review-standards.md` and cites it by path and rule number for every performance-claim breach; no review rule changes a benchmark gate, assertion, phase, sampling rule or archived number. Add the reviewer preflight assertion line from §4 of the `code-review` brief. Input is only the fixed point, commit list, spec and standards files — no hint about what was deleted in round 1 or applied in step 6. Spawn as described in **Reviewer**; report only, never edit.

**Done:** the second review is running with the fixed point, spec pointer, standards files, review-standards document and findings-only brief in its prompt, with preflight assertions and no implementer report in it.

### 9. Wait for the reviewer

Await completion by notification; never poll. Watchdog alerts during the wait are handled by the recovery ladder; awaiting stays notification-based, never child polling.

**Done:** the reviewer has finished and its feedback is in context.

### 10. Read the feedback again and act on the correct suggestions again

Understand each finding, then judge it against the spec, the ADRs, and the probe evidence: apply the correct ones, reject the wrong ones with a one-line reason recorded for the final report. Implement all accepted fixes in one fresh implementer subagent, then re-run the bounded verification set (lint, typecheck, targeted tests) and the affected probe.

**Done:** every accepted finding has a corresponding code change, every rejected finding has a one-line reason, and the bounded verification set (lint, typecheck, targeted tests) plus the affected probe pass.

### 11. Commit

Commit the second-round fixes, staging only this run's paths.

**Done:** a new commit contains exactly the step-10 fixes, and every pre-existing dirty path remains unstaged and untouched.

### 12. Third external review — verify round-two findings

Send the same reviewer a third round with the updated fixed point (`git diff <base>...HEAD` against the new HEAD) and the complete list of round-two findings. Brief: "Open with the reviewer preflight assertions (reviewed head, dependency state, full-suite status) before any verdict. For each finding below, report `resolved`, `not-resolved`, or `partial` with `file:line` evidence from the current diff. Then report any new Standards or Spec issue introduced by the fixes; cite `docs/conventions/review-standards.md` by path and rule number for a performance-claim breach. Findings only, under 400 words." Hand it only the findings and the bytes — never tell it the implementer claims the findings are fixed.

**Done:** the third review is running with the round-two list, updated fixed point and preflight assertions, and no implementer claim in its prompt.

### 13. Wait for the reviewer

Await completion by notification; never poll. Watchdog alerts during the wait are handled by the recovery ladder; awaiting stays notification-based, never child polling.

**Done:** the reviewer has finished and its verdicts are in context.

### 14. Reconcile every round-two finding

Orchestrator step, no reviewer. For each round-two finding, record one of:

- `applied` — with the commit SHA and `file:line` in the current HEAD;
- `rejected` — with the one-line reason from step 10.

Verify against the bytes (`git show` / `git diff`), not against implementer reports. Cross-check round-three verdicts: any `not-resolved` or `partial` finding, any new round-three issue, or any round-two finding with no status goes back to one fresh implementer subagent, followed by the bounded verification set (lint, typecheck, targeted tests), the affected probe, and a commit. Reconcile again after that pass; dispatch no fourth review.

**Done:** every round-two finding has `applied` (commit + `file:line`) or `rejected` (reason), every round-three finding is either resolved or recorded as rejected with a reason, all checks pass, and no finding remains open.

### 15. Worktree checkpoint

Run the final merged sweep in [`docs/agents/worktree-cleanup.md`](../../../docs/agents/worktree-cleanup.md). List every worktree and local branch this run created. Remove recorded child worktrees/branches that are clean and merged into the integration branch; keep and report dirty, locked, unmerged, or unknown worktrees. Ask before removing the integration checkout or any retained worktree.

**Done:** every eligible child worktree was removed or explicitly retained with a reason, and the final report lists removed path/branch/SHA plus retained paths/reasons.

### 16. Stop

After this final commit the loop is over. Delete the finish watchdog automation with `automation.delete` using the recorded id — this is the final stop step, and no alert may survive the run. Stop any dev instance started by this run (`bun run agent:dev --stop`). Cancel any delegate still alive with `task_cancel`. Resolve tickets the way the tracker closes work. Open or mark a PR ready only when the user explicitly asked for one. Dispatch no fourth review and make no further changes.

**Done:** three review rounds completed (one ponytail-review, two code-review), all accepted findings committed, no review running, no fourth review dispatched, the watchdog automation deleted with no further alert, and every delegate either completed with four fields or cancelled.

### 17. Report

Present a tight brief, not a log: what shipped; the final screenshot as an absolute-path Markdown image; the witness video link; the final commit SHA; per-round reviewer outcome for all three rounds (accepted and rejected with reasons); the final reconciliation tally; and the verification results. Then stop.

**Done:** the report is delivered with every item above, and no further action is taken.
