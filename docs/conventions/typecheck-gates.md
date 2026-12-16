# Typecheck gates

The typechecker is **`tsrs`**, the Rust port of the TypeScript compiler, pinned
at the workspace root (`tsrs@7.1.0-rc.5`, tracking TypeScript 7.1.1-rc).
`typescript` stays installed because editors and tooling that consume the JS
compiler API still need it; typechecking does not use it.

## Commands

```sh
bun run --cwd apps/desktop typecheck    # renderer + node config, the release gate
bun run --cwd packages/ui typecheck
bun run --cwd packages/utils typecheck
bun run --cwd apps/docs-web typecheck
```

`bun run --cwd apps/desktop typecheck` runs `tsrs --noEmit` on
`apps/desktop/tsconfig.json` and `apps/desktop/tsconfig.node.json`. It is the
hard gate in `bun run check:release`, which precedes `bun run release` and
`bun run install:local`. See [the release path conventions](./release-path.md).

## Cross-checking

`tsrs` is a release candidate. When one of its diagnostics looks wrong, check
the same project with the JavaScript compiler that is still installed:

```sh
bunx tsc --noEmit -p apps/desktop/tsconfig.json
```

If the two disagree, treat it as a `tsrs` parity bug and file it upstream
rather than suppressing the diagnostic locally.

## Measured on this repository

Measured on this laptop (Linux) on the desktop renderer and node-config
projects:

- `tsrs` 7.1.0-rc.5: ~2 s.
- `tsc` 7.0.2 (Go native): ~6 s.
- `tsc` 5.8.3 (the previous gate): ~101 s.

These are observations, not gates: no check asserts elapsed time, and the exact
numbers move with host load.
