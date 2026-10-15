# @workspace/views — Unified View Registry (ADR-011)

Registries and services that let the shell render its workbench from
**registrations, not hardcoded imports**.

The package exports:
- **viewRegistry** — single authoritative registry for side-dock panels and central editor panes (`placement: "dock" | "pane" | "both"`)
- **previewRegistry** — registry for search/switcher modal card previews
- **ViewServices** — `ViewServicesProvider` / `useViewServices`, the decoupled seam through which views read workbench state without importing feature stores

Registration happens in the shell's explicit boot-time list
(`apps/tauri/src/app-shell/registrations.ts`), making the set of live views
deterministic.

## Architecture

```
packages/views/
├── registry/
│   ├── view-registry.ts     # ViewRegistry + viewRegistry singleton
│   └── preview-registry.ts  # PreviewRegistry + previewRegistry singleton
├── types/
│   ├── descriptor.ts        # ViewDescriptor, ViewSide, ViewPlacement, ...
│   ├── preview.ts           # PreviewDescriptor, PreviewRenderProps, ...
│   ├── services.ts          # ViewServices, RenameResult, ...
│   └── view-props.ts        # ViewProps, ViewTabInfo, ...
├── services/
│   ├── ViewServicesContext.ts
│   ├── ViewServicesProvider.tsx
│   └── useViewServices.ts   # useViewServices() hook
├── hooks/
│   ├── useCachedPreview.ts
│   └── useDebouncedDocument.ts # shared document-leaf persistence policy
└── index.ts                 # public API barrel (import ONLY from here)
```

## ViewRegistry

All workbench surfaces (docks and central editor panes) register into `viewRegistry`.

```ts
import { viewRegistry } from "@workspace/views";

// Dock view registration
viewRegistry.register({
  type: "file-explorer",
  name: "Files",
  icon: IconFolder,
  placement: "both",
  side: "left",
  component: FileExplorerView,
});

// Central editor pane leaf registration
viewRegistry.register({
  type: "markdown",
  name: "Markdown",
  icon: IconFileText,
  placement: "both",
  extensions: [".md", ".markdown"],
  component: MarkdownLeaf,
  canRename: true,
  canToggleMode: true,
});
```

### ViewDescriptor fields

- `type`: unique stable id (e.g. `"file-explorer"`, `"markdown"`, `"canvas"`, `"drawing"`).
- `name`: human-readable title shown in tab switchers, tooltips, and headers.
- `icon`: optional `ViewIconType` (`ComponentType<{ size?, stroke?, className? }>`).
- `placement`: `"dock" | "pane" | "both"` (defaults to `"both"`).
- `side`: `"left" | "right"` (default side if mounted in a dock).
- `extensions`: file extensions handled by this view in the editor pane (e.g. `[".md", ".markdown"]`, `[".canvas"]`).
- `component`: React component accepting `ViewProps` (pane tabs) or empty props (dock views).
- `canRename`: boolean flag enabling rename affordance in `LeafHeader`.
- `canToggleMode`: boolean flag enabling edit/reading mode toggle in `LeafHeader`.
- `canPin`: boolean flag (dock tab pin affordance).
- `keepAlive`: boolean flag (whether hidden dock tab stays mounted via CSS).
- `closable`: boolean flag (whether dock tab is closable via right-click).
- `defaultOpen`: boolean flag (participates in boot-time dock defaults).

## ViewServices — decoupled workbench state

Views and editor leaves stay decoupled from feature stores by reading only through
`useViewServices()`, provided by `<ViewServicesProvider services={...}>`.

Required members:

