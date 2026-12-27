---
sidebar_position: 18
---

# Themes and Appearance

Basalt themes are OKLCH seed palettes compiled into the `--sat-*` token
system. Switching a theme is one `data-theme` attribute change on the root
element: components read CSS variables, so live previews, editor surfaces,
Mermaid and math output, the graph, and drawing panes repaint without a reload.

The generated catalog currently ships **11 themes** (7 dark, 4 light). Legacy
seeds in `packages/theme/themes-archive/` are not part of the shipped picker;
`packages/theme/themes/manifest.ts` is the source of truth.

---

## Built-in Themes

| Theme | ID | Mode | Character |
| :--- | :--- | :--- | :--- |
| **Basalt** (default) | `dark` | Dark | Cool volcanic obsidian neutrals with a magma ember accent |
| **Amoled** | `amoled` | Dark | True OLED black chrome, near-black canvas, vivid violet accents |
| **Espresso** | `espresso` | Dark | Warm walnut charcoal with soft amber accents |
| **Graphite** | `graphite` | Dark | Pure achromatic monochrome |
| **Modus** | `modus` | Dark | True-black, high-legibility cyan-blue accents |
| **Slate** | `slate` | Dark | Nordic blue-slate with calm ice-cyan accents |
| **Vercel** | `vercel` | Dark | High-contrast monochrome OLED black with Geist blue accents |
| **Alabaster** | `light` | Light | Gallery-white writing sheet with recessed cool stone chrome |
| **Ink** | `ink` | Light | Editorial monochrome paper and charcoal ink |
| **Paper** | `paper` | Light | Warm archival book paper with terracotta accents |
| **Stone** | `stone` | Light | Low-glare warm stone with forest sage accents |

## Choosing a Theme

### Settings → Appearance

The **Theme** section shows a searchable specimen grid of all built-in themes.
Selecting a card writes the `theme` setting immediately. The search box matches
theme labels, IDs, descriptions, and keywords such as dark, light, palette,
and theme. **Preview live** opens the live picker over the workspace.

### Live theme picker

Press `Cmd/Ctrl+Shift+T` or run **Open theme picker** (`theme:open-picker`).
The picker is a floating dock over the workspace, ordered dark themes first,
then light themes after a divider.

- Hovering a chip previews it live after a short intent delay. Clicking a chip
  commits it and closes the picker.
- `←`/`→` or `h`/`l` step through themes with wraparound and key-repeat pacing.
- Typing a letter jumps to the next theme whose label or ID starts with that
  letter (cycling forward from the current theme).
- `Enter` or `Space` confirms the previewed theme.
- `Esc` cancels and reverts to the theme that was active when the picker
  opened.

Browsing previews without persisting; confirming persists the app-level
`theme` setting, updates the root attribute and the `basalt.theme` local
storage entry, and refreshes editor caches (Mermaid diagrams and math) so
content re-renders in the new palette. The stored theme is restored on the
next launch; an unknown or missing theme falls back to the default Basalt
dark palette.

## Theme Engine and Quality Gates

A theme is a seed, not a hand-maintained palette. Seed fields in
`packages/theme/themes/<id>.json` are:

- `hue` and `chroma` for the accent,
- optional `surfaceHue`, `surfaceChroma`, `surfaceProfile` (`default` or
  `oled`), and `syntaxWarmth`.

The engine derives every color from an authored lightness ladder using
OKLCH math with chroma-only gamut mapping and a Gaussian chroma envelope.
Accent lightness is solved to clear an APCA contrast floor. Surfaces sit
within a near-achromatic chroma ceiling, syntax hues rotate with the theme
hue, and derived roles are emitted as CSS `var(--sat-*)` aliases so overriding
a base token moves its dependents.

Before any CSS is written, the build runs gates against every theme:

- **APCA Lc contrast** across text, heading, syntax, UI, highlight, state, and
  graph role pairs, each with a hard minimum and a preferred target.
- **Surface depth** in CIE `|ΔL*|` so raised layers and popovers separate
  visibly from their base surfaces.
- **Chroma ceilings**, anti-halation limits, surface polarity, and a
  distinctness check that rejects duplicate accent/neutral identities.
- **Dead token and literal color checks**, plus a shrink-only contrast
  baseline ratchet.

A failing theme aborts the build before generated files are touched.

```bash
cd packages/theme
bun run build:tokens          # regenerate globals.css, manifest.ts, theme_surfaces_generated.rs
bun run build.ts --report     # write packages/theme/contrast-report.md
```

