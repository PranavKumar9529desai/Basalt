# @workspace/commands — CommandService

Global command registry for the Basalt workspace. Owns every executable
command (palette actions, keybinding targets): static metadata from
`commands.json`, runtime callbacks registered by features and the shell.

A **plain TypeScript service** — no React hooks, no context providers.
Icons are the one React touchpoint: `registerCommand` builds an icon
element internally via `createElement`.

Depends on nothing else in the workspace — it is a leaf dependency
(`service.ts` never imports from features).

## Architecture

```
packages/commands/
├── commands.json   ← static metadata (id, name, category, icon) — source of truth for ids
├── types.ts        ← CommandMetadata + Command types
├── service.ts      ← CommandService class + commandService singleton
├── icons.ts        ← icon name → @tabler React component resolver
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
| `registerCommand(id, callback, checkCallback?)` | Attach a callback to an id declared in `commands.json`; merges JSON metadata with the runtime callback |
| `register(cmd)`                                 | Raw registration with a complete `Command` object (bypasses the metadata lookup)                       |
| `unregister(id)`                                | Remove a registered command                                                                            |
| `execute(id)`                                   | Run the command's callback if registered and its `checkCallback` passes                                |
| `hasCommand(id)`                                | O(1) existence check — used by the keybinding hot path                                                 |
| `getCommands()`                                 | Registered commands whose `checkCallback` (if any) passes                                              |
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

// With checkCallback (conditional availability):
commandService.registerCommand("tabs:close-active", closeActiveTab, () => {
  return resolveActiveTab() != null;
});
```

Semantics:

- **Unknown id** — `registerCommand` logs
  `Unknown command id: "<id>". Add it to commands.json.` and returns without
  registering. The id must exist in `commands.json` first.
- **Duplicate id** — both paths route through `register`, which logs a
  warning and **overwrites** the previous registration.
- **Icons** — `registerCommand` resolves `metadata.icon` through the
  `icons.ts` map and builds a React element at size `meta.iconSize ?? 16`;
  the raw `register(cmd)` path receives `icon: React.ReactNode` directly.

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

Both `registerCommand` and `unregister` return `void` — the cleanup is a
plain call, not a returned disposer.

## Integration

- **CommandPalette** — `apps/tauri/src/features/editor/components/CommandPalette.tsx`
  reads `commandService.getCommands()` fresh each time the palette opens and
  dispatches `commandService.execute(id)` on select.
- **Keybindings** — `@workspace/keybindings` binds hotkeys to command ids.
  Its service gates binding resolution on `commandService.hasCommand(id)`
  and dispatches through `commandService.execute(id)`; keybinding rules live
  in that package, not here.

## Command IDs

`feature:action-name` — e.g. `app:new-file`, `search:open`,
`tabs:close-active`, `export:note`, `canvas:group-selection` (ADR-029).

## Adding a New Command

1. Add metadata to `packages/commands/src/commands.json`
2. Register the callback in the owning feature or shell
3. Add a keybinding in `packages/keybindings/src/keybindings.json` (optional)

## Types

- `CommandMetadata` — static data from `commands.json`: `id`, `name`,
  `category?`, `icon?` (icon-name string, resolved via `icons.ts`),
  `iconSize?`
- `Command` — metadata plus resolved `icon?: React.ReactNode`, `callback:
() => void | Promise<void>`, `checkCallback?: () => boolean`

See [ADR-011](../../docs/adr/foundations/011-registry-driven-workbench.md) — registry-driven
workbench: `commandService` is part of the architectural spine
(`viewRegistry`/`leafRegistry`/`commandService`); features meet the shell only
through string keys.

See [ADR-029](../../docs/adr/plugins/029-core-plugin-architecture.md) — core plugin
architecture: command ids namespaced `x:action`; metadata in `commands.json`,
callbacks via `commandService.registerCommand`.
