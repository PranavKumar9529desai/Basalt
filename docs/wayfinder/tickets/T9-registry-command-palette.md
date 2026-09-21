---
status: closed
assignee:
blocked_by: T7
created: 2026-09-17
closed: 2026-09-17
map: ../plugin-system-map.md
---

# T9 — Registry adapter + command palette

## Question

Wire the `RegistryAdapter` port so plugin-registered commands appear in the command palette and plugin views appear in the dock.

**The seam:**

The host crate's `host_functions.rs` already calls the port for `ui::register-command`, `ui::register-view`, `ui::add-ribbon-icon`, `ui::add-status-bar`. The port trait is `RegistryAdapter` in `types.rs`. Today it's `NoopRegistry`. The real adapter must route into ADR-018 registries on the TypeScript side.

**Command registration path:**

- WIT `ui.register_command(id, label)` → Rust port → Tauri event to webview → TS `commandService.registerCommand(id, callback)` or `commandService.register(cmd)`.
- **Blocker**: `commandService.registerCommand` rejects ids not in `commands.json` (`service.ts:30-33`). Two options:
  - (a) Use `commandService.register(cmd: Command)` which bypasses the check — plugin commands provide full metadata inline.
  - (b) Add a dynamic metadata path — extend `CommandService` to accept plugin-contributed metadata at runtime.
- Option (a) is simpler and already works. The `Command` type needs `id`, `name`, `category?`, `callback`.
- The callback routes through `run_plugin_command` IPC → host `execute_command` → guest `handle-command`.

**View registration path:**

- WIT `ui.register_view(id, name, side)` → Rust port → Tauri event → TS `viewRegistry.register(descriptor)`.
- Option (a) is the Phase 0 scope — registration works, rendering `PluginViewStub`.

**Ribbon + status bar:**

- Handled by emitting `plugin://registry/ribbon` and `plugin://registry/status-bar`.

## Resolution

Resolved (2026-09-17).

1. `AppRegistryAdapter` implemented in `apps/tauri/src-tauri/src/core/plugins/ports.rs`:
   - `register_command`: emits `plugin://registry/command` with `{ pluginId, commandId, title }`.
   - `execute_command`: routes back to `PluginHost::execute_command` asynchronously.
   - `register_view`: emits `plugin://registry/view` with `{ pluginId, viewId, title, icon }`.
   - `add_ribbon_icon`, `add_status_bar`: emits Tauri events for Phase 2 UI integration.
   - `show_notice`, `show_modal`: emits `plugin://notice` and `plugin://modal`.
2. Frontend integration in `apps/tauri/src/features/plugins/`:
   - `usePluginBridge.tsx`: listens to `plugin://registry/command`, registers into `commandService.register({ id, name, category, callback })`.
   - Listens to `plugin://registry/view` and registers `ViewDescriptor` with `PluginViewStub` (styled with shadcn `Badge`).
   - Syncs snapshot commands from `usePluginsStore` on mount/update and unregisters on plugin disable/unmount.
   - Mounted in `shared/useShellCommands.ts`.
3. All tests (`bun run lint`, `tsc --noEmit`, `cargo test`, `vitest`) green.
