# T1: Live Miniature Workspace Preview Card

- **Type**: prototype
- **Status**: closed
- **Blocked by**: —

## Question

How should the live miniature Basalt workspace preview card be constructed and styled to stay pixel-crisp and accurately reflect any theme's CSS custom property tokens (`--sat-*`)?

## Context & Details

In the Omarchy theme picker, each card represents a rich snapshot of the system in that theme. For Basalt, the user chose **Option A: Live Miniature App Canvas**.

Key requirements:

1. **Scoped Theming**: The card root container sets `data-theme="{themeId}"` and `data-theme-mode="{mode}"`. Because all Basalt colors are driven by `--sat-*` CSS variables, every child element immediately inherits that theme's palette.
2. **Visual Components in the Mini Workspace**:
   - Left Ribbon: Mini accent icon, activity icons.
   - Left Sidebar / File Tree: Mini folder tree with 3-4 file rows, one actively selected with accent styling.
   - Tab Bar: 2-3 tabs, active tab highlighted with top border / accent dot.
   - Editor Body: Realistic markdown layout — H1 note title, a tag pill (`#project`), prose lines, a stylized blockquote with accent border, and a syntax-highlighted code block.
   - Status Bar: Tiny breadcrumb, word count badge, vim mode indicator.
3. **Rendering Strategy**:
   - Vector-accurate micro-layout using CSS flex/grid and scaled font-sizes (e.g., `text-[9px]`, `leading-tight`) or CSS `transform: scale(0.5)` with `transform-origin: top left`. A dedicated micro-layout is typically much crisper and sharper than raster downscaling.
4. **Card Frame**: Polished window chrome (subtle border `border-[var(--sat-layout-border)]`, rounded corners `rounded-xl`, shadow `shadow-2xl`, glass blur header).

## Deliverable

A `<ThemePreviewCard theme={theme} />` component that takes a `ThemeMeta` and renders a faithful, beautiful miniature Basalt window in pure CSS/React.

## Resolution

- Implemented `ThemePreviewCard` in `packages/ui/src/components/theme-preview/ThemePreviewCard.tsx`.
- Token-scoped container uses semantic `<button>` with `data-theme={theme.id}` and `data-theme-mode={theme.mode}`.
- Renders:
  - Window title bar with macOS traffic dots and miniature tab strip (`Architecture.md` active with accent border, `Daily.md` inactive).
  - Mini sidebar with file explorer tree and active accent pill.
  - Mini editor surface with H1 note title, tag pills (`#core`, `v1.0`), prose preview, syntax-highlighted code block, and accent callout.
  - Mini status bar with word count and a 4-color semantic palette swatch previewing `--sat-surface-1`, `--sat-surface-2`, `--sat-accent-primary`, `--sat-text-primary`.
- Full Vitest suite passing in `ThemePreviewCard.test.tsx`.
- Exported via `@workspace/ui/components/theme-preview`.
