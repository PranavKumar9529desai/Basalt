# parity — reference vs Basalt, measured

Purpose: replace "looks different" with numbers, and make every difference a
decision rather than a guess.

**We do not aim for parity.** The goal is that every visible difference is either
fixed or _recorded as chosen_. Two of our surfaces are deliberately better than
the reference (callouts, tables) and are marked `keep-ours` in the map so no
tool ever queues them as work.

## Files

| Path                            | Written by    | Meaning                                                |
| ------------------------------- | ------------- | ------------------------------------------------------ |
| `fixture.md`                    | hand          | one instance of every construct, minimal prose         |
| `tokens.map.json`               | hand          | reference token → our token, with the row's kind       |
| `computed/obsidian-tokens.json` | `resolve-css` | reference tokens resolved per mode, with the var chain |
| `diff.md`                       | `diff-tokens` | the comparison table                                   |
| `verdicts.md`                   | hand          | what we decided for each remaining difference          |
| `tools/`                        | —             | `css-parse` (shared), `resolve-css`, `diff-tokens`     |

Generated files are never hand-edited. `resolve-css --check` fails when the
reference stylesheet changes, so a version bump shows up as drift instead of
silent staleness.

## Row kinds

| kind          | meaning                                                     |
| ------------- | ----------------------------------------------------------- |
| `exact`       | same intent, values may still differ by theme               |
| `approximate` | same intent, different scale or derivation                  |
| `formula`     | both sides compute; compare shape, not string               |
| `missing`     | we have no counterpart — a real gap                         |
| `keep-ours`   | we know their value and choose ours deliberately            |
| `reject`      | their value exists only to work around their parser adapter |

## Verdicts in `diff.md`

- `match` — same literal on both sides.
- `theme-choice` — literals differ, but both step the same direction away from
  the page colour. The difference is the theme, not the mapping.
- `differs` — literals disagree in direction too. These are the candidates.
- `scale` — one side is a formula or a different unit family; needs a human.
- `missing` / `keep-ours` / `reject` — as above.

## Current state

`node parity/tools/resolve-css.mjs && node parity/tools/diff-tokens.mjs`

```
51 rows: 11 match · 13 theme-choice · 4 differ · 10 formula/scale · 10 missing · 3 decided
```

The four real differences and the ten gaps are listed in `verdicts.md`.

## What this pipeline cannot see

Computed styles of _our_ rendered editor. That needs the running app
(`bun run dev` exposes CDP on 9222) and a second tool that dumps computed values
for the fixture. Until then, structural claims (block heights, paddings that
come from theme objects rather than tokens) are still reasoned, not measured.
