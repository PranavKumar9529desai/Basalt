---
status: closed
assignee:
blocked_by: T7
created: 2026-09-17
closed: 2026-09-17
map: ../plugin-system-map.md
---

# T10 — Events port + delivery pass

## Question

Wire the `EventsPort` and implement the T1 event delivery pass so that `host.events.emit()` in a plugin actually reaches other plugins' `handle-event` exports.

**What exists:**
- Host-side: `events::Host` impl in `host_functions.rs` — `emit` enforces namespacing, records into `SubscriptionRegistry`; `on` records subscriptions. `subscribers_of(event)` returns subscribed plugin ids. All working.
- Missing: nothing drives the delivery. When plugin A calls `emit("a:hello", payload)`, the host records it but never calls `handle-event` on subscribers.

**What to build:**

1. **EventsPort implementation (Rust side):**
   - `emit(plugin_id, name, payload)` → two legs:
     - (a) Forward to webview via `app_handle.emit("plugin://event", { plugin_id, name, payload })` — so the TS side can react to plugin events.
     - (b) Deliver to WASM subscribers via host → guest `handle-event` export. This is the T1 delivery pass.
   - The delivery pass: for each subscriber in `host.subscribers_of(name)`, call the subscriber's `handle-event(name, payload)` export. Must be done on the plugin's blocking task (not the main thread). Errors are logged and skipped (one plugin's failure must not block others).

2. **Core event emission:**
   - Core events: `vault:modify`, `vault:delete` emitted from the watcher to the plugin bus via `dispatch_event_async`.

3. **Delivery thread safety:**
   - Concurrency decision: sequential delivery per event with per-call epoch deadline arming and error containment. `spawn_blocking` avoids deadlocking host locks when plugins emit during execution.

## Resolution

Resolved (2026-09-17).
1. `crates/basalt-plugin-host/src/host.rs`:
   - Resolved `PluginExports.handle_event`.
   - Implemented `PluginHost::dispatch_event(&mut self, event, payload)` delivering sequentially to all subscribers with epoch arming and fault-isolation.
   - Tested e2e in `crates/basalt-plugin-host/tests/host_e2e.rs` with the real compiled Pomodoro guest (`tick:second` event decrements remaining timer from 1500 to 1499 in storage).
2. `apps/tauri/src-tauri/src/core/plugins/ports.rs`:
   - Implemented `AppEventsPort`:
     - Emits `plugin://event` to webview via `app_handle.emit`.
     - Spawns blocking task to deliver to other WASM plugins via `host.dispatch_event`.
3. `apps/tauri/src-tauri/src/core/watcher.rs`:
   - Dispatches core events `vault:modify` and `vault:delete` to the plugin host via `crate::core::plugins::dispatch_event_async`.
4. Verification: all unit, integration, and e2e tests green.