| Member                      | Purpose                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `openNote(path)`            | Open a note in a (preview) tab — wikilinks, backlinks, search                                                           |
| `markTabDirty(id, b)`       | Flip a tab's dirty flag in the tabs store                                                                               |
| `findNote(name)`            | Resolve a wikilink target / note name to `{name, path}`, or `undefined`                                                 |
| `getOpenTabIds()`           | Snapshot (`Set`) of every open tab id, across all panes (per-tab cache pruning)                                         |
| `getOpenTabPaths()`         | Snapshot (`Set`) of every open tab note path (path-based pruning)                                                       |
| `getTabInfo(id)`            | Live `{path, title}` for a tab id, or `null` if closed                                                                  |
| `onTabStructureChanged(cb)` | Subscribe to structural tab mutations (open/close/pin/rename); returns unsubscribe                                      |
| `activeNote`                | Active note `{path, name}` or `null` (e.g. graph's local-graph root)                                                    |
| `openPinned(note, opts?)`   | Open a note as a pinned (non-preview) tab; returns tab id. `opts.activate?`                                             |
| `renameNote(tab, newName)`  | Rename the note behind a tab; returns `Promise<RenameResult>` (repoints path/title, refreshes tree, rewrites wikilinks) |

Optional members:

| Member                             | Purpose                                                                                                                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveLeafType(path, leafKind?)` | Resolve the leaf type for a path (`Promise<string>`), ADR-044 — indexed `leafKind` fast path, else extension fast path, backend resolution as judge for `.md`; falls back to `"markdown"` |
| `resolveAsset(target)`             | Resolve an embed target (`![[target]]`) to a loadable asset URL; `null` when unresolvable                                                                                                 |
| `openSearch(query)`                | Open search with a pre-filled query                                                                                                                                                       |
| `getPastePolicy()`                 | Paste policy read at paste time (Files & links settings): `{defaultPasteMode, pastedUrlMode}`                                                                                             |
| `onToggleTask(action)`             | Toggle a ` ```tasks ` row's checkbox at `(path, line)` (`TaskRowActionFn`)                                                                                                                |
| `onEditTask(action)`               | Open the task-edit modal for a ` ```tasks ` row at `(path, line)` (`TaskRowActionFn`)                                                                                                     |
| `readPasteImage()`                 | Read an image from the OS clipboard (`Promise<PastedImageData \| null>`), drawing-canvas paste fallback (ADR-041)                                                                         |

```ts
function useViewServices(): ViewServices {
  const services = useContext(ViewServicesContext);
  if (!services)
    throw new Error("useViewServices must be used within ViewServicesProvider");
  return services;
}
```

The shell builds the stable `ViewServices` bag in
`apps/tauri/src/shared/useViewServices.ts`; identity is memoized so views
never re-render on keystrokes.

## useDebouncedDocument — shared document-leaf persistence (ADR-028)

One deep module owning the load/dirty/debounce/flush invariants every
document leaf (canvas ADR-028, kanban ADR-042, drawing) used to hand-copy:

1. **Never save before the first load resolves** — saves are no-ops until
   the leaf calls `markLoaded()`.
2. **Debounced trailing save** — `triggerSave()` coalesces mutations into
   one write `debounceMs` after the last one, and marks the tab dirty
   immediately (the tab dot appears on edit, not on save).
3. **Flush on unmount / tab close ONLY if loaded AND dirty** — a clean tab
   never touches the disk; an unloaded tab never writes a fallback document
   over a real one.
4. **`markTabDirty` toggling matches the write state** — dirty on edit,
   clean only after a successful save.

The leaf supplies only the two leaf-shaped callbacks; the policy itself is
Tauri-free — `persist` is the injected seam:

```ts
const { isLoaded, markLoaded, saveNow, triggerSave } = useDebouncedDocument({
  tab,
  debounceMs = 500, // canvas 500, kanban 450, drawing 400
  serialize: () => /* read leaf refs, not React state */,
  persist: (payload) => /* the leaf's Tauri invoke */,
});
```

`useViewServices` is tolerated as absent (isolated unit tests) — the hook
works without a provider. See
[ADR-028](../../../docs/adr/028-infinite-canvas.md).

## Adding a new panel or leaf

1. Implement the component (view: `ComponentType<ViewProps>` or `ComponentType<Record<string, never>>`).
2. Register it in `apps/tauri/src/app-shell/registrations.ts`:
   `viewRegistry.register(...)` (lazy-load heavy leaves via `React.lazy`).
3. Done — no shell surgery. First-party features and future plugins use the
   identical registration path.

## Barrel exports (`src/index.ts`)

Values: `ViewRegistry`, `viewRegistry`, `PreviewRegistry`, `previewRegistry`,
`ViewServicesContext`, `ViewServicesProvider`, `useViewServices`, `useCachedPreview`,
`useDebouncedDocument`, `useDocumentModel`.

Types: `ViewDescriptor`, `ViewSide`, `ViewPlacement`, `ViewIconType`,
`ViewHeaderActionsType`, `ViewComponent`, `ViewProps`, `ViewTabInfo`,
`ViewServices`, `PreviewDescriptor`, `PreviewRenderProps`, `RenameResult`,
`PastedImageData`, `UseDebouncedDocumentOptions`, `UseDocumentModelOptions`.

Related ADRs: [011](../../../docs/adr/011-registry-driven-workbench.md),
[025](../../../docs/adr/025-split-pane-layout-tree.md),
[043](../../../docs/adr/043-obsidian-style-side-dock.md),
[044](../../../docs/adr/044-leaf-kind-resolution.md).
