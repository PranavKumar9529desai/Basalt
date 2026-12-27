# @workspace/ui — Vanilla DOM Primitives

The React-free primitive UI layer for Basalt. **Props/variants in, DOM out.
Zero business logic, zero React.**

## Responsibility

Visual controls, DOM controllers, and token-baked helper surfaces that pass the
three-layer litmus test:

> "Can this render in an empty `index.html` with zero backend?"

Modules in this package MUST NOT:

- Call `window.basalt.invoke()` or any host IPC
- Import from `electron`
- Import from `apps/desktop/`
- Manage business state (no Zustand, no data fetching)
- Import from feature-level packages
- Import React/ReactDOM, `@ui-sdk/react`, or JSX

They MAY contain:

- Internal UI state (hover, open/close, scroll position)
- Refs for DOM measurement
- Event handlers that call option callbacks
- Layout/styling using Tailwind + `--sat-*` CSS variables (see `@workspace/theme`)

`check-ui-contract.mjs` enforces the zero-React/no-`.tsx`/no-JSX contract.

## Package Layout

`package.json` exposes deep import paths — every public module is importable on
its own for tree-shaking. The root barrel (`src/index.ts`) re-exports **only
utilities**; components are never imported from `@workspace/ui` itself.

```
src/
├── components/
│   ├── ui/                 # vanilla-primitive mounts + pure DOM/class helpers (ADR-0136/0151)
│   └── <feature>/          # feature-group DOM surfaces/controllers — folder with an index.ts barrel
├── lib/                    # cn, media, DOM signal bindings, reflow/sash/drag helpers
└── styles/                 # globals.css + editor.css (theme tokens, editor chrome)
        ── imported once by apps/desktop/src/renderer/main.ts; do not import per-component
```

Every feature folder MUST have an `index.ts` barrel that re-exports its public
API.

## Components

### `components/ui/` — vanilla primitive seam

Native controls are framework-free DOM mounts over pinned `@ui-sdk/core`
([ADR-0136](../../docs/adr/ui-layout/0136-ui-sdk-primitive-seam.md),
[ADR-0151](../../docs/adr/ui-layout/0151-vanilla-ui-signals-basalt-view.md)).
One isolated renderer adapter (`vanilla-primitive/renderer-adapter.ts`) owns
private vendor renderer calls; callers import the package subpaths and never
`@ui-sdk/*`. First-party UI has no React adapters — the old `.tsx` stub/adaptor
files were deleted in Stage 4.

Public package subpaths for this seam:

| Export subpath | Source | Exports |
| --- | --- | --- |
| `@workspace/ui/components/ui/vanilla-primitive` | `src/components/ui/vanilla-primitive/index.ts` | `mountVanillaButton`, `mountVanillaInput`, `mountVanillaSegmentedControl`, `mountVanillaToggle`, `mountVanillaDialog`, `mountVanillaMenu`, `mountVanillaTooltip`, `mountVanillaPopover`, `mountVanillaSelect`, `mountVanillaSwitch`, `mountVanillaCheckbox`, `mountVanillaSlider`, `mountVanillaProgress` (+ `Vanilla*Options`/control/types, `VanillaAttributes`) — agent-visible through the vendor primitive instances |
| `@workspace/ui/components/ui/agent` | `src/components/ui/agent.ts` | `createAgent`, `AgentComponent` — adapter door for the vendor agent factory |

The remaining `src/components/ui/*.ts` modules are package-private helpers
(not in `package.json` exports; imported by relative path inside `packages/ui`):

| Internal module | Exports |
| --- | --- |
| `ui/button.ts` | `buttonVariants` (cva token classes) |
| `ui/input-clear-button.ts` | `createInputClearButtonElement` (+ options) — shared clear/close disc |
| `ui/segmented-control.ts` | `segmentedControlRootClassName`, `segmentedControlItemClassName`, `segmentedControlIndicatorClassName` (+ state/option types) |
| `ui/toggle.ts` | `toggleClassName` (+ state/option types) |
| `ui/popup-placement.ts` | `POPUP_PLACEMENT_DEFAULTS`, `resolvePopupPlacement`, `resolveMenuPlacement`, `resolveSelectPlacement`, `popoverContentClassName`, `menuContentClassName`, `selectContentClassName`, `tooltipContentClassName` (+ placement and change-detail types) — pure placement/class resolvers; no vendor imports |

