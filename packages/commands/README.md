# @workspace/commands — CommandService

Global command registry for the Basalt workspace. Owns every executable
command (palette actions, keybinding targets): static metadata from
`commands.json`, runtime callbacks registered by features and the shell.

A **plain TypeScript service** — no React hooks, no context providers.
Icons are the one React touchpoint: `registerCommand` builds an icon
element internally via `createElement`.

Depends only on `@workspace/ui` (for the shared glyph registry) and
`@workspace/utils`; `service.ts` never imports from features or the app shell.

## Architecture

```
packages/commands/
├── commands.json   ← static metadata (id, name, category, icon) — source of truth for ids
├── types.ts        ← CommandMetadata + Command types
├── service.ts      ← CommandService class + commandService singleton
├── icons.ts        ← icon name → shared glyph component resolver (re-exported from @workspace/ui)
└── index.ts        ← public API barrel
```

## Public API

```ts
import {
  commandService, // singleton
  CommandService,
  type Command,
  type CommandMetadata,
} from "@workspace/commands";
```

### Service methods

| Method                                          | Purpose                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `registerCommand(id, callback?, checkCallback?)`| Attach a callback to an id declared in `commands.json`; merges JSON metadata with the runtime callback |
| `register(cmd)`                                 | Raw registration with a complete `Command` object (bypasses the metadata lookup)                       |
| `unregister(id)`                                | Remove a registered command                                                                            |
| `execute(id)`                                   | Safe dual-phase execution (`checkCallback(false)` or `callback()`); returns `boolean`                  |
| `hasCommand(id)`                                | O(1) existence check — used by the keybinding hot path                                                 |
| `isAvailable(id)`                               | Checks if command is currently available via `checkCallback(true)`                                     |
| `isRepeatable(id)`                              | Checks if holding shortcut allows auto-repeat (`repeatable: true`)                                     |
| `getAllCommands()`                              | All registered commands, completely unfiltered (used by Settings -> Hotkeys UI)                        |
| `getAvailableCommands()`                        | Commands whose `checkCallback(true)` passes (used by Command Palette)                                  |
| `getCommands()`                                 | Backward-compatible alias to `getAvailableCommands()`                                                  |
| `getMetadata()`                                 | Static metadata, verbatim from `commands.json`                                                         |
## Registering Commands

`commands.json` is the **single source of truth** for what commands exist.
Features and the shell attach callbacks to those ids:

```ts
import { commandService } from "@workspace/commands";

// Simple registration (feature-owned, at module import time):
commandService.registerCommand("search:open", () => {
  useSearchStore.getState().openSearch();
});

// With dual-phase checkCallback (Obsidian model):
// - checking = true (Palette): returns whether the command is currently available
// - checking = false (Execution): executes immediately and returns boolean
commandService.registerCommand(
  "tabs:close-active",
  closeActiveTab,
  (checking) => {
    const hasTab = resolveActiveTab() != null;
    if (!hasTab) return false;
    if (checking) return true;
    closeActiveTab();
    return true;
  },
);
```

Semantics:

- **Unknown id** — `registerCommand` logs a warning and assigns default fallback
  metadata `{ id, name: id, category: "General" }` rather than silently dropping
  the command, ensuring dynamic or plugin commands are never dropped.
- **Duplicate id** — both paths route through `register`, which logs a
  warning and **overwrites** the previous registration.
- **Icons** — `registerCommand` resolves `metadata.icon` through the
  shared glyph registry (via `icons.ts`) and builds a React element at
  size `meta.iconSize ?? 16`; the raw `register(cmd)` path receives
  `icon: React.ReactNode` directly. Prefer metadata icons over passing
  JSX in feature command definitions so `commands.json` stays authoritative.
Commands that depend on runtime hook data are registered by the shell in
effect cleanup patterns:

```tsx
// app-shell — commands that reach the workspace controller:
useEffect(() => {
  commandService.registerCommand("app:new-file", () =>
    ws.controller.createNoteInstant(),
  );
  return () => commandService.unregister("app:new-file");
}, [ws.controller]);
```

`registerCommand` returns an `IDisposable`; add it to a `DisposableStore` for
cleanup. Its `dispose()` calls `unregister(id)`, which returns `void`.

## Integration

- **CommandPalette** — `apps/desktop/src/renderer/features/editor/components/CommandPalette.tsx`
  reads `commandService.getCommands()` fresh each time the palette opens and
  dispatches `commandService.execute(id)` on select.
- **Keybindings** — `@workspace/keybindings` binds hotkeys to command ids.
  Its service gates binding resolution on `commandService.hasCommand(id)`
  and dispatches through `commandService.execute(id)`; keybinding rules live
  in that package, not here.

## Command IDs

`feature:action-name` — e.g. `app:new-file`, `search:open`,
`tabs:close-active`, `export:note`, `canvas:group-selection` (ADR-046).

## Adding a New Command

1. Add metadata to `packages/commands/src/commands.json`
2. Declare the command once with its availability predicate, action and
   optional default keybinding in the owning contribution list
3. The declaration registers the command and its keybinding together

## Types

- `CommandMetadata` — static data from `commands.json`: `id`, `name`,
  `category?`, `icon?` (icon-name string, resolved via `icons.ts`),
  `iconSize?`
- `Command` — metadata plus resolved `icon?: React.ReactNode`, `callback?:
() => void | Promise<void>`, `checkCallback?: (checking: boolean) => boolean`,
`repeatable?: boolean`, `allowPreview?: boolean`, `allowProperties?: boolean`

See [ADR-090](../../docs/adr/foundations/0090-workspace-lifecycle.md) —
hierarchical scopes and dual-phase commands: `checkCallback(checking)` separates
palette listing queries from execution side-effects; `getAllCommands()` preserves
customizability in settings.
See [ADR-011](../../docs/adr/foundations/0011-workbench-registry.md) — registry-driven
workbench: `commandService` is part of the architectural spine
(`viewRegistry`/`leafRegistry`/`commandService`); features meet the shell only
through string keys.

See [ADR-046](../../docs/adr/plugins/0046-plugin-host.md) — core plugin
architecture: command ids namespaced `x:action`; metadata in `commands.json`,
callbacks via `commandService.registerCommand`.
