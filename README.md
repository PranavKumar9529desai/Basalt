# Basalt

A local-first Markdown workspace and knowledge graph desktop app.

## Build and install the current source

There is one path:

```sh
bun run install:local
```

It rebuilds the native addon, renderer and host in production mode, repackages
the installable tree, and installs only the tree it just produced — to
`~/.local/lib/basalt/app`, with a launcher at `~/.local/bin/basalt`. A failing
typecheck or out-of-date generated input stops the command before packaging, so
a stale renderer bundle can never be installed. Bench and debug builds are for
measurement only; they never produce an installed binary.

For quick type feedback while editing, run `bun run typecheck:fast`. It is an
advisory gate: it reports the same type errors as the authoritative compiler
from a warm cache, but it never emits and is never used to authorize a release.
The release path keeps `bun run --cwd apps/desktop typecheck` as its hard,
authoritative typecheck gate.

The gate chain and artifact layout are recorded in
[the release path conventions](docs/conventions/release-path.md); the two
typecheck roles are described in
[the typecheck gate conventions](docs/conventions/typecheck-gates.md).

## Verification

Agent changes use the bounded verification set (lint, desktop typecheck, explicit targeted test files); CI and the orchestrator own the one authoritative full suite — see [verification branches](docs/conventions/testing.md#140-verification-branches).

