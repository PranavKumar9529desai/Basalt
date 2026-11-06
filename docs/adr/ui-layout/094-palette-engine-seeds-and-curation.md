# ADR-094: Palette engine — seeds, one ladder, curated catalogue

- **Status:** Accepted
- **Date:** 2026-11-06
- **Extends:** ADR-001 (SAT CSS theme tokens), ADR-093 (token indirection and contrast gates)
- **Contract:** ADR-096 (token layers and enforcement)
- **Related:** ADR-009 (prose typography), ADR-017 (editor surface typography), ADR-030 (settings)

## Context

After ADR-093 the tokens propagated correctly and every palette could be measured.
What the measurement showed was not a styling problem but a *provenance* problem:

| finding | measurement |
| --- | --- |
| palettes were hand-authored diffs | median theme pinned 46 of 314 tokens; the other ~270 inherited dark-baseline values |
| no theme met the contrast contract | 878 sub-floor role pairs across 76 themes; 0 themes clean |
| ports were mapped by index | `import-base16.ts` turned a 16-colour *terminal* palette into ~45 UI roles by slot position — `base01/02` are background shades, not a surface ramp, and `base08-0F` are ANSI hues |
| the catalogue was mostly copies | 38 of 76 themes resolved to another theme's accent family (e.g. five `obsidian-*-light` ports shared one blue within 6°) |

A palette that is authored role-by-role cannot be coherent: each author picks
their own lightness for the sidebar, their own relationship between text and
surface, their own accent brightness. Coherence is a property of the *system*,
not of 76 independent files.

## Decision

1. **A theme is a seed.** `{ hue, chroma, tint? }` plus display metadata. No theme
   file contains a colour. `palette/derive.ts` is the only function that turns a
   seed into colour; `build.ts` consumes it, and files that still carry
   `overrides` keep working through the old path.
2. **The lightness ladder is the one authored input** (`palette/ladder.ts`), with
   the same L values for every hue. Roles therefore have the same perceived
   lightness in every theme and predictable contrast — the property EDS/Tokens
   Studio rely on when they hand-set a ladder instead of generating one.
3. **Depth is a fixed order in both modes**: `canvas → chrome → raised → overlay`,
   elevation always toward the light, gated on CIE ΔL* (APCA is a text metric and
   reports ≈0 between panels that are plainly different).
4. **Chroma is budgeted, not chosen.** A Gaussian envelope over lightness plus a
   floor: surfaces keep a tint at their extremes (`#141414` dead grey → `#111419`
   blue-black), text keeps a trace of the hue, syntax stays below the accent's
   saturation.
5. **Brand colour is split in two.** `accent.primary` is solved for text contrast
   (links, active labels) and therefore desaturates on a dark canvas — an orange
   becomes peach. `accent.fill` carries the brand at full chroma for fills: tag and
   highlight mixes, selection, focus rings, blockquote borders, carets, and the
   shadcn `--primary`/`--ring` bridge. Surfaces stay near-neutral (chroma floor
   0.006 light / 0.008 dark) so hue identity belongs to the accent, not the canvas.
6. **Chromatic roles are solved, not picked.** The accent's lightness is solved to
   clear Lc 75 on the canvas (and 90 for `accent.strong`); state hues stay
   semantically anchored (success green, danger red); syntax hues keep their
   relative distances but **rotate with the seed hue**, so a warm theme reads warm.
   Without the rotation every theme shared one syntax palette and the catalogue
   collapsed into copies.
7. **Aliases are not emitted.** A generated theme overrides only the roles that
   carry a decision (`surface.*`, `text.*`, `accent.*`, `state.*`, the seven
   `editor.*` roots and `syntax.*`); headings, tags, tables, callouts and graph
   colours inherit through the chain from ADR-093.
8. **The catalogue is curated by a gate.** Two seeds within 10° of hue and 0.03 of
   chroma (or two near-grey seeds within 0.01) are the same theme; the one earlier
   in `KEEP_PRIORITY` survives. 76 → **38 themes**, all clean, no near-duplicates.
9. **base16 is reduced to an accent.** The importer keeps a scheme's `base0D` as
   hue/chroma and discards the rest — the ladder supplies the UI.

## Consequences

- Adding a theme is one JSON file with two numbers; a new identity cannot be
  incoherent by construction.
- The catalogue lost 38 near-copies (brand families that differed only by their
  hand-picked surface lightness: `tokyo-night` ×3, five `obsidian-*-light` ports,
  `catppuccin` ×3, …). A dropped family is restorable as a seed with a distinct
  hue; re-adding something merely *close* to an existing theme is deliberately
  rejected.
- `data-theme` must live on `<html>`. A custom property's computed value is
  substituted where it is declared, so a theme attribute on an inner element
  (a preview card, an iframe wrapper) leaves the aliases frozen at the root
  palette. This bit the preview harness, not the app.
- Per-theme character now lives in hue + chroma + tint. Themes can no longer
  express "my sidebar is lighter than yours" — that is a system decision, and the
  depth gate enforces it.

## Validation

- `contrast gates: 38 themes × 42 pairs — 0 below floor, 0 new, 184 thin, 38
  themes fully clean`.
- `distinctness gate: 38 themes, no near-duplicates`.
- Rendered `dark`, `light`, `gruvbox`, `catppuccin-frappe` in Chromium from the
  generated stylesheet: headings, body, links, code, syntax and selection all
  legible; each theme reads as its own hue family.
- `bun run lint`, `tsc --noEmit` and the full Vitest suite (272 files / 2,048
  tests) pass.
