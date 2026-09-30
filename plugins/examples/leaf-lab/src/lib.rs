//! Leaf Lab — custom main-pane leaf showcase (Track 2 / ADR-057).
//!
//! Proves `ui::register-leaf` end-to-end from the guest side and exercises the
//! live-update contract of `shared/PluginLeafHost`: the host container listens
//! on `<plugin-id>:leaf:<leaf-type>` and re-renders the JSON payloads the
//! guest pushes via `events::emit`. The leaf has no file bindings (it opens by
//! type, like the graph view), so it declares no extensions.
//!
//! Surface = a small lab bench: a persisted counter (`storage:kv`), a vault
//! note count, and a per-second heartbeat. Every mutation is emitted to the
//! leaf channel, so an open dashboard re-renders on the next tick. The note
//! count is recomputed only on demand (`basalt.leaflab:heartbeat`), never on
//! the hot tick path — a 25k-vault scan must not ride a per-second event.
//!
//! WIT 0.2.0 surface used here:
//!   - `ui::open-leaf` to open the dashboard from the command palette

use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use basalt::plugin::{events, logging, storage, ui, vault};
use exports::basalt::plugin::plugin::Guest;

/// Stable leaf-type id, registered at init via `ui::register-leaf`.
const LEAF_TYPE: &str = "basalt.leaflab.dashboard";
const LEAF_NAME: &str = "Leaf Lab Dashboard";
const LEAF_ICON: &str = "layout-dashboard";

/// Plugin id prefix (must match the manifest `id` for host namespacing).
const PLUGIN_ID: &str = "basalt.leaflab";

/// The host-container channel for this leaf
/// (`shared/PluginLeafHost` re-renders on `<plugin-id>:leaf:<leaf-type>`).
fn leaf_channel() -> String {
    format!("{PLUGIN_ID}:leaf:{LEAF_TYPE}")
}

fn read_counter() -> u64 {
    storage::get("lab.counter")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0)
}

fn read_notes() -> u64 {
    storage::get("lab.note-count")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0)
}

/// JSON snapshot pushed to the leaf container. Pure over its inputs so the
/// unit test does not touch imported host functions.
fn snapshot(counter: u64, notes: u64) -> serde_json::Value {
    serde_json::json!({
        "pluginId": PLUGIN_ID,
        "leafType": LEAF_TYPE,
        "channel": leaf_channel(),
        "counter": counter,
        "notes": notes,
        "live": true,
    })
}

fn emit_snapshot(reason: &str) {
    let payload =
        serde_json::to_string(&snapshot(read_counter(), read_notes())).unwrap_or_default();
    // The host tick re-emits this every second — logging the success path
    // spammed the console at 1 Hz forever. Only a rejection is news.
    if let Err(e) = events::emit(&leaf_channel(), &payload) {
        logging::log_warn(&format!("leaf snapshot rejected ({reason}): {e}"));
    }
}

impl Guest for LeafLab {
    fn init() {
        logging::log_info("Leaf Lab initialized");
        storage::set("lab.boot-id", LEAF_TYPE);
        // The core of the showcase: register the custom main-pane leaf. The
        // host records it into `PluginInfo.leaves` and emits
        // `plugin://registry/leaf` to the webview so the frontend can
        // `leafRegistry.register` it (ADR-057).
        ui::register_leaf(LEAF_TYPE, LEAF_NAME, &[], LEAF_ICON);

        ui::register_command("basalt.leaflab:open-dashboard", "Open Leaf Lab Dashboard");
        ui::register_command("basalt.leaflab:increment", "Increment bench counter");
        ui::register_command("basalt.leaflab:reset", "Reset bench counter");
        ui::register_command("basalt.leaflab:heartbeat", "Refresh bench snapshot");

        // Live updates: every host tick re-emits the snapshot onto the leaf
        // channel, so an open dashboard re-renders on its own.
        let _ = events::on("tick:second");

        // Emit once so a leaf that is open the moment this plugin loads has
        // data immediately, not one tick later.
        emit_snapshot("boot");
    }

    fn deinit() {
        logging::log_info("Leaf Lab unloaded");
    }

    fn handle_command(command_id: String) {
        match command_id.as_str() {
            "basalt.leaflab:open-dashboard" => {
                if let Err(e) = ui::open_leaf(LEAF_TYPE) {
                    logging::log_error(&format!("open-dashboard failed: {e}"));
                }
            }
            "basalt.leaflab:increment" => {
                storage::set("lab.counter", &(read_counter() + 1).to_string());
                emit_snapshot("increment");
            }
            "basalt.leaflab:reset" => {
                storage::set("lab.counter", "0");
                emit_snapshot("reset");
            }
            "basalt.leaflab:heartbeat" => {
                // Recomputed on demand only — never on the tick path.
                storage::set("lab.note-count", &vault::list_notes(None).len().to_string());
                emit_snapshot("heartbeat");
            }
            _ => logging::log_warn(&format!("unknown command: {command_id}")),
        }
    }

    fn handle_event(name: String, _payload: String) {
        if name == "tick:second" {
            emit_snapshot("tick");
        } else {
            logging::log_warn(&format!("unexpected event: {name}"));
        }
    }
}

struct LeafLab;

export!(LeafLab);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaf_channel_follows_host_namespacing_and_leaf_type() {
        assert_eq!(
            leaf_channel(),
            "basalt.leaflab:leaf:basalt.leaflab.dashboard"
        );
        assert!(
            leaf_channel().starts_with(&format!("{PLUGIN_ID}:")),
            "host rejects events that do not start with the plugin id prefix"
        );
    }

    #[test]
    fn snapshot_is_a_serializable_bench_doc() {
        let snap = snapshot(42, 7);
        assert_eq!(snap["counter"], 42);
        assert_eq!(snap["notes"], 7);
        assert_eq!(snap["live"], true);
        serde_json::to_string(&snap).expect("snapshot serializes to JSON");
    }
}
