# Architecture Enforcement Gates

> Lazy reference for [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §9. Stage history
> and the deletion ledger live in [`history.md`](./history.md).

Active final gates in `bun run lint` / `package.json`:

- `scripts/checks/check-pure-leaf-graph.mjs` (13 pure entries zero-React graph
  check)
- `packages/app-api/scripts/check-dependency-direction.mjs`
  (`check:app-api-deps`)
- `scripts/checks/check-feature-entrypoints.mjs` (pure runtime graphs, isolated
  lazy barrels, zero deep-feature-import suppressions, vendor-only chunk groups)
- `scripts/checks/check-suppressions.mjs` +
  `scripts/checks/suppressions.ledger.json` (reasoned suppressions, shrink-only
  ratchet, file-level disables banned in runtime layers)
- `scripts/checks/check-rust-write-lane.mjs` (raw `std::fs` note mutation ban
  outside lane/choke)
- `scripts/checks/check-settings-contract.mjs` (static schema/defaults/keys
  integrity + conditional Rust clean-diff), `check:settings-schema`,
  `check:settings-migration` (TS + Rust schema & no-loss migration tests in
  `check:types`/`check:release`)
- `scripts/checks/check-asset-marks.mjs` (brand SVG marks stay vector-only, no
  embedded raster `<image>` or `data:image/` payloads)
- `scripts/checks/check-ui-contract.mjs` (deleted legacy modules absent
  including `vendorEscapeRoot.tsx`, `InputClearButton` importer allowlist,
  reduced-motion & floating-surface checks, `.tsx`/`.jsx` banned under
  first-party `packages/ui/src` and across all renderer source (zero JSX files),
  React import allowlisted strictly to `features/drawing/excalidrawMount.ts`,
  removed legacy service-locator/bridge symbol ban, `scheduler` in banned React
  imports)
- `scripts/checks/check-tokens.mjs` (color/typography tokens, no literal
  colors or ad-hoc pixel sizes in derived layers)
- `scripts/checks/check-package-dependencies.mjs` (first-party packages and
  desktop manifest free of banned React/Zustand/router/legacy-views deps and
  removed React exports)
- `scripts/checks/check-runtime-globals.mjs` (`window.__basalt*` /
  `globalThis.__basalt*` confinement: allowlist is
  `shared/dev/hostDevBridge.ts` (the bridge), the one-shot `__basaltStart`
  early-IPC handoff in `index.html`, `main.ts`, and
  `shared/benchmarks/tti/marks.ts`, and the dev-only graph parity harness
  `features/graph/parity/harness.ts`)
- `scripts/checks/check-workspace-css-contract.mjs` +
  `scripts/checks/check-workspace-barrel-surface.mjs` (workspace containment/CSS
  and 38-export curated barrel gates)
- `apps/desktop/vite/plugins.ts` (`assertCleanEntryPreload`) +
  `apps/desktop/vite/chunkGraph.ts` (`findEagerClosureViolations`) +
  `apps/desktop/vite/chunks.test.ts` (zero-React eager-chunk gate: rejects
  `react`/`react-dom`/`scheduler`/`@ui-sdk/react` module IDs and
  React/Zustand/heavy vendor chunk prefixes across the full entry static
  closure; splits pure `ui-sdk-core` from vendor bands; `HostDevBridge` swaps to
  `shared/dev/noopDevBridge.ts` in stock prod builds so zero `__basalt*`
  literals ship)
- `check:command-ids`, `check:command-icons`, `check:api-surface`,
  `check:agent-docs`, `check:asset-formats`, `check:types`, `verify:wasm`
