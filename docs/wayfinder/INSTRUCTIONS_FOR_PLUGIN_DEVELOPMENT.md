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
basalt-plugin-sdk = { path = "../sdk" }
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

- `ui:register` — Register palette commands, dock views, status bar items, and trigger toast notices.
- `vault:read` — Read note contents, list notes in directories, check path existence.
- `vault:write` — Create notes, modify note contents, rename, or delete notes.
- `storage:kv` — Read and write persistent key-value state for this plugin (`.basalt/plugins/<id>/data.json`).
- `net:http` — Make outbound HTTPS / HTTP network requests.
- `metadata:read` — Read note frontmatter, tags, and backlinks.
- `search:query` — Perform full-text search across the vault.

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

- `vault::read_note(path: &str) -> Result<String, String>`: Reads raw Markdown content of a note.
- `vault::create_note(path: &str, content: &str) -> Result<(), String>`: Creates a new note (creates parent directories if needed).
- `vault::write_note(path: &str, content: &str) -> Result<(), String>`: Overwrites an existing note.
- `vault::delete_note(path: &str) -> Result<(), String>`: Deletes a note.
- `vault::list_notes(dir: Option<&str>) -> Vec<String>`: Lists all note paths recursively under `dir` (or entire vault if `None`).
- `vault::path_exists(path: &str) -> bool`: Checks if a note path exists.
- `vault::rename_note(from_path: &str, to_path: &str) -> Result<(), String>`: Renames/moves a note.

### `net` (Capability: `net:http`)

- `net::http_request(url: &str, method: &str, body: Option<&str>, headers: Option<&[(&str, &str)]>) -> Result<HttpResponse, String>`:
  - Performs an outbound HTTP/HTTPS request.
  - Returns `HttpResponse { status: u16, headers: Vec<(String, String)>, body: String }`.

### `storage` (Capability: `storage:kv`)

- `storage::get(key: &str) -> Option<String>`: Reads a string value for the key.
- `storage::set(key: &str, value: &str)`: Writes/persists a string value.
- `storage::delete(key: &str)`: Deletes a key.
- `storage::keys() -> Vec<String>`: Returns all stored keys for this plugin.

### `ui` (Capability: `ui:register`)

- `ui::register_command(command_id: &str, title: &str)`: Registers a command in the Basalt Command Palette.
- `ui::register_command_with_icon(command_id: &str, title: &str, icon: &str)`: Same, with a palette icon (Tabler name, e.g. `IconCalendarMonth`; unknown names fall back to text-only). Prefer this.
- `ui::register_leaf(leaf_type: &str, name: &str, extensions: &[String], icon: &str)`: Registers a custom main-pane leaf (ADR-057). Without a bundled `ui/` dir the leaf renders guest JSON in the generic host — real UI needs §4.1 below.
- `ui::open_leaf(leaf_type: &str)`: Opens a leaf this plugin registered. Errors on unknown/unowned types.
- `ui::show_notice(message: &str, timeout_ms: Option<u32>)`: Displays a temporary toast notification in the UI.
- `ui::add_status_bar(text: &str, tooltip: &str)`: Adds/updates a status bar item at the bottom of the workspace.

#### 4.1 Bundled leaf/view UI (the self-contained renderer contract)

A third party ships real leaf pixels with a `ui/` dir — no app code, no host-owned renderer:

```
my-plugin/
├── Cargo.toml  manifest.json  src/lib.rs   # WASM guest (logic, CRUD, snapshots)
└── ui/                                     # web renderer (pixels)
    ├── package.json  vite.config.ts  index.html
    └── src/{main.tsx, App.tsx, bridge.ts, index.css}
```

- **Build**: `bun install && bun run build` → single inlined `dist/index.html` (JS + CSS, zero sibling assets; `vite-plugin-singlefile`) under your plugin's `ui/` dir (calendar migrated to core, ADR-059).
- **Install**: `scripts/install-plugin.sh` syncs `ui/dist/` to `<vault>/.basalt/plugins/<id>/ui/`. The host mounts `<plugin_dir>/ui/index.html` in a `sandbox="allow-scripts"` iframe over `asset://` when it exists; absent = generic JSON host.
- **Bridge** (`postMessage`, see `ui/src/bridge.ts`): host→iframe `{ kind: "basalt:event", name, payload }` per snapshot on the leaf channels + `{ kind: "basalt:theme", theme }`; iframe→host `{ kind: "basalt:ready" }` on boot (triggers the snapshot request) and `{ kind: "basalt:emit", name, payload }` for guest-bound ops (forwarded via `dispatch_plugin_event`).
- **Theme**: the host pushes live `--sat-*` values over `basalt:theme` on iframe ready + every `data-theme` flip (CSS variables can't cross the sandbox boundary, so values are pushed, not shared). Style everything off `var(--sat-*)`; keep a `:root` fallback palette for first paint + set `color-scheme` so native controls (date pickers, scrollbars) match until the first theme lands. `bridge.ts:applyTheme` already applies it — no guest/WIT change.

### `events`

- `events::on(event_name: &str) -> Result<(), String>`: Subscribes to an event (e.g. `vault:modify`, `vault:delete`, `tick:second`).
- `events::emit(event_name: &str, payload: &str) -> Result<(), String>`: Emits a custom event namespaced under your plugin ID (e.g. `basalt.myplugin:updated`).

### `logging`

- `logging::log_info(msg: &str)`
- `logging::log_warn(msg: &str)`
- `logging::log_error(msg: &str)`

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
2. **Setup Crate**: Create the plugin crate under `plugins/<plugin-name>` (or a separate worktree) with `Cargo.toml` and `manifest.json`.
3. **Implement Logic**: Write `src/lib.rs` utilizing the WIT interfaces described above.
4. **Compile & Fix Lints**: Run `cargo build --target wasm32-wasip2 --release` and resolve any type or borrowing issues.
5. **Verify Capabilities**: Ensure every host API invoked has its corresponding capability declared in `manifest.json`.
