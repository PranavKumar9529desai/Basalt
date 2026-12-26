# Canonical release path

One command produces the installed binary:

```sh
bun run install:local
```

It is the only documented build/install workflow. It calls `bun run release`,
which runs `bun run check:release` first and only then the production build and
packaging chain. Every other build or package script is an implementation detail
of that chain: no workflow installs from one.

## Gate chain (`bun run check:release`)

1. `bun run --cwd apps/desktop typecheck` — authoritative TypeScript check. A
   failure stops the release before a renderer bundle is written. The faster
   advisory check in local loops is described in
   [the typecheck gate conventions](./typecheck-gates.md) and never replaces
   this gate.
2. `bun run check:command-ids` — regenerates `command-ids.generated.ts` from
   `commands.json` and fails on a diff.
3. `bun run check:asset-formats` — regenerates `asset-formats.generated.ts` from
   its Rust source of truth and fails on a diff.
4. `bun run check:settings-schema` — checks that the generated TypeScript
   settings schema matches the Rust `SettingsSchema` source of truth.
5. `bun run check:settings-migration` — runs the TypeScript and Rust settings
   scope/import migration tests for lossless conversion.
6. `bun run verify:wasm` — loads the committed frontmatter WASM artifact and
   verifies its alloc/parse/read ABI, subpath/outline probes, and link rules.
7. `bun run check:api-surface` — checks the generated host-command surface
   against the canonical endpoint tables.

Gates run before any build step. A failing gate exits non-zero, packaging never
runs, and the installer never sees a stale tree.

## Production build and package

`bun run release` builds the addon in release mode, builds the renderer (its
typecheck and `check-docs --bundle` gate are mandatory), builds the host in
production mode with the bench flag folded off, and runs electron-builder. The
tree at `apps/desktop/dist-packages/linux-unpacked` is the one the local
installer copies. A bench or debug build is never used to produce an installed
binary, so dev commands and instrumentation stay out of stock production.

## Install

`scripts/build/install-local.sh` deletes any previous unpacked tree first, then
calls `bun run release`, verifies the tree exists, and copies exactly that tree
to `~/.local/lib/basalt/app` with a launcher at `~/.local/bin/basalt`. The
unpacked tree is the default and only local target. There is no `--build` or
`--appimage` flag and no alternative installer path.

## Verification

- After a source edit, run `bun run install:local` and launch the installed
  binary: the edit must be present.
- Make a generated input stale (for example, edit `commands.json` without
  regenerating) and confirm `bun run release` fails before packaging.
- `bunx vitest run scripts/checks/release-path.test.ts` asserts the command
  chain, installer flow and docs stay on this path.
