---
status: closed
assignee:
blocked_by:
created: 2026-09-16
map: ../plugin-system-map.md
---

# T1 — Inter-plugin communication

## Question

What is the v1 mechanism for plugin↔plugin and plugin↔core communication?

- (a) **Event bus** — `host.events.emit("plugin-id:event", payload)` + `on(...)`: Obsidian's `Events`/`workspace.trigger` pattern, but typed and namespaced. In-memory or persisted? Late subscribers?
- (b) **Declared API surfaces** — plugins export typed functions in their WIT world; other plugins import them via a plugin registry: type-safe, but creates load-order coupling and version skew between plugins.
- (c) **Non-goal in v0.1.0** — no direct interop; plugins communicate only through vault files + storage. Simplest; add (a) when a real need appears.

Scope sub-question: do core plugins (first-party features, ADR-036) also emit on the same bus, so community plugins can react to core events (`vault:modify`, `workspace:file-open`)?

**Resolve:** v1 mechanism, namespacing rule, in-memory vs persisted, and whether core plugins participate.

## Resolution

**Resolved 2026-09-16 (grilling session, all recommendations accepted).**

- **Mechanism: (a) event bus** — `host.events.emit(name, payload)` / `host.events.on(name, cb)`, in-memory, host-mediated. No declared API surfaces in v1 (load-order coupling + version skew between plugins); typed surfaces can layer on later — an event is a degraded call, a call is a typed event. Bench proves round trip ≈ 1.38 µs.
- **Core plugins participate** — first-party features (vault, tabs, workspace) emit on the same bus through the same host path as community plugins. v1 catalog: `vault:create/modify/delete/rename`, `workspace:file-open`, `workspace:file-close`, `settings:changed`.
- **Namespacing enforced by host** — core events use `domain:event` (`vault:modify`); plugin events use `plugin-id:event` (`com.example.zotero:item-imported`). Host rejects `emit` whose prefix is not the sender's own id (core plugins own `vault:` / `workspace:` / `tabs:` / `settings:`). Prevents event spoofing — a plugin cannot impersonate `vault:modify` or another plugin.
- **No persistence, live-only** — current-subscribers-only, no replay. The vault is the durable medium (write note → `vault:modify` notifies readers).
- **JSON payloads** — `payload: string` containing JSON; WIT world stays `emit(name, payload)` stable; payload contracts live in per-event docs, versioned alongside world bumps. Typed payloads impossible for plugins that don't exist yet (over-typing trap).
- **Host-side subscription cleanup** — subscriptions registered in the plugin's lifecycle record, dropped on deinit; late fires after unload never delivered. Removes dangling-reference bug class at the Wasm boundary.

## Context pointer

- 2026-09-16: T1 closed — event bus (in-memory, live-only, JSON payloads), core plugins emit on the same bus, host-enforced `domain:`/`plugin-id:` namespacing, host-side subscription cleanup. No declared API surfaces in v1.
