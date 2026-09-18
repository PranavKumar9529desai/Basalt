---
status: open
assignee:
blocked_by:
created: 2026-09-18
map: ../plugin-system-map.md
---

# T15 — Flagship Showcase: Web Clipper & Media Note Taker

## Goal

Build and compile a flagship showcase plugin (`crates/basalt-plugin-clipper`) that functions as a high-utility Web Clipper and YouTube/Media companion note taker for Basalt.

## APIs & Capabilities Covered

- `capabilities: ["net:http", "vault:write", "vault:read", "storage:kv", "ui:register"]`
- `net::http-request(url: string, method: string, body: option<string>, headers: option<map<string, string>>) -> result<http-response, string>`
- `vault::create-note(path: string, content: string) -> result<_, string>`
- `vault::write-note(path: string, content: string) -> result<_, string>`
- `vault::read-note(path: string) -> result<string, string>`
- `storage::get(key: string) -> option<string>`
- `storage::set(key: string, value: string)`
- `ui::register-command(id: string, title: string)`
- `ui::show-notice(message: string, timeout-ms: option<u32>)`

## Scope & Design

1. **Commands Registered**:
   - `clipper:clip-youtube`: Prompts or takes a YouTube URL, queries YouTube oEmbed API (`https://www.youtube.com/oembed?url=...&format=json`) via `net::http-request`, parses the title/author/thumbnail, and creates a note under `Clips/YouTube - {title}.md` formatted with:
     - Structured YAML frontmatter (`title`, `author`, `url`, `clipped_at`, `type: youtube`).
     - Embedded player iframe / markdown link.
     - Timestamped notes template section (`## Notes`, `### 00:00 - Introduction`).
   - `clipper:clip-web`: Queries a web page URL, extracts title and OpenGraph metadata, and creates a structured note under `Clips/{title}.md`.
   - `clipper:insert-timestamp`: Appends a timestamp bookmark to the active note for fast video note-taking.

2. **Error & Edge Case Handling**:
   - Handles network disconnection / TLS errors cleanly by displaying user-facing notices via `ui::show-notice` rather than trapping.
   - Handles duplicate note creation gracefully (appends or creates unique slug).

3. **Packaging & Installation**:
   - Cleanroom standalone crate compiled to `wasm32-wasip2`.
   - `manifest.json` declaring required capabilities.

## Verification

- Builds cleanly to `target/wasm32-wasip2/release/basalt_plugin_clipper.wasm`.
- Execution creates properly formatted Markdown files with frontmatter in the vault.
- Notices surface success/failure feedback in the UI.
