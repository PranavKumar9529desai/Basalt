---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T15 — Showcase Plugin: Vault Linter & Formatter

## Goal

Build and compile a dedicated showcase plugin (`crates/basalt-plugin-linter`) that exercises the full `vault` WIT interface (`vault:read`, `vault:write`) and batch file operations.

## APIs & Capabilities Covered

- `capabilities: ["vault:read", "vault:write", "ui:register"]`
- `vault::list-notes(dir: option<string>) -> list<string>`
- `vault::read-note(path: string) -> result<string, string>`
- `vault::write-note(path: string, content: string) -> result<_, string>`
- `vault::path-exists(path: string) -> bool`
- `ui::register-command(id: string, title: string)`
- `ui::show-notice(message: string, timeout-ms: option<u32>)`

## Scope & Design

1. **Commands Registered**:
   - `linter:format-active`: Reads current note, trims trailing whitespace, standardizes heading markers (`# `), ensures trailing newline, and writes back.
   - `linter:lint-vault`: Recursively lists all notes via `vault::list-notes(None)`, formats them, and reports a notice with the count of modified notes.
2. **Self-Write Contract**:
   - Verify that when the plugin writes to files via `vault::write-note`, the host's `AppVaultPort` marks self-writes properly so the file watcher does not cause an infinite event feedback loop.
3. **Packaging & Installation**:
   - Standalone Cargo workspace member (like `basalt-plugin-pomodoro`) compiled to `wasm32-wasip2`.
   - `manifest.json` declaring required capabilities.

## Verification

- Builds to `target/wasm32-wasip2/release/basalt_plugin_linter.wasm`.
- Tests run against sample vault notes.
- Command executes via Command Palette and displays confirmation notice.
