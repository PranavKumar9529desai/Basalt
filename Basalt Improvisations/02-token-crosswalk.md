# Obsidian → Basalt: design-token crosswalk

**Status:** Phase A, complete for tokens.
**Pinned:** Obsidian 1.14.4 (`app-1.14.4.css`, sha256 `866e50ac…`) against Basalt
`packages/ui/src/styles/globals.css` at the commit that generated this file.
**Regenerate:** `node scripts/compare/tokens.mjs` (the block between the
`generated` markers is machine-written; everything else is reviewed prose).

## 1. Question

Basalt exposes a themed surface — palette, surfaces, text, accents, editor
typography, callouts, tables, graph. Obsidian exposes a much larger one. Which
of Obsidian's tokens represent a _capability_ Basalt lacks (and therefore has to
hardcode somewhere), and which are just Obsidian's own legacy shape that Basalt
should not copy?

Tokens are the right first target because they are the substrate under every
screenshot-driven bug report so far: themepicker gaps, table compression,
typography mismatches. A missing token is a guaranteed literal somewhere.

## 2. Verdict

1. **Architecture: Basalt is ahead. Do not copy Obsidian's token design.**
   Obsidian works in one flat namespace (894 of its 1113 app-owned tokens are
   declared on `body`, 60 on `.theme-dark`, 46 on `.theme-light`) with no layering, no
   derivation rules, and no automated contrast gate. Basalt runs a 3-layer model
   (base → semantic → component, ADR-096) generated from per-theme seeds, with
   `scripts/check-tokens.mjs` failing the build on dead tokens, undefined
   references, literal colours in derived layers, and layer-direction
   violations. Copying Obsidian here would be a regression.
2. **Breadth: Basalt is far behind.** 35 of the 66 families have **zero**
   Basalt tokens — form controls (input, button, toggle, slider, radio,
   checkbox), chrome surfaces (menu, tooltip, notice/message, modal, dialog,
   dropdown, prompt), and structure (z-index/layer, indentation, footnote,
   hotkey, scrollbar, touch target). Whatever those components need today is a
   literal at the call site.
3. **The theme model is the weakest link, and it is measurable.** All 38 themes
   are `{mode, hue, chroma}` with **zero** explicit overrides, and every theme
   can override exactly the same **58** tokens of 284. Result: light themes span
   `0.9610–0.9661` relative luminance on `--sat-surface-1`, dark themes
   `0.0066–0.0071`. The "many white themes look identical" report is not a
   subjective impression; the surfaces are numerically indistinguishable and
   only the accent hue rotates.

<!-- generated:begin -->
## 3. Inventory

| Side | File | Declarations | Distinct tokens | Notes |
|---|---|---:|---:|---|
| Obsidian 1.14.4 | `app-1.14.4.css` | 2228 | 1177 | 1113 app-owned, 64 vendored (pdf.js / MathJax / csstools) |
| Basalt | `packages/ui/src/styles/globals.css` | 2620 | 284 | 3 layers: 154 structural, 130 mode-varying, 58 per-theme palette |

Input hashes (provenance): Obsidian `866e50ac84dd8ad2`, Basalt `1de30b4ff71b2375`.

Regenerate with `node scripts/compare/tokens.mjs`. Raw per-token evidence sits in
`data/obsidian-tokens.json` and `data/basalt-tokens.json` — every row carries
its selector, value and source line.

## 4. Family coverage

`matched` = Obsidian tokens in that family whose distinguishing keyword has any
counterpart in Basalt's matching tokens. It is a coarse filter, not a verdict:
read the gap list before concluding anything.

