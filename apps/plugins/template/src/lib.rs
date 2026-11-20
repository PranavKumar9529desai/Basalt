//! Starter template for Basalt WebAssembly plugins.
//!
//! Generated bindings expand via `generate_plugin!()`.

use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{events, logging, net, storage, ui, vault};

struct Plugin;

impl Guest for Plugin {
    fn init() {
        logging::log_info("Template plugin initialized");
        ui::register_command("template:hello", "Say Hello");
    }

    fn deinit() {
        logging::log_info("Template plugin unloaded");
    }

    fn handle_command(command_id: String) {
        match command_id.as_str() {
            "template:hello" => {
                ui::show_notice("Hello from Basalt WASM Plugin!", Some(3000));
            }
            _ => logging::log_warn(&format!("Unknown command: {command_id}")),
        }
    }

    fn handle_event(name: String, payload: String) {
        logging::log_info(&format!("Event received: {name} with payload: {payload}"));
    }
}

export!(Plugin);
