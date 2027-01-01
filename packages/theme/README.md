# `@workspace/theme` — SAT CSS Token System & Theme Registry

Design token pipeline for Basalt. JSON token definitions in `tokens/` are
compiled by `build.ts` into `--sat-*` CSS custom properties
(`packages/ui/src/styles/globals.css`) and a generated theme registry
(`themes/manifest.ts`). Every color in the app must come from a `--sat-*`
variable — no raw hex or Tailwind color classes ([ADR-001](../../docs/adr/ui-layout/0001-design-tokens.md)).
Exported surfaces: `./manifest` (`themes/manifest.ts`) — `themes`
(`ThemeMeta[]`), `ThemeMeta`, `defaultThemeId`, `themeMode()` — and `./palette`
(`palette/index.ts`), consumed by the runtime contrast-level code.

---

## Token pipeline

Source of truth is the three token layers in `tokens/`, each a JSON object
whose keys become CSS variable names and whose values may reference earlier
layers with `{dotted.path}` references:

| Layer         | File             | Purpose                                                                                                        |
| ------------- | ---------------- | -------------------------------------------------------------------------------------------------------------- |
| **Base**      | `base.json`      | Raw values — hex colors, px sizes, font stacks. Emitted into `:root {}` as the literal fallback; the applied dark theme is seed-derived. |
| **Semantic**  | `semantic.json`  | Named roles — `surface.1 = {palette.surface1}`. Describes what a token is _for_.                               |
| **Component** | `component.json` | Context-specific tokens — `editor.heading1`, `graph.node`, `syntax.keyword`.                                   |

`build.ts` (the `build:tokens` script, `bun run build.ts`):

1. `buildBaseMap()` flattens each layer in stage order base → semantic →
   component and returns three views: `resolved` (literals, for the Rust surface
   table and the gates), `emitted` (what the stylesheet carries), and `chain`
   (pure `{ref}` aliases, so the gates can mirror the browser's var()
   resolution). `color-mix(...)` values that reference `var(--sat-…)` directly
   are passed through untouched.
2. **Derived tokens are emitted as aliases, not copies** (ADR-001). A pure
   `{ref}` becomes `var(--sat-<target>)`, so `--sat-editor-heading1` is
   `var(--sat-text-primary)` and a theme that overrides `text.primary` moves the
   headings with it. Inlining froze every derived token at the dark baseline —
   that was the cause of headings invisible on light themes.
3. `toCssVars()` kebabifies each key and emits `--sat-<name>`.
4. `generateCss()` writes `packages/ui/src/styles/globals.css`: all emitted vars
   under `:root {}`, a shadcn bridge alias block, an `[data-theme]` alias block,
   and one `[data-theme="<id>"]` block per theme carrying that theme's derived
   overrides.
5. `loadThemes()` discovers themes by **reading the `themes/*.json` directory**
   at build time (`readdirSync(...).filter(f => f.endsWith(".json"))`) and
   derives each seed theme's overrides; legacy files with hand-authored
   `overrides` are still resolved against the base map.
6. `runGates()` (see below) validates every palette **before** anything is
   written, so a failing build leaves the checked-in CSS untouched.
7. `generateManifest()` writes `themes/manifest.ts` from the loaded theme
   metadata; `defaultThemeId` is hardcoded to `"dark"` in `main()`.
   `generateRustSurfaces()` also writes
   `crates/basalt-napi/src/core/theme_surfaces_generated.rs` for the host.

Regenerate after editing any token or theme file:

```bash
cd packages/theme && bun run build:tokens

# full per-pair APCA report → packages/theme/contrast-report.md
cd packages/theme && bun run build.ts --report

# ratchet the baseline after deliberately fixing debt (never to add a theme)
cd packages/theme && bun run build.ts --update-baseline
```

## Quality gates

`gates.ts` runs two gate families and fails the build on an unrecorded failure
(ADR-001):