| Family | Obsidian | Basalt | Matched | Coverage |
|---|---:|---:|---:|---:|
| `bases` | 77 | 0 | 0 | 0% |
| `nav` | 49 | 0 | 0 | 0% |
| `headings` | 48 | 24 | 30 | 63% |
| `metadata` | 46 | 9 | 18 | 39% |
| `tab` | 46 | 2 | 12 | 26% |
| `table` | 39 | 2 | 13 | 33% |
| `color` | 37 | 56 | 23 | 62% |
| `font` | 33 | 18 | 9 | 27% |
| `button` | 28 | 0 | 0 | 0% |
| `callout` | 27 | 39 | 15 | 56% |
| `input` | 25 | 0 | 0 | 0% |
| `slider` | 24 | 0 | 0 | 0% |
| `notice` | 22 | 0 | 0 | 0% |
| `background` | 21 | 6 | 6 | 29% |
| `icon` | 20 | 0 | 0 | 0% |
| `link` | 19 | 0 | 0 | 0% |
| `touch` | 19 | 0 | 0 | 0% |
| `code` | 18 | 26 | 14 | 78% |
| `pill` | 18 | 0 | 0 | 0% |
| `embed` | 18 | 0 | 0 | 0% |
| `frame` | 18 | 7 | 2 | 11% |
| `setting` | 16 | 0 | 0 | 0% |
| `status` | 16 | 0 | 0 | 0% |
| `list` | 15 | 2 | 6 | 40% |
| `tag` | 15 | 3 | 9 | 60% |
| `modal` | 15 | 0 | 0 | 0% |
| `text` | 14 | 7 | 10 | 71% |
| `footnote` | 14 | 0 | 0 | 0% |
| `dropdown` | 13 | 0 | 0 | 0% |
| `highlight` | 13 | 8 | 8 | 62% |
| `canvas` | 13 | 8 | 8 | 62% |
| `toggle` | 12 | 0 | 0 | 0% |
| `file` | 12 | 0 | 0 | 0% |
| `view` | 11 | 0 | 0 | 0% |
| `menu` | 11 | 0 | 0 | 0% |
| `scrim` | 11 | 1 | 0 | 0% |
| `checkbox` | 10 | 0 | 0 | 0% |
| `tooltip` | 10 | 0 | 0 | 0% |
| `zindex` | 10 | 0 | 0 | 0% |
| `shadow` | 9 | 2 | 3 | 33% |
| `motion` | 9 | 3 | 4 | 44% |
| `prompt` | 9 | 0 | 0 | 0% |
| `scrollbar` | 8 | 0 | 0 | 0% |
| `graph` | 8 | 10 | 6 | 75% |
| `titlebar` | 8 | 7 | 5 | 63% |
| `vault` | 8 | 0 | 0 | 0% |
| `inline-title` | 8 | 4 | 4 | 50% |
| `search` | 7 | 0 | 0 | 0% |
| `divider` | 7 | 1 | 5 | 71% |
| `indentation` | 7 | 0 | 0 | 0% |
| `undo` | 7 | 0 | 0 | 0% |
| `dialog` | 6 | 0 | 0 | 0% |
| `popover` | 6 | 6 | 2 | 33% |
| `safe-area` | 6 | 0 | 0 | 0% |
| `interactive` | 5 | 16 | 5 | 100% |
| `spacing` | 5 | 4 | 2 | 40% |
| `blockquote` | 5 | 2 | 3 | 60% |
| `hotkey` | 5 | 0 | 0 | 0% |
| `lightbox` | 5 | 0 | 0 | 0% |
| `drag` | 5 | 3 | 2 | 40% |
| `radius` | 4 | 4 | 4 | 100% |
| `ribbon` | 4 | 1 | 2 | 50% |
| `swatch` | 4 | 0 | 0 | 0% |
| `radio` | 4 | 0 | 0 | 0% |
| `cursor` | 2 | 1 | 1 | 50% |
| `split` | 0 | 3 | 0 | — |

## 5. Numeric scales

A design system that lacks a scale has no choice but to hardcode literals at the
component layer. `absent` = Basalt exposes no token in that family at all.

