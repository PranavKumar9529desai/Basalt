# Agent Runtime Modes & Dev Instances

How Basalt distinguishes development, agent, and production instances, and how coding agents drive isolated dev sessions.

## 1. Runtime Modes

Basalt operates in one of three runtime modes:

| Mode | Entry Point | CDP Port | Single-Instance Scope | Agent Tools | Data / Vault Isolation |
| --- | --- | --- | --- | --- | --- |
| `packaged` | Built app binary | Absent (security invariant) | Host OS (`~/.config/basalt`) | Absent (`state === "absent"`) | Host real vault (`~/.local/share/com.basalt.desktop`) |
| `dev` | `bun run dev` | `9222` (default) | Default dev `userData` | Present | Host dev vault |
| `agent` | `bun run agent:dev` | Dynamic ephemeral port | Scoped to instance ID | Present | Isolated reflink clone (`~/.local/share/basalt-dev/<id>/vault`) |

## 2. Dev Instances (`bun run agent:dev`)

A **dev instance** is a self-describing, detached process group (Vite + Electron + Rust core) provisioned with its own storage and port allocations.

```bash
bun run agent:dev                          # detached dev instance in current worktree
bun run agent:dev --id my-feature          # explicit instance id
bun run agent:dev --empty-vault            # start with an empty test vault
bun run agent:dev --source-vault /path/to  # custom source vault to clone
bun run agent:dev --foreground             # run attached in current terminal
bun run agent:dev --status                 # view active and stale instances
bun run agent:dev --stop                   # clean shutdown of active instance
bun run agent:dev --stop --force           # stop even with uncommitted changes
bun run agent:dev --stop --keep            # preserve runtime directory after shutdown
bun run agent:dev --prune                  # clean stale markers and orphaned runtimes
```

### Isolation Guarantees
- **Reflink clone**: The source vault is copied to `~/.local/share/basalt-dev/<id>/vault` using `cp -a --reflink=auto`. Edits in dev instances never touch the user's real vault.
- **Port isolation**: Free Vite and CDP ports are allocated dynamically at startup (`BASALT_STRICT_NEW_VITE=1` prevents silent collisions).
- **Process group**: Spawned in a dedicated process group (`-pgid`), logging to `<worktree>/.basalt/instances/<id>.log`.

Scratch probes are separate from instance state: markers and logs remain
worktree-local under `.basalt/instances`, while exploratory scripts go to the
shared scratch store described in [`scratch.md`](./scratch.md).

## 3. Tool Auto-Discovery

All `agent:*` tools (`agent:doctor`, `agent:list`, `agent:call`, `agent:run`, `agent:profile`, `agent:witness`) resolve their CDP target automatically:
1. `--port <N>` or `BASALT_CDP_PORT` (explicit port override).
2. `--instance <id>` or `BASALT_INSTANCE_ID` (explicit instance binding).
3. Sole active marker in `<worktree>/.basalt/instances/<id>.json`.
4. If multiple active instances exist, commands fail loudly requesting `--instance <id>`.
5. Fallback to `9222` only when no markers exist.

## 4. "Doctor First" Workflow

Always run `bun run agent:doctor` before driving the app:
- `usable`: Tools are ready to call.
- `app not reachable`: Run `bun run agent:dev` (or `bun run dev`).
- `packaged instance running without CDP`: Close the packaged desktop app or launch an isolated dev instance with `bun run agent:dev`.
- `registry absent`: Running a non-dev build without agent tools.
