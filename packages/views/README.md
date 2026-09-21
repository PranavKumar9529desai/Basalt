# @workspace/views — View & Leaf Registries (ADR-018)

Registries that let the shell render its workbench from **registrations, not
hardcoded imports**. Two kinds of contribution live here, plus the "app
object" seam leaves read through:

- **Views** — side-dock panels (`viewRegistry`, ADR-018 Phase 1, ADR-051
  side docks)
- **Leaves** — tab-content kinds (`leafRegistry`, ADR-018 Phase 2)
- **LeafServices** — `LeafServicesProvider` / `useLeafServices`, the
  cross-feature seam through which leaves read workbench state without
  importing feature stores (Obsidian's `app` object role)

The registries never import from features — registration happens in the
shell's explicit boot-time list
(`apps/tauri/src/app-shell/registrations.ts`), so the set of live
views/leaves is deterministic.

## When to use which

| Concept  | Registry       | Lines up with       | Where it renders       |
| -------- | -------------- | ------------------- | ---------------------- |
| **View** | `viewRegistry` | Sidebar / side dock | `SideDock` (app-shell) |
| **Leaf** | `leafRegistry` | A tab's content     | `Shell` (app-shell)    |

**Lexicon** (anchored to ADR-018 / VS Code): a _view_ is a side-dock panel
(file explorer, backlinks); a _leaf_ is the kind of content a tab renders
(markdown, graph, canvas, drawing, kanban). They are distinct concepts.

## Architecture

```
packages/views/
├── registry.ts           # ViewRegistry + viewRegistry singleton
├── types.ts              # ViewDescriptor, ViewSide, ViewIconType, ...
├── leaf-registry.ts      # LeafRegistry + leafRegistry singleton
├── leaf-types.ts         # LeafDescriptor, LeafProps, LeafTabInfo, ...
├── leaf-services.tsx     # LeafServices interface + Provider + hook
├── useDebouncedDocument.ts # shared document-leaf persistence policy
└── index.ts              # public API barrel (import ONLY from here)
```

Both registries follow the `@workspace/commands` pattern: providers
register by string key; consumers look up by string key.

## ViewRegistry (side docks)

```ts
import { viewRegistry } from "@workspace/views";

viewRegistry.register({
  type: "file-explorer", // stable unique id
  name: "Files", // human-readable, shown in tab switchers/tooltips
  icon: IconFolder, // Tabler-icon compatible
  side: "left", // "left" | "right"
  component: FileExplorer, // self-contained; reads app context
  // headerActions?: rendered in the dock header while active
  // closable?: boolean (default true), defaultOpen?: boolean (default true),
  // dockable?: ViewSide[], canPin?: boolean (default true),
  // keepAlive?: boolean (default true)
});
```

API: `register(view)` (warns + overwrites duplicates), `unregister(type)`,
`get(type)`, `getBySide(side)` (all views for a side, registration order),
`getAll()`. `SideDock` renders `viewRegistry.getBySide(side)`; `Shell`'s
`DockGroup` looks up views by `viewType` and honors `keepAlive === false`
(unmount hidden tabs).

`ViewDescriptor` fields: required `type`, `name`, `icon`
(`ViewIconType = ComponentType<{size?, stroke?}>`, Tabler icons match),
`side` (`"left" | "right"`), `component: ComponentType<Record<string, never>>`;
optional `headerActions` (`ViewHeaderActionsType`), `closable`,
`defaultOpen`, `dockable` (`ViewSide[]`, defaults to `[side]`; cross-dock
drag lands in Phase 3+), `canPin`, `keepAlive` — all five booleans default
to `true` and are consulted by the dock per ADR-051 (close affordance, boot
defaults only when no persisted layout exists, pin affordance, keep-mounted
behind hidden tabs). See [ADR-051](../../../docs/adr/051-obsidian-style-side-dock.md).

## LeafRegistry (tab content)

```ts
import { leafRegistry } from "@workspace/views";

leafRegistry.register({
  type: "markdown",
  name: "Markdown",
  icon: IconFileText, // optional
  extensions: [".md", ".markdown"],
  component: EditorView, // ComponentType<LeafProps>
});
```

API: `register(leaf)` (warns + overwrites duplicates), `unregister(type)`,
`get(type)`, `leafTypeForPath(path)` (resolve a path to a leaf type via its
`extensions`; **longest extension match wins**, case-insensitive; `null`
when nothing matches), `getAll()`. Tabs carry a `leafType` resolved at
creation time — app-shell's `useLeafServices` (shared/resolveLeafType.ts,
ADR-052) consumes the indexed `leafKind` payload when provided (zero IO),
otherwise `leafTypeForPath` with backend resolution as judge for `.md`
paths; always resolves, falling back to `"markdown"`.

