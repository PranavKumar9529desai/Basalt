---
name: implementation-end-to-end
description: "Implement a spec end to end: parallel subagents, witness smoke test, two external review rounds, final screenshot and report."
disable-model-invocation: true
argument-hint: "A spec/ticket reference, or a branch name"
---

# Implementation, end to end

One major implementation, from spec to committed, verified, reviewed hand-off. `/implement-spec` stops at the merge; this loop continues through the running app, a **bounded** external review, and a final report.

## Fixed rules

**Trigger — explicit invocation only.** This loop starts only when the user directly invokes `/implementation-end-to-end`. Discussing a spec, writing tickets, or exploring the codebase never starts it and never changes code.

**Commit discipline.** Before any edit, record `git status --porcelain` as the baseline. Implementers work in isolated worktrees off an integration branch, so pre-existing dirty paths never enter a subagent's base. Every commit in this run stages only paths this run produced; pre-existing dirty paths stay unstaged and untouched.

**Reviewer.** Default: Antigravity provider `gemini-3.8-flash`, `thought_level: high`, spawned with `delegate_task` and `role: "review"`. If the user names another reviewer, use that one instead. The reviewer reports findings only and never edits. Review runs are awaited by notification, never polled.

**Bound.** Exactly two external review rounds. The commit after round two ends the loop: no third review, no further changes.

**Completion.** Every step below ends on a checkable **Done** criterion. A failed step stops the loop — fix it in the same change and resume from there.

## The loop

### 1. Implement all code changes with maximum parallelism

Read the spec and tickets; build the task graph and its frontier. Create the integration branch from the current HEAD. For every frontier ticket, spawn a fresh implementer in its own worktree, all in parallel. Each implementer confirms its worktree is based on the integration branch (resets onto it if not), calls the `tdd` Skill at the pre-agreed seams, runs lint/typecheck/targeted tests, commits, and merges the integration tip before reporting done. Merge each finished branch back, then refill the frontier with fresh implementers. Start every subagent with a fresh context window and communicate through context pointers to the spec, tickets and commits — not duplicated prose.

**Done:** every ticket is complete on the integration branch, each resolved the way the issue tracker closes work, and each implementer's checks pass. Open or mark a PR ready only when the user explicitly asked for one.

### 2. Smoke-test the running app with the witness tools

Start the app as documented in `~/.config/opencode/agents/basalt-dev-server.md`. Run `bun run agent:doctor` (must report usable) and `bun run agent:list`; the full tool and recording contract is in `.agents/skills/basalt-agent-tools/SKILL.md` and `scripts/agent/README.md`. **Probe first, record second:** assert store/DOM truth with `bun run agent:run <probe.ts>` scripts against the app's named tools; only then, when the change involves motion, record with `bun run agent:witness --out /tmp/basalt-witness --seconds 5`. Capture the final still with `scripts/agent/screenshot.ts` at an absolute path. A failed probe stops the loop: add the missing probe in the same change, then update the catalog, README and skill together.

**Done:** `agent:doctor` reports usable, every probe passes against the running app, a witness video exists for any motion change, and a final screenshot exists at an absolute path.

### 3. Commit

Commit the verified integration branch, staging only this run's paths.

**Done:** a new commit contains exactly this run's verified work, and every pre-existing dirty path from the baseline remains unstaged and untouched.

### 4. First external review

Send the reviewer the fixed point (`git diff <base>...HEAD` plus the commit list from `git log <base>..HEAD --oneline`), a pointer to the spec, and a brief asking for findings only, under 400 words. Spawn it as described in **Reviewer**; report only, never edit.

**Done:** the reviewer is running with the fixed point, spec pointer and findings-only brief in its prompt.

### 5. Wait for the reviewer

Await completion by notification; never poll.

**Done:** the reviewer has finished and its feedback is in context.

### 6. Read the feedback and act on the correct suggestions

Understand each finding, then judge it against the spec, the ADRs, and the probe evidence: apply the correct ones, reject the wrong ones with a one-line reason recorded for the final report. Implement all accepted fixes in one fresh implementer subagent, then re-run lint/typecheck/tests and the affected probe.

**Done:** every accepted finding has a corresponding code change, every rejected finding has a one-line reason, and lint/typecheck/tests plus the affected probe pass.

### 7. Commit the updates

Commit the review fixes from step 6, staging only this run's paths.

**Done:** a new commit contains exactly the step-6 fixes, and every pre-existing dirty path remains unstaged and untouched.

### 8. Second external review

Send the same reviewer a second round that states which suggestions were implemented, using the same fixed point against the new HEAD. Same reviewer configuration and findings-only brief; report only, never edit.

**Done:** the second review is running with the implemented-changes note and the updated fixed point in its prompt.

### 9. Read the feedback again and act on the correct suggestions again

Await completion by notification. Understand and judge each finding as in step 6; implement accepted fixes in one fresh implementer subagent and re-run lint/typecheck/tests and the affected probe.

**Done:** every accepted second-round finding has a code change, every rejected finding has a one-line reason, and lint/typecheck/tests plus the affected probe pass.

### 10. Commit

Commit the second-round fixes, staging only this run's paths.

**Done:** a new commit contains exactly the step-9 fixes, and every pre-existing dirty path remains unstaged and untouched.

### 11. Worktree checkpoint

List every worktree and local branch this run created. Ask the user whether the feature is complete and whether to remove them. Remove only on an explicit yes; otherwise leave them for inspection.

**Done:** the user has answered, and cleanup either happened or was explicitly deferred.

### 12. Stop

After this final commit the loop is over. Resolve tickets the way the tracker closes work. Open or mark a PR ready only when the user explicitly asked for one. Dispatch no third review and make no further changes.

**Done:** two review rounds completed, all accepted findings committed, no review running, and no further review dispatched.

### 13. Report

Present a tight brief, not a log: what shipped; the final screenshot as an absolute-path Markdown image; the witness video link; the final commit SHA; per-round reviewer outcome (accepted and rejected with reasons); and the verification results. Then stop.

**Done:** the report is delivered with every item above, and no further action is taken.
