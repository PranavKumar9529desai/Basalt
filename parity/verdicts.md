# Verdicts

Generated data lives in `diff.md`. This file records the decision for every row
that is not already a `match` or a `theme-choice`, and why.

Rule: a row is only "fixed" when our side changed; a row is only "kept" when the
reason is written down. Nothing stays undecided.

## Real differences (verdict `differs`)

| Row                   | Reference                                                                   | Ours                              | Decision      | Why                                                                                                                                                                                                                                  |
| --------------------- | --------------------------------------------------------------------------- | --------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--font-ui-smaller`   | 12px                                                                        | 11px (`--sat-type-label`)         | **decide**    | Our type scale runs 10/11/12/13/15/20. Their UI-smallest is 12px. This is the one row where we are _smaller than the reference_ on a text step — worth a look for readability of secondary UI text (tab labels, gutter, status bar). |
| `--inline-title-size` | 1.618em                                                                     | 2em (`--sat-editor-title-size`)   | **keep-ours** | Our note title is deliberately larger; the inline title is the page's primary heading and we do not render a separate H1 above it.                                                                                                   |
| `--font-monospace`    | `'??', '??', ui-monospace, Cascadia Mono, Roboto Mono, DejaVu Sans Mono, …` | `JetBrains Mono, ui-monospace, …` | **keep-ours** | We ship JetBrains Mono as the bundled mono face; the reference's first two slots are user-override placeholders.                                                                                                                     |
| `--font-text`         | includes `Google Sans Flex`, `Inter Variable`                               | `Inter`                           | **keep-ours** | Same family, different packaging; we do not ship the variable build.                                                                                                                                                                 |

## Gaps (verdict `missing`)

| Row                           | Reference value                                | What it means here                                               | Decision                                                                                                  |
| ----------------------------- | ---------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `--size-4-2`                  | 8px                                            | no spacing step                                                  | **add** — the single largest source of hardcoded literals (63 inline `px`/`rem` found in the editor tree) |
| `--size-4-3`                  | 12px                                           | no spacing step                                                  | **add**                                                                                                   |
| `--size-4-4`                  | 16px                                           | no spacing step; reference uses it as the code-block start inset | **add** — our code block hardcodes `16px`                                                                 |
| `--size-4-5`                  | 20px                                           | no spacing step                                                  | **add**                                                                                                   |
| `--size-4-6`                  | 24px                                           | no spacing step                                                  | **add**                                                                                                   |
| `--code-size`                 | 0.875em                                        | we hardcode `0.875em` in the inline-code theme                   | **add** — a token so a theme can tune code size                                                           |
| `--font-smaller`              | 0.875em                                        | no step between body and micro                                   | **add if** the spacing work touches the type scale; otherwise leave                                       |
| `--background-modifier-hover` | `color-mix(in oklch, white 6.7%, transparent)` | every component mixes its own hover                              | **keep** — our hover tints are per-component by design; a single global hover token would flatten them    |
| `--scrollbar-thumb-bg`        | themed                                         | our scrollbars are styled per-surface                            | **keep** — revisit only if a user reports scrollbar contrast                                              |
| `--code-border-width`         | 0px                                            | we have no token, and no border                                  | **match by absence** — recorded so nobody "fixes" it later                                                |

## Deliberate divergences (`keep-ours` in the map)

| Area     | Why ours is kept                                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| callouts | denser layout, per-type token families (`--sat-callout-<type>-{bg,border,icon}`); the reference's single `--callout-color` cannot express per-type icons |
| tables   | our table chrome sizes columns from content and owns drag/add affordances; the reference's `--table-column-min-width: 6ch` would fight that              |

## Not yet measured

Structural values that live in TypeScript theme objects rather than tokens —
code-block paddings, flair inset, callout padding, table cell padding. These need
the second tool (`dump-computed` over CDP) and the fixture open in the app.
