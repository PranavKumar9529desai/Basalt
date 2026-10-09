# Basalt Plugin Template

Starter template for authoring a WebAssembly plugin for the **Basalt** workspace.

---

## Quick Start for Developers & AI Agents

### 1. Copy the Template

Copy this directory into your plugin crate (e.g., `plugins/myplugin` or a separate worktree):

```bash
cp -r plugins/template plugins/myplugin
```

### 2. Configure `manifest.json`

Update `manifest.json` with your plugin's metadata and required capabilities:

```json
{
  "id": "basalt.myplugin",
  "name": "My Plugin Name",
  "version": "0.1.0",
  "minBasaltVersion": "0.1.0",
  "apiVersion": "0.2.0",
  "description": "What this plugin does",
  "author": "Your Name",
  "capabilities": [
    "ui:register",
    "vault:read",
    "vault:write",
    "storage:kv",
    "net:http"
  ]
}
```

### 3. Implement Plugin Logic (`src/lib.rs`)

Write your plugin logic using the `basalt_plugin_sdk::generate_plugin!()` macro and implement the `Guest` trait.

```rust
use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{events, logging, net, storage, ui, vault};

struct Plugin;

impl Guest for Plugin {
    fn init() {
        logging::log_info("Plugin initialized");
        ui::register_command("myplugin:run", "Run Action");
    }

    fn deinit() {
        logging::log_info("Plugin unloaded");
    }

    fn handle_command(command_id: String) {
        if command_id == "myplugin:run" {
            ui::show_notice("Action executed!", Some(3000));
        }
    }

    fn handle_event(name: String, payload: String) {
        logging::log_info(&format!("Event: {name} => {payload}"));
    }
}

export!(Plugin);
```

### 4. Build the Component

Compile targeting WebAssembly System Interface (`wasm32-wasip2`):

```bash
cargo build --target wasm32-wasip2 --release
```

The compiled binary lands at
`target/wasm32-wasip2/release/<crate_name>.wasm`, where `<crate_name>` is your
`Cargo.toml` package name with dashes replaced by underscores — so
`basalt-plugin-myplugin` → `basalt_plugin_myplugin.wasm`.

### 5. Install into Basalt

Use the sanctioned installer rather than copying by hand — it builds,
discovers the package, and keeps the vault layout correct:

```bash
scripts/install-plugin.sh <vault> <path-to-your-crate>
```

It syncs the binary to `<vault>/.basalt/plugins/<manifest-id>/plugin.wasm`,
copies `manifest.json`, and builds `ui/dist/` into
`<vault>/.basalt/plugins/<id>/ui/` if your plugin ships a leaf/view bundle
(ADR-050). The directory name MUST equal the manifest `id` — the host fails
closed otherwise.

---

## Key Recipes & Patterns

### Recipe A: Making HTTPS Requests (`net:http`)

```rust
use basalt::plugin::net;

fn fetch_json(url: &str) -> Result<String, String> {
    let response = net::http_request(url, "GET", None, None)?;
    if response.status == 200 {
        Ok(response.body)
    } else {
        Err(format!("HTTP error status: {}", response.status))
    }
}
```

### Recipe B: Creating Notes with Structured Frontmatter (`vault:write`)

```rust
use basalt::plugin::vault;

fn create_clip_note(title: &str, url: &str, content: &str) -> Result<(), String> {
    let filename = format!("Clips/{title}.md");
    let markdown = format!(
        "---\ntitle: \"{title}\"\nsource: \"{url}\"\nclipped: true\n---\n\n# {title}\n\n{content}\n"
    );

    // create_note automatically creates parent directories if needed
    vault::create_note(&filename, &markdown)
}
```

### Recipe C: Persistent Key-Value Storage (`storage:kv`)

```rust
use basalt::plugin::storage;

fn save_preference(key: &str, value: &str) {
    storage::set(key, value);
}

fn load_preference(key: &str) -> Option<String> {
    storage::get(key)
}
```

### Recipe D: Subscribing to Vault Events

```rust
use basalt::plugin::events;

// In init():
let _ = events::on("vault:modify");

// In handle_event():
fn handle_event(name: String, payload: String) {
    if name == "vault:modify" {
        // payload contains the relative path of the modified file
        logging::log_info(&format!("Note modified: {payload}"));
    }
}
```

---

## Cleanroom Rule for AI Agents

When building a plugin, **do NOT** read or depend on Basalt internal crates. Rely purely on:

1. `basalt-plugin-sdk`
2. `wit-bindgen = "0.62"`
3. Standard third-party Rust crates (`serde`, `serde_json`, etc.)
4. The instructions in `docs/wayfinder/INSTRUCTIONS_FOR_PLUGIN_DEVELOPMENT.md`
