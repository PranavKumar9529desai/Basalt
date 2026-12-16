# @workspace/views — Unified View Registry (ADR-011)

Registries and services that let the shell render its workbench from
**registrations, not hardcoded imports**.

The package exports:

- **viewRegistry** — single authoritative registry for side-dock panels and central editor panes (`placement: "dock" | "pane" | "both"`)
- **descriptor `preview`** — optional rich preview component for search/switcher modal card previews, carried on the view descriptor itself
- **ViewServices** — `installViewServices` / `useViewServices`, the decoupled seam through which views read workbench state without importing feature stores
- **PickerServices** — `installPickerServices` / `usePickerServices`, the shell-installed candidate sources for file pickers

A **file picker** is not a view. It is an overlay mounted by the shell; the
picker services live here only to reuse the service-bag pattern that keeps
features from importing one another.

Registration happens in the shell's explicit boot-time list
(`apps/desktop/src/renderer/app-shell/registrations.ts`), making the set of live views
deterministic.

## Architecture

```
packages/views/
├── registry/
│   ├── view-registry.ts     # ViewRegistry + viewRegistry singleton
├── types/
│   ├── descriptor.ts        # ViewDescriptor, ViewSide, ViewPlacement, ...
│   ├── preview.ts           # PreviewDescriptor, PreviewRenderProps, ...
│   ├── services.ts          # ViewServices, RenameResult, ...
│   └── view-props.ts        # ViewProps, ViewTabInfo, ...
├── services/
│   ├── viewServicesStore.ts # module-installed singleton + change listeners
│   └── useViewServices.ts   # useViewServices() hook (useSyncExternalStore)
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
  glyph: "folder",
  placement: "both",
  side: "left",
  component: FileExplorerView,
});

// Central editor pane leaf registration
viewRegistry.register({
  type: "markdown",
  name: "Markdown",
  glyph: "file-text",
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
- `glyph`: optional canonical glyph name (string) resolved by `@workspace/ui`'s `resolveIcon`.
- `preview`: optional rich preview component (`ComponentType<PreviewRenderProps>`) for search/switcher previews.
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
`useViewServices()`. The shell installs the services object into a module-level
store (`installViewServices(services)`) while it renders, before docks and pane
bodies mount — there is no React context. Views read the installed object with
`useSyncExternalStore`, so re-installing a new object notifies them.

Required members:

| Member                      | Purpose                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `openNote(path, opts?)`     | Open a vault path through the single dispatch: facts → registered view in a tab, or the OS default app. Resolves to the tab id, or `null` for OS opens |
| `markTabDirty(id, b)`       | Flip a tab's dirty flag in the tabs store                                                                                                              |
| `findNote(name)`            | Resolve a wikilink target / note name to `{name, path}`, or `undefined`                                                                                |
| `getOpenTabIds()`           | Snapshot (`Set`) of every open tab id, across all panes (per-tab cache pruning)                                                                        |
| `getOpenTabPaths()`         | Snapshot (`Set`) of every open tab note path (path-based pruning)                                                                                      |
| `getTabInfo(id)`            | Live `{path, title}` for a tab id, or `null` if closed                                                                                                 |
| `onTabStructureChanged(cb)` | Subscribe to structural tab mutations (open/close/pin/rename); returns unsubscribe                                                                     |
| `activeNote`                | Active note `{path, name}` or `null` (e.g. graph's local-graph root)                                                                                   |
| `openPinned(note, opts?)`   | Open a note as a pinned (non-preview) tab; returns tab id. `opts.activate?`                                                                            |
| `renameNote(tab, newName)`  | Rename the note behind a tab; returns `Promise<RenameResult>` (repoints path/title, refreshes tree, rewrites wikilinks)                                |

Optional members:

| Member                 | Purpose                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `resolveAsset(target)` | Resolve an embed target (`![[target]]`) to a loadable asset URL; `null` when unresolvable                         |
| `openSearch(query)`    | Open search with a pre-filled query                                                                               |
| `getPastePolicy()`     | Paste policy read at paste time (Files & links settings): `{defaultPasteMode, pastedUrlMode}`                     |
| `onToggleTask(action)` | Toggle a ` ```tasks ` row's checkbox at `(path, line)` (`TaskRowActionFn`)                                        |
| `onEditTask(action)`   | Open the task-edit modal for a ` ```tasks ` row at `(path, line)` (`TaskRowActionFn`)                             |
| `readPasteImage()`     | Read an image from the OS clipboard (`Promise<PastedImageData \| null>`), drawing-canvas paste fallback (ADR-041) |

```ts
function useViewServices(): ViewServices {
  const services = useSyncExternalStore(
    subscribeViewServices,
    getViewServices,
    getViewServices,
  );
  if (!services) throw new Error("useViewServices: no view services installed");
  return services;
}
```

The shell builds the `ViewServices` bag per vault runtime
(`createViewServices` in `app-shell/viewServices.ts`, installed by
`createAppRuntime`) and hands it to `installViewServices`; identity is stable
for the runtime's lifetime so views never re-render on keystrokes.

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
Host-boundary-free — `persist` is the injected seam:

```ts
const { isLoaded, markLoaded, saveNow, triggerSave } = useDebouncedDocument({
  tab,
  debounceMs = 500, // canvas 500, kanban 450, drawing 400
  serialize: () => /* read leaf refs, not React state */,
  persist: (payload) => /* the leaf's host invoke */,
});
```

Consumers such as `useViewServices` tolerate absent services (isolated unit tests)
— they skip host subscriptions instead of requiring an install. See
[ADR-028](../../docs/adr/spatial-views/0028-canvas-and-drawing.md).

## Adding a new panel or leaf

1. Implement the component (view: `ComponentType<ViewProps>` or `ComponentType<Record<string, never>>`).
2. Register it in `apps/desktop/src/renderer/app-shell/registrations.ts`:
   `viewRegistry.register(...)` (lazy-load heavy leaves via `React.lazy`).
3. Done — no shell surgery. First-party features and future plugins use the
   identical registration path.

## Barrel exports (`src/index.ts`)

Values: `ViewRegistry`, `viewRegistry`,
`getViewServices`, `installViewServices`, `subscribeViewServices`, `useViewServices`,
`useCachedPreview`, `useDebouncedDocument`, `useDocumentModel`.

Types: `ViewDescriptor`, `ResolvedViewDescriptor`, `ViewSide`, `ViewPlacement`,
`ViewComponent`, `ViewProps`, `ViewTabInfo`,
`ViewServices`, `PreviewDescriptor`, `PreviewRenderProps`, `RenameResult`,
`PastedImageData`, `UseDebouncedDocumentOptions`, `UseDocumentModelOptions`.

Related ADRs: [011](../../docs/adr/foundations/0011-workbench-registry.md),
[025](../../docs/adr/ui-layout/0043-workspace-layout.md),
[043](../../docs/adr/ui-layout/0043-workspace-layout.md),
[044](../../docs/adr/foundations/0044-leaf-kind-resolution.md).
