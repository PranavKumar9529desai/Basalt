# Drawing feature — canvas background & theming

> **The drawing canvas background always matches the selected Basalt theme's
> editor surface colour. The drawing feature itself holds no colour.**

## How it works (transparent-canvas strategy)

1. **The canvas is transparent.** Every scene we create or load runs with
   `appState.viewBackgroundColor = "transparent"` (`lib/scene.ts` →
   `CANVAS_BG`). Excalidraw's renderer treats the literal string
   `"transparent"` as "clear the canvas, paint nothing" (`bootstrapCanvas` in
   upstream `renderer/helpers.ts` skips the fill).

2. **The editor pane _is_ the canvas background.** `DrawingView` paints
   `bg-[var(--sat-surface-1)]` behind the Excalidraw wrapper. Because the
   canvas is transparent, those tokens show through and _are_ the drawing
   surface. The tokens are theme-derived CSS custom properties, so:

   - select any theme (`packages/theme` ships 66 palettes — Dark, Dracula,
     Solarized, Catppuccin, Omarchy ports…) and the canvas follows automatically — **no colour lookup, no theme-switch sync,
     no hardcoded hex**;
   - light/dark theme switches repaint the pane and the canvas follows for free.

3. **The canvas-background picker is disabled** (`UIOptions.canvasActions.
changeViewBackgroundColor: false`) so a user-picked solid colour can't break
   the invariant.

## Why it was hard (and why the naive fix fails)

Excalidraw's background is **not a CSS background** — it is painted into the
canvas every frame from `appState.viewBackgroundColor`, and in dark mode every
painted colour passes through `applyDarkModeFilter`: **93% invert + 180° hue
rotate** (upstream `packages/common/src/colors.ts`). Consequences:

- Setting the editor's dark colour (e.g. `#0d0e12`) directly as the background
  **displays as a bright near-white** (`#DEDFDF`), because the filter inverts it.
- The naive "migrate `#ffffff` → editor colour" fix actively caused the white
  canvas in dark mode.
- A theme-dependent stored colour requires per-theme pre-inversion and a
  theme-change watcher, and still breaks on light/dark flips.

Transparency sidesteps the entire filter because **nothing is painted** — the
pane's already-correct, already-theme-driven pixels show through.

## Exports & embeds (`lib/export.ts`)

The live feature is colour-free, but a downloaded PNG/SVG should carry a
solid, theme-matching background. Exports therefore support a background mode:

- `"none"` (default) — transparent background; the note or editor surface
  shows through so drawings melt into their context.
- `"theme"` (used by the pane's SVG/PNG download actions) — bakes the live
  `--sat-surface-1` token into the file.

The dark-mode filter also applies at export time
(`applyDarkModeFilter(viewBackgroundColor, exportWithDarkMode)`), so baking a
solid colour in a dark-theme drawing feeds **`darkModePreInvert`** — the exact
upstream inverse (93%-invert undo + self-inverse 180° hue rotation),
re-implemented locally because the published `@excalidraw/excalidraw` bundle
does not export its colour helpers. The exporter's own filter then recovers the
exact token colour (verified round-trip; near-black surfaces saturate to
`#121212`, Excalidraw's own design ceiling — visually identical).

## Theme prop reactivity (`ExcalidrawWrapper`)

Excalidraw's `theme` prop (grid colour, element dark-filtering, chrome class)
tracks Basalt's `data-theme-mode` attribute (the first-class `dark|light` signal
— the theme _id_ is never parsed) via a `MutationObserver` — so even mid-session
theme switches keep grid and chrome consistent. Only the background
needs no handling; the rest of Excalidraw's theming still keys off its own
light/dark mode.

## Dark mode without the fullscreen filter (`lib/darkCanvasColors.ts`)

Upstream 0.18.1 renders dark mode by painting light colors and inverting the
WHOLE canvas bitmap per repaint
(`.excalidraw.theme--dark canvas { filter: invert(93%) hue-rotate(180deg) }`).
On software compositing that filter costs tens of ms per frame during every
stroke/drag/select — benchmarked paint p95 68–102ms on a 200-element scene
vs 43–58ms with the filter off (recorded in
[`docs/performance-baseline.md`](../../../../../../docs/benchmark-stats.md),
2026-09-23), while our
React commit stays 5–17ms. Documented upstream for years: excalidraw#2346
(frame drops dragging selections on blank canvas in dark mode), #9166
(shapes displayed with delay), #4616 (pen at 27 FPS, proposal to ditch filter
dark mode), obsidian-excalidraw#2520 (filter cost in complex CSS hosts).

