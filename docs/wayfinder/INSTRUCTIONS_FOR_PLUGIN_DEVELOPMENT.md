# Basalt Plugin Development Guide & Agent Instructions

> **Primary Instruction for AI Agents**: Read this document and the assigned ticket (e.g. in `docs/wayfinder/tickets/T15-web-media-clipper-plugin.md`). You are developing a standalone community plugin for Basalt using the official **Basalt Plugin SDK**.

---

## 🚫 Cleanroom Isolation Rule (MANDATORY)

**You MUST operate strictly as an external third-party plugin developer:**
1. **Allowed Access**:
   - `basalt-plugin-sdk` crate and its WIT contract (`wit/plugin.wit`).
   - Standard third-party crates (e.g. `serde`, `serde_json`, `wit-bindgen = "0.62"`).
   - This instruction document and your target ticket file.
2. **Forbidden Access**:
   - 🚫 **NEVER** inspect, import, or depend on Basalt's internal private crates (`basalt-plugin-host`, `basalt-vault`, `basalt-core`, `apps/tauri`, etc.).
   - 🚫 **NEVER** write code that relies on internal host state or private structs.
   - All interactions with the host MUST occur exclusively through the WIT imports exposed by `basalt-plugin-sdk`.

---

## 1. Toolchain & Prerequisites

Plugins are compiled as standalone WebAssembly components targeting `wasm32-wasip2`:

```bash
# Ensure the wasm32-wasip2 target is installed
rustup target add wasm32-wasip2
```

---

## 2. Plugin Project Layout

A Basalt plugin crate must be configured as a standalone `cdylib` with `[workspace]` isolation:

```
my-plugin/
├── Cargo.toml
├── manifest.json
└── src/
    └── lib.rs
```

### `Cargo.toml` Example

```toml
[package]
name = "basalt-plugin-myplugin"
version = "0.1.0"
edition = "2021"
publish = false

[lib]
crate-type = ["cdylib"]

[dependencies]
# Path to the Basalt Plugin SDK
basalt-plugin-sdk = { path = "../../crates/basalt-plugin-sdk" }
wit-bindgen = "0.62"
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"

# Must opt-out of the root workspace
[workspace]
```

### `manifest.json` Example

The manifest declares metadata and the specific capability permissions requested by the plugin:

```json
{
  "id": "basalt.myplugin",
  "name": "My Plugin Name",
  "version": "0.1.0",
  "minBasaltVersion": "0.1.0",
  "apiVersion": "0.1.0",
  "description": "Short description of what the plugin does",
  "author": "Author Name",
  "capabilities": [
    "ui:register",
    "vault:read",
    "vault:write",
    "storage:kv",
    "net:http"
  ]
}
```

#### Valid Capabilities:
* `ui:register` — Register palette commands, dock views, status bar items, and trigger toast notices.
* `vault:read` — Read note contents, list notes in directories, check path existence.
* `vault:write` — Create notes, modify note contents, rename, or delete notes.
* `storage:kv` — Read and write persistent key-value state for this plugin (`.basalt/plugins/<id>/data.json`).
* `net:http` — Make outbound HTTPS / HTTP network requests.
* `metadata:read` — Read note frontmatter, tags, and backlinks.
* `search:query` — Perform full-text search across the vault.

---

## 3. Rust Implementation Guide (`src/lib.rs`)

### Minimal Template

```rust
use basalt_plugin_sdk::generate_plugin;

// 1. Expand the canonical WIT bindings
generate_plugin!();

// 2. Import generated types and host interfaces
use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{events, logging, net, storage, ui, vault};

struct MyPlugin;

impl Guest for MyPlugin {
    /// Called once when the plugin is loaded or enabled.
    fn init() {
        logging::log_info("MyPlugin initialized");

        // Register commands exposed to the Basalt Command Palette
        ui::register_command("myplugin:action", "Perform Action");

        // Register optional side-dock view
        // ui::register_view("myplugin.view", "My Plugin View", "layout-sidebar");

        // Subscribe to host events (e.g. vault modifications)
        // let _ = events::on("vault:modify");
    }

    /// Called when the plugin is disabled or the application shuts down.
    fn deinit() {
        logging::log_info("MyPlugin shutting down");
    }

    /// Dispatches commands registered via `ui::register_command`.
    fn handle_command(command_id: String) {
        match command_id.as_str() {
            "myplugin:action" => {
                ui::show_notice("Action triggered!", Some(3000));
            }
            _ => logging::log_warn(&format!("Unknown command: {command_id}")),
        }
    }

    /// Dispatches events subscribed to via `events::on`.
    fn handle_event(name: String, payload: String) {
        logging::log_info(&format!("Received event `{name}`: {payload}"));
    }
}

// 3. Export the plugin struct as the WebAssembly component entry point
export!(MyPlugin);
```

