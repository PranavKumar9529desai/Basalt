---
sidebar_position: 2
---

# Registries and Contributions

Basalt renders workbench surfaces from registries rather than hardcoded shell
components. The current ownership/contract details live in
[`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md) §5.

## Views

- One `ViewRegistry` on `app.views` (`shared/app/ViewRegistry.ts`).
- Built-in views are declared in `app-shell/registrations.ts` as
  `registerBuiltinViews(register)`; `app-shell/appViews.ts::registerAppViews(app)`
  adapts legacy `ViewProps` and is called by `AppRuntime` during runtime creation.
- Plugins/tools contribute through `ContributionHost` / `app.views.register`.
- One descriptor per view type owns the registration facts: stable `type`,
  component, extension/data contract, glyph/placement/side/priority,
  `navigation`, chrome capabilities (`canRename`, `canToggleMode`, etc.) and
  optional preview. There is no separate `viewRegistry`/`leafRegistry` split and
  no top-level side-effect registration import.
- Adding a view means adding a `ViewDescriptor` entry in the registration path and
  reusing an existing route/`openNote` dispatch — never a new route or shell
  component switch.

## Commands and keybindings

- `packages/commands/src/commands.json` is the single source for command IDs and
  metadata (name, category, icon).
- Handlers and availability are declared in TypeScript with
  `commandDeclaration` / `defineCommand` and contributed through
  `ContributionHost`; `commandService` and `keybindingService` are module-owned
  services (not fields on `App`).
- `registerAction` is not the path for new features. Keybinding scopes are
  pushed/popped around modals/overlays; hotkeys persist in
  `.basalt/hotkeys.json`.

## Settings and other surfaces

Settings definitions are registry/declarative data consumed by the settings
feature; persistence scope and ownership are documented in
[`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md) §7 and `GLOSSARY.md`
(`WorkspaceDb`, `VaultDb`, settings tiers). Do not create a parallel settings
store or a second registry for a concept that already has an owner.