| Scale | Obsidian | Basalt | State | Basalt tokens |
|---|---:|---:|---|---|
| spacing / size | 15 | 1 | partial | `--sat-spacing-xs` |
| radius | 4 | 4 | parity | `--sat-radius-lg` `--sat-radius-md` `--sat-radius-pill` `--sat-radius-sm` |
| shadow | 9 | 2 | partial | `--sat-shadow-lg` `--sat-shadow-md` |
| motion | 9 | 3 | partial | `--sat-motion-ease-smooth` `--sat-motion-fast` `--sat-motion-moderate` |
| type size | 6 | 6 | parity | `--sat-type-body` `--sat-type-compact` `--sat-type-display` `--sat-type-label` `--sat-type-micro` `--sat-type-title` |
| line height | 2 | 3 | parity | `--sat-type-leading-normal` `--sat-type-leading-prose` `--sat-type-leading-tight` |
| font weight | 5 | 0 | **absent** | — |
| border width | 1 | 0 | **absent** | — |
| z-index / layer | 10 | 0 | **absent** | — |
| touch target | 12 | 0 | **absent** | — |

## 6. Concept gaps (Obsidian tokens with no Basalt keyword counterpart)

| Family | Gaps | First tokens |
|---|---:|---|
| `bases` | 77 | `--bases-cards-background` `--bases-cards-border-width` `--bases-cards-container-background` `--bases-cards-corner-shape` `--bases-cards-cover-background` `--bases-cards-font-size` `--bases-cards-line-height` `--bases-cards-radius` … |
| `nav` | 49 | `--nav-collapse-icon-color` `--nav-collapse-icon-color-collapsed` `--nav-heading-color` `--nav-heading-color-collapsed` `--nav-heading-color-collapsed-hover` `--nav-heading-color-hover` `--nav-heading-weight` `--nav-heading-weight-hover` … |
| `tab` | 34 | `--tab-container-background` `--tab-container-padding-end` `--tab-container-padding-start` `--tab-corner-shape` `--tab-curve` `--tab-divider-color` `--tab-inner-background` `--tab-inner-background-active` … |
| `metadata` | 28 | `--metadata-display-editing` `--metadata-display-reading` `--metadata-divider-color` `--metadata-divider-color-focus` `--metadata-divider-color-hover` `--metadata-divider-width` `--metadata-input-background` `--metadata-input-background-active` … |
| `button` | 28 | `--button-corner-shape` `--button-disabled-opacity` `--button-primary-active-bg-color` `--button-primary-active-border-color` `--button-primary-active-fg-color` `--button-primary-bg-color` `--button-primary-border-color` `--button-primary-disabled-bg-color` … |
| `table` | 26 | `--table-add-button-background` `--table-add-button-border-color` `--table-add-button-border-width` `--table-cell-vertical-alignment` `--table-column-alt-background` `--table-column-first-border-width` `--table-column-last-border-width` `--table-column-max-width` … |
| `input` | 25 | `--input-border-width` `--input-border-width-focus` `--input-corner-shape` `--input-date-separator` `--input-disabled-border-color` `--input-focus-border-color` `--input-focus-outline` `--input-font-weight` … |
| `font` | 24 | `--font-black` `--font-bold` `--font-extrabold` `--font-extralight` `--font-interface` `--font-interface-override` `--font-interface-theme` `--font-medium` … |
| `slider` | 24 | `--slider-fill-background` `--slider-fill-position` `--slider-s-thumb-position` `--slider-s-thumb-size` `--slider-thumb-background` `--slider-thumb-background-hover` `--slider-thumb-border-color` `--slider-thumb-border-width` … |
| `notice` | 22 | `--message-bar-bg-color` `--message-bar-border-color` `--message-bar-close-button-active-bg-color` `--message-bar-close-button-border` `--message-bar-close-button-border-radius` `--message-bar-close-button-color` `--message-bar-close-button-color-hover` `--message-bar-close-button-focus-bg-color` … |
| `icon` | 20 | `--icon-color` `--icon-color-active` `--icon-color-focus` `--icon-color-focused` `--icon-color-hover` `--icon-l` `--icon-l-stroke-width` `--icon-m` … |
| `link` | 19 | `--link-color` `--link-color-hover` `--link-decoration` `--link-decoration-hover` `--link-decoration-thickness` `--link-external-color` `--link-external-color-hover` `--link-external-decoration` … |
| `touch` | 19 | `--mobile-sidebar-background` `--mobile-sidebar-max-width` `--mobile-sidebar-min-width` `--mobile-sidebar-radius` `--mobile-sidebar-width` `--mobile-sidebar-width-pinned` `--mobile-toolbar-height` `--touch-radius-l` … |
| `headings` | 18 | `--h1-font` `--h1-style` `--h1-variant` `--h2-font` `--h2-style` `--h2-variant` `--h3-font` `--h3-style` … |
| `pill` | 18 | `--pill-background` `--pill-background-hover` `--pill-border-color` `--pill-border-color-hover` `--pill-border-width` `--pill-color` `--pill-color-hover` `--pill-color-remove` … |
| `embed` | 18 | `--embed-action-color` `--embed-action-radius` `--embed-actions-background` `--embed-actions-blur` `--embed-actions-corner-shape` `--embed-actions-padding` `--embed-actions-radius` `--embed-actions-shadow` … |
| `setting` | 16 | `--setting-group-center-offset` `--setting-group-heading-color` `--setting-group-heading-size` `--setting-group-heading-weight` `--setting-group-max-width` `--setting-item-name-color` `--setting-item-name-size` `--setting-item-name-weight` … |
| `frame` | 16 | `--frame-left-space` `--frame-right-space` `--inset-end` `--inset-start` `--page-border` `--page-margin` `--raised-background` `--raised-blur` … |
| `status` | 16 | `--status-bar-background` `--status-bar-border-color` `--status-bar-border-width` `--status-bar-font-size` `--status-bar-position` `--status-bar-radius` `--status-bar-text-color` `--sync-avatar-color-1` … |
| `background` | 15 | `--background-modifier-border-focus` `--background-modifier-box-shadow` `--background-modifier-cover` `--background-modifier-error` `--background-modifier-error-hover` `--background-modifier-error-rgb` `--background-modifier-form-field` `--background-modifier-form-field-hover` … |
| `modal` | 15 | `--modal-background` `--modal-border-color` `--modal-border-width` `--modal-community-sidebar-width` `--modal-header-height` `--modal-header-inset-top` `--modal-height` `--modal-max-height` … |
| `color` | 14 | `--color-base-00` `--color-base-05` `--color-base-10` `--color-base-100` `--color-base-20` `--color-base-25` `--color-base-30` `--color-base-35` … |
| `footnote` | 14 | `--footnote-divider-color` `--footnote-divider-color-active` `--footnote-divider-width` `--footnote-gap` `--footnote-id-color` `--footnote-id-color-no-occurrences` `--footnote-id-delimiter` `--footnote-input-background` … |
| `dropdown` | 13 | `--dropdown-background` `--dropdown-background-blend-mode` `--dropdown-background-hover` `--dropdown-background-position` `--dropdown-background-size` `--dropdown-icon-background` `--dropdown-icon-inset` `--dropdown-icon-width` … |
| `callout` | 12 | `--callout-blend-mode` `--callout-border-opacity` `--callout-content-background` `--callout-content-padding` `--callout-error` `--callout-important` `--callout-padding` `--callout-summary` … |
| `toggle` | 12 | `--toggle-border-width` `--toggle-radius` `--toggle-s-border-width` `--toggle-s-thumb-height` `--toggle-s-thumb-width` `--toggle-s-width` `--toggle-thumb-color` `--toggle-thumb-height` … |
| `file` | 12 | `--file-folding-offset` `--file-header-background` `--file-header-background-focused` `--file-header-border` `--file-header-font` `--file-header-font-size` `--file-header-font-weight` `--file-header-justify` … |
| `view` | 11 | `--view-bottom-fade-mask` `--view-bottom-fade-opacity` `--view-bottom-spacing` `--view-header-action-radius` `--view-header-height` `--view-header-position` `--view-header-top-offset` `--view-top-fade-mask` … |
| `menu` | 11 | `--menu-backdrop-filter` `--menu-background` `--menu-border-color` `--menu-border-width` `--menu-corner-shape` `--menu-divider-color` `--menu-divider-width` `--menu-padding` … |
| `scrim` | 11 | `--blur-background` `--blur-brightness` `--blur-l` `--blur-m` `--blur-opacity-m` `--blur-opacity-s` `--blur-radius-l` `--blur-radius-m` … |
| `checkbox` | 10 | `--checkbox-border-color` `--checkbox-border-color-hover` `--checkbox-color` `--checkbox-color-hover` `--checkbox-margin-inline-start` `--checkbox-marker-color` `--checkbox-radius` `--checkbox-size` … |
| `tooltip` | 10 | `--tooltip-background` `--tooltip-color` `--tooltip-corner-shape` `--tooltip-font-size` `--tooltip-font-weight` `--tooltip-line-height` `--tooltip-max-width` `--tooltip-padding` … |
| `zindex` | 10 | `--layer-cover` `--layer-dragged-item` `--layer-menu` `--layer-modal` `--layer-notice` `--layer-popover` `--layer-sidedock` `--layer-slides` … |
| `list` | 9 | `--list-indent` `--list-indent-editing` `--list-indent-source` `--list-marker-color` `--list-marker-color-collapsed` `--list-marker-color-hover` `--list-marker-space` `--list-padding-inline-start` … |
| `prompt` | 9 | `--prompt-backdrop-filter` `--prompt-background` `--prompt-border-color` `--prompt-border-width` `--prompt-input-height` `--prompt-max-height` `--prompt-max-width` `--prompt-top` … |
| `scrollbar` | 8 | `--scrollbar-active-thumb-bg` `--scrollbar-bg` `--scrollbar-border-width` `--scrollbar-height` `--scrollbar-native-width` `--scrollbar-radius` `--scrollbar-thumb-bg` `--scrollbar-width` |
| `vault` | 8 | `--vault-profile-actions-display` `--vault-profile-color` `--vault-profile-color-hover` `--vault-profile-display` `--vault-profile-font-size` `--vault-profile-font-weight` `--vault-profile-order` `--vault-profile-radius` |
| `search` | 7 | `--search-clear-button-color` `--search-clear-button-size` `--search-icon-color` `--search-icon-size` `--search-input-corner-shape` `--search-input-radius` `--search-result-background` |
| `indentation` | 7 | `--indentation-guide-color` `--indentation-guide-color-active` `--indentation-guide-editing-indent` `--indentation-guide-reading-indent` `--indentation-guide-source-indent` `--indentation-guide-width` `--indentation-guide-width-active` |
| `undo` | 7 | `--undo-button-bg-color` `--undo-button-bg-color-active` `--undo-button-bg-color-hover` `--undo-button-border` `--undo-button-fg-color` `--undo-button-fg-color-active` `--undo-button-fg-color-hover` |
| `tag` | 6 | `--tag-corner-shape` `--tag-decoration` `--tag-decoration-hover` `--tag-padding-x` `--tag-padding-y` `--tag-weight` |
| `shadow` | 6 | `--shadow-border-accent` `--shadow-border-themed` `--shadow-border-themed-inset` `--shadow-drag` `--shadow-edges` `--shadow-stationary` |
| `dialog` | 6 | `--dialog-bg-color` `--dialog-border-color` `--dialog-max-height` `--dialog-max-width` `--dialog-shadow` `--dialog-width` |
| `safe-area` | 6 | `--safe-area-inline-end` `--safe-area-inline-start` `--safe-area-inset-bottom` `--safe-area-inset-left` `--safe-area-inset-right` `--safe-area-inset-top` |
| `motion` | 5 | `--anim-duration-none` `--anim-duration-slow` `--anim-motion-delay` `--anim-motion-jumpy` `--anim-motion-swing` |
| `highlight` | 5 | `--highlight-backdrop-filter` `--highlight-mix-blend-mode` `--highlight-opacity` `--highlight-selected-backdrop-filter` `--highlight-selected-bg-color` |
| `canvas` | 5 | `--canvas-card-label-color` `--canvas-controls-icon-size` `--canvas-controls-icon-stroke` `--canvas-controls-radius` `--canvas-dot-pattern` |
| `hotkey` | 5 | `--hotkey-background` `--hotkey-corner-shape` `--hotkey-font` `--hotkey-font-size` `--hotkey-radius` |
| `lightbox` | 5 | `--lightbox-background` `--lightbox-close-size` `--lightbox-close-top` `--lightbox-titlebar-color` `--lightbox-titlebar-display` |
| `text` | 4 | `--text-error` `--text-selection` `--text-success` `--text-warning` |
| `code` | 4 | `--code-bracket-background` `--code-important` `--code-value` `--code-white-space` |
| `popover` | 4 | `--popover-font-size` `--popover-max-height` `--popover-pdf-height` `--popover-pdf-width` |
| `swatch` | 4 | `--swatch-height` `--swatch-radius` `--swatch-shadow` `--swatch-width` |
| `radio` | 4 | `--radio-bg-color` `--radio-border-color` `--radio-checked-bg-color` `--radio-checked-border-color` |
| `inline-title` | 4 | `--inline-title-font` `--inline-title-margin-bottom` `--inline-title-style` `--inline-title-variant` |
| `spacing` | 3 | `--heading-spacing` `--line-height-normal` `--p-spacing-empty` |
| `titlebar` | 3 | `--titlebar-background-focused` `--titlebar-text-color-focused` `--titlebar-text-weight` |
| `drag` | 3 | `--autoscroll-padding` `--drag-item-background` `--drag-item-shadow` |
| `blockquote` | 2 | `--blockquote-border-thickness` `--blockquote-font-style` |
| `graph` | 2 | `--graph-controls-width` `--graph-line` |
| `ribbon` | 2 | `--ribbon-background-collapsed` `--ribbon-padding` |
| `divider` | 2 | `--divider-vertical-height` `--hr-thickness` |
| `cursor` | 1 | `--cursor-link` |
## 7. Theme expressiveness

