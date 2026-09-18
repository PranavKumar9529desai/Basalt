---
status: closed
assignee:
blocked_by:
created: 2026-09-18
map: ../plugin-system-map.md
resolved: 2026-09-18
---

# T16 — Showcase Plugin: Custom Workspace Views (Side Dock + Main Pane)

## Resolution

Built `crates/basalt-plugin-views` from the template. Registers the
`basalt.views.dock` side dock view ("Plugin Dock View", icon
`layout-sidebar`) plus five workspace commands — `add-item`, `toggle-last`,
`list`, `clear`, `sync` — backed by `storage:kv` items (`item.<n>` JSON +
`item.count`). Exercises `storage::keys()` iteration, `storage::delete()`
eviction, and `vault::list-notes` for the sync count. State lives in
`.basalt/plugins/basalt.views/data.json`, so it survives disable→enable and
restarts.

Builds to `target/wasm32-wasip2/release/basalt_plugin_views.wasm`
(188020 bytes).

**Verified:** `wasm-tools validate --features component-model` passes; the
component exports `basalt:plugin/plugin@0.1.0` (`init`, `deinit`,
`handle-command`, `handle-event`) and imports only the declared surface
(`vault::list-notes`, `ui::{register-view,register-command,show-notice}`,
`storage::{get,set,delete,keys}`, `logging`). Installed into a live vault via
`scripts/install-plugin.sh` → `.basalt/plugins/basalt.views/{manifest.json,
plugin.wasm}`.

**Scope note:** WIT 0.1.0 exposes `ui::register-view` for **side dock** views
only — the host routes every plugin `register-view` into the dock registry.
A Main-Pane leaf registration API does not exist yet and is a future WIT
revision, out of scope here.

# T16 — Showcase Plugin: Custom Workspace Views (Side Dock + Main Pane)

## Goal

Build and compile a dedicated views showcase plugin (`crates/basalt-plugin-views`) that proves plugins can register both **Side Dock Views** (sidebar panels) and **Main Workspace Pane Views** (primary tab leaves in the main grid), combined with persistent `storage:kv` state.

## APIs & Capabilities Covered

- `capabilities: ["storage:kv", "ui:register", "vault:read"]`
- `ui::register-view(view-id: string, title: string, icon: string)` (Side Dock)
- `ui::register-command(id: string, title: string)`
- `ui::show-notice(message: string, timeout-ms: option<u32>)`
- `storage::get(key: string) -> option<string>`
- `storage::set(key: string, value: string)`
- `storage::keys() -> list<string>`
- `storage::delete(key: string)`

## Scope & Design

1. **View Registrations**:
   - **Side Dock View**: Registers `ui::register-view("basalt.views.dock", "Plugin Dock View", "layout-sidebar")` that integrates into Basalt's side dock panel system.
   - **Workspace Commands**: Registers commands to interact with the view state, toggle view items, and trigger data synchronization.
2. **State Durability**:
   - Manages state (e.g. tracker items or activity logs) in `.basalt/plugins/basalt.views/data.json` via `storage:kv`.
   - Tests `storage::keys()` iteration and `storage::delete()` key eviction.
   - Confirms state persists cleanly across plugin disable -> enable cycles.

## Verification

- Builds to `target/wasm32-wasip2/release/basalt_plugin_views.wasm`.
- View registrations are recognized by Basalt's view registry on boot and enable.
- Storage state persists across app restarts.
