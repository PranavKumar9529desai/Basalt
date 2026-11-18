# Shared Frontend Utilities (`@workspace/ui`)

> Extracted from CONVENTIONS.md §13 (2026-09-14).

Pure, framework-agnostic helper functions that are required across multiple features or packages belong in `@workspace/utils` (`packages/utils/src/`), re-exported by `@workspace/ui` so both names resolve to one definition.

### 13.1 Canonical Path Utilities (`packages/utils/src/paths.ts`)

Never re-implement string manipulation for note paths, extensions, or filenames across features. Always import the canonical helpers:

```ts
import {
  basename, // "folder/note.md" → "note.md"
  stemOf, // "folder/note.canvas" → "note"
  extensionOf, // "folder/note.md" → "md"
  segmentsOf, // "folder/note.md" → ["folder", "note.md"]
  isMarkdownPath, // true for .md / .markdown
  isCanvasPath, // true for .canvas
  isDrawingPath, // true for .drawing.md / .excalidraw.md / .drawing / .excalidraw
  isKanbanPath, // true for .kanban.md / .kanban
  isCalendarPath, // true for .calendar.md / .calendar
  normalizePath, // normalizes backslashes to forward slashes and trims leading/trailing slashes
  pathWithoutExt, // "folder/note.md" → "folder/note"
} from "@workspace/ui";
```

### 13.2 Path Operation Anti-Patterns

```ts
// ❌ WRONG — ad-hoc basename extraction
const name = path.split("/").pop() ?? path;
const name = path.slice(path.lastIndexOf("/") + 1);

// ✅ CORRECT
const name = basename(path);

// ❌ WRONG — ad-hoc extension removal / stem extraction
const title = path.replace(/\.md$/, "");
const title = basename(path).replace(/\.(md|canvas)$/, "");

// ✅ CORRECT
const title = stemOf(path);

// ❌ WRONG — ad-hoc extension checks
if (path.endsWith(".md") || path.endsWith(".markdown")) { ... }
if (path.endsWith(".canvas")) { ... }

// ✅ CORRECT
if (isMarkdownPath(path)) { ... }
if (isCanvasPath(path)) { ... }
if (isDrawingPath(path)) { ... }
```

### 13.3 Tab Lifecycle & Orphan Self-Healing

A tab present in `tabs` that no pane's `tabGroup` references in the split layout tree is an **orphan**. Calling `activateTab` on an orphan silently no-ops, stranding the user ("nothing opens").

- `openTab` attaches every new tab to a leaf; it never looks up an existing tab by path (duplicates are legal).
- `navigateActiveTab` resolves its target leaf and only considers tabs that group actually references; an existing same-path tab is activated, never reattached from `tabs`.
- `openView` is the one path-deduped open: when it finds a matching view tab that no leaf references, it drops that record before attaching a fresh tab.
- **Batch transient updates in one state transaction:** when reconciling incoming note overrides (`line`, `focusOnOpen`, `renameOnOpen`, `viewType`) onto an existing tab, perform a single atomic `set()` update rather than serial `set()` calls.

### 13.4 Registry-First Leaf Capabilities (ADR-011)

Chrome capabilities (such as `canRename`, `canToggleMode`) MUST be declared on the `LeafDescriptor` in `app-shell/registrations.ts` and read by UI chrome from the resolved descriptor.

```tsx
// ❌ WRONG — hardcoding leaf types in Shell.tsx or LeafHeader.tsx
canRename={leaf.type === "canvas" || leaf.type === "drawing" || leaf.type === "kanban"}
canToggleMode={leaf.type === "markdown"}

// ✅ CORRECT — capability flag on LeafDescriptor
canRename={Boolean(leaf.canRename)}
canToggleMode={Boolean(leaf.canToggleMode)}
```

### 13.5 Command Registry Authority (packages/commands)

`packages/commands/src/commands.json` is the single source of truth for command IDs, names, categories, and palette icons.

- 🚫 Never add a keybinding in `packages/keybindings/src/keybindings.json` without registering its target command ID in `commands.json` and `icons.ts`.
- 🚫 Never use inline metadata in `commandService.register()` to bypass `commands.json`. If a command exists, declare it in `commands.json`.

### 13.6 Vault-Derived Read State (ADR-107)

Anything a view renders from vault state (`get_tag_counts`, backlinks, assets,
tree data, graph payloads) goes through one path:

- **`RevisionStore<K>`** (`packages/utils/src/revision.ts`) — per-family
  monotonic counters with one coalesced notification per microtask. A consumer
  reads `revision(family)` before a load and compares after.
- **`ConvergingQueries`** (`packages/utils/src/converging.ts`) — the bounded
  "reload if the revision moved while loading" loop. `SingleFlight` has no
  epoch and cannot close that hole.
- **`useVaultQuery`** (`packages/views`) — the only hook a view uses for vault
  reads. It subscribes to family changes, refetches on focus/visibility and on
  `vault:stage`, and owns cancellation.

```ts
// ❌ WRONG — one-shot snapshot; the pane goes stale on every save
const [tags, setTags] = useState(null);
useEffect(() => { void invoke("get_tag_counts").then(setTags); }, []);

// ✅ CORRECT — derived read keyed to the Tags family revision
const { data: tags } = useVaultQuery(TagsFamily, "tags", () =>
  viewServices.getTagCounts(),
);
```

A new derived surface picks one of the closed families (`Tree`, `Tags`,
`Links`, `Assets`); it does not invent its own invalidation rule.

The two binary data-plane loaders are the sanctioned exception: `refreshVaultTree`
(`get_vault_tree`) and the graph loader (`get_graph`) read bytes through
`coreBulk`, hydrate their own store/engine, and subscribe to their family
revision instead of calling the hook. Everything else goes through
`useVaultQuery`.
