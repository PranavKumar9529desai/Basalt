---
name: implementation-end-to-end
description: "Implement a spec end to end: parallel subagents, witness smoke test, ponytail-review then two code-review rounds, final reconciliation, screenshot and report."
disable-model-invocation: true
argument-hint: "A spec/ticket reference, or a branch name"
---

# Implementation, end to end

One major implementation, from spec to committed, verified, reviewed hand-off. `/implement-spec` stops at the merge; this loop continues through the running app, a **bounded** external review, and a final report.

## Fixed rules

**Trigger — explicit invocation only.** This loop starts only when the user directly invokes `/implementation-end-to-end`. Discussing a spec, writing tickets, or exploring the codebase never starts it and never changes code.

**Commit discipline.** Before any edit, record `git status --porcelain` as the baseline. Implementers work in isolated worktrees off an integration branch, so pre-existing dirty paths never enter a subagent's base. Every commit in this run stages only paths this run produced; pre-existing dirty paths stay unstaged and untouched.

**Harness & model selection.** Call `orchestrator_capabilities` once before spawning any `delegate_task`. When the user specifies a harness/provider, model, or reasoning tier for **implementation** or **review** (for example, *"OpenCode harness with a free model at high variant for implementation, Gemini 4 Hydrogen for review"*), resolve the exact `providerInstanceId`, `model`, and `options` from `orchestrator_capabilities` and pass them via `target` on `delegate_task` (`isolation: "worktree"` for implementers; `role: "review"` for reviewers). If a requested provider or model is unavailable or disabled, report the constraint from `orchestrator_capabilities` and stop rather than substituting silently.

**Reviewer.** Default when unspecified: Antigravity provider `gemini-3.8-flash`, `thought_level: high`, spawned with `delegate_task` and `role: "review"`. There are three rounds: round 1 uses the `ponytail-review` brief, rounds 2 and 3 use the `code-review` brief. Reviewers report only and never edit. No reviewer is ever told what the implementer did. Review runs are awaited by notification, never polled.

**Reviewer preflight.** Every reviewer brief opens with the reviewed head, dependency state and full-suite assertions defined in `.agents/skills/code-review/SKILL.md` §4, before any finding. A stale or unbootstrapped worktree is reported as a worktree-state observation, never as a repository violation.

**Bound.** Exactly three external review rounds: one `ponytail-review`, then two `code-review`. The commit after round three ends the loop: no fourth review, no further changes.

**Completion.** Every step below ends on a checkable **Done** criterion. A failed step stops the loop — fix it in the same change and resume from there.

## The loop

### 1. Implement all code changes with maximum parallelism

Read the spec and tickets; build the task graph and its frontier. Create the integration branch from the current HEAD. For every frontier ticket, spawn a fresh implementer in its own worktree, all in parallel. Each implementer confirms its worktree is based on the integration branch (resets onto it if not), calls the `tdd` Skill at the pre-agreed seams, runs lint/typecheck/targeted tests, commits, and merges the integration tip before reporting done. Merge each finished branch back, then refill the frontier with fresh implementers. Start every subagent with a fresh context window and communicate through context pointers to the spec, tickets and commits — not duplicated prose.

**Done:** every ticket is complete on the integration branch, each resolved the way the issue tracker closes work, and each implementer's checks pass. Open or mark a PR ready only when the user explicitly asked for one.

### 2. Smoke-test the running app with the witness tools

Launch an isolated dev instance with `bun run agent:dev` (see `docs/conventions/agent-runtime-modes.md` for `--id`, vault-isolation, and multi-instance flags; each instance gets its own reflinked vault and dynamic ports). Run `bun run agent:doctor` (must report usable; pass `--instance <id>` when multiple instances are active) and `bun run agent:list`; the full tool and recording contract is in `.agents/skills/basalt-agent-tools/SKILL.md` and `scripts/agent/README.md`. **Probe first, record second:** assert store/DOM truth with `bun run agent:run <probe.ts>` scripts against the app's named tools; only then, when the change involves motion, record with `bun run agent:witness --out /tmp/basalt-witness --seconds 5`. Capture the final still with `scripts/agent/screenshot.ts` at an absolute path. A failed probe stops the loop: add the missing probe in the same change, then update the catalog, README and skill together.

**Done:** `agent:doctor` reports usable, every probe passes against the running app, a witness video exists for any motion change, and a final screenshot exists at an absolute path.

### 3. Commit

Commit the verified integration branch, staging only this run's paths.

**Done:** a new commit contains exactly this run's verified work, and every pre-existing dirty path from the baseline remains unstaged and untouched.

### 4. First external review — ponytail-review

Send the reviewer the fixed point (`git diff <base>...HEAD` plus the commit list from `git log <base>..HEAD --oneline`), a pointer to the spec, and the `ponytail-review` brief: findings only, one line per finding (`location: <tag> <what>. <replacement>.`), tags `delete|stdlib|native|yagni|shrink`, ending with `net: -<N> lines possible.` Add two lines to the brief: "Leave anything the spec requires; if unsure whether a deletion is spec-mandated, keep it." and "Open with the reviewer preflight assertions (reviewed head, dependency state, full-suite status) before any finding." Spawn as described in **Reviewer**; report only, never edit. The reviewer never sees implementer output.

