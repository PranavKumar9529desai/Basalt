# Spec worktree cleanup

This is the canonical cleanup runbook for orchestrators running multiple implementer worktrees for one spec or integration branch.

Individual implementers never remove sibling worktrees. The orchestrator owns the final merged sweep.

## Record before deletion

When a child worktree is created, record:

- worktree path;
- branch name;
- ticket/spec ID;
- integration branch and tip SHA;
- T3 thread/task ID, when applicable.

T3 directory names are UUIDs and do not identify the owning spec. Never delete `~/.t3/worktrees/Basalt/t3-*` by glob or age alone.

## Remove only eligible child worktrees

A child worktree is eligible when all are true:

1. No agent turn, shell command, dev instance, or test process is still running in it.
2. Its tracked and non-ignored working-tree changes are clean.
3. Its branch is an ancestor of the spec integration branch.
4. It belongs to this run's recorded worktree list.

Generated `target/`, `node_modules/`, and `.basalt/` contents are ignored build/runtime artifacts, not user work.

Keep and report a worktree when it has:

- dirty or untracked source files;
- unmerged commits;
- a lock whose T3 thread or run is still active;
- an unknown owner or missing run record;
- the integration checkout itself, until the spec branch/PR is merged or the user explicitly asks to remove it.

## Commands

```bash
git worktree list --porcelain
git -C "$wt" status --porcelain=v1 --untracked-files=all
git merge-base --is-ancestor "$branch" "$integration"

git worktree remove "$wt"
# If removal fails only because of ignored build artifacts or a stale lock,
# rerun with --force after the status and ancestry checks above pass.
git worktree remove --force "$wt"

# Safe after the ancestry check, even if the integration branch is not checked out:
git branch -D "$branch"
git worktree prune
```

Do not use `--force` to discard source changes or unmerged commits. If Git metadata is broken, remove the directory only after recording its path and branch, then run `git worktree prune`.

## T3 notes

T3 thread history can remain after its worktree is removed, but that thread can no longer run commands in the deleted checkout. If T3's UI offers worktree cleanup/removal, prefer that surface; otherwise use the Git commands above.

The final spec report must list every removed worktree/branch/SHA and every retained worktree with its reason.
