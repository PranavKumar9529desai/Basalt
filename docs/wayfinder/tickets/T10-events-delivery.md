---
status: open
assignee:
blocked_by: T7
created: 2026-09-17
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
   - Core plugins (vault, workspace, tabs, settings) need to emit on the bus. Today the vault watcher emits `vault://file-changed` via Tauri — this is a Tauri event, not a plugin bus event.
   - Options:
     - (a) Emit on both surfaces: Tauri event (for TS consumers) + plugin bus (for WASM consumers).
     - (b) Only emit on plugin bus; TS consumers subscribe via the plugin bus.
   - Option (a) is safer — no breaking change to existing TS consumers. The plugin bus is additive.
   - Core events to emit: `vault:create`, `vault:modify`, `vault:delete`, `vault:rename` (from the watcher), `workspace:file-open`, `workspace:file-close` (from tabs).

3. **Delivery thread safety:**
   - The delivery pass calls WASM `handle-event` on plugin blocking tasks. Must not hold the main thread lock. The `PluginHost` already has `with_host_mut` for blocking-task access.
   - Concurrency: subscribers can be delivered in parallel (each on its own tokio task), or sequentially (simpler, good enough for v1). Sequential is fine — the number of subscribers per event is small.

**Decision needed:** sequential vs parallel event delivery to subscribers?

## Resolution

*tbd*
