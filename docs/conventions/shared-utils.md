# Shared Frontend Utilities (`@workspace/ui`)

> Extracted from CONVENTIONS.md §11–14 (2026-09-14).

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

### 13.3 Leaf Lifecycle (ADR-0139 §2.1–§2.2, §2.8)

Leaves are owned by the imperative `Workspace` tree in `features/workspace/`
(`core/Workspace.ts` coordinator; leaf lifecycle operations in
`core/workspaceLayout.ts`); there is no tab store. Native `BasaltView`
instances mount through `ViewHost` on each leaf's stable `contentEl` keyed by
`leaf.id`, so a move reparents DOM without remounting or disposing the view.

- Open, activate, move, split, and close go through the public `Workspace`
  API; other surfaces never construct tree nodes or mutate children directly
  (`basalt/no-workspace-tree-mutation-outside-core` enforces this in lint).
- Every open attaches a new leaf; looking a leaf up must resolve through the
  tree (pane → its tabs), never through a side registry of detached tabs.
  The same path may be open in several leaves — duplicates are legal.
- **Batch transient updates in one state transaction:** when reconciling
  incoming note overrides (`line`, `focusOnOpen`, `renameOnOpen`, `viewType`)
  onto an existing leaf, perform a single atomic state update rather than
  serial calls.

### 13.4 Registry-First Leaf Capabilities (ADR-011)

Chrome capabilities (such as `canRename`, `canToggleMode`) MUST be declared on the `ViewDescriptor` (`packages/app-api/src/views.ts`) in the `createBuiltinViewDescriptors` entries in `app-shell/registrations.ts` and read by UI chrome from the resolved descriptor on `app.views`.

```ts
// ❌ WRONG — hardcoding leaf types in workspace chrome
const canRename = leaf.type === "canvas" || leaf.type === "drawing" || leaf.type === "kanban";
const canToggleMode = leaf.type === "markdown";

// ✅ CORRECT — capability flag on the resolved ViewDescriptor
const canRename = Boolean(descriptor?.canRename);
const canToggleMode = Boolean(descriptor?.canToggleMode);
```

### 13.5 Command Registry Authority (packages/commands)

`packages/commands/src/commands.json` is the single source of truth for command IDs, `name` fields, categories, and palette icons.

- Declare handlers/availability with `commandDeclaration`/`defineCommand` and contribute through `ContributionHost`; `registerAction` is not the path for new features.
- 🚫 Never declare a keybinding without declaring its target command ID in `commands.json`; the default keybinding belongs on the command declaration. Command icons are validated against the semantic icon registry by `check-command-icons.ts` (no `icons.ts`).
- 🚫 Never use inline metadata in `commandService.register()` to bypass `commands.json`. If a command exists, declare it in `commands.json`.

### 13.6 Vault-Derived Read State (ADR-0139 §2.6, ADR-0140)

Vault-derived data is **pull-on-read**, not mirrored: a visible view reads from
the hub on mount and re-pulls when the typed event that names its family
fires. There is no owner-store layer and no `AppEventBridge`; the single
renderer ingress is `shared/app/eventIngress.ts`, and the topics are the keys
of `AppEventMap` (`shared/app/types.ts`).

- The ingress consumes the one wire batch (`vault://batch-file-changed`),
  fences it by generation/revision/epoch, and re-emits typed topics:
  `vault:changed`, `vault:external-changed`, `vault:structure-changed`,
  `vault:links-changed`, plus lifecycle topics
  (`vault:reset`, `vault:stage`, `vault:indexing-progress`,
  `vault:indexing-complete`, `vault:revalidated`, `vault:event-dropped`).
- Subscribe to **exactly** the topic your data needs (ADR-0140 dec.7), and
  treat `vault:reset` as the hard invalidate. The ingress already dropped
  stale generations; a hook re-deriving generation fencing is redundant.
- Hidden and collapsed views issue no reads: mark stale, pull once on reveal.

```ts
// ❌ WRONG — one-shot snapshot; the pane goes stale on every save
void endpoints.queries.get_tag_counts().then((tags) => renderTags(container, tags));

// ✅ CORRECT — pull on mount, re-pull on the event that names this family
function mountTagView(ctx: ViewMountContext, container: HTMLElement) {
  const pull = () =>
    void ctx.app.endpoints.queries
      .get_tag_counts()
      .then((tags) => renderTags(container, tags));
  pull();
  ctx.disposables.add(
    ctx.app.events.on("vault:links-changed", pull),
  );
}
```

A view never reaches past the hub for a derived read. `basalt/no-raw-vault-listeners` bans raw `listen("vault:…")` calls; `basalt/no-direct-vault-reads` currently checks only legacy literal `invoke`/`coreBulk` forms, so endpoint-table reads rely on this convention. See [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §3 for the current ownership map.