| gate | metric | pairs | floors |
| --- | --- | --- | --- |
| Contrast | APCA Lc | 52 role pairs (body, secondary, muted, faint, headings 1–7, accent-as-text, popover, code, syntax, states, blockquote, table, frontmatter, tag, list, highlight, graph node/label/tag/edge/series 1–6) | hard `minimum` + `preferred` target, calibrated against Obsidian 1.14.4, VS Code Dark+ and GitHub Dark |
| Depth | CIE \|ΔL*\| | `surface.2→.1`, `surface.3→.2`, `popoverBg→surface.2` | ≥2.5 / 2.0 / 2.0 |

APCA is used rather than WCAG 2.x because 2.x overstates contrast for dark
colours — a "passing" 4.5:1 pair can be unreadable, which is how a dark-authored
heading token survived on 26 light themes. Depth is measured in L* because APCA
is a text metric and reports ≈0 between panels that are visibly different.

Graph roles mirror Obsidian (ADR-001): node and label ink alias text tiers and
keep their text floors; tag and attachment **fills** use APCA's 35 Lc graphic
band; unresolved aliases `text.faint` and is drawn at 0.5 per-node alpha in the
renderer; the hover ring aliases the focused ink and sits outside the fill on the
canvas, with `graph.nodeFocused` gated as a contrast pair against the canvas;
the 1px edge is a low-floor regression ratchet; the categorical `series-1…6`
fills are solved to the same 55 Lc floor as the node ink.

The optional `contrast-baseline.json` is a **shrink-only** ledger of pre-existing
sub-floor pairs; an absent file means no tolerated pairs. The build fails when a
pair is new or drops below its recorded value.

`apps/desktop/src/renderer/main.tsx` imports the generated
`packages/ui/src/styles/globals.css`; the manifest is consumed by
`apps/desktop/src/renderer/app-shell/ThemeProvider.tsx` and the settings Appearance
section ([ADR-030](../../docs/adr/foundations/0030-settings-system.md)).

## Token families

The `--sat-*` namespaces (18 in the table below; six are the colour families
named in ADR-001), with source layer (kebabified key paths become
dashes: `surface.1` → `--sat-surface-1`, `primaryDarker` →
`--sat-excalidraw-primary-darker`; single-word runs such as `surface1` keep
their casing):

| Prefix               | Source               | Purpose                                                                                                                          |
| -------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `--sat-palette-*`    | base                 | Raw palette values (hex colors incl. code syntax palette). Emitted but not consumed directly by components[^palette].            |
| `--sat-radius-*`     | base                 | Border radius scale (`sm`,`md`,`lg`,`xl`,`pill`)                                                                                 |
| `--sat-spacing-*`    | base                 | Spacing scale (`xs`,`sm`,`md`,`lg`,`xl`)                                                                                         |
| `--sat-shadow-*`     | base                 | Box-shadow scale (`sm`,`md`,`lg`)                                                                                                |
| `--sat-font-*`       | base + component     | Font stacks (`sans`, `mono`) and the prose role (`prose`, defaulting to sans) |
| `--sat-type-*`       | base                 | Type roles (`micro…display`) with tracking, plus leading (`tight`, `normal`, `prose`). Role classes live in `packages/ui/src/styles/typography.css` — ADR-009 |                                                                                                     |
| `--sat-surface-*`    | semantic             | Background layers (`1`,`2`,`3`)                                                                                                  |
| `--sat-text-*`       | semantic             | Text (`primary`,`muted`,`inverse`)                                                                                               |
| `--sat-accent-*`     | semantic             | Brand/action (`primary`,`strong`)                                                                                                |
| `--sat-border-*`     | semantic             | Structural border (`default`)                                                                                                    |
| `--sat-state-*`      | semantic             | Semantic states (`success`,`warning`,`danger`,`info`)                                                                            |
| `--sat-focus-*`      | semantic             | Focus indicator (`ring`)                                                                                                         |
| `--sat-editor-*`     | semantic + component | Editor surface (caret, background, headings 1–7, title, section labels, property rows, code blocks, popovers, inline/blockquote) |
| `--sat-layout-*`     | component            | Layout chrome (surface roles, border/divider, shadow + radius mappings)                                                          |
| `--sat-graph-*`      | component            | Graph view (background, node, tag, edge, label, hover states, categorical `series-1…6`; edge and series are derived per theme, ADR-001) |
| `--sat-excalidraw-*` | component            | Drawing canvas (primary + derived mixes, select/focus highlights)                                                                |
| `--sat-syntax-*`     | component            | Code syntax highlighting (keyword, string, number, comment, … 21 roles)                                                          |
| `--sat-control-*`    | component            | Interactive controls (`focus-ring`)                                                                                              |

