---
status: open
assignee:
blocked_by: T7
created: 2026-09-17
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
- Option (a) is simpler and already works. The `Command` type needs `id`, `label`, `category?`, `callback`.
- The callback must route through `run_plugin_command` IPC → host `execute_command` → guest `handle-command`.

**View registration path:**
- WIT `ui.register_view(id, name, side)` → Rust port → Tauri event → TS `viewRegistry.register(descriptor)`.
- Plugin views need a **lazy component loader** — the view descriptor needs a `component` field, but plugin UI is not React components. ADR-054 says plugin views are rendered from registry contributions identically to first-party views. Two options:
  - (a) Plugin views are "placeholder" panels that show plugin metadata (name, status, description) — real custom UI deferred to Phase 2.
  - (b) Plugin views render an iframe or webview with plugin-provided HTML.
- Option (a) is the Phase 0 scope — just make the registration work, render a stub panel.

**Ribbon + status bar:**
- No ribbon registry exists today (hardcoded in `Ribbon.tsx`). No status bar component exists.
- These are Phase 2 (ADR-054). The port can accept the calls and log them, without rendering. Or we can create minimal contribution surfaces now.
- **Decision needed**: implement ribbon/status bar contribution surfaces now, or accept-and-log?

**RegistryAdapter implementation (Rust side):**
- The Rust port holds `tauri::AppHandle` (to emit events to the webview).
- `register_command(id, label)` → emit `plugin://registry/command` event with `{ id, label }`.
- `register_view(id, name, side)` → emit `plugin://registry/view` event.
- `add_ribbon_icon(id, label, icon)` → emit or log (Phase 2).
- `add_status_bar(id, label)` → emit or log (Phase 2).
- `show_notice(message)` → emit `plugin://notice` event (TS shows toast).
- `show_modal(title, body)` → emit `plugin://modal` event (TS shows dialog).

**TS side:**
- Listen for `plugin://registry/*` events in the plugin feature module.
- On `command` event: call `commandService.register({ id, label, callback: () => invoke("run_plugin_command", { command_id: id }) })`.
- On `view` event: call `viewRegistry.register({ type: id, name, side, component: PluginViewStub })`.
- On `notice` event: show toast (existing notice system).
- On `modal` event: show dialog.

## Resolution

*tbd*
