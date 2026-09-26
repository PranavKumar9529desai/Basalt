# `@workspace/theme` — SAT CSS Token System & Theme Registry

Design token pipeline for Basalt. JSON token definitions in `tokens/` are
compiled by `build.ts` into `--sat-*` CSS custom properties
(`packages/ui/src/styles/globals.css`) and a generated theme registry
(`themes/manifest.ts`). Every color in the app must come from a `--sat-*`
variable — no raw hex or Tailwind color classes ([ADR-002](../../docs/adr/002-sat-css-theme-tokens.md)).
Exported surface: the `./manifest` subpath (`themes/manifest.ts`) — `themes`
(`ThemeMeta[]`), `ThemeMeta`, `defaultThemeId`. That is the package's only
export.

---

## Token pipeline

Source of truth is the three token layers in `tokens/`, each a JSON object
whose keys become CSS variable names and whose values may reference earlier
layers with `{dotted.path}` references:

| Layer         | File             | Purpose                                                                                                        |
| ------------- | ---------------- | -------------------------------------------------------------------------------------------------------------- |
| **Base**      | `base.json`      | Raw values — hex colors, px sizes, font stacks. Doubles as the **default dark theme** emitted into `:root {}`. |
| **Semantic**  | `semantic.json`  | Named roles — `surface.1 = {palette.surface1}`. Describes what a token is _for_.                               |
| **Component** | `component.json` | Context-specific tokens — `editor.heading1`, `graph.node`, `syntax.keyword`.                                   |

`build.ts` (the `build:tokens` script, `bun run build.ts`):

1. `buildBaseMap()` flattens each layer and resolves `{ref}` chains in stage
   order base → semantic → component, so any layer may reference any earlier
   layer (and the final pass re-resolves the combined map). `color-mix(...)`
   values that reference CSS vars directly (`var(--sat-...)`) are passed
   through untouched — only `{...}` references are resolved. Missing refs are
   left as literal `{ref}` text.
2. `toCssVars()` kebabifies each key and emits `--sat-<name>`.
3. `generateCss()` writes `packages/ui/src/styles/globals.css`: all base vars
   under `:root {}`, plus a shadcn bridge alias block, plus one
   `[data-theme="<id>"]` block per theme carrying only that theme's overrides
   (themes with no overrides are skipped).
4. `loadThemes()` discovers themes by **reading the `themes/*.json` directory**
   at build time (`readdirSync(...).filter(f => f.endsWith(".json"))`) and
   resolves each theme's `overrides` against the base map.
5. `generateManifest()` writes `themes/manifest.ts` from the loaded theme
   metadata; `defaultThemeId` is hardcoded to `"dark"` in `main()`.

Regenerate after editing any token or theme file:

```bash
cd packages/theme && bun run build:tokens
```

`apps/tauri/src/main.tsx` imports the generated
`packages/ui/src/styles/globals.css`; the manifest is consumed by
`apps/tauri/src/app-shell/ThemeProvider.tsx` and the settings Appearance
section ([ADR-037](../../docs/adr/037-settings-system-architecture.md)).

## Token families

All 17 `--sat-*` families, with source layer (kebabified key paths become
dashes: `surface.1` → `--sat-surface-1`, `primaryDarker` →
`--sat-excalidraw-primary-darker`; single-word runs such as `surface1` keep
their casing):

| Prefix               | Source               | Purpose                                                                                                                          |
| -------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `--sat-palette-*`    | base                 | Raw palette values (hex colors incl. code syntax palette). Emitted but not consumed directly by components[^palette].            |
| `--sat-radius-*`     | base                 | Border radius scale (`sm`,`md`,`lg`,`pill`)                                                                                      |
| `--sat-spacing-*`    | base                 | Spacing scale (`xs`,`sm`,`md`,`lg`,`xl`)                                                                                         |
| `--sat-shadow-*`     | base                 | Box-shadow scale (`sm`,`md`,`lg`)                                                                                                |
| `--sat-font-*`       | base                 | Font stacks (`sans`, `mono`)                                                                                                     |
| `--sat-surface-*`    | semantic             | Background layers (`1`,`2`,`3`)                                                                                                  |
| `--sat-text-*`       | semantic             | Text (`primary`,`muted`,`inverse`)                                                                                               |
| `--sat-accent-*`     | semantic             | Brand/action (`primary`,`strong`)                                                                                                |
| `--sat-border-*`     | semantic             | Structural border (`default`)                                                                                                    |
| `--sat-state-*`      | semantic             | Semantic states (`success`,`warning`,`danger`,`info`)                                                                            |
| `--sat-focus-*`      | semantic             | Focus indicator (`ring`)                                                                                                         |
| `--sat-editor-*`     | semantic + component | Editor surface (caret, background, headings 1–7, title, section labels, property rows, code blocks, popovers, inline/blockquote) |
| `--sat-layout-*`     | component            | Layout chrome (surface roles, border/divider, shadow + radius mappings)                                                          |
| `--sat-graph-*`      | component            | Graph view (background, node, tag, attachment, edge, label, hover states)                                                        |
| `--sat-excalidraw-*` | component            | Drawing canvas (primary + derived mixes, select/focus highlights)                                                                |
| `--sat-syntax-*`     | component            | Code syntax highlighting (keyword, string, number, comment, … 21 roles)                                                          |
| `--sat-control-*`    | component            | Interactive controls (`focus-ring`)                                                                                              |