38 themes; every theme overrides the same 58 tokens; 38 of 38 themes define nothing but `{mode, hue, chroma}` (zero explicit overrides).

Surface-1 luminance spread: light 0.9610–0.9661 · dark 0.0066–0.0071.

| Theme | Mode | Seed hue | Seed chroma | `--sat-surface-1` | Luminance | `--sat-accent-primary` |
|---|---|---:|---:|---|---:|---|
| `ayu-dark` | dark | 237.3 | 0.13 | `#111417` | 0.0068 | `#94d5ff` |
| `catppuccin-frappe` | dark | 265.7 | 0.104 | `#121417` | 0.0069 | `#b8ceff` |
| `catppuccin-mocha` | dark | 304.8 | 0.119 | `#151317` | 0.0069 | `#dec3ff` |
| `dark` | dark | 44.8 | 0.2 | `#171311` | 0.0069 | `#ffc1a5` |
| `ethereal` | dark | 279.6 | 0.129 | `#131317` | 0.0067 | `#c4caff` |
| `gruvbox` | dark | 179.2 | 0.055 | `#101514` | 0.0070 | `#afd6cd` |
| `hackerman` | dark | 149 | 0.17 | `#111512` | 0.0070 | `#83e095` |
| `horizon-dark` | dark | 9.5 | 0.177 | `#171213` | 0.0066 | `#ffbcc6` |
| `kanagawa` | dark | 99.1 | 0.039 | `#151410` | 0.0070 | `#d1cdb7` |
| `kanagawa-dragon` | dark | 228.4 | 0.033 | `#101517` | 0.0071 | `#bcd0d9` |
| `last-horizon` | dark | 33.3 | 0.037 | `#171311` | 0.0069 | `#e0c9c3` |
| `lumon` | dark | 233.1 | 0.08 | `#101417` | 0.0067 | `#a5d4ee` |
| `matte-black` | dark | 66.5 | 0.158 | `#161310` | 0.0067 | `#ffc180` |
| `miasma` | dark | 117.3 | 0.078 | `#131410` | 0.0068 | `#c9d2a6` |
| `monokai` | dark | 212 | 0.108 | `#101516` | 0.0070 | `#85d9ea` |
| `nord` | dark | 248.7 | 0.059 | `#111417` | 0.0068 | `#b6cfe9` |
| `obsidian-anuppuccin-dark` | dark | 253.3 | 0.152 | `#111417` | 0.0068 | `#a8d0ff` |
| `obsidian-baseline-dark` | dark | 203.8 | 0.036 | `#101515` | 0.0070 | `#b8d2d4` |
| `obsidian-blue-topaz-dark` | dark | 116.5 | 0.157 | `#131410` | 0.0068 | `#c7d678` |
| `obsidian-cybertron` | dark | 106.9 | 0.123 | `#141410` | 0.0069 | `#d3d187` |
| `obsidian-its-dark` | dark | 22.5 | 0.109 | `#171212` | 0.0066 | `#ffbeba` |
| `obsidian-things-dark` | dark | 257.5 | 0.2 | `#121417` | 0.0069 | `#b1d1ff` |
| `osaka-jade` | dark | 162.8 | 0.085 | `#111513` | 0.0070 | `#a2d8bd` |
| `retro-82` | dark | 58.4 | 0.126 | `#171310` | 0.0069 | `#fec091` |
| `ristretto` | dark | 36.7 | 0.131 | `#171311` | 0.0069 | `#ffc0ae` |
| `solarized-dark` | dark | 85.7 | 0.134 | `#151410` | 0.0070 | `#ecca80` |
| `vinland-saga-2` | dark | 269.5 | 0.165 | `#121417` | 0.0069 | `#bbcdff` |
| `wallhaven-gwmg23` | dark | 134.7 | 0.099 | `#121511` | 0.0071 | `#b7d8a6` |
| `catppuccin-latte` | light | 297 | 0.2 | `#fbfaff` | 0.9610 | `#7044b9` |
| `everforest-light` | light | 236.3 | 0.112 | `#f7fcff` | 0.9661 | `#186b94` |
| `flexoki-light` | light | 254.8 | 0.131 | `#f9fbff` | 0.9635 | `#3064a3` |
| `gruvbox-light` | light | 199.5 | 0.066 | `#f7fcfd` | 0.9649 | `#366d70` |
| `horizon-light` | light | 18.8 | 0.2 | `#fffaf9` | 0.9647 | `#b22339` |
| `light` | light | 262.9 | 0.2 | `#f9fbff` | 0.9635 | `#295ac6` |
| `obsidian-its-light` | light | 24.2 | 0.134 | `#fffaf9` | 0.9647 | `#9b4441` |
| `obsidian-shimmering-focus-light` | light | 39.2 | 0.163 | `#fffaf8` | 0.9641 | `#a43e17` |
| `tokyo-night-light` | light | 260.3 | 0.097 | `#f9fbff` | 0.9635 | `#466394` |
| `white` | light | 89.9 | 0.02 | `#fdfbf7` | 0.9659 | `#676358` |
<!-- generated:end -->

