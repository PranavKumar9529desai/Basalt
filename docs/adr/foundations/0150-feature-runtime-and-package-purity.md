# ADR-0150: Feature Runtime Contract and Package Purity

- Status: accepted
- Date: 2026-12-24
- Cost claims: no
- Spec: issue #599
- Amends: ADR-0005, ADR-0011, ADR-0038, ADR-0077
- Related: ADR-0149, ADR-0151

## Context

Single-barrel feature modules mixed boot-safe TypeScript with React views and
heavy vendor subgraphs, including CodeMirror, xyflow, Excalidraw, Mermaid, and
`@ui-sdk/react`. Vite's entry preload gate then forced 53 `no-deep-feature-imports`
lint suppressions, file-level disables, and negative-lookahead chunk regexes.
Leaf packages also leaked React transitively: `@workspace/utils` exported React
hooks beside `DisposableStore`; `@workspace/commands` imported icons through a
React barrel; `@workspace/keybindings` re-exported React hooks;
`@workspace/views` mixed contracts and preview React components; and the
renderer idle-prefetched React preview chunks after boot.

## Decision

### Dependency direction

```
packages/utils · packages/theme · packages/platform · packages/commands · packages/keybindings
        |
        v
packages/app-api        pure contracts + pure domain classes (ADR-0149)
        |
        +--> packages/ui  pure main entry + explicit React subpaths
        |
        v
features/<name>/
  types.ts              type-only cross-feature contracts
  runtime.ts            boot-safe pure TS; no React, heavy vendors, or import-time side effects
  index.ts              lazy UI views only; no runtime re-exports
        |
        v
shared/                 cross-feature imperative wiring (no React in runtime layers)
        |
        v
app-shell/              main.ts, BasaltHost/VaultRuntime wiring, imperative chrome, registrations
```

Dependencies point downward only and stay acyclic. `packages/` never imports
`apps/`; features never import `shared/`, `app-shell/`, or each other except
type-only `types.ts`.

### Pure leaf packages

- `@workspace/utils` has a pure core entry (including the single signal
  primitive and `DisposableStore` with no React import) and a separate React
  hooks entry.
- `@workspace/commands` and `@workspace/keybindings` expose pure services and
  separate React entries. Command/keybinding services are instantiable
  factories owned by `BasaltHost`.
- `@workspace/icons` is a new pure package owning icon glyph data, icon-name
  resolution, and DOM SVG creation. React `Icon` stays in `@workspace/ui` and
  imports the pure package. Commands, editor, and workspace never pull React
  through an icon barrel.
- `@workspace/ui` stays one package with a pure main barrel and explicit React
  component subpaths until Stage 4 removes first-party React. Pure subpath and
  barrel checks protect the entry graph; at Stage 4 React and React adapters
  leave first-party packages except the quarantined escape root and vendor
  islands.
- `@workspace/views` is a temporary migration package only; no new consumers,
  deleted in Stage 4.

### Two entrypoints per feature

- `features/<name>/runtime.ts` is boot-safe pure TS: explicit descriptor and
  activation function, pure controllers, registrations, and helpers. It has no
  React/JSX, no heavy vendor imports, and no import-time side effects. The host
  registers feature runtimes explicitly instead of running side-effect boots.
- `features/<name>/index.ts` is the lazy UI entry: view/modal components and
  factories only. It re-exports nothing from `runtime.ts`.
- `features/<name>/types.ts` holds type-only cross-feature contracts.

This removes the 53 `no-deep-feature-imports` suppressions and the
negative-lookahead feature chunk regexes; only explicit vendor groups remain.

### Mechanical gates

Active from Stage 1 completion (`#620`):

- `scripts/checks/check-pure-leaf-graph.mjs` checks all 15 pure leaf entries
  (`app-api`, `platform`, `theme`, `utils`, `commands`, `keybindings`, `icons`,
  `views`, `ui` main barrel) reach zero React/TSX modules.
- `scripts/checks/check-feature-entrypoints.mjs` enforces the two-entrypoint
  feature contract, pure runtime graphs, isolated lazy barrels, zero
  `no-deep-feature-imports` suppressions, and vendor-only chunk groups.
- `packages/app-api/scripts/check-dependency-direction.mjs` (`check:app-api-deps`)
  enforces `app-api` forbidden edges.
- `scripts/checks/check-suppressions.mjs` enforces reasoned suppressions, a
  shrink-only per-file/total ledger (`suppressions.ledger.json`), and bans
  file-level/block disables in runtime layers.

Active from Stage 2 integration gate (`#626`):

- `apps/desktop/vite/plugins.ts` (`assertCleanEntryPreload`) + `chunkGraph.ts`
  (`findEagerClosureViolations`) + `chunks.test.ts` reject `react`,
  `react-dom`, `scheduler`, `@ui-sdk/react` module IDs and React/Zustand/heavy
  vendor chunk prefixes anywhere in the entry static closure; `manualChunks.ts`
  isolates pure `ui-sdk-core` from `@ui-sdk/react` bands, `zustand-vendor` from
  pure `app-shared`, and `packages/utils/src/{react,useDebouncedValue,useDisposables,eventListener}.ts`
  out of `app-shared`.

Continuing gates for Stages 3–4:

- `basalt/no-react-in-runtime-layers` covers `main.ts`, host, `packages/app-api`,
  `shared`, `app-shell` runtime/chrome, and `features/*/runtime.ts`.
- `check-context-docs`/plugin-completeness keeps exported architecture rules
  configured.
- Preview chunks are never prefetched on boot.

## Verification

- Build-graph test proves entry/eager chunks contain zero React modules and
  booting markdown + file explorer requests no React/vendor chunk.
- Two-entrypoint imports replace deep-import suppressions with zero new
  bypasses.
- Unit tests cover pure package exports and ensure `app-api` violates none of
  its forbidden dependency edges.
