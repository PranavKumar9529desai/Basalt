# Typecheck gates: advisory and authoritative

Two typechecks coexist. They are complementary, not interchangeable.

## Advisory gate — fast local/CI feedback

```sh
bun run typecheck:fast
```

`scripts/checks/typecheck-fast.mjs` runs the TypeScript compiler over the same
two desktop projects as the authoritative check (`apps/desktop/tsconfig.json`
and `apps/desktop/tsconfig.node.json`) in no-emit, incremental mode with a
persistent build-info cache under `node_modules/.cache/basalt/typecheck-fast/`.
It resolves `tsc` from each project's own workspace, so the advisory check uses
the same compiler version as the authoritative one; a root-level `tsc` of a
different version must not decide what an error is.
It reports the same diagnostic identifiers as the authoritative compiler on the
same source, exits non-zero when either project has errors, and is the check to
run while editing or in a fast CI loop. The first run seeds the cache; later
runs reuse it. Deleting the cache forces a cold advisory run.

This check is **advisory**. It is not the release gate, never emits, and does
not replace the compiler or any tooling that depends on the compiler API. A
warning or error from it is real, but passing it never authorizes a release.
When the two disagree, the authoritative compiler wins.

## Authoritative gate — release authority

```sh
bun run --cwd apps/desktop typecheck
```

This cold, full `tsc --noEmit` run is the hard gate in `bun run check:release`,
which precedes `bun run release` and `bun run install:local`. It keeps compiler
API emit and code generation authoritative. See
[the release path conventions](./release-path.md).

## Measured on this repository

Measured on this laptop (Linux, Node 26, TypeScript 5.9.3) on the desktop
renderer and node-config projects:

- Warm advisory: 16 s (cold first run: 101 s).
- Cold authoritative: 174 s (156 s renderer + 18 s node config).

The warm advisory run is about a tenth of the authoritative time here. These are
observations, not gates: no check asserts elapsed time, and the exact numbers
move with host load. The advisory check trades a cold first run for fast repeat
runs; the release gate deliberately stays cold so a stale cache can never
authorize an install.

## Verification

`bunx vitest run scripts/checks/typecheck-fast.test.ts` asserts that the
advisory checker reports the same diagnostic identifiers as the authoritative
compiler on a seeded error and on a clean project, and that the release chain
never routes through the advisory check.