## 8. Where Basalt's token model is genuinely better

| Concern            | Obsidian 1.14.4                                    | Basalt                                                                      |
| ------------------ | -------------------------------------------------- | --------------------------------------------------------------------------- |
| Layering           | none — every token is a peer in one namespace      | base → semantic → component, direction enforced                             |
| Source of truth    | hand-written `app.css`, plus every theme's own CSS | `packages/theme/tokens/*.json` + per-theme seeds → generated `globals.css`  |
| Contrast           | unmanaged                                          | `packages/theme/gates.ts` + `contrast-baseline.json` + `contrast-report.md` |
| Dead tokens        | unknown, unmeasured                                | `check-tokens.mjs` fails the build                                          |
| Theme contribution | theme CSS may override any of 1117 tokens          | theme may override 58 palette slots                                         |

Keep it. The gap to close is coverage, not design.

## 9. Where the gap bites

The chain is mechanical: missing token → literal at the component layer →
per-theme inconsistency that no gate catches.

Evidence of the literals already in place:

- `packages/editor/src/block-widgets/table-theme.ts` — `padding: "4px 8px"`
  (lines 32, 50), `padding: "8px 22px 22px"` (line 114), `padding: "3px 7px"`
  (line 185). Obsidian reaches the same 4px/8px values through
  `--size-2-2`/`--size-4-2`, so the numbers match today and will drift the
  moment any scale changes.
