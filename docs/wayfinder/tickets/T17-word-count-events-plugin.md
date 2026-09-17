---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T17 — Showcase Plugin: Event-Driven Word Count & Metrics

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
