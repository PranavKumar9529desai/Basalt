# ADR-062: Declarative Nested Command Steps & QuickPick Architecture

## Status
Accepted

## Context
Obsidian and VS Code provide nested command flows in their command palettes / quick picks (e.g., "Change Vault", "Manage Vaults", "Insert Template", "Git: Checkout", "Change Language Mode"). When triggered, the palette navigates into a nested picker step rather than closing immediately.

Previously in Basalt:
1. `templates:insert` hardcoded an inline `getTemplatePaletteStep()` factory that did not track or recommend recent templates.
2. `vault:pick-and-set` and `vault:switch` lacked nested command support, immediately opening native OS file pickers or modal dialogs instead of showing recent vaults.
3. Vault mutations were coupled to React component hooks (`useRouter()`, `useVaultMutations()`), forcing ad-hoc closures into shell hooks like `useShellCommands.ts`.
4. There was no scalable architectural pattern for registering multi-step flows across 15–20+ commands without polluting UI hooks with massive switch statements or inline step definitions.

## Decision

We adopt VS Code's decoupled QuickPick / Command architecture (`CommandsRegistry` + `IQuickInputService` + domain step contributions):

### 1. Headless Navigation & Vault Service
- Export the TanStack `router` instance from `apps/tauri/src/router.ts`.
- Decouple vault switching and folder picking into headless service functions (`features/vault/lib/vaultService.ts`):
  - `switchVault(path: string): Promise<boolean>`
  - `pickAndSetVault(): Promise<boolean>`
  - `listVaultsSortedByRecents(): Promise<VaultRegistryEntry[]>`
- Vault operations can be triggered by commands, background listeners, or UI components without hook prop-drilling or component lifecycles.

### 2. Declarative Step Registry in `CommandService`
- Extend `@workspace/commands` with declarative step provider methods:
  - `registerStepProvider(id: string, provider: () => CommandPaletteStep | undefined): void`
  - `unregisterStepProvider(id: string): void`
- `getPaletteStep(id: string)` checks the registered provider first before falling back to static metadata.
- Step providers are suppressed if a command's `checkCallback()` evaluates to `false`.

### 3. Isolated Domain Step Handlers
- Domain modules encapsulate their own step definitions in separate, testable files:
  - `features/vault/lib/vaultPaletteStep.ts` (`createVaultPaletteStep`): lists known vaults ordered descending by `last_opened` timestamp, recommended as recents, and appends the "Open folder as vault…" action.
  - `features/templates/lib/templatePaletteStep.ts` (`createTemplatePaletteStep`): enumerates templates, recommends recently used templates at the top (backed by `recentTemplates.ts` bounded LRU storage), followed by remaining templates alphabetically.
- Step items provide rich metadata: `id`, `name`, `category` (path or "Recent"), `isRecent: true`, and optional icons.

### 4. Static Command Registration
- Commands and their step providers register in standard command side-effect modules:
  - `shared/commands/workspaceCommands.ts`: registers `vault:pick-and-set` and `vault:switch` with `createVaultPaletteStep`.
  - `features/templates/lib/commands.ts`: registers `templates:insert` with `createTemplatePaletteStep`.
- `useShellCommands.ts` remains thin and free of ad-hoc step closures, handling only runtime context bindings.

## Consequences

- **Pros**: Adding new nested commands across any feature requires zero edits to UI components or hooks—just define a `createXYZPaletteStep()` function and register it with `commandService.registerStepProvider()`.
- **Pros**: Step loaders and recents rankings are pure async functions fully testable with unit tests without mounting React trees.
- **Pros**: Obsidian-grade vault and template recents parity: recently accessed vaults and templates appear at the top of the nested palette automatically.
