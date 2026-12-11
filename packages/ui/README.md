# @workspace/ui — Visual Primitives

The primitive UI layer for Basalt. **Props in, DOM out. Zero business logic.**

## Responsibility

All visual components that pass the three-layer litmus test:

> "Can this render in an empty `index.html` with zero backend?"

Components in this package MUST NOT:

- Call `window.basalt.invoke()` or any host IPC
- Import from `electron`
- Import from `apps/desktop/`
- Manage business state (no Zustand stores, no data fetching)
- Import from feature-level packages

They MAY contain:

- Internal UI state (hover, open/close, scroll position)
- Refs for DOM measurement
- Event handlers that call prop callbacks
- Layout/styling using Tailwind + `--sat-*` CSS variables (see `@workspace/theme`)

## Adapter Documentation

Each adapter component has documentation in `docs/ui/adapters/<name>.md` and a row in the adapter index at `docs/ui/adapters/README.md`. See that file for the full list of shipped adapters and their exports.

## Package Layout

## Package Layout

`package.json` exposes deep import paths — every module is importable on its
own for tree-shaking. The root barrel (`src/index.ts`) re-exports **only
utilities**; components are never imported from `@workspace/ui` itself.

```
src/
├── components/
│   ├── ui/             # Flat UI SDK adapters (see ADR-0136)
│   └── <feature>/      # Feature-group components — folder with an index.ts barrel
├── lib/                # cn, path utils, media classification
└── styles/             # globals.css + editor.css (theme tokens, editor chrome)
        ── imported once by apps/desktop/src/renderer/main.tsx; do not import per-component
```

### Convention: Folder vs Flat

| Rule                          | When to use                                                |
| ----------------------------- | ---------------------------------------------------------- |
| **Folder** (`dock/`, `tabs/`) | Multi-file components (types, subcomponents, index barrel) |
| **File** (`ui/button.tsx`)    | Atomic UI SDK adapter primitives                           |

Every feature folder MUST have an `index.ts` barrel that re-exports the public API.

## Components

### `components/ui/` — primitives (24 files)

UI SDK adapters per [ADR-0136](../../docs/adr/ui-layout/0136-ui-sdk-primitive-seam.md):
each wraps `@ui-sdk/react` and bakes in `--sat-*` tokens; callers import the
adapter, never the vendor package. Custom
atoms (`input-clear-button.tsx`, `spinner.tsx`) are marked below.

