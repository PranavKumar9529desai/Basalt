---
id: T1
type: grilling
status: open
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

*(filled when worked — grilling session with the user)*

## Context pointer

*(one-line gist appended to map Decisions so far upon close)*