**Done:** the reviewer is running with the fixed point, spec pointer, findings-only brief, spec-mandated caveat and preflight assertions in its prompt.

### 5. Wait for the reviewer

Await completion by notification; never poll.

**Done:** the reviewer has finished and its feedback is in context.

### 6. Read the feedback and act on the correct suggestions

Understand each finding, then judge it against the spec, the ADRs, and the probe evidence: apply the correct ones, reject the wrong ones with a one-line reason recorded for the final report. Implement all accepted fixes in one fresh implementer subagent, then re-run lint/typecheck/tests and the affected probe.

**Done:** every accepted finding has a corresponding code change, every rejected finding has a one-line reason, and lint/typecheck/tests plus the affected probe pass.

### 7. Commit the updates

Commit the review fixes from step 6, staging only this run's paths.

**Done:** a new commit contains exactly the step-6 fixes, and every pre-existing dirty path remains unstaged and untouched.

### 8. Second external review — code-review

Send the reviewer the fixed point (`git diff <base>...HEAD` plus the commit list from `git log <base>..HEAD --oneline`), a pointer to the spec, the list of standards-source files, and the `code-review` brief: both axes, findings only, under 400 words per axis. Standards covers documented standards plus the Fowler smell baseline; Spec covers missing/partial requirements, scope creep, and wrong implementations, each quoting the spec line. The Standards axis reads `docs/conventions/review-standards.md` and cites it by path and rule number for every performance-claim breach; no review rule changes a benchmark gate, assertion, phase, sampling rule or archived number. Add the reviewer preflight assertion line from §4 of the `code-review` brief. Input is only the fixed point, commit list, spec and standards files — no hint about what was deleted in round 1 or applied in step 6. Spawn as described in **Reviewer**; report only, never edit.

**Done:** the second review is running with the fixed point, spec pointer, standards files, review-standards document and findings-only brief in its prompt, with preflight assertions and no implementer report in it.

### 9. Wait for the reviewer

Await completion by notification; never poll.

**Done:** the reviewer has finished and its feedback is in context.

### 10. Read the feedback again and act on the correct suggestions again

Understand each finding, then judge it against the spec, the ADRs, and the probe evidence: apply the correct ones, reject the wrong ones with a one-line reason recorded for the final report. Implement all accepted fixes in one fresh implementer subagent, then re-run lint/typecheck/tests and the affected probe.

**Done:** every accepted finding has a corresponding code change, every rejected finding has a one-line reason, and lint/typecheck/tests plus the affected probe pass.

### 11. Commit

Commit the second-round fixes, staging only this run's paths.

**Done:** a new commit contains exactly the step-10 fixes, and every pre-existing dirty path remains unstaged and untouched.

### 12. Third external review — verify round-two findings

Send the same reviewer a third round with the updated fixed point (`git diff <base>...HEAD` against the new HEAD) and the complete list of round-two findings. Brief: "Open with the reviewer preflight assertions (reviewed head, dependency state, full-suite status) before any verdict. For each finding below, report `resolved`, `not-resolved`, or `partial` with `file:line` evidence from the current diff. Then report any new Standards or Spec issue introduced by the fixes; cite `docs/conventions/review-standards.md` by path and rule number for a performance-claim breach. Findings only, under 400 words." Hand it only the findings and the bytes — never tell it the implementer claims the findings are fixed.

**Done:** the third review is running with the round-two list, updated fixed point and preflight assertions, and no implementer claim in its prompt.

### 13. Wait for the reviewer

Await completion by notification; never poll.

**Done:** the reviewer has finished and its verdicts are in context.

### 14. Reconcile every round-two finding

Orchestrator step, no reviewer. For each round-two finding, record one of:

- `applied` — with the commit SHA and `file:line` in the current HEAD;
- `rejected` — with the one-line reason from step 10.

Verify against the bytes (`git show` / `git diff`), not against implementer reports. Cross-check round-three verdicts: any `not-resolved` or `partial` finding, any new round-three issue, or any round-two finding with no status goes back to one fresh implementer subagent, followed by lint/typecheck/tests, the affected probe, and a commit. Reconcile again after that pass; dispatch no fourth review.

**Done:** every round-two finding has `applied` (commit + `file:line`) or `rejected` (reason), every round-three finding is either resolved or recorded as rejected with a reason, all checks pass, and no finding remains open.

### 15. Worktree checkpoint

List every worktree and local branch this run created. Ask the user whether the feature is complete and whether to remove them. Remove only on an explicit yes; otherwise leave them for inspection.

**Done:** the user has answered, and cleanup either happened or was explicitly deferred.

### 16. Stop

After this final commit the loop is over. Stop any dev instance started by this run (`bun run agent:dev --stop`). Resolve tickets the way the tracker closes work. Open or mark a PR ready only when the user explicitly asked for one. Dispatch no fourth review and make no further changes.

**Done:** three review rounds completed (one ponytail-review, two code-review), all accepted findings committed, no review running, and no fourth review dispatched.

### 17. Report

Present a tight brief, not a log: what shipped; the final screenshot as an absolute-path Markdown image; the witness video link; the final commit SHA; per-round reviewer outcome for all three rounds (accepted and rejected with reasons); the final reconciliation tally; and the verification results. Then stop.

**Done:** the report is delivered with every item above, and no further action is taken.
