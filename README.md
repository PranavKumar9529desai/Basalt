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

The gate chain and artifact layout are recorded in
[the release path conventions](docs/conventions/release-path.md).

## Verification

Agent changes use the bounded verification set (lint, desktop typecheck, explicit targeted test files); CI and the orchestrator own the one authoritative full suite — see [verification branches](docs/conventions/testing.md#140-verification-branches).
