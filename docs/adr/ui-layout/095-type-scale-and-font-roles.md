# ADR-095: Type scale and font roles

- **Status:** Accepted
- **Date:** 2026-11-06
- **Extends:** ADR-009 (prose typography), ADR-017 (editor surface typography), ADR-001 (SAT tokens)
- **Contract:** ADR-096 (token layers and enforcement)
- **Related:** ADR-093 (token indirection), ADR-094 (palette engine)

## Context

Colour became a system (ADR-093/094); type had not. Measured before this change:

| symptom | measurement |
| --- | --- |
| no closed scale | **226 literal font sizes** — 188 `text-[Npx]` utilities across 12 distinct values (8, 9, 10, 10.5, 11, 11.5, 12, 13, 14, 15, 20 px) plus 33 inline `fontSize` and 5 stylesheet declarations |
| no UI type tokens | only `--sat-editor-font-size` (prose) and `--sat-chrome-tab-font-size` existed |
| two names for one face | `--sat-font-editor` (component role, never used outside one CSS rule) and `--sat-font-prose` (set by settings, only honoured by PDF export) |
| the text-font setting did nothing in the editor | `.cm-content` inherited the UI stack from `:root`, so choosing a prose face changed exports only |

The pattern is the colour problem in another dimension: every component picked
its own size, so there was no ladder to review, no way to tighten the chrome
globally, and no lint could tell a considered 12px from an accident.

## Decision

1. **Roles, not sizes.** Chrome text is expressed as a role (`sat-type-compact`),
   not a pixel value: each role pairs a size with its tracking, because CSS cannot
   attach letter-spacing to a font-size token. The token is the fallback channel
   for style objects (CM6 themes, canvas overlays); the class is the normal one.
   Prose keeps its `--sat-editor-*` role family.

2. **One closed scale**, authored in `tokens/base.json`:

   | role / token | size | tracking | used for |
   | --- | --- | --- | --- |
   | `micro` | 10px | +0.3px | micro labels, badge counts |
   | `label` | 11px | +0.25px | dense chrome, status bar |
   | `compact` | 12px | +0.15px | tree rows, tab labels |
   | `body` | 13px | 0 | menus, buttons, default chrome |
   | `title` | 15px | −0.1px | settings headings, dialog titles |
   | `display` | 20px | −0.25px | empty states, hero titles |

   Tracking follows the size: small type needs air, large type needs tightening
   (Carbon ships +0.32px at 12px; Google Fonts' "track carefully or not at all").

   Prose keeps its own base (`--sat-editor-font-size: 16px`): reading text is sized
   by the measure/leading pair (700px ≈ 88 characters, Butterick's 45–90 band), not
   by the chrome ladder.

3. **Leading is a token too**: `--sat-type-leading-tight` (1.3),
   `--sat-type-leading-normal` (1.5), `--sat-type-leading-prose` (1.6). Editor
   heading leading stays in `--sat-editor-h*-line-height`, which now references the
   scale instead of repeating numbers.

4. **One text face.** `--sat-font-prose` is the only prose role; `--sat-font-editor`
   is deleted. `.cm-content` (and the wikilink preview body) use
   `var(--sat-font-prose)`, so the Appearance text-font setting finally reaches the
   editor. Chrome keeps `--sat-font-sans`, code keeps `--sat-font-mono`.

5. **Prose quality is part of the type system**, not per-component polish:
   `text-wrap: pretty` on prose lines, `balance` on h1–h3, `font-synthesis: none`
   (no faux bold at 13px), `tab-size: 2` on code, `tabular-nums` on tables, and
   `text-underline-offset` on links. The three parallel heading scales that existed
   — editor, callout body, hover preview — now all read
   `--sat-editor-h1..h6-size/-weight/-letter-spacing`.

6. **The scale is machine-enforced** by `basalt/no-adhoc-font-size`, which fails
   `bun run lint` on `text-[13px]`, `fontSize: "13px"` and template-literal
   equivalents; `scripts/checks/check-tokens.mjs` fails on a literal `font-size:` in a
   source stylesheet. A new size means adding a rung with a stated use case.

## Consequences

- 226 literals → 0. Sizes are reviewable in one table, and a chrome-density change
  is now a one-line edit.
- Five outlier values moved by ≤1px to reach a rung (8/9/10.5 → 10, 11.5 → 11,
  14 → 15, 0.8rem → 13).
- A component can no longer express "14px" — deliberately. If a surface genuinely
  needs a new rung, it earns a token and a documented use.
- Copy that used `text-[0.8rem]` now follows the chrome ladder instead of the root
  font size, which removes a class of "looks fine at default zoom only" bugs.

## Validation

- `bun run lint` clean; a probe file with all three shapes —
  `className="text-[13px]"`, `style={{ fontSize: "12px" }}`, `style={{ fontSize: 14 }}`
  — produces exactly 3 `basalt(no-adhoc-font-size)` errors.
- `check-tokens` fails on a literal `font-size:` in a stylesheet (the generated
  `globals.css` is excluded: it holds token definitions, not usages).
- **Chromium measurement of the rendered specimen**, not a reading of the CSS:
  `micro=10px/0.3px`, `label=11px/0.25px`, `compact=12px/0.15px`,
  `body=13px/normal`, `title=15px/-0.1px`, `display=20px/-0.25px`; prose line
  height 25.6px (16 × 1.6); h1 25.888px (16 × 1.618) at leading 1.2; table
  `font-variant-numeric: tabular-nums`; paragraph `text-wrap: pretty`.
- `tsc --noEmit` clean; full Vitest suite passes.
