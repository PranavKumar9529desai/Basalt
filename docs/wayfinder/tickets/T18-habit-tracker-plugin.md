---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T18 — Showcase Plugin: Habit Tracker with Custom Dock View

## Goal

Build a stateful plugin (`crates/basalt-plugin-habits`) that exercises the `storage:kv` Tier-3 engine, custom dock view registration (`register-view`), and multi-key state lifecycle.

## APIs & Capabilities Covered

- `capabilities: ["storage:kv", "ui:register"]`
- `storage::get(key: string) -> option<string>`
- `storage::set(key: string, value: string)`
- `storage::delete(key: string)`
- `storage::keys() -> list<string>`
- `ui::register-command(id: string, title: string)`
- `ui::register-view(view-id: string, title: string)`
- `ui::show-notice(message: string, timeout-ms: option<u32>)`

## Scope & Design

1. **Commands & Persistence**:
   - `habits:toggle-reading`: toggles reading habit for today's ISO date (`YYYY-MM-DD`).
   - `habits:toggle-exercise`: toggles exercise habit for today's ISO date.
   - `habits:summary`: computes current streaks across keys stored in `.basalt/plugins/basalt.habits/data.json` and presents via notice.
2. **Dock View Integration**:
   - Registers a dock leaf view: `ui::register-view("basalt.habits.view", "Habit Tracker")`.
   - Wired into `@workspace/views` via `PluginViewStub` in the right dock.
3. **State Durability**:
   - Tests `storage::keys()` iteration and `storage::delete()` key eviction.
   - Verifies state survives plugin disable → enable cycles without data loss.

## Verification

- Builds to `target/wasm32-wasip2/release/basalt_plugin_habits.wasm`.
- Clicking dock tab shows registered "Habit Tracker" view stub.
- State persists across app restarts in `.basalt/plugins/basalt.habits/data.json`.