`LeafDescriptor` fields: `type`, `name`, optional `icon`, `extensions`,
`component: ComponentType<LeafProps>` where
`LeafProps = { tab: LeafTabInfo; paneId: string }`.

`LeafTabInfo` is the minimal structural tab info passed to a leaf (`id`,
`path`, `title`, optional `leafType`, `viewMode: "edit" | "reading"`, and
transient `line`/`focusOnOpen`/`renameOnOpen`). The tabs feature's
`TabModel` is assignable to it.

### LeafProps example

```ts
function EditorView({ tab, paneId }: LeafProps) {
  const services = useLeafServices();
  // tab.id / tab.path / tab.title ...
  // paneId: register per-pane singletons against this pane's lifecycle
}
```

## LeafServices — the app object for leaves

Leaves stay decoupled from feature stores by reading only through
`useLeafServices()`, provided by `<LeafServicesProvider services={...}>`
(wrapped around leaf content by `Shell`). Its role is Obsidian's `app`
object.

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

Optional members — leaves MUST tolerate their absence (`resolveLeafType`
excepted: the shell always provides it; only unit tests may omit services):

| Member                             | Purpose                                                                                                                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveLeafType(path, leafKind?)` | Resolve the leaf type for a path (`Promise<string>`), ADR-052 — indexed `leafKind` fast path, else extension fast path, backend resolution as judge for `.md`; falls back to `"markdown"` |
| `resolveAsset(target)`             | Resolve an embed target (`![[target]]`) to a loadable asset URL; `null` when unresolvable                                                                                                 |
| `openSearch(query)`                | Open search with a pre-filled query                                                                                                                                                       |
| `getPastePolicy()`                 | Paste policy read at paste time (Files & links settings): `{defaultPasteMode, pastedUrlMode}`                                                                                             |
| `onToggleTask(action)`             | Toggle a ` ```tasks ` row's checkbox at `(path, line)` (`TaskRowActionFn`)                                                                                                                |
| `onEditTask(action)`               | Open the task-edit modal for a ` ```tasks ` row at `(path, line)` (`TaskRowActionFn`)                                                                                                     |
| `readPasteImage()`                 | Read an image from the OS clipboard (`Promise<PastedImageData \| null>`), drawing-canvas paste fallback (ADR-049)                                                                         |

```ts
function useLeafServices(): LeafServices {
  const services = useContext(LeafServicesContext);
  if (!services)
    throw new Error("useLeafServices must be used within LeafServicesProvider");
  return services;
}
```

The shell builds the stable `LeafServices` bag in
`apps/tauri/src/app-shell/features/tabs/hooks/useLeafServices.ts`; identity
is memoized so leaves never re-render on keystrokes.

## useDebouncedDocument — shared document-leaf persistence (ADR-035)

One deep module owning the load/dirty/debounce/flush invariants every
document leaf (canvas ADR-035, kanban ADR-050, drawing) used to hand-copy:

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

`useLeafServices` is tolerated as absent (isolated unit tests) — the hook
works without a provider. See
[ADR-035](../../../docs/adr/035-infinite-canvas.md).

## Adding a new panel or leaf

1. Implement the component (view: `ComponentType<Record<string, never>>`
   reading `useAppContext()`/stores; leaf: `ComponentType<LeafProps>`).
2. Register it in `apps/tauri/src/app-shell/registrations.ts`:
   `viewRegistry.register(...)` or `leafRegistry.register(...)` (lazy-load
   heavy leaves via `React.lazy`).
3. Done — no shell surgery. New features and future plugins use the
   identical registration path.

## Barrel exports (`src/index.ts`)

Values: `ViewRegistry`, `viewRegistry`, `LeafRegistry`, `leafRegistry`,
`LeafServicesProvider`, `useLeafServices`, `useDebouncedDocument`.

Types: `ViewDescriptor`, `ViewSide`, `ViewIconType`, `ViewHeaderActionsType`,
`LeafDescriptor`, `LeafProps`, `LeafTabInfo`, `LeafServices`,
`RenameResult`, `PastedImageData`, `UseDebouncedDocumentOptions`.

- `RenameResult` = `{ ok: true; path } | { ok: false; error }` — result of
  a leaf-initiated inline-title rename.
- `PastedImageData` = `{ kind: "encoded"; mime; data }` (real compressed
  bytes) or `{ kind: "rgba"; mime; data; width; height }` (planar RGBA to be
  re-encoded by the caller) — clipboard images whose native paste event
  carries none (ADR-049).
- `UseDebouncedDocumentOptions<T>` = `{ tab, debounceMs?, serialize, persist }`.
- ADRs: [018](../../../docs/adr/018-registry-driven-workbench.md),
  [051](../../../docs/adr/051-obsidian-style-side-dock.md),
  [052](../../../docs/adr/052-leaf-kind-resolution.md),
  [049](../../../docs/adr/049-clipboard-service-architecture.md).