- 63 inline `px`/`rem` literals for `padding|margin|gap|fontSize|lineHeight|
minWidth|height` across `packages/editor/src`, `packages/ui/src`,
  `apps/desktop/src`.
- 72 `z-index` usages in 13 distinct values (`z-10` ×24, `z-50` ×17, `z-[100]`
  ×4, …), with no layer tokens — Obsidian has ten (`--layer-menu`, `--layer-modal`,
  `--layer-popover`, `--layer-notice`, …).
- `check-tokens.mjs` bans literal colours in derived layers but nothing scans
  TypeScript for literal lengths, so none of the above is caught.

Missing scales (see §5) are the reason this keeps happening: with one spacing
token (`4px`), a full type scale, and zero font-weight / border-width / z-index
tokens, a component author has nothing to reference.

## 10. Recommendations

Ordered by user-visible impact per unit of risk. All are `[I]` — inferred from
the tables above; none is an Obsidian parity demand.

| #   | Action                                                                                                                                                         | Why                                                                                                 | Blast radius                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1   | Add a spacing/size scale (`--sat-space-*`: 2/4/6/8/12/16/20/24/32) mapped to Obsidian's `--size-2-*` / `--size-4-*`                                            | kills the largest class of literals; makes 25k-vault UI density tunable in one place                | base layer + component layer; no visual change if values match today's literals    |
| 2   | Add `--sat-z-*` layer tokens and swap the 13 ad-hoc values                                                                                                     | overlay stacking is currently unfalsifiable; a modal/menu race is untestable                        | renderer-wide but mechanical                                                       |
| 3   | Add `--sat-font-weight-*` and `--sat-border-width`                                                                                                             | heading weights are hardcoded in `component.json` (`h1Weight = 700`), so a theme cannot tune weight | base layer only                                                                    |
| 4   | Introduce component-layer tokens for form controls + chrome surfaces (input, button, toggle, slider, radio, checkbox, menu, tooltip, notice, modal, scrollbar) | 35 families × 0 tokens is where per-theme drift originates                                          | contract change for shadcn primitives; largest item, do it after 1–3               |
| 5   | Widen theme expressiveness: allow per-theme typography/contrast overrides, not just `{hue, chroma}`                                                            | makes 38 themes actually feel distinct; today they cannot differ in luminance                       | `packages/theme/build.ts` + seed schema + gates; needs a contrast-baseline refresh |
| 6   | Do **not** adopt Obsidian's flat namespace or its `--bases-*`/`--touch-*` naming                                                                               | pure legacy shape (Bases is a newer feature, but the naming is flat by construction)                | —                                                                                  |

## 11. Unknowns — what Phase A cannot answer

- Whether the _rendered_ result matches Obsidian for any family. Token presence
  is not computed-style parity; that needs CDP against a running Obsidian
  (`--remote-debugging-port`) with the same note open in both apps.
- Which of the 813 flagged concept gaps are real misses vs naming variance. The
  keyword heuristic is deliberately coarse; `data/token-crosswalk.json` carries
  every gap name so a domain doc can adjudicate.
- Whether the themepicker's visual gaps are layout or z-order: both are outside
  the token surface, so they belong in `03-theming.md`, not here.