We keep the transparent canvas (background merge is ours, untouched) and drop
only the filter: `drawing-chrome.css` sets `filter: none` on the dark canvas,
and `lib/darkCanvasColors.ts` maps element colors to the SAME values at
`strokeStyle`/`fillStyle` set time — the exact invert(93%) + hue-rotate(180°)
math, memoized per distinct color string (~100ns per set after warm). The
math is verified **byte-for-byte against upstream's own golden values**
(excalidraw#10578's `colors.test.ts` expectations — including the
counter-intuitive ones: `#ffffff` → `#121212`, `#ff0000` → `#ff9090` — are
pinned in our test suite). Stored scene data stays untouched
(Obsidian-compatible).

**0.18.1 has a second, JS-side dark filter: image elements.**
`generateElementCanvas` sets `ctx.filter = "invert(100%) hue-rotate(180deg)
saturate(1.25)"` in dark theme (`IMAGE_INVERT_FILTER`, gated on
`appState.theme === DARK` and a non-SVG image) immediately before drawing the
image, so the invert is baked into the per-element cache canvas the live
canvas blits later. Killing the CSS filter cannot undo those pixels — which is
why pasted and dropped images showed up inverted (dark screenshot turned
white) while shapes looked correct. `lib/darkCanvasColors.ts` therefore also
intercepts the **`filter` setter** and pins it to `none` whenever the mapping
owns the surface; `withDarkCanvasMappingSuspended` keeps exports on
Excalidraw's own filter.

**Two Excalidraw canvas classes must map, and both do:**

- The attached live surface — gated on its `.excalidraw.theme--dark`
  container class, read live per set (toggle-safe, sibling-leaf-safe).
- Excalidraw's detached per-element **cache canvases**
  (`generateElementCanvas` — used for static rects/arrows/freedraw/bound
  text). They have NO `.excalidraw` ancestor, so the wrapper
  (`ExcalidrawWrapper.tsx`) syncs a global `darkSurface` flag during its
  render pass — before Excalidraw's subtree paints. Cache canvases
  regenerate whenever the theme flips, so the flag is toggle-safe. This is
  what fixes the muted-statically-shapes / correct-active-element split.

**Exports stay raw by design:** Excalidraw's own export engine darkens its
canvases via `ctx.filter` in bootstrapCanvas, so mapped colors there would
double-invert. `withDarkCanvasMappingSuspended` brackets both
`exportSceneToSvg` and `exportSceneToBlob` (`lib/export.ts`, async-aware) —
SVG/PNG downloads and `![[drawing]]` embeds behave exactly as before the
interception existed.

Upstream's own fix is excalidraw#10578 (off CSS filters, merged 2026-01-04 —
JS color inversion in `packages/common/src/colors.ts` + `renderElement.ts`,
the same math we implement; master only — NOT in the 0.18.1 stable we pin,
and no release has shipped it as of 2026-09).

**What to watch for (future):** a stable `@excalidraw/excalidraw` release
containing filter-free interactive dark mode. The `next` snapshots already
have it (verified 2026-10: no `IMAGE_INVERT_FILTER`, `applyDarkModeFilter` /
`removeDarkModeFilter` in the JS), but no stable release does — `latest`
remains 0.18.1.
**Removal criteria:** on that upgrade, delete `lib/darkCanvasColors.ts` (+ its
test) and the `filter: none` rule — then verify dark strokes, images, and
SVG/PNG export. That upgrade also replaces `scrollToContent` with
`setViewport`, `exportToSvg`/`exportToBlob` with `exportScene`, and renames
the `excalidrawAPI` prop to `onExcalidrawAPI`, so `DrawingView.tsx`,
`ExcalidrawWrapper.tsx`, and `lib/export.ts` migrate with it.

