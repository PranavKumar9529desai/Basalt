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
│   ├── useDocumentLease.ts  # mount a leaf document on the authority
│   └── useDocumentModel.ts  # load/mutate/CAS-save model for simple leaves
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

## Document leaves — `useDocumentLease` / `useDocumentModel` (ADR-0140/44)

The canonical `DocumentAuthority` owns one state machine per path (shared
baseline revision, CAS saves, external-change probe, conflict and flush). A
leaf mounts as a cheap lease over it:

- **`useDocumentLease`** is the adapter seam: the leaf supplies
  `serialize/load/persist/fingerprint/apply`, the authority derives the CAS
  expectation (a leaf can never express a blind save), and geometry such as
  the debounce window stays leaf-shaped (canvas 500, kanban 450, drawing 400).
- **`useDocumentModel`** is the ready-made model for simple documents
  (calendar, kanban): atomic read-with-revision, `applyMutation`, debounced
  autosave, unmount flush, and conflict resolvers.

A failed load produces no lease at all, so an empty document can never
autosave over a real file. Clean leases adopt a sibling's save; leases with
real edits surface as a conflict instead of overwriting it. See
[ADR-0140](../../docs/adr/foundations/0140-data-flow-architecture.md).

## Adding a new panel or leaf

1. Implement the component (view: `ComponentType<ViewProps>` or `ComponentType<Record<string, never>>`).
2. Register it in `apps/desktop/src/renderer/app-shell/registrations.ts`:
   `viewRegistry.register(...)` (lazy-load heavy leaves via `React.lazy`).
3. Done — no shell surgery. First-party features and future plugins use the
   identical registration path.

## Barrel exports (`src/index.ts`)

Values: `ViewRegistry`, `viewRegistry`,
`getViewServices`, `installViewServices`, `subscribeViewServices`, `useViewServices`,
`useCachedPreview`, `useDocumentLease`, `useDocumentModel`.

Types: `ViewDescriptor`, `ResolvedViewDescriptor`, `ViewSide`, `ViewPlacement`,
`ViewComponent`, `ViewProps`, `ViewTabInfo`,
`ViewServices`, `PreviewDescriptor`, `PreviewRenderProps`, `RenameResult`,
`PastedImageData`, `DocumentCasExpectation`, `UseDocumentModelOptions`.

Related ADRs: [011](../../docs/adr/foundations/0011-workbench-registry.md),
[025](../../docs/adr/ui-layout/0043-workspace-layout.md),
[043](../../docs/adr/ui-layout/0043-workspace-layout.md),
[044](../../docs/adr/foundations/0044-leaf-kind-resolution.md).
