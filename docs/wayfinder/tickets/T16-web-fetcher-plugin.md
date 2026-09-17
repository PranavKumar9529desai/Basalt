---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T16 — Showcase Plugin: Web Fetcher & Remote Ingestion

## Goal

Build and compile a showcase plugin (`crates/basalt-plugin-webfetch`) that exercises the `net:http` capability and remote data synchronization into the vault.

## APIs & Capabilities Covered

- `capabilities: ["net:http", "vault:write", "vault:read", "ui:register"]`
- `net::http-request(url: string, method: string, body: option<string>) -> result<http-response, string>`
- `vault::create-note(path: string, content: string) -> result<_, string>`
- `vault::write-note(path: string, content: string) -> result<_, string>`
- `ui::register-command(id: string, title: string)`
- `ui::show-notice(message: string, timeout-ms: option<u32>)`

## Scope & Design

1. **Commands Registered**:
   - `webfetch:quote-of-the-day`: Queries a public JSON endpoint over HTTPS (e.g. `https://dummyjson.com/quotes/random` or `https://api.quotable.io/quotes/random`).
   - Parses the returned JSON payload inside the WASM component.
   - Creates/appends to `Daily/Quotes.md` via `vault::create-note` or `vault::write-note`.
   - Displays a notice with the fetched quote.
2. **Failure Modes Tested**:
   - Outbound TLS / HTTPS certificate verification in `ureq`.
   - Invalid URL / offline network error handling: must gracefully display error notice instead of trapping.
   - Non-200 HTTP status response handling.

## Verification

- Builds to `target/wasm32-wasip2/release/basalt_plugin_webfetch.wasm`.
- Execution creates markdown file with fetched content.
- Offline failure displays clean user-facing error notice.
