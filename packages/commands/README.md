# @workspace/commands — CommandService

Pure TypeScript command registry for the Basalt workspace. Owns every
executable command (palette actions, keybinding targets): static metadata from
`commands.json`, runtime declarations from features and the shell, validation
against the unfiltered manifest, and pinned/recent command state.

No React, no host runtime, no UI imports. Icons are semantic names resolved
through the shared pure `@workspace/icons` registry; there is no JSX or icon
element construction here.

## Architecture

```
packages/commands/
├── commands.json              ← static metadata (id, name, category, icon) — source of truth for ids
├── types.ts                   ← CommandMetadata, Command, palette/menu types
├── service.ts                 ← CommandService class
├── declaration.ts             ← commandDeclaration / defineCommand / declareCommands
├── validation.ts              ← validateCommandDeclarations diagnostics
├── default-keybindings.ts     ← REQUIRED_DEFAULT_KEYBINDINGS (default Escape/modal bindings)
├── command-ids.generated.ts   ← generated CommandId union (run scripts/checks/gen-command-ids.ts)
├── menu/                      ← context-menu tree builder
├── pinned.ts, recents.ts      ← bounded pinned/recent command stores
├── pure.ts, index.ts          ← public barrel
└── tests/                     ← colocated behavior tests
```

Depends only on `@workspace/icons` and `@workspace/utils`; the package never
imports from features, the app shell, or the host runtime.

## Public API

```ts
import {
  COMMANDS,
  CommandService,
  createCommandService,
  commandDeclaration,
  defineCommand,
  declareCommands,
  validateCommandDeclarations,
  type Command,
  type CommandMetadata,
} from "@workspace/commands/pure";
```

### Service methods

| Method | Purpose |
| --- | --- |
| `register(cmd)` | Register a complete `Command`; returns `IDisposable` |
| `unregister(id)` | Remove a registered command |
| `execute(id, ...args)` | Check availability inside `try/catch`, run action; returns `boolean` |
| `hasCommand(id)` | O(1) existence check — used by the keybinding hot path |
| `isAvailable(id)` | Evaluates the command's `available()` predicate safely |
| `isRepeatable(id)` | Checks whether holding a shortcut allows auto-repeat |
| `getAllCommands()` | All registered commands, completely unfiltered (Settings → Hotkeys) |
| `getAvailableCommands()` | Commands whose `available()` passes (Command Palette) |
| `getCommands()` | Alias to `getAvailableCommands()` |
| `getRankedCommands(query)` | Palette ordering: pinned, recent, then fuzzy-ranked available commands |
| `getPaletteStep(id)` | Returns an available command's `paletteStep` provider or inline step |
| `registerStepProvider(id, provider)` / `unregisterStepProvider(id)` | Multi-step palette provider seam |

## Declaring Commands

`commands.json` is the **single source of truth** for what commands exist.
Features and the shell declare actions, availability, default keybindings and
context-menu metadata once through `commandDeclaration`, then contribute them
through `ContributionHost` (which owns disposal and collision checks):

```ts
import {
  commandDeclaration,
  defineCommand,
  type CommandDeclarationServices,
} from "@workspace/commands/pure";

const declaration = commandDeclaration("search:open", {
  available: () => true,
  action: () => openSearch(),
  defaultKeybinding: "CmdOrCtrl+Shift+F",
});

const registration = defineCommand(declaration, services);
```

`declareCommands(declarations, services, { manifest, requiredDefaults })`
validates before registering: the combined declarations must cover every
manifest id, every required default keybinding must target a declared command
and exist in its declaration keybindings, and every icon name must resolve.

Semantics:

- **Unfiltered manifest validation** — validation runs against the full
  `COMMANDS` manifest; callers must not pre-filter it to declared ids, or
  `manifest-id-without-handler` can never fire.
- **Required defaults** — `required-default-without-declaration` covers a
  required default whose command id is undeclared; `missing-default-keybinding`
  covers a declared command missing its required default.
- **Duplicate declaration** — `ContributionHost` rejects cross-owner
  collisions; `CommandService.register` warns on overwrite.
- **Icons** — `commandDeclaration` reads metadata from `commands.json` and
  icon names resolve through `@workspace/icons`; `check:command-ids`,
  `check:command-icons`, and `icon-metadata.test.ts` keep metadata and icon
  names honest.

See [ADR-090](../../docs/adr/foundations/0090-workspace-lifecycle.md) —
hierarchical scopes and command declarations; `getAllCommands()` keeps
Settings → Hotkeys unfiltered.
See [ADR-011](../../docs/adr/foundations/0011-workbench-registry.md) and
[ADR-0149](../../docs/adr/foundations/0149-imperative-host-vault-runtime-app-api.md) —
workbench registries with runtime-owned command instances: `BasaltHost` exposes
factory-created `CommandService`/keybinding instances via `AppHub`; core
contributions register once on the host, and vault/plugin contributions register
through the vault-scoped `ContributionHost` and dispose/reload with the vault.