`src/components/ui/vanilla-primitive/renderer-adapter.ts` is the private vendor
renderer seam; `shared.ts` carries attribute merge and slot-mount lifecycle for
mounts. Neither is exported by `package.json`.

### Feature components (folders with barrels)

| Folder | Public API |
| --- | --- |
| `brand/` | `createBasaltMarkIcon`, `createBasaltMarkElement` (+ `MarkSize`) |
| `command-palette/` | `createCommandPaletteSurface`, `CommandPaletteSurface` (+ option types), `createCommandRow`, `splitCommandName`, `CommandItemProps` — imperative command palette surface and row renderer over the prompt stack |
| `confirm-dialog/` | `mountConfirmDialog` (+ handle/option types) |
| `dock/` | `dockWidth` helpers — dock geometry; the side panel DOM lives in `features/workspace` + `app-shell` |
| `file-picker/` | `FilePickerController`, `FilePickerSurface`, `createFilePickerSurface`, `createPickerRow` (+ `FilePickerProps`, `PickerCandidate`, `PickerControllerState`, `PickerSource`) — shared picker seam for quick switcher and canvas pickers |
| `file-tree/` | `FileNode` type only — the explorer tree is an imperative native view in `app-shell/views/` |
| `icons/` | Pure re-exports from `@workspace/icons`: `createIconSvg`, `createDockToggleIcon`, `resolveIconName`, `resolveIconTarget`/`resolveIcon`, `GLYPHS`, `ICON_ALIASES` and glyph/element types — every icon uses semantic names; React glyph components were deleted |
| `indexing-toast/` | `mountIndexingToast` (+ handle/option types) |
| `lightbox/` | `mountImageLightbox` (+ handle/props/image types) |
| `obsidian-import-toast/` | `mountObsidianImportToast` (+ handle/option types) |
| `palette-shell/` | `HighlightedText` highlight helpers from `highlight.ts` (`createHighlightedTextElement` lives in `prompt/`) |
| `prompt/` | `PromptShell`, `PromptHeader`, `PromptFooter`, `PromptList`, `PromptNav`, `TemplatePickerSurface`, DOM row/highlight helpers — framework-free shared prompt stack over `@tanstack/virtual-core` |
| `recovery-toast/` | `mountRecoveryToast` (+ handle/option types) |
| `sash/` | `sashBorder` helpers backed by `sash.css` and `--sat-sash-*` tokens |
| `searchable-picker/` | `reorderIds` + shared picker types |
| `tabs/` | `TabData`/type contracts, tab styles, and reflow geometry helpers; the tab strip DOM is owned by `features/workspace` |
| `theme-preview/` | `mountThemeDock`, `mountThemeSpecimenGrid`, `createThemePickerNavigation`, `orderThemesByPolarity`, `deriveThemeSpecimenColors`, `themeSwatchSlices` (+ handle/option/swatch types) |
| `window-controls/` | `mountWindowControls` (+ handle/option types) |

Deep-imported non-folder modules exposed by `package.json`:

- `@workspace/ui/components/benchmarkTiming` (`src/components/benchmarkTiming.ts`) — `frame`, `settle`
- `@workspace/ui/components/preview` (`src/components/preview.ts`) — preview classification/truncation/cache helpers + `PickerServices` type

## Utilities (root barrel)

```ts
// src/index.ts — the only root-barrel exports
cn(...inputs); // clsx + tailwind-merge
assetMimeType(ext);
assetSurface(ext);
classifyMediaExtension(ext);
isInAppAsset(path);
ASSET_VIEW_EXTENSIONS;
// plus the pure @workspace/utils/pure surface (path helpers, DisposableStore, signals, …)
```

Asset formats (`lib/media.ts`, generated from `crates/basalt-types/src/asset_format.rs`):

- `classifyMediaExtension(ext)` → `"image" | "audio" | "video" | "pdf" | "document" | "other"` — _what is it_
- `assetSurface(ext)` → `"in-app" | "system"` — _where does it open_; `system` means the OS default handler
- `isInAppAsset(path)` — convenience for `assetSurface(extensionOf(path)) === "in-app"`
- `ASSET_VIEW_EXTENSIONS` — the dot-prefixed list the asset leaf registers