The build writes theme tokens into `packages/ui/src/styles/globals.css`,
metadata into `packages/theme/themes/manifest.ts`, and host surfaces into
`crates/basalt-napi/src/core/theme_surfaces_generated.rs`. Adding a seed is
one JSON file in `packages/theme/themes/`; component code uses `--sat-*`
variables only. Obsidian-style `--code-*` variables are honored with SAT
fallbacks for fenced code blocks.

---

## Appearance Settings

All appearance controls live under Settings → Appearance.

| Setting | Values | Default | Behavior |
| :--- | :--- | :--- | :--- |
| **Text contrast** (`themeContrast`) | `Designed` (0), `Higher` (0.5), `Highest` (1), `Lower` (-0.5) | `Designed` | Scales text tiers away from or toward the canvas; surfaces and accents stay as designed, and safety floors still apply |
| **Accent color** (`accentColor`) | Presets Purple `#7c3aed`, Blue `#2563eb`, Emerald `#059669`, Amber `#d97706`, Rose `#e11d48`, or a custom `#rrggbb` | Empty (theme accent) | Overrides `--sat-accent-primary`, derives a darker `--sat-accent-strong`, and sets the editor caret |
| **Writing voice** (`writingVoice`) | `Modern (Sans)`, `Editorial (Serif)`, `Drafting (Mono)` | `Modern (Sans)` | Sets prose font and line height (Editorial 1.72, Drafting 1.68); ignored when a custom **Text font** is set |
| **Interface font** (`fontFamily`) | System font picker | Empty (token default) | Overrides `--sat-font-sans` |
| **Text font** (`textFontFamily`) | System font picker | Empty (token default) | Overrides `--sat-font-prose` and clears the writing-voice line-height override |
| **Monospace font** (`monospaceFontFamily`) | System font picker | Empty (token default) | Overrides `--sat-font-mono` |
| **Font size** (`fontSize`) | 12–24, step 1 | 14 | Scales the interface's base font size |
| **Editor font size** (`editorFontSize`) | 10–36 px, step 1 | 16 px | Sets `--sat-editor-font-size`; `Ctrl/Cmd` + wheel over the editor adjusts it in 1 px steps and shows a px indicator |
| **Zoom level** (`zoomLevel`) | 50–200%, step 5 | 100% | Applies application zoom; `Cmd/Ctrl++`/`Cmd/Ctrl+-` step by 10, `Cmd/Ctrl+0` resets, and a percentage indicator appears while zoomed |

When zoom or editor font size differs from default, the status bar shows a
badge that resets it when clicked. **Reset editor font size** is also a command.
Custom font fields load installed system fonts and fall back to theme tokens
when cleared.

## CSS Snippets and Vault Themes

The **CSS snippets** card in Settings → Appearance lists `.css` files from
`.basalt/snippets/` (falling back to `.obsidian/snippets/`). Each row shows its
name and ID with a switch; **Refresh snippets** rescans the folder. An empty
folder shows:

> No snippets found. Drop any .css file into .basalt/snippets/ to customize your workspace.

Enabled snippets and custom vault themes are compiled by the Rust core into a
vault theme bundle stored in the workspace database. Basalt scans
`.basalt/themes/` before `.obsidian/themes/` for custom themes. The compiled CSS
is injected through one managed `<style id="basalt-vault-theme-bundle">`
element and re-applied live when the bundle updates, with no reload. Removing
all enabled snippets closes the bundle cleanly.

## Drawings and Exports

Themes reach drawing panes without hardcoded colors:

- Drawing files store a stable transparent canvas background; the pane's
  `--sat-surface-1` provides the visible surface. The drawing wrapper reacts to
  the root `data-theme-mode` attribute so Excalidraw switches its own dark/light
  rendering with the theme.
- Embedded drawing previews use the same theme surface.
- SVG and PNG exports can include either a transparent background or a
  theme-matched solid background, with dark-mode color mapping matching
  Excalidraw. See [Drawing](./drawing.md) for export options.
- PDF export bakes the current theme surface and syntax colors through the
  reading renderer; see [Export & PDF](./export.md).

## Related

- [Editor](./editor.md) — typography, reading view and formatting
- [Drawing](./drawing.md) — theme-matched drawing canvas and SVG/PNG exports
- [Workspace](./workspace.md) — workspace layouts and persistence
- [Export & PDF](./export.md) — themed PDF output
- [Settings reference](../reference/settings.md) — appearance and editor settings