| File                | Exports                                                                                                                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accordion.tsx`     | `Accordion` + root/item/header/trigger/panel primitives                                                                                                                                      |
| `badge.tsx`         | `Badge`, `badgeVariants`                                                                                                                                                                     |
| `button.tsx`        | `Button`, `buttonVariants`                                                                                                                                                                   |
| `calendar.tsx`      | `Calendar`, `CalendarDayButton`                                                                                                                                                              |
| `checkbox.tsx`      | `Checkbox`, `CheckboxRoot`, `CheckboxIndicator`                                                                                                                                              |
| `context-menu.tsx`  | `ContextMenu` + trigger/content/item/checkbox-item/radio-item/label/separator/shortcut/group/sub/sub-content/sub-trigger/radio-group                                                  |
| `dialog.tsx`        | `Dialog` + close/content/description/footer/header/title/trigger                                                                                                              |
| `dialog-frame.tsx`  | `DialogFrame` (+ `DialogFrameProps`) — styled dialog shell on top of `Dialog`                                                                                                                |
| `dropdown-menu.tsx` | `DropdownMenu` + trigger/content/group/label/item/checkbox-item/radio-group/radio-item/separator/sub/sub-trigger/sub-content/shortcut                                                 |
| `input-clear-button.tsx` | `InputClearButton` (+ `InputClearButtonProps`) — custom shared clear/close disc with Obsidian glyph                                                                                      |
| `input.tsx`         | `Input`                                                                                                                                                                                      |
| `label.tsx`         | `Label`                                                                                                                                                                                      |
| `popover.tsx`       | `Popover` + trigger/content/description/header/title                                                                                                                                         |
| `popup-placement.ts` | `POPUP_PLACEMENT_DEFAULTS`, `resolvePopupPlacement`, `resolveMenuPlacement`, `resolveSelectPlacement`, `popupSurfaceClassName` (+ placement types) — pure placement resolvers shared by the popup adapters; no vendor imports |
| `popup-surface.tsx` | `PopupSurface` — internal popover surface using the placement resolvers |
| `scroll-area.tsx`   | `ScrollArea` (+ `ScrollAreaProps`), `ScrollBar`                                                                                                                                              |
| `search-input.tsx`  | `SearchInput` (+ `SearchInputProps`) — custom search field with built-in clear affordance                                                                                                  |
| `select.tsx`        | `Select` (+ `SelectItemData`), `SelectTrigger`, `SelectValue`, `SelectContent`, `SelectItem`, `SelectItemText`, `SelectItemIndicator` |
| `separator.tsx`     | `Separator`                                                                                                                                                                                  |
| `slider.tsx`        | `Slider` (Root/Control/Track/Indicator/Thumb namespace)                                                                                                                                      |
| `spinner.tsx`       | `Spinner` (+ `SpinnerProps`) — custom ring spinner                                                                                                                                           |
| `switch.tsx`        | `Switch`, `SwitchRoot`, `SwitchThumb`                                                                                                                                                        |
| `tabs.tsx`          | `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`, `tabsListVariants`                                                                                                                         |
| `textarea.tsx`      | `Textarea`                                                                                                                                                                                   |
| `tooltip.tsx`       | `Tooltip`, `TooltipTrigger`, `TooltipContent` (no provider; ui-sdk needs none)                                                                                                                             |

### Feature components (folders with barrels)

| Folder             | Public API                                                                                                                                                                                                                                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dock/`            | `DockPanel` (collapsible side panel, `side: "left" \| "right"`), `DockGroupStrip` (icon-only tab strip for a dock group) — the collapsible side-panel host, per ADR-043. **The `sidebar` folder was renamed `dock`; there is no `sidebar/`.** |
| `sash/`            | `Sash` (+ `SashProps`, `SashEdge`), `sashBorder` (+ `SashBorderEdge`) — centralized workspace sash for interactive resize handles and static chrome borders backed by `sash.css` and `--sat-sash-*` tokens. |
| `file-tree/`       | `FileTree`, `FileTreeNode`, `FileTreeContextMenu` (+ `FileTreeProps`, `FileNode`, `CopyAsFormat`, `FileTreeContextTargetKind`) — virtualized explorer tree; `FileTree` takes a **flat array of visible nodes**                                                                                                                                        |
| `ribbon/`          | `Ribbon` (+ `RibbonProps`), `RibbonItem` (+ `RibbonItemData`, `RibbonItemProps`) — far-left quick-access bar (Obsidian lexicon; renamed from `ActivityBar`)                                                                                                                                                                                           |
| `tabs/`            | `TabStrip` (+ `TabStripProps`), `Tab` (+ `TabProps`), `TabData` (from `types.ts`), `useTabOverflow`, `useTabDragDrop` — Chrome-strip tab strip with overflow menu, drag-drop and pin support                                                                                                                                  |
| `icons/`           | The shared glyph registry: `Icon`, `resolveIcon`, `glyphSvg`, `GLYPHS`, `GlyphName` — every icon in the app comes from here (ADR-115); also `BookOpenIcon`, `PenLineIcon`, `LinkIcon` and Obsidian view glyphs                                                                                                                                              |
| `command-palette/` | `CommandPalette` (+ `CommandPaletteProps`, `CommandItemProps`, `CommandItemRow`) — hand-rolled virtualized command palette                                                                                                                                                                                                                            |
| `confirm-dialog/`  | `ConfirmDialog` (+ `ConfirmDialogProps`)                                                                                                                                                                                                                                                                                                              |
| `palette-shell/`   | `PaletteShell` + header/footer (`PaletteShellHeader`, `PaletteShellFooter`), `PaletteVirtualList`, `HighlightedText` — the floating palette frame and virtualized list primitive. Clear/close uses the shared `InputClearButton`.                                                                                                                            |
| `indexing-toast/`  | `IndexingToast` (+ `IndexingToastProps`) — non-blocking vault indexing progress toast                                                                                                                                                                                                                                                                 |
| `brand/`           | `BasaltMark`, `BasaltWordmark` (+ props/size/variant types)                                                                                                                                                                                                                                                                                           |

## Utilities (root barrel)

```ts
// src/index.ts — the only root-barrel exports
cn(...inputs); // clsx + tailwind-merge
(basename,
  extensionOf,
  segmentsOf,
  stemOf, // path utils (@workspace/utils)
  isMarkdownPath,
  isCanvasPath,
  isDrawingPath,
  normalizePath,
  pathWithoutExt);
classifyMediaExtension(ext); // lib/media.ts
assetSurface(ext); // lib/media.ts
formatSize(bytes); // @workspace/utils
```

