---
title: "Styling and Design Tokens"
description: "The design-token pipeline: OKLCH theme seeds, generated --sat-* tokens, contrast gates and the frontend styling contract."
section: architecture
archetype: architecture
order: 5
group: "Architecture"
---
Binding rules are in
[`CONVENTIONS.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/CONVENTIONS.md)
§5, examples and rationale in
[`docs/conventions/frontend.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/conventions/frontend.md),
and the token/theme package contract in
[`packages/theme/README.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/packages/theme/README.md).
The UI seam is defined by ADR-001, ADR-009, ADR-0136, and ADR-0151.

## Token layers

`packages/theme/tokens/` has three JSON layers, compiled by
`packages/theme/build.ts`:

| Layer | File | Purpose |
| --- | --- | --- |
| Base | `base.json` | Raw values — palette hexes, px sizes, font stacks, radius/spacing/shadow. |
| Semantic | `semantic.json` | Named roles describing intent — surfaces, text tiers, accents, states, editor roles, washes. |
| Component | `component.json` | Context-specific roles — layout chrome, editor, graph, drawing, syntax, controls. |

`build.ts` emits `--sat-*` custom properties into
`packages/ui/src/styles/globals.css`, a generated theme manifest into
`packages/theme/themes/manifest.ts`, and the Rust host surface table into
`crates/basalt-napi/src/core/theme_surfaces_generated.rs`. Derived tokens are
emitted as `var(--sat-*)` aliases rather than copied values, so a theme override
flows through every derived role (ADR-001).

- **Allowed raw values:** palette hexes and literal scales live only in
  `packages/theme/tokens/base.json` (emitted as base `--sat-palette-*` and scale
  variables) and in theme derivation code. Derived `semantic.json` /
  `component.json` may only reference tokens or `var()`; literal colours there
  fail `check-tokens.mjs`.
- **Application code:** colors come only from `--sat-*` tokens in the families
  `--sat-surface-*`, `--sat-text-*`, `--sat-accent-*`, `--sat-border-*`,
  `--sat-state-*`, `--sat-focus-*`, `--sat-editor-*`, `--sat-layout-*`,
  `--sat-graph-*`, `--sat-excalidraw-*`, `--sat-syntax-*`, and
  `--sat-control-*`. Components do not consume raw palette values directly, use
  palette utility classes (`bg-blue-600`), write raw hex (`bg-[#…]`), or bypass
  the tokens.
- **Tailwind** is for layout and spacing only; colors go through token
  utilities. Color mixing uses `color-mix(in oklch, …)` or the `--sat-wash-*`
  tokens, never `srgb`.
- **Floating surfaces** (popovers, menus, dialogs, hover-peeks) use the
  `--sat-editor-popover-*` surface/text tokens and `--sat-shadow-*` tokens, not
  recessed `surface-2` or raw Tailwind shadow utilities (`check-ui-contract`).

`check-tokens.mjs` runs in `bun run lint` and verifies that every referenced
token resolves, no tokens are dead, derived layers contain no literal colors,
and stylesheets size type only through `--sat-type-*` / `--sat-font-*` tokens or
role classes. It fails the build on violations.

## Typography roles

Chrome type states what the text **is**, not a pixel size. Role classes live in
`packages/ui/src/styles/typography.css` and pair sizes and tracking from
`packages/theme/tokens/base.json` (ADR-009):

| Role | Size | Tracking | Typical use |
| --- | --- | --- | --- |
| `sat-type-micro` | 10px | +0.3px | palette rows, badge counts, property icons/labels |
| `sat-type-label` | 11px | +0.25px | section headers, metadata, helper text |
| `sat-type-compact` | 12px | +0.15px | property rows, dialog body, secondary menu rows |
| `sat-type-body` | 13px | 0 | file-tree rows, tab labels, menus, buttons |
| `sat-type-title` | 15px | −0.1px | settings section titles, dialog titles |
| `sat-type-display` | 20px | −0.25px | empty states |

Prose uses separate editor roles: `--sat-editor-font-size` (16px),
`--sat-type-leading-prose` (1.6), `--sat-editor-readable-width` (700px),
`--sat-editor-h1` through `--sat-editor-h6-size`, and `--sat-font-prose`.
Components and stylesheets do not declare ad-hoc pixel sizes or tracking
(`basalt/no-adhoc-font-size`, `check-tokens.mjs`); line height stays with the
chrome component, while prose leading is the token above.

## Component and layer rules

- **First-party packages `@workspace/ui`** are pure, non-React, presentational
  primitives and DOM bindings: props in, DOM out, no host runtime, IPC, or
  business state. Native controls mount through
  `packages/ui/src/components/ui/vanilla-primitive/` over pinned
  `@ui-sdk/core`; each adapter has `.agent.test.ts` parity and one private
  renderer adapter owns vendor renderer imports.
- **Never import `@ui-sdk/*` or `@radix-ui/*`** from `apps/` or `features/`
  (lint `basalt/no-ui-sdk-imports-in-apps`); the only exception is the agent
  bridge import of `@ui-sdk/core/agent`. Use the `@workspace/ui` mounts for
  buttons, inputs, dialogs, menus, selects, tooltips, toggles, segmented
  controls, prompts, and pickers. Raw buttons/inputs and `title=` tooltips are
  banned. Keep agent descriptors (`data-agent-*`) intact when composing
  controls.
- **React is quarantined** to `apps/desktop/src/renderer/app-shell/vendorEscapeRoot.tsx`
  for the Excalidraw drawing and XYFlow canvas vendor islands. First-party code
  is pure Vanilla TS and signals; there are no first-party React adapters, and
  `.tsx`/`.jsx` is banned under first-party `packages/ui/src` and renderer
  paths outside those exact vendor islands (`check-ui-contract.mjs`).
- **Workspace chrome** (`features/workspace/styles/workspace.css` and the
  imperative workspace/DnD modules) follows the same contract: `--sat-*` tokens
  and `sat-type-*` roles only, no inline colors or pixel font sizes, and no
  Obsidian variable names (`check-workspace-css-contract.mjs`).
- **No palette duplication:** tokens have one source (`packages/theme/tokens/`)
  and generated outputs are never hand-edited. `packages/ui` stays free of
  React and host dependencies (`check-package-dependencies.mjs`,
  `check-pure-leaf-graph.mjs`).

## Theme engine and gates

A theme is a seed, not a palette. `packages/theme/palette/ladder.ts` defines the
lightness ladder and chroma budgets, `palette/oklch.ts` implements hex ↔ OKLCH
conversion and gamut mapping, and `palette/derive.ts` turns a seed
(`hue`, `chroma`, plus optional surface hue/chroma, tint, profile, lightness,
and syntax warmth adjustments) into token overrides. Accent lightness is solved
against its APCA floor rather than picked by hand.

Shipped themes are JSON seed files discovered from
`packages/theme/themes/*.json` at build time (`themes-archive/` holds archived
ports that are not loaded). The build generates one `[data-theme="<id>"]` block
per theme; switching themes changes the `data-theme` attribute on `<html>`
without remounting views. `localStorage["basalt.theme"]` is only a pre-paint
cache; persisted theme state is owned by `config.json` / `WorkspaceDb` through
`app.settings` (ADR-0152).

Before writing CSS, `build.ts` runs:

- **Contrast gates** in `packages/theme/gates.ts` using APCA Lc (not WCAG
  2.x), with hard `minimum` floors and `preferred` targets across body,
  secondary, muted, faint, headings, accent, popover, code/syntax, states,
  quotes, tables, frontmatter, tags, lists, highlights, and graph roles.
  Headings are gated against the editor background so a theme cannot ship a
  heading color the body contrast does not allow.
- **Depth gates** measuring CIE `|ΔL*|` between surface tiers (at least 2.5
  for `surface.2` over `surface.1`, and 2.0 for `surface.3` over `surface.2` and
  `popoverBg` over `surface.2`).
- **Chroma ceilings, distinctness, and hygiene:** neutral surfaces stay within
  chroma ceilings, a theme may not duplicate another theme's identity, and
  dead or literal tokens fail the build. A shrink-only
  `contrast-baseline.json` ledger tolerates only previously recorded
  sub-floor pairs; any new or worsened pair fails the build.