`tokens/schema.json` is a JSON Schema of the token file shape, but it only
enumerates the base-layer families (`palette`, `radius`, `spacing`, `shadow`,
`font`) — it lags the semantic/component families.

## Themes

Each `themes/*.json` file ships only **overrides relative to the dark
baseline** (which lives in `base.json` → `:root`), plus display metadata:

```json
{
  "id": "light",
  "label": "Light",
  "mode": "light",
  "description": "Bright neutral light theme.",
  "overrides": { "surface": { "1": "#f8fafc" }, "...": "..." }
}
```

66 themes ship (dark/light baselines, Omarchy ports, tinted-theming base16
curated flavors). The build emits each as a
`[data-theme="<id>"]` block containing only the overriding vars — switching
themes is a single `data-theme` attribute change on `<html>`, with no React
re-render. `ThemeProvider` also reads the stored theme / system
`color-scheme` at module load so the first paint is already themed.

### Importing themes

```bash
cd packages/theme
bun run import:omarchy -- --list   # discover Omarchy themes on this machine
bun run import:omarchy -- --all    # port every discovered Omarchy theme
bun run import:base16 -- --list    # list the curated base16 set
bun run import:base16              # fetch + port the curated base16 set
bun run build:tokens               # regenerate globals.css + manifest.ts
```

`import-omarchy.ts` converts local Omarchy `colors.toml` files;
`import-base16.ts` fetches curated schemes from tinted-theming/schemes
(cached in `~/.cache/basalt/base16/`) through a base16→OmarchyColors shim
that reuses `convertOmarchyToBasalt`, so both pools share one
palette→token mapping. Both scripts rebuild tokens automatically after
importing. Hand-tuned themes (`catppuccin-latte`, `tokyo-night`, …) are
never overwritten by re-imports — restore them with git if clobbered.

## Manifest semantics

`themes/manifest.ts` (header `// Auto-generated by tokens/build.ts`) is an
**id → metadata registry**, not a name → file mapping — it carries no file
paths at all (theme files are discovered by directory scan at build time).
Exports:

- `type ThemeId` — union of theme ids
- `type ThemeMode = string`
- `interface ThemeMeta { id: ThemeId; label: string; mode: ThemeMode; description?: string }`
- `const themes: ThemeMeta[]`
- `const defaultThemeId: ThemeId` (`"dark"`)

Consumers import it as `@workspace/theme/manifest`: `ThemeProvider` (theme
state + `data-theme` application) and the settings Appearance "Base color
scheme" dropdown ([ADR-037](../../docs/adr/037-settings-system-architecture.md)).

## shadcn bridge

`globals.css`'s `:root` block aliases the shadcn/ui CSS variables to SAT
tokens, so shadcn components resolve through the token system ([ADR-003](../../docs/adr/003-shadcn-radix-over-raw-html.md)):

```css
--background: var(--sat-surface-1);
--foreground: var(--sat-text-primary);
--card: var(--sat-surface-2);
--primary: var(--sat-accent-primary);
--muted: var(--sat-surface-3);
--accent: var(--sat-editor-popover-active-bg);
--destructive: var(--sat-state-danger);
--border: var(--sat-layout-border);
--input: var(--sat-layout-border);
--ring: var(--sat-control-focus-ring);
--radius: var(--sat-layout-radius-md); /* …plus popover/secondary overrides */
```

Bridge aliases are defined once in `:root` and inherit across theme blocks via
the var indirection, so themes never override the bridge names themselves.

## Package exports

`package.json` exports exactly one entry: `"./manifest" → "./themes/manifest.ts"`.
The package is `private` / `workspace:*`-consumed; the token/theme sources are
not runtime exports.

[^palette]:
    Known limitation (ADR-002): `--sat-palette-*` exists as scaffolding
    for themes sharing one palette entry across roles; components consume the
    semantic/component layers.
