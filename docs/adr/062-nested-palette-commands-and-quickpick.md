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

### 1. Headless Router Invalidator & Vault Step Orchestration
- Introduce a zero-dependency trampoline `shared/routerInvalidator.ts` (`registerRouterInvalidator` bound in `main.tsx`) to trigger router invalidation without importing `routeTree.gen` or introducing dependency cycles.
- Decouple vault switching into `shared/commands/vaultPaletteStep.ts`:
  - `listVaultsSortedByRecents(): Promise<VaultRegistryEntry[]>`
  - `switchVault(path: string): Promise<boolean>`
  - `pickAndSetVault(): Promise<boolean>`
  - `createVaultPaletteStep(): CommandPaletteStep`
- Vault palette operations run headlessly without hook closures or component lifecycle dependencies.

### 2. Declarative Step Registry in `CommandService`
- Extend `@workspace/commands` with declarative step provider methods:
  - `registerStepProvider(id: string, provider: () => CommandPaletteStep | undefined): void`
  - `unregisterStepProvider(id: string): void`
- `getPaletteStep(id: string)` checks the registered provider first before falling back to static metadata.
- Step providers are suppressed if a command's `checkCallback()` evaluates to `false`.

### 3. Per-Vault ACID Template Recents (`WorkspaceDb` / redb)
- Add `recent_templates: Vec<String>` to `WorkspaceSnapshot` in `crates/basalt-types/src/workspace.rs` and `features/vault/types.ts`.
- `initWorkspaceSnapshot` hydrates template recents into `useTemplatePickerStore` on vault load; `flushWorkspaceSaveNow` atomically persists them into `.basalt/workspace.redb`.
- Zero webview `localStorage` used (adheres strictly to `CONVENTIONS.md §3.4`).
- Template recents are completely vault-scoped, never leak across vaults, and survive app restarts.

### 4. Static Command Registration
- Commands and their step providers register in standard command side-effect modules:
  - `shared/commands/workspaceCommands.ts`: registers `vault:pick-and-set` and `vault:switch` with `createVaultPaletteStep`.
  - `features/templates/lib/commands.ts`: registers `templates:insert` with `createTemplatePaletteStep`.
- `useShellCommands.ts` remains thin and free of ad-hoc step closures, handling only runtime context bindings.
## Consequences

- **Pros**: Adding new nested commands across any feature requires zero edits to UI components or hooks—just define a `createXYZPaletteStep()` function and register it with `commandService.registerStepProvider()`.
- **Pros**: Step loaders and recents rankings are pure async functions fully testable with unit tests without mounting React trees.
- **Pros**: Obsidian-grade vault and template recents parity: recently accessed vaults and templates appear at the top of the nested palette automatically.