Kind and surface are independent: TIFF is an `image` with surface `system` (this
renderer has no decoder), and MP4 is a `video` with surface `system` (no H.264).
Never infer one from the other.

Do not edit `@workspace/utils`' generated `asset-formats.generated.ts`; run
`bun run check:asset-formats` (or `cargo run -p basalt-types --bin gen-asset-formats`)
after touching the Rust table.

## Usage

```ts
// Native controls: mount a vanilla primitive instead of hand-rolling DOM
import {
  mountVanillaButton,
  mountVanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";

const button = mountVanillaButton({
  ariaLabel: "Save",
  onClick: save,
});
button.element.classList.add("sat-type-body");
document.body.appendChild(button.element);

const tooltip = mountVanillaTooltip({
  triggerEl: button.element,
  text: "Save note",
});

// Icons through the shared DOM icon registry
import { createIconSvg } from "@workspace/ui/components/icons";
const icon = createIconSvg("bookmark", { size: 16 });

// Feature surfaces and shared utilities through their barrels
import { createCommandPaletteSurface } from "@workspace/ui/components/command-palette";
import { cn, basename, classifyMediaExtension } from "@workspace/ui";
```

Callers never import `@ui-sdk/*` directly; vendor imports live only in
`packages/ui/src/components/ui/vanilla-primitive/` (private renderer adapter)
and `ui/agent.ts` (agent bridge door). The package ships no React hooks —
stateful view behaviour lives in the app layer (`apps/desktop/src/renderer/`).

Don't import `@workspace/ui`-internal modules by relative path from outside
this package — use the exports map above (`./components/*` explicit entries,
`./lib/*`, and the folder barrels). (`./components/*` is not a wildcard.)

## Styling Rules

- ✅ Use `--sat-*` CSS variables for ALL colors (see `@workspace/theme`)
- ✅ Use Tailwind for layout/spacing only (`flex`, `gap-2`, `p-4`, `w-full`)
- ❌ Never use hardcoded color values (hex, tailwind color classes, etc.)
- ❌ Never use `@apply` directives
- ✅ Prefer `vanilla-primitive/` mounts for interactive controls — keyboard
  nav, ARIA, focus trapping, and agent descriptors come from `@ui-sdk/core`
  ([ADR-0136](../../docs/adr/ui-layout/0136-ui-sdk-primitive-seam.md),
  [ADR-0151](../../docs/adr/ui-layout/0151-vanilla-ui-signals-basalt-view.md));
  raw Tailwind/DOM only where no primitive covers the need (graph canvas,
  virtualized list internals, layout wrappers, vendor islands)
- Vendor islands (`features/canvas`, `features/drawing`) render their own
  vendored React presentation HTML via `lib/vendorUi.tsx`; their agent-coverage
  limits are documented in `shared/components/VendorViewProps.ts`

## Vocabulary

| Term | At the UI layer |
| --- | --- |
| **view** | A side-dock or main surface registered as a native `BasaltView` descriptor in `app.views`; `app-shell` hosts the leaf chrome |
| **leaf** | One open tab's host (`WorkspaceLeaf`) — belongs to the imperative workspace/app shell, never to this package |
| **tab** | An open item in the tab strip — `TabData` type + tab styles |
| **pane** | A tab container — owned by `features/workspace` |
| **dock** | The collapsible side panel host — `components/dock/` geometry helpers, **not** `sidebar/` |
| **ribbon** | Far-left quick-access bar — native chrome in `app-shell`; no React component here |
| **header band** | The 40px top row of one region — painted by that header |

This package ships the _DOM/primitive chrome_; the registries and state
(`app.views`, vault runtime stores, workspace tree) live in the app
(`apps/desktop`).

## Footnotes

[ADR-0136](../../docs/adr/ui-layout/0136-ui-sdk-primitive-seam.md) — UI SDK primitive seam (amended by ADR-0151)
[ADR-0151](../../docs/adr/ui-layout/0151-vanilla-ui-signals-basalt-view.md) — vanilla UI, signals, native `BasaltView`
[ADR-0043](../../docs/adr/ui-layout/0043-workspace-layout.md) — Obsidian-style collapsible side dock
