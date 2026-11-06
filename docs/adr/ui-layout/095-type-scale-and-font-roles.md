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

1. **One closed scale**, authored in `tokens/base.json`:

   | token | size | used for |
   | --- | --- | --- |
   | `--sat-type-xs` | 10px | micro labels, badge counts |
   | `--sat-type-sm` | 11px | dense chrome, status bar |
   | `--sat-type-md` | 12px | tree rows, tab labels |
   | `--sat-type-lg` | 13px | menus, buttons, default chrome |
   | `--sat-type-xl` | 15px | settings headings, large rows |
   | `--sat-type-display` | 20px | empty states, hero titles |

   Prose keeps its own base (`--sat-editor-font-size: 16px`): reading text is sized
   by the measure/leading pair (700px ≈ 88 characters, Butterick's 45–90 band), not
   by the chrome ladder.

2. **Leading is a token too**: `--sat-type-leading-tight` (1.3),
   `--sat-type-leading-normal` (1.5), `--sat-type-leading-prose` (1.6). Editor
   heading leading stays in `--sat-editor-h*-line-height`, which now references the
   scale instead of repeating numbers.

3. **One text face.** `--sat-font-prose` is the only prose role; `--sat-font-editor`
   is deleted. `.cm-content` (and the wikilink preview body) use
   `var(--sat-font-prose)`, so the Appearance text-font setting finally reaches the
   editor. Chrome keeps `--sat-font-sans`, code keeps `--sat-font-mono`.

4. **The scale is machine-enforced** by `basalt/no-adhoc-font-size`, which fails
   `bun run lint` on `text-[13px]`, `fontSize: "13px"` and template-literal
   equivalents; `scripts/check-tokens.mjs` fails on a literal `font-size:` in a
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

- `bun run lint` clean, including the new rule; injecting `text-[13px]` into a
  renderer file fails with
  `basalt(no-adhoc-font-size): Ad-hoc font size. Use the type scale…`.
- `tsc --noEmit` clean; full Vitest suite passes.
- `check-tokens: 276 tokens defined, 0 undefined references, 0 dead tokens, 0
  literal colours in derived layers`.