---

## 4. Complete WIT API Reference

### `vault` (Capability: `vault:read` / `vault:write`)
* `vault::read_note(path: &str) -> Result<String, String>`: Reads raw Markdown content of a note.
* `vault::create_note(path: &str, content: &str) -> Result<(), String>`: Creates a new note (creates parent directories if needed).
* `vault::write_note(path: &str, content: &str) -> Result<(), String>`: Overwrites an existing note.
* `vault::delete_note(path: &str) -> Result<(), String>`: Deletes a note.
* `vault::list_notes(dir: Option<&str>) -> Vec<String>`: Lists all note paths recursively under `dir` (or entire vault if `None`).
* `vault::path_exists(path: &str) -> bool`: Checks if a note path exists.
* `vault::rename_note(from_path: &str, to_path: &str) -> Result<(), String>`: Renames/moves a note.

### `net` (Capability: `net:http`)
* `net::http_request(url: &str, method: &str, body: Option<&str>, headers: Option<&[(&str, &str)]>) -> Result<HttpResponse, String>`:
  * Performs an outbound HTTP/HTTPS request.
  * Returns `HttpResponse { status: u16, headers: Vec<(String, String)>, body: String }`.

### `storage` (Capability: `storage:kv`)
* `storage::get(key: &str) -> Option<String>`: Reads a string value for the key.
* `storage::set(key: &str, value: &str)`: Writes/persists a string value.
* `storage::delete(key: &str)`: Deletes a key.
* `storage::keys() -> Vec<String>`: Returns all stored keys for this plugin.

### `ui` (Capability: `ui:register`)
* `ui::register_command(command_id: &str, title: &str)`: Registers a command in the Basalt Command Palette.
* `ui::register_view(view_id: &str, title: &str, icon: &str)`: Registers a Side Dock panel.
* `ui::show_notice(message: &str, timeout_ms: Option<u32>)`: Displays a temporary toast notification in the UI.
* `ui::add_status_bar(text: &str, tooltip: &str)`: Adds/updates a status bar item at the bottom of the workspace.

### `events`
* `events::on(event_name: &str) -> Result<(), String>`: Subscribes to an event (e.g. `vault:modify`, `vault:delete`, `tick:second`).
* `events::emit(event_name: &str, payload: &str) -> Result<(), String>`: Emits a custom event namespaced under your plugin ID (e.g. `basalt.myplugin:updated`).

### `logging`
* `logging::log_info(msg: &str)`
* `logging::log_warn(msg: &str)`
* `logging::log_error(msg: &str)`

---

## 5. Build, Test & Package Workflow

### Step 1: Build the WebAssembly Component
```bash
cargo build --target wasm32-wasip2 --release
```
The compiled output is located at:
`target/wasm32-wasip2/release/<plugin_crate_name>.wasm`

### Step 2: Install into Vault for Testing
Copy the `.wasm` component and `manifest.json` into the target vault:
```bash
mkdir -p <vault_path>/.basalt/plugins/<plugin_id>/
cp target/wasm32-wasip2/release/<plugin_crate_name>.wasm <vault_path>/.basalt/plugins/<plugin_id>/plugin.wasm
cp manifest.json <vault_path>/.basalt/plugins/<plugin_id>/manifest.json
```

---

## 6. How to Execute a Ticket

When instructed to work on a ticket (e.g. **T15 — Web Clipper & Media Note Taker**):
1. **Read the Ticket**: Inspect `docs/wayfinder/tickets/<TICKET_ID>.md`.
2. **Setup Crate**: Create the plugin crate under `crates/<plugin-name>` (or your designated plugins worktree) with `Cargo.toml` and `manifest.json`.
3. **Implement Logic**: Write `src/lib.rs` utilizing the WIT interfaces described above.
4. **Compile & Fix Lints**: Run `cargo build --target wasm32-wasip2 --release` and resolve any type or borrowing issues.
5. **Verify Capabilities**: Ensure every host API invoked has its corresponding capability declared in `manifest.json`.
