---
sidebar_position: 5
---

# Styling and Design Tokens

Binding rules are in [`CONVENTIONS.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/CONVENTIONS.md) §5 and the
interactive/agent primitive rules are in `docs/conventions/frontend.md`; the
always-loaded map is [`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md) §6.

## Tokens and typography

- All colors come from `--sat-*` tokens (families: `--sat-surface-*`,
  `--sat-text-*`, `--sat-accent-*`, `--sat-layout-*`, `--sat-state-*`,
  `--sat-editor-*`); no palette classes or raw hex in app/feature code.
- Type uses `sat-type-*` chrome role classes and `--sat-editor-*` prose roles.
  The scale lives in `packages/theme/tokens/base.json` and
  `packages/ui/src/styles/typography.css`; components do not define ad-hoc pixel
  sizes (`check-tokens.mjs` checks stylesheet literals and token references).
- Tailwind is for layout/spacing only; colors go through token utilities.

## Component seam

- First-party controls use the framework-free vanilla primitive mounts under
  `packages/ui/src/components/ui/vanilla-primitive/`, backed by pinned
  `@ui-sdk/core` part bindings. apps/features must never import `@ui-sdk/*` or
  `@radix-ui/*` directly; there are no first-party React adapters.
- Imperative DOM surfaces use `vanilla-primitive/` and the semantic icon helpers
  (`@workspace/ui/components/icons`) rather than React or hand-drawn SVG.
- `packages/ui` primitives are presentational: props in, DOM out, no host
  runtime/IPC/business state. Reuse existing mounts and surfaces
  (`mountVanillaButton`, `mountVanillaInput`, `mountVanillaDialog`,
  `mountVanillaMenu`, `mountVanillaSelect`, `mountVanillaTooltip`,
  `mountVanillaToggle`, `mountVanillaSegmentedControl`, prompt/palette/file-picker
  surfaces) before adding a new control; add missing mounts in `packages/ui`
  with README updates and agent-legibility tests.
- Keep primitive agent surfaces intact (`data-agent-*`, documented descriptors);
  see the `basalt-ui` skill, `packages/ui/README.md`, and the colocated
  `vanilla-primitive/` tests.

## Themes

Themes switch `--sat-*` token values at the document root without reloading or
re-rendering component trees. `localStorage["basalt.theme"]` is only a pre-paint
cache; persisted theme/settings state is owned by `config.json`/`WorkspaceDb`
via `app.settings` (`ARCHITECTURE.md` §7).
