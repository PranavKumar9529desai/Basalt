# Scratch probes

Exploratory scripts that do not yet belong to the agent tool layer live in one
shared, untracked store outside every worktree:

```text
~/.local/share/basalt/scratch/PranavKumar9529desai-Basalt/
  <session>/
```

Use scratch only when a scenario cannot be triggered through an existing agent
tool. The agent tool layer remains the first choice; a check that becomes
durable proof still becomes an agent tool or scenario in the same change.

## Session folders

Create one folder per session:

```text
<UTC yyyymmdd-hhmm>-<task-slug>-<random>/
```

Put the throwaway scripts and any useful output inside that folder. No
manifest, status, helper command, or required notes. The store is shared across
worktrees, so merging a branch or removing a worktree does not remove it.

## Rules

- Never commit scratch files or copy them into a tracked script unchanged.
- Never store credentials, cookies, browser profiles, tokens, personal vault
  content, or private screenshots. Local and ignored does not mean safe to
  expose.
- A later fresh agent, started by the user, reviews the accumulated folders and
  decides what, if anything, to keep. The session that wrote a probe does not
  promote it.
- Promotion is a normal tracked change into `scripts/agent`, `scripts/bench`,
  or `scripts/parity`, and must satisfy that destination's contract.

Instance markers and logs are different: they stay worktree-local under
`.basalt/instances` (see `agent-runtime-modes.md`).
