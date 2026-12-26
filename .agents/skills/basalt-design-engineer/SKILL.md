---
name: basalt-design-engineer
description: "Design-engineer visual craft for Basalt UI: themes and OKLCH materiality, typography and writing voices, floating overlays (popovers, menus, dialogs, hover-peek), workspace chrome and zero-reflow drawer motion, and visual screenshot critiques. Use when designing, polishing, or reviewing any Basalt surface, theme, overlay, or animation."
---

# Basalt Design Engineer

Basalt is a local-first, Obsidian-parity desktop workspace whose visual bar is
Linear / Bear / Zed / Craft: calm architectural chrome, tactile surfaces, and
editorial typography — never a tinted Electron clone or marketing page.

## Design loop

Follow these four steps in order on every UI task:

1. **Inspect before prescribing.** Read the actual component, stylesheet, and
   token definitions, and capture a baseline `agent:screenshot` (via the
   `basalt-agent-tools` skill) when the app is running. Diagnosis must cite real
   tokens and rendered pixels, never generic CSS guesses.
2. **Apply the five craft laws below.** Every change must satisfy every law
   that touches its surface, reusing canonical `--sat-*` tokens and shared
   mounts (`basalt-ui`) instead of local overrides.
3. **Pass the machine gates.** Run `node scripts/checks/check-tokens.mjs`,
   `node scripts/checks/check-ui-contract.mjs`,
   `node scripts/checks/check-workspace-css-contract.mjs` (when touching
   workspace CSS), `cd packages/theme && bun run build:tokens` (when touching
   tokens or themes), `cd apps/desktop && bun run typecheck`, and bounded tests.
   A failing gate stops the work.
4. **Verify visually in both polarities.** Capture `agent:screenshot` on both
   `dark` (Basalt) and `paper` or `light` (Alabaster) and inspect the rendered
   images before calling the work done.

## The five craft laws

### 1. Surface polarity & elevation
- Maintain a clear three-tier depth hierarchy: **recessed chrome**
  (`--sat-surface-2`, sidedocks/ribbon/tab strip) frames the **elevated writing
  canvas** (`--sat-surface-1`), and **floating overlays** (popovers, menus,
  selects, dialogs, slash menu, hover-peek) sit higher on
  `--sat-editor-popover-bg`.
- Pair every floating overlay with `--sat-shadow-lg` or `--sat-shadow-md`
  (dark specular top rim; light two-layer contact shadow) and a `1px`
  `--sat-layout-border` hairline.

### 2. Chroma discipline & OKLCH washes
- Keep neutral surfaces and borders near-achromatic (`C ≤ 0.018` surfaces,
  `≤ 0.020` borders; enforced by `packages/theme/gates.ts`) and decoupled from
  accent hue. Reserve saturation for focus, active indicators, links, tags, and
  semantic states.
- Use the canonical wash tokens for interactive states:
  `--sat-wash-hover` (`6%`), `--sat-wash-active` (`10%`),
  `--sat-wash-accent` (`14%`), and `--sat-layout-border-subtle`.
- Mix exclusively in `oklch` (`color-mix(in oklch, ...)`). Enforced by
  `check-tokens.mjs`.

### 3. Typography & optical craft
- Basalt bundles three variable faces: `Inter Variable` (`--sat-font-sans`,
  chrome with `cv02`/`cv03`/`cv04`/`cv11` and `tabular-nums` on counts and
  readouts), `Newsreader Variable` (`--sat-font-serif`, Editorial voice), and
  `JetBrains Mono Variable` (`--sat-font-mono`, code and Drafting voice).
- Size chrome through `sat-type-*` classes or `--sat-type-*` tokens and consume
  `--sat-font-*` stacks so bundled fonts are never bypassed.
- Keep prose calm: `font-optical-sizing: auto`, `text-wrap: balance` on
  headings, `text-wrap: pretty` on paragraphs, generous space above headings
  and tighter space below (proximity to the section they introduce).

### 4. Concentric geometry & quiet restraint
- Nested interactive items inside padded overlays obey
  `R_inner = max(4px, R_outer - padding)` (`8px` shell + `4px` padding → `4px`
  items; `10px` shell + `4px` padding → `6px` items).
- Icon grids inside popovers span the full container width
  (`grid-template-columns: repeat(N, 1fr)`) with no dead right-side margin.
- Keep utilitarian desktop surfaces (empty tabs, slash menus, toolbars,
  pickers) strictly utilitarian: match Obsidian's layout ergonomics and omit
  unrequested brand marks, marketing copy, item counters, or `Close · esc`
  footers.

### 5. Zero-reflow motion
- Collapsible docks lock inner content to `--dock-width` so closing never
  squishes or reflows child text; use asymmetric timing (`220ms`
  `cubic-bezier(0.22, 1, 0.36, 1)` open; `170ms` fast exit), fade inner opacity
  before delaying `visibility: hidden` until close finishes, and suspend
  transitions with `mod-resizing` during pointer drags.
- Add an `80ms` hover-intent delay on resize sashes so casual pointer crossings
  do not flash dividers.
- Every file declaring `@keyframes` must include a
  `@media (prefers-reduced-motion: reduce)` rule (enforced by
  `check-ui-contract.mjs`).

## Reference pointers

- **Theme pipeline, 8 signature seeds, and 61-pair physics gates**:
  `packages/theme/README.md`, `packages/theme/gates.ts`
- **Vanilla UI SDK mounts and agent-legible controls**:
  `.agents/skills/basalt-ui/SKILL.md`
- **Live app probes, screenshots, and Witness video**:
  `.agents/skills/basalt-agent-tools/SKILL.md`
- **Frontend architecture, T27 decision rules, and Anti-Slop contract**:
  `docs/conventions/frontend.md`
