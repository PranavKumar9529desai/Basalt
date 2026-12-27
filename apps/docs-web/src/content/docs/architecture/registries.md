---
title: "Registries and Contributions"
description: "Workbench surfaces, commands, keybindings, and overlays are registered explicitly on host- or vault-lifetime owners rather than hardcoded in the shell."
section: architecture
archetype: architecture
order: 2
group: "Architecture"
---
The authoritative ownership rules are in [`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md) §5 and [`CONVENTIONS.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/CONVENTIONS.md) §1–§2.

## Views

- **Registry.** `app.views` is one `ViewRegistry`
  (`apps/desktop/src/renderer/shared/app/ViewRegistry.ts`, contract in
  `packages/app-api/src/host.ts`). Registration returns a disposable handle;
  `unregisterPluginViews(pluginId)` removes every view owned by a plugin, and
  `resolve(path, facts, associations)` returns exactly one outcome — a
  registered view type or the OS — with association ahead of priority and
  longest extension match.
- **Descriptor.** One native `BasaltViewDescriptor` from
  `@workspace/app-api` (metadata in `packages/app-api/src/views.ts`) owns the
  facts for a view type: stable `type`, primary `createView` factory returning
  a native `BasaltView`, `navigation` (false for tool views), `placement`
  (`dock`, `pane`, or `both`), `side`, `glyph`, `extensions`, `dataMode`,
  `priority`, chrome flags (`closable`, `defaultOpen`, `dockable`, `canPin`,
  `keepAlive`, `canRename`, `canToggleMode`), optional `preview`, and
  `pluginId` for plugin-owned views. There are no duplicate dock/ribbon lists
  or shell component switches.
- **Built-in registration.** `createBuiltinViewDescriptors` in
  `app-shell/registrations.ts` returns native descriptors;
  `registerAppViews` in `app-shell/appViews.ts` registers them explicitly on
  `app.views` (and `registerNativeView` registers a single descriptor). Heavy
  feature views load lazily through `createLazyBasaltView` from the feature's
  lazy `index.ts`; the canvas and drawing views register as native adapters
  over the quarantine React vendor escape root.
- **Lifecycle.** `BasaltView` (in `packages/app-api/src/views.ts`) is
  `mount(containerEl, ctx)`, optional `updateState(state, meta)`, `onShow`,
  `onHide`, `getViewState`, and `dispose`. `ViewMountContext` supplies `app`,
  the leaf handle, `disposables`, and `registerViewStateProvider`. `ViewHost`
  (`app-shell/viewHost.ts`) mounts each view lazily on first visibility keyed
  by stable `leaf.id` on `leaf.contentEl`, delivers versioned state and
  visibility updates, moves DOM with the leaf without remounting, and disposes
  only on leaf close or view-type change. Passive view-state providers are
  harvested only through `ViewStateRegistry` (`app.viewStates`), never by
  direct store writes.
- **Navigation.** Opening a leaf is state-driven via `openNote`/workspace
  operations; there is no router. Duplicate paths in separate leaves are
  legal.
- **Plugins.** Plugin views and commands contribute through
  `ContributionHost` / `app.views.register`. Plugin dock, leaf, and sandboxed
  iframe views are native `BasaltView` hosts in
  `shared/components/PluginViewHost.ts`, `PluginLeafHost.ts`, and
  `PluginIframeLeaf.ts`; plugin registration is keyed by `pluginId` and
  unregistered on disable, reload, or vault switch.

## Commands and keybindings

- **Command manifest.**
  `packages/commands/src/commands.json` is the single source of truth for
  command IDs and metadata (name, category, icon). It is validated one-to-one
  without pre-filtering by `check:command-ids` and `check:command-icons`.
- **Host factories.** `BasaltHost` creates one command service, one keybinding
  service, one scope manager, a core `CommandContributionHost`, and a
  `ContributionHost` through `app-shell/hostServices.ts` (`createCommandService`,
  `createScopeManager`, `createKeybindingService`,
  `createCommandContributionHost`, `createContributionHost`). These are
  per-host instances passed into the vault runtime; there are no module-level
  command or keybinding singletons.
- **Declarations.** Handlers and availability use `commandDeclaration` /
  `defineCommand` and contribute through the scoped `ContributionHost`
  (`shared/services/ContributionHost.ts`). `ContributionHost.apply(owner,
  contributions)` accepts `commands`, `views`, `keybindings`,
  `contextSubmenus`, and `manifest` for a `featureOwner(id)` or
  `pluginOwner(id)`, rejects ID collisions with `ContributionCollisionError`,
  and returns a disposable. `registerAction` is not the path for new features.
- **Scoping.** Core contributions register once on the host
  (`app-shell/contributions.ts` wires persistence and first-party command
  declarations). Vault and plugin contributions use the vault-scoped host and
  are disposed/reloaded on switch. Plugin command actions route through
  `runPluginCommand` into the plugin host.
- **Keybindings.** Scopes are pushed and popped around modals and overlays
  (`app-shell/overlayKeymapScopes.ts`; UI-SDK Escape precedence is owned by the
  overlay stack), never toggled with a global boolean. Context keys clear on
  vault switch. Hotkey overrides load and save through the Rust
  `load_hotkeys` / `save_hotkeys` endpoints and reload with the vault keymap;
  the current implementation stores them at `.basalt/hotkeys.json`
  (`crates/basalt-napi/src/commands/hotkeys.rs`), while ADR-0152 targets
  `WorkspaceDb` for vault state.

## Overlays and notices

- **`OverlayHost`.** `app-shell/overlayHost.ts` is a host-owned imperative
  stack for modals, pickers, notices, recovery, and vendor-island overlays. It
  owns the vault-transition curtain, boot-failure screen, native HUDs,
  focus capture/restore, LIFO Escape handling, keymap scopes, and reset
  handlers that clear ephemeral state on vault switch.
  `app-shell/nativeOverlays.ts` composes first-party modals, pickers,
  lightbox, confirmations, and recovery over the vanilla primitives;
  `app-shell/pluginOverlays.ts` presents plugin notices/modals/prompts through
  the same stack and tears them down on switch. Overlay chrome is hoisted out
  of leaf containment.
- **Notices.** `shared/app/NoticeService.ts` is the single host-owned,
  signal-backed notice and recovery-toast state (`scope: "vault" | "host"`,
  `source: "host" | "plugin"`). Vault listeners and plugin notices route
  through it and reset with the vault.
- **Settings.** Setting keys, scopes, and defaults come only from the
  Rust-generated `SettingsSchema` (generated TS in
  `packages/platform/src/generated/settings-schema.generated.ts`). The host
  settings client applies `set` optimistically, emits `settings:changed`, and
  rolls back with a correction signal if persistence fails; app and vault tiers
  merge per key with the active-vault layer winning. Persistence follows
  ADR-0152: app state in `config.json`, per-vault state in `WorkspaceDb`.

Do not add a parallel registry, service locator, global store, or second
notification channel for a concept that already has an owner. See
[Architecture Overview](/docs/architecture/layers) and
[Workbench Lexicon](/docs/architecture/lexicon).