`tokens/schema.json` is a JSON Schema of the token file shape, but it only
enumerates the base-layer families (`palette`, `radius`, `spacing`, `shadow`,
`font`, `type`) — it lags the semantic/component families.

### Code-block tokens

Fenced code is the one component with a published compatibility surface. The
editor reads Obsidian's `--code-*` names first and falls back to the SAT roles,
so a vault theme that sets `--code-background`, `--code-normal`,
`--code-radius`, `--code-border-width`, `--code-border-color`, `--code-size` or
`--code-white-space` restyles both the live-preview lines and the reading card.

| SAT token                          | Obsidian name          | Default                 | Use |
| ---------------------------------- | ---------------------- | ----------------------- | --- |
| `--sat-editor-code-bg`             | `--code-background`    | palette `codeBg`        | Block fill |
| `--sat-editor-code-fg`             | `--code-normal`        | `text.primary`          | Code text (untagged fences) |
| `--sat-editor-code-radius`         | `--code-radius`        | `radius.sm` (4px)       | Card and fence corners |
| `--sat-editor-code-border-width`   | `--code-border-width`  | `0px`                   | Card and line border |
| `--sat-editor-code-border-color`   | `--code-border-color`  | `layout.border`         | Border ink |
| `--sat-editor-code-font-size`      | `--code-size`          | `0.875em`               | Code type size |
| `--sat-editor-code-line-height`    | —                      | `type.leadingNormal`    | Row height |
| `--sat-editor-code-padding-inline` | —                      | `16px`                  | Live-preview line inset |
| `--sat-editor-code-card-padding-block` | —                  | `12px`                  | Reading card vertical padding |
| `--sat-editor-code-card-padding-inline`| —                  | `16px`                  | Reading card horizontal padding |
| `--sat-editor-code-card-min-height`| —                      | `38px`                  | Reading card floor |
| `--sat-editor-code-card-white-space`| `--code-white-space`  | `pre-wrap`              | Card wrapping |
| `--sat-editor-code-flair-inset`    | —                      | `6px`                   | Copy chip inset |
| `--sat-editor-code-flair-padding-block` | —                 | `4px`                   | Copy chip padding |
| `--sat-editor-code-flair-padding-inline`| —                 | `8px`                   | Copy chip padding |
| `--sat-editor-code-flair-font-size`| —                      | `type.compact` (12px)   | Copy chip type |

The live editor paints code lines (`packages/editor/src/preview/code-blocks.ts`);
reading view mounts a `<pre>` card (`code-card-widget.ts`). Both consume the
same roles, so a theme change lands in both surfaces.

## Themes

A theme is a **seed**, not a palette. The author picks accent hue and chroma;
the engine's `Seed` also accepts a neutral `surfaceHue` (for brand themes whose
obsidian neutrals differ from the accent hue), a surface `tint` multiplier, a
uniform `surfaceShift` to darken the shared ladder, and a `fillLightness` for the
primary fill. Generated theme metadata carries hue, chroma and `surfaceHue` when
set; `tint`, `surfaceShift` and `fillLightness` are build-only. The engine derives
every colour from the lightness ladder in `palette/ladder.ts` (ADR-001):

```json
{
  "id": "light",
  "label": "Light",
  "mode": "light",
  "description": "Bright neutral light theme.",
  "seed": { "hue": 262.9, "chroma": 0.2 }
}
```

11 curated themes ship: seven dark (Basalt, Amoled, Espresso, Graphite, Modus,
Slate, Vercel) and four light (Alabaster, Ink, Paper, Stone). Legacy port seeds
live in `packages/theme/themes-archive/` and are not part of the shipped picker.
The build emits one `[data-theme="<id>"]` block per theme carrying only the
derived overrides — switching themes is a single `data-theme` attribute change
on `<html>`, with no React re-render. `ThemeProvider` reads the stored theme /
system `color-scheme` at module load so the first paint is already themed.