Path utils (`packages/utils/src/paths.ts`, re-exported here) — frontend parity with `basalt-types::path_utils`:

- `basename(path)` — final path component (filename or leaf directory)
- `stemOf(path)` — filename without trailing extension
- `extensionOf(path)` — extension without dot, lowercased (`""` when none)
- `segmentsOf(path)` — components with empty segments removed
- `isMarkdownPath(path)` — `.md`, case-insensitive
- `isCanvasPath(path)` — `.canvas`, case-insensitive
- `isDrawingPath(path)` — `.excalidraw.md` or `.excalidraw`

- `normalizePath(path)` — forward slashes, stripped of leading/trailing slashes

Asset formats (`lib/media.ts`, generated from `crates/basalt-types/src/asset_format.rs`):

- `classifyMediaExtension(ext)` → `"image" | "audio" | "video" | "pdf" | "document" | "other"` — _what is it_
- `assetSurface(ext)` → `"in-app" | "system"` — _where does it open_; `system` means the OS default handler
- `isInAppAsset(path)` — convenience for `assetSurface(extensionOf(path)) === "in-app"`
- `ASSET_VIEW_EXTENSIONS` — the dot-prefixed list the asset leaf registers

Kind and surface are independent: TIFF is an `image` with surface `system` (this renderer has no decoder), and MP4 is a `video` with surface `system` (no H.264). Never infer one from the other.

Do not edit `@workspace/utils`' generated `asset-formats.generated.ts`; run `bun run check:asset-formats` (or `cargo run -p basalt-types --bin gen-asset-formats`) after touching the Rust table.

## Usage

```tsx
// Import UI SDK adapter primitives from their full path:
import { Button } from "@workspace/ui/components/ui/button";
import { ScrollArea } from "@workspace/ui/components/ui/scroll-area";

// Import feature-group components from their barrel:
import { FileTree } from "@workspace/ui/components/file-tree";
import { TabStrip } from "@workspace/ui/components/tabs";
import { DockPanel } from "@workspace/ui/components/dock";

import { cn, basename, classifyMediaExtension } from "@workspace/ui";
```

The package ships no hooks — stateful tab/tree behaviour lives in the app
layer (`apps/desktop/src/renderer/`) on top of these primitives.

Don't import `@workspace/ui`-internal modules by relative path from outside
this package — use the exports map above (`./components/*`, `./lib/*`, and
the folder barrels).

## Styling Rules

- ✅ Use `--sat-*` CSS variables for ALL colors (see `@workspace/theme`)
- ✅ Use Tailwind for layout/spacing only (`flex`, `gap-2`, `p-4`, `w-full`)
- ❌ Never use hardcoded color values (hex, tailwind color classes, etc.)
- ❌ Never use `@apply` directives
- ✅ Prefer the UI SDK adapter primitives in `components/ui/` over raw
  Tailwind markup for anything interactive — keyboard nav, ARIA, focus
  trapping come for free ([ADR-0136](../../docs/adr/ui-layout/0136-ui-sdk-primitive-seam.md));
  callers import the adapter, never `@ui-sdk/*` directly; raw Tailwind only
  where no primitive covers the need (graph canvas, virtualized lists,
  layout wrappers)

## Vocabulary

| Term            | At the UI layer                                                                               |
| --------------- | --------------------------------------------------------------------------------------------- |
| **view**        | A side-dock panel hosted by the shell (`viewRegistry`) — `DockPanel` is the generic container |
| **leaf**        | The content type a tab renders — belongs to shell registrations, never to this package        |
| **tab**         | An open item in the tab strip — `TabData`, `TabStrip`                                      |
| **pane**        | A tab container — only leaks in as `dataPaneId` on tab pills                                  |
| **dock**        | The collapsible side panel host — `components/dock/`, **not** `sidebar/`                      |
| **ribbon**      | Far-left quick-access bar — `Ribbon`, `RibbonItem`                                            |
| **header band** | The 40px top row of one region — painted by that header                                       |

This package ships the _chrome_ for these concepts; the registries and state
(`viewRegistry`, `leafRegistry`, tab stores) live in the shell
(`apps/desktop`).

## Footnotes

[ADR-001](../../docs/adr/ui-layout/0001-design-tokens.md) — shadcn/Radix over raw HTML
[ADR-043](../../docs/adr/ui-layout/0043-workspace-layout.md) — Obsidian-style collapsible side dock
