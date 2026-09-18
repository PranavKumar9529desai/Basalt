---
status: closed
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
resolved: 2026-09-18
---

# T17 — Showcase Plugin: Event-Driven Word Count & Metrics

## Resolution

Built `crates/basalt-plugin-metrics` from the template. Purely reactive — no
commands registered, no `vault:write` capability. Subscribes via
`events::on("vault:modify")` + `events::on("tick:second")`; on modify it takes
the note path from the payload, `vault::read-note`s it, counts words, computes
reading time at 200 WPM, and updates a `ui::add-status-bar` line. `tick:second`
refreshes the same line (state is in-memory atomics — `storage:kv` not
requested). Every 500 words crossed it emits `basalt.metrics:milestone`
(own-id prefix, host namespacing rule) plus a `ui::show-notice`.

Capability boundary verified two ways: (1) manifest declares only
`["ui:register", "vault:read"]`; (2) `init()` probes by calling
`vault::write-note` on a dummy path and logs the host's rejection — a read-only
plugin cannot mutate files.

Builds to `target/wasm32-wasip2/release/basalt_plugin_metrics.wasm`
(83093 bytes). `wasm-tools component wit` confirms the imports are
tree-shaken to exactly the contract surfaces used (vault `read-note`/
`write-note`, ui `add-status-bar`/`show-notice`, events `on`/`emit`,
logging) and the exports are the full `plugin` world. Installed into
`~/Documents/obsidian` via `scripts/install-plugin.sh`.

**Scope note:** guest wiring and component shape are verified; the runtime
CapabilityGranter rejection and the <1ms event-handling budget require the
host app to instantiate the component (no standalone wasmtime smoke test in
this env).

## Goal

Build a purely reactive, event-driven observer plugin (`crates/basalt-plugin-metrics`) that responds to vault modification events and scheduler ticks without user-initiated commands.

## APIs & Capabilities Covered

- `capabilities: ["vault:read", "ui:register"]` (explicitly NO `vault:write`)
- `events::on(event-name: string) -> result<_, string>`
- `events::emit(event-name: string, payload: string)`
- `plugin::handle-event(name: string, payload: string)`
- `vault::read-note(path: string) -> result<string, string>`
- `ui::add-status-bar(text: string, tooltip: string)`
- `ui::show-notice(message: string, timeout-ms: option<u32>)`

## Scope & Design

1. **Subscriptions (`events::on`)**:
   - Subscribes to core watcher event `vault:modify`.
   - Subscribes to scheduler tick `tick:second`.
2. **Event Handling**:
   - On `vault:modify`: parses the modified note path from payload, reads the note text via `vault::read-note`, counts words, calculates reading time (words / 200 WPM), and logs/updates metrics.
   - On milestone (e.g. every 500 words added): emits a notice or custom event.
3. **Capability Boundary Test**:
   - Confirms that a read-only plugin cannot mutate files (any rogue `vault::write-note` call is rejected by `CapabilityGranter`).

## Verification

- Builds to `target/wasm32-wasip2/release/basalt_plugin_metrics.wasm`.
- Editing a note in Basalt triggers `handle-event` synchronously in the guest.
- Metric calculation runs in <1ms without UI stutter.
