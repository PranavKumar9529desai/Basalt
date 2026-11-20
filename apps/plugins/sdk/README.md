# Basalt Plugin SDK (`basalt-plugin-sdk`)

The official Rust SDK for building WebAssembly (`wasm32-wasip2`) plugins for the **Basalt** desktop Markdown workspace.

---

## Overview

Basalt plugins run as isolated WASM components using Wasmtime. The `basalt-plugin-sdk` crate exposes the canonical WebAssembly Interface Type (WIT) contract defined in `wit/plugin.wit` via the `generate_plugin!()` macro.

---

## How It Works

1. **Canonical Contract**: All host capabilities (`vault`, `net`, `storage`, `ui`, `events`, `metadata`, `search`, `logging`, `editor`) are formally defined in [`wit/plugin.wit`](./wit/plugin.wit).
2. **Single Macro Expansion**: Calling `basalt_plugin_sdk::generate_plugin!()` expands the typed bindings at compile-time directly in the guest crate.
3. **Trait Implementation**: The guest implements the `Guest` trait (`init`, `deinit`, `handle_command`, `handle_event`) and calls `export!(YourStruct)`.

---

## Minimal Example

### `Cargo.toml`

```toml
[package]
name = "my-plugin"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
basalt-plugin-sdk = { path = "../sdk" }
wit-bindgen = "0.62"

[workspace]
```

### `src/lib.rs`

```rust
use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{logging, ui};

struct MyPlugin;

impl Guest for MyPlugin {
    fn init() {
        ui::register_command("myplugin:greet", "Say Greet");
    }

    fn deinit() {}

    fn handle_command(command_id: String) {
        if command_id == "myplugin:greet" {
            ui::show_notice("Hello from Basalt Plugin SDK!", Some(3000));
        }
    }

    fn handle_event(_name: String, _payload: String) {}
}

export!(MyPlugin);
```

---

## Supported Interfaces & Capabilities

| Module     | Purpose                                                                                                                      | Required Capability         |
| :--------- | :--------------------------------------------------------------------------------------------------------------------------- | :-------------------------- |
| `vault`    | Reading, writing, listing, renaming notes                                                                                    | `vault:read`, `vault:write` |
| `net`      | Outbound HTTP/HTTPS network requests                                                                                         | `net:http`                  |
| `storage`  | Persistent key-value storage (`.basalt/plugins/<id>/data.json`)                                                              | `storage:kv`                |
| `ui`       | Commands (with Tabler icon), side-dock views, custom leaves (register + open), modals, prompts, notices, ribbon + status bar | `ui:register`               |
| `events`   | Subscribing to and emitting events                                                                                           | None / ID Prefix            |
| `metadata` | Frontmatter, backlinks, tags                                                                                                 | `metadata:read`             |
| `search`   | Full-text vault search                                                                                                       | `search:query`              |
| `logging`  | Info, warn, error host logging                                                                                               | None                        |

---

## Compilation

```bash
cargo build --target wasm32-wasip2 --release
```

Output: `target/wasm32-wasip2/release/<crate_name>.wasm`
