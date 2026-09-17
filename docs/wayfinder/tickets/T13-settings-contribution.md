---
status: open
assignee:
blocked_by: T9
created: 2026-09-17
map: ../plugin-system-map.md
---

# T13 — Settings contribution path

## Question

How do plugins contribute settings tabs? ADR-037 defines Tier 3 plugin storage (`<vault>/.basalt/plugins/<id>/data.json`), but the WIT world has no settings interface. §12 Phase 0 listed "commands + settings" as part of the registry adapter scope.

**Options:**
- (a) **Manifest-declared settings** — plugins declare setting specs in `manifest.json` (key, label, type, default). The host reads these at discovery and registers `SettingSectionDef` entries in the ADR-037 settings registry. No WIT surface needed — settings are static, declared at install time. Plugin reads its own settings via `storage::get`.
- (b) **WIT settings interface** — add `settings` to the WIT world with `register_tab`, `register_field`, `get_setting`, `set_setting`. Dynamic, but adds world complexity and a new interface to implement.
- (c) **No settings in v0.1.0** — plugins use `storage::kv` for their own config. Settings UI deferred. Simplest.

**Recommended:** option (c) for Phase 0 — plugins use `storage::kv` directly. The `CommunityPluginsSection` can show a "Configure" button that opens a plugin-specific panel (Phase 2). Settings contribution path is a Phase 2 concern when real plugins demand it.

**If (a) is chosen later:** `manifest.json` gains a `settings: [{ key, label, type: "text"|"number"|"toggle"|"select", options?, default }]` array. Host reads at discovery, registers into `settingsRegistry`. Plugin reads via `storage::get(plugin_id, key)`.

## Resolution

*tbd*
