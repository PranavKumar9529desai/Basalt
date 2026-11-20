# ADR-093: Token indirection and contrast gates

- **Status:** Accepted
- **Date:** 2026-11-06
- **Extends:** ADR-001 (SAT CSS theme tokens), ADR-009 (prose typography), ADR-017 (editor surface typography)
- **Contract:** ADR-096 (token layers and enforcement)
- **Related:** ADR-030 (settings), ADR-050 (plugin iframe leaf)

## Context

`build.ts` resolved `{ref}` tokens **at build time** and wrote literals into
`globals.css`. A theme could override `--sat-text-primary`; every token derived
from it — `--sat-editor-heading1…6`, `--sat-editor-caret`, `--sat-tag-color`,
`--sat-table-header-color`, `--sat-frontmatter-*`, `--sat-highlight-color`,
`--sat-list-*`, `--sat-excalidraw-primary` — kept the **dark** baseline hex.

Measured on the shipped palette set (76 themes):

| symptom | scope | measured |
| --- | --- | --- |
| heading colour frozen at the dark baseline | 75 themes inherited `#f2f4f8` | 26 below the APCA minimum for a heading; 5 at **Lc 0.0** on light backgrounds |
| caret frozen at the dark accent | every theme overriding `accent.primary` | light themes painted the dark-theme orange caret |
| no palette is validated | 76 themes | 74/76 fail at least one hard contrast floor (878 pair failures across 42 declared pairs) |

The class of bug is structural: a derived token is a *copy*, so a theme is only
as correct as the author's patience. Nothing in the build could notice.

## Decision

1. **Derived tokens are emitted as CSS aliases, not copies.** A pure `{ref}`
   becomes `var(--sat-<target>)`; only literals are inlined. `@workspace/theme`
   keeps a resolved map for the Rust surface table and the gates, but the
   stylesheet carries the indirection, so an override propagates down the chain.
   `--sat-editor-heading1` is now `var(--sat-text-primary)` — the same rule
   Obsidian encodes as `--h1-color: inherit`.
2. **Aliases are also declared on `[data-theme]`.** A custom property's computed
   value is substituted where it is *declared*, so a role declared only on `:root`
   freezes to the root palette — a preview card, a split preview or any themed
   subtree would render the live theme's headings and tags, not the previewed
   theme's. `build.ts` therefore repeats the alias declarations (only the
   `var(--sat-…)` values, never the literals) in a `[data-theme]` block emitted
   *before* the per-theme blocks, so a real theme override still wins.

3. **JS readers that cross a document boundary keep working unchanged.**
   Verified in Chromium rather than assumed: `getComputedStyle(root)
   .getPropertyValue("--sat-editor-heading1")` returns the *substituted* value
   (`#222222` under a light theme), because the computed value of a custom
   property has its `var()` references resolved. The two consumers that read
   tokens from JS — the drawing export surface colour and the sandboxed plugin
   iframe theme push — therefore need no new resolver, and none was added.
4. **Two gate families run inside `build.ts` and fail the build:**
   - **Contrast** — APCA Lc for 39 declared role pairs, `minimum` (hard) and
     `preferred` (target). Headings gate against the same floors as body text.
   - **Depth** — CIE ΔL* for 3 surface steps, because APCA is a text metric and
     reports ≈0 between panels that are plainly distinguishable.
5. **Floors are calibrated against shipping products, not invented.** Obsidian
   1.14.4 dark body measures Lc 82.6 / muted 59.6 / faint 21.5; VS Code Dark+
   body 78.7 with syntax 39–82; GitHub Dark syntax 44–78. A floor above what the
   reference products achieve would reject good palettes.
6. **`contrast-baseline.json` is a ratchet, not a waiver.** Pre-existing
   sub-floor pairs are recorded so the gate could land before the palettes are
   regenerated; the build fails when a pair is new or drops below its recorded
   value. The file may only shrink.

## Consequences

- A theme that changes `text.primary` now changes every derived role with it.
  The frozen-heading defect cannot recur without editing the generator.
- Palette debt is explicit and machine-counted (`--report` writes
  `contrast-report.md` with every pair's Lc), instead of being invisible in
  review. Step 3 of the theming plan (deriving palettes from a lightness ladder)
  is what drives the 878 recorded pairs to zero.
- Dead weight removed with the same change: `--sat-palette-*` had zero consumers
  and `layout.surface*`, `state.hover`, `layout.shadow-sm` had zero references.
- `check-tokens.mjs` now also catches a `{ref}` that names a missing token: an
  undefined alias is an undefined `var()`.

## Validation

- `node packages/theme/build.ts` fails on any unrecorded sub-floor pair
  (verified by adding a deliberately bad theme: the build aborts before writing
  `globals.css`).
- `node scripts/checks/check-tokens.mjs` reports 0 undefined `--sat-*` references.
- **Chromium probe of the generated stylesheet** (not a unit test of the
  generator): with `data-theme="obsidian-things-light"`, the element carrying
  `color: var(--sat-editor-heading1)` paints `rgb(34,34,34)` and the same token
  reads back `#222222` — the chain resolves, and JS readers see literals.
  `--sat-editor-caret` follows the theme accent (`#086ddd`) instead of the dark
  baseline orange.
- Heading floor failures across the palette set: 26 → 1 (the survivor,
  `tokyo-night-moon`, is a theme-data defect recorded in the baseline and fixed
  by the palette engine).