> **Theme attribute goes on `<html>`.** Derived roles are aliases declared on
> `:root`, and a custom property's computed value is substituted where it is
> *declared*. Putting `data-theme` on an inner element (a preview card, an
> iframe wrapper) leaves the aliases frozen at the root palette.

### Deriving a palette

| layer | file | responsibility |
| --- | --- | --- |
| ladder | `palette/ladder.ts` | hand-set L per mode (`canvas → chrome → raised → overlay`, text tiers), chroma budget, canonical role hues, curation order |
| math | `palette/oklch.ts` | hex ↔ OKLCH, chroma-only gamut mapping, Gaussian chroma envelope |
| derive | `palette/derive.ts` | seed → dotted token overrides; accent L is *solved* so it clears its APCA floor; syntax hues rotate with the theme hue |

Adding a theme is one JSON file with a hue and a chroma:

```bash
cd packages/theme
# 1. write themes/<id>.json  { id, label, mode, description, seed: { hue, chroma } }
bun run build.ts           # 2. derives the palette and runs every gate
bun run build.ts --report  # 3. per-pair APCA report → contrast-report.md
```

The build refuses the theme when it: misses a contrast floor or a surface-depth
step, shares another theme's accent family and neutral hue (distinctness gate — a
seed must own an identity, not a copy), or introduces a dead token or literal
colour. Adding a rung to the *ladder* is a system change (ADR-001); adding a seed
is not.

### Importing themes

```bash
cd packages/theme
bun run import:base16 -- --list    # list the curated base16 set
bun run import:base16              # fetch + port the curated base16 set
bun run build:tokens               # regenerate globals.css + manifest.ts
```

`import-base16.ts` fetches curated schemes from tinted-theming/schemes
(cached in `~/.cache/basalt/base16/`) and keeps only the scheme's `base0D`
accent as hue and chroma — it does not map the 16 slots onto UI roles.
The script rebuilds tokens automatically after importing. Hand-tuned themes
(`catppuccin-latte`, `catppuccin-mocha`, …) are never overwritten by re-imports.

## Manifest semantics

`themes/manifest.ts` (header `// Auto-generated by packages/theme/build.ts`) is an
**id → metadata registry**, not a name → file mapping — it carries no file
paths at all (theme files are discovered by directory scan at build time).
Exports:

- `type ThemeId` — union of theme ids
- `type ThemeMode = "dark" | "light"`
- `interface ThemeMeta { id: ThemeId; label: string; mode: ThemeMode; description?: string; seed?: ThemeSeed }`
- `const themes: ThemeMeta[]`
- `const defaultThemeId: ThemeId` (`"dark"`)

Consumers import it as `@workspace/theme/manifest`: `ThemeProvider` (theme
state + `data-theme` application) and the settings Appearance "Base color
scheme" dropdown ([ADR-030](../../docs/adr/foundations/0030-settings-system.md)).

## shadcn bridge

`globals.css`'s `:root` block aliases the shadcn/ui CSS variables to SAT
tokens, so shadcn components resolve through the token system ([ADR-001](../../docs/adr/ui-layout/0001-design-tokens.md)):

```css
--background: var(--sat-surface-1);
--foreground: var(--sat-text-primary);
--card: var(--sat-surface-2);
--primary: var(--sat-accent-fill);
--muted: var(--sat-surface-3);
--accent: var(--sat-editor-popover-active-bg);
--destructive: var(--sat-state-danger);
--border: var(--sat-layout-border);
--input: var(--sat-layout-border);
--ring: var(--sat-accent-fill);
--radius: var(--sat-radius-md); /* …plus popover/secondary overrides */
```

Bridge aliases are defined once in `:root` and inherit across theme blocks via
the var indirection, so themes never override the bridge names themselves.

## Package exports

`package.json` exports two entries: `"./manifest" → "./themes/manifest.ts"` and
`"./palette" → "./palette/index.ts"` (used by the runtime contrast-level code).
The package is `private` / `workspace:*`-consumed; token and theme sources are
not exported.

[^palette]:
    Known limitation (ADR-001): `--sat-palette-*` exists as scaffolding
    for themes sharing one palette entry across roles; components consume the
    semantic/component layers.