Known limitation: dark-mode **export** (PNG via `exportToBlob`) still mixes raw
images with the theme filter (#8365) — out of scope for this module.

## Fonts

Excalidraw 0.18 does not ship its drawing fonts inside the JS chunk:
`ExcalidrawFontFace` builds `./fonts/<family>/<file>` URLs at runtime and
appends `https://esm.sh/...` as a fallback. The renderer CSP is
`font-src 'self' data:`, so that fallback is blocked and text silently renders
in the system serif.

`vite/plugins.ts` → `bundleExcalidrawFonts()` copies
`@excalidraw/excalidraw/dist/prod/fonts` to
`dist/renderer/excalidraw-assets/fonts/` at build time and serves
`/excalidraw-assets/fonts/*` from the package in dev. `src/renderer/index.html`
seeds `window.EXCALIDRAW_ASSET_PATH` with
`new URL("./excalidraw-assets/", document.baseURI).href` before any module
evaluates, so the local URL is first in every face's source list. The ESM
export is resolved to `dist/prod`, and its font file names match `dist/dev`, so
one copy serves both bundles. The copy is 13 MB / 234 files; `Xiaolai` (the CJK
companion for Excalifont) is 209 of them.

## Known boundaries

- Grid dots are Excalidraw's hardcoded per-theme colours (not token-derived);
  subtle on dark surfaces. Only fixable by forking upstream.
- Named/hsl colors pass through unmapped (Excalidraw normalizes element
  colors to hex/rgb before they reach the setter; upstream parses any CSS
  color via tinycolor2 — no consumer for that breadth in Basalt today).
- The `darkSurface` flag is a boolean, not refcounted: with two drawing
  leaves open, unmounting one resets it until the other re-renders. Cache
  repaints only occur on theme change in the remaining leaf, and all leaves
  share one app theme, so the window is empty in practice (see module
  header in `darkCanvasColors.ts`).
- The interception is prototype-wide, so while a dark drawing leaf is
  mounted a **detached** 2D canvas anywhere in the app (no `.excalidraw`
  ancestor) also has `filter` pinned to `none` and its colors mapped. No
  other Basalt surface sets `ctx.filter` on a 2D context today; if one ever
  needs an offscreen filter, scope the interception to Excalidraw's canvases
  instead of widening this exception.
- Floating chrome (toolbars, dialogs, the library panel) is toned by the
  `drawing-chrome.css` bridge: Excalidraw's `--color-primary*`/accent vars
  map to `--sat-excalidraw-*` theme tokens (orange on dark themes, blue on
  light). It must target BOTH `.excalidraw` and `.excalidraw.theme--dark`
  with a host-app prefix — dark mode redeclares the palette with higher
  specificity, which is why a plain `.excalidraw` override silently fails.
- Persisted scenes store `viewBackgroundColor: "transparent"` — a stable,
  theme-independent value. Legacy files carrying `#ffffff` are loaded
  transparent too.

## Vendor quarantine & agent coverage limits

Drawing runs as a lazy React vendor island (`@excalidraw/excalidraw`) mounted
behind a native `BasaltView` adapter in the single host React escape root
(`VENDOR_AGENT_COVERAGE_LIMITS` in `shared/components/VendorViewProps.ts`).

- **Covered agent surfaces:** none inside the Drawing vendor island. Host-owned
  shell chrome outside the island (tabs, ribbon, status bar, host overlays)
  remains agent-legible through vanilla primitives.
- **Uncovered island controls:** `DrawingHeaderActions` dropdown actions (mode
  toggle, export SVG/PNG, zoom to fit, load library URL), conflict/action
  banners, and raw Markdown textarea mode render plain HTML through
  `lib/vendorUi.tsx` with zero `@ui-sdk/core` descriptors.
- **Uncovered upstream internals:** Excalidraw's internal toolbar, style
  inspector, library drawer, and HTML canvas drawing surface/pointer gestures
  are upstream React-only UI without `@ui-sdk/core` agent descriptors.
