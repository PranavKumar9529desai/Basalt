//! Workspace Views showcase plugin — side dock view + persistent tracker (T16).
//!
//! Proves plugins can register **Side Dock Views** (ADR-011 view registry,
//! WIT `ui::register-view`) with per-plugin persistent state (`storage:kv`,
//! `.basalt/plugins/<id>/data.json`).
//!
//! Tracker items are stored one key per item (`item.<n>`, JSON) plus an
//! `item.count` counter, so the commands exercise `storage::get`/`set`,
//! `storage::keys()` iteration, and `storage::delete()` eviction. State
//! survives disable→enable and app restarts (host persists the KV store).

use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{logging, storage, ui, vault};

const DOCK_VIEW_ID: &str = "basalt.views.dock";

/// A tracker item persisted under `item.<n>` as JSON.
#[derive(serde::Serialize, serde::Deserialize)]
struct TrackerItem {
    text: String,
    done: bool,
}

fn item_key(index: u64) -> String {
    format!("item.{index}")
}

fn item_count() -> u64 {
    storage::get("item.count")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0)
}

fn set_item_count(count: u64) {
    storage::set("item.count", &count.to_string());
}

/// Append a tracker item, returning its new index.
fn add_item(text: &str) -> u64 {
    let index = item_count();
    let item = TrackerItem {
        text: text.to_string(),
        done: false,
    };
    storage::set(
        &item_key(index),
        &serde_json::to_string(&item).unwrap_or_default(),
    );
    set_item_count(index + 1);
    index
}

/// Toggle the `done` flag of the item at `index`. No-op when out of range.
fn toggle_item(index: u64) -> bool {
    match storage::get(&item_key(index)) {
        Some(raw) => {
            let mut item: TrackerItem =
                serde_json::from_str(raw.as_str()).unwrap_or(TrackerItem {
                    text: "(unreadable)".into(),
                    done: false,
                });
            item.done = !item.done;
            storage::set(
                &item_key(index),
                &serde_json::to_string(&item).unwrap_or_default(),
            );
            item.done
        }
        None => false,
    }
}

/// Delete all `item.<n>` keys (eviction via `storage::delete()`). Returns the
/// number of keys removed.
fn clear_items() -> u64 {
    let mut removed = 0;
    for key in storage::keys() {
        if key.starts_with("item.") && key != "item.count" {
            storage::delete(&key);
            removed += 1;
        }
    }
    set_item_count(0);
    removed
}

/// Summary of the tracker for notices/logs, from `storage::keys()` iteration.
fn tracker_summary() -> String {
    let mut total = 0u64;
    let mut done = 0u64;
    for key in storage::keys() {
        if key.starts_with("item.") && key != "item.count" {
            total += 1;
            if let Some(raw) = storage::get(&key) {
                if let Ok(item) =
                    serde_json::from_str::<TrackerItem>(raw.as_str())
                {
                    if item.done {
                        done += 1;
                    }
                }
            }
        }
    }
    format!("{done}/{total} items done")
}

impl Guest for ViewsPlugin {
    fn init() {
        logging::log_info("Views plugin initialized");
        ui::register_view(DOCK_VIEW_ID, "Plugin Dock View", "layout-sidebar");

        ui::register_command("basalt.views:add-item", "Add view item");
        ui::register_command("basalt.views:toggle-last", "Toggle last view item");
        ui::register_command("basalt.views:list", "List view items");
        ui::register_command("basalt.views:clear", "Clear view items");
        ui::register_command("basalt.views:sync", "Sync vault note count");

        match storage::get("item.count") {
            Some(count) => logging::log_info(&format!(
                "Tracker state restored: {count} items, {}",
                tracker_summary()
            )),
            None => logging::log_info("No prior tracker state — starting fresh"),
        }
    }

    fn deinit() {
        logging::log_info("Views plugin unloaded");
    }

    fn handle_command(command_id: String) {
        match command_id.as_str() {
            "basalt.views:add-item" => {
                let n = item_count() + 1;
                let index = add_item(&format!("View item {n}"));
                ui::show_notice(
                    &format!("Added item {index} — {}", tracker_summary()),
                    Some(2000),
                );
            }
            "basalt.views:toggle-last" => {
                if item_count() == 0 {
                    ui::show_notice("No view items yet", Some(2000));
                } else {
                    let done = toggle_item(item_count() - 1);
                    ui::show_notice(
                        &format!("Last item now {}", if done { "done" } else { "open" }),
                        Some(2000),
                    );
                }
            }
            "basalt.views:list" => {
                let summary = tracker_summary();
                logging::log_info(&summary);
                ui::show_notice(&summary, Some(2000));
            }
            "basalt.views:clear" => {
                let removed = clear_items();
                ui::show_notice(&format!("Cleared {removed} view items"), Some(2000));
            }
            "basalt.views:sync" => {
                let note_count = vault::list_notes(None).len();
                storage::set("sync.note-count", &note_count.to_string());
                ui::show_notice(
                    &format!(
                        "Synced — vault has {note_count} notes, {}",
                        tracker_summary()
                    ),
                    Some(2000),
                );
            }
            _ => logging::log_warn(&format!("Unknown command: {command_id}")),
        }
    }

    fn handle_event(_name: String, _payload: String) {
        // T16 registers a view and commands; events are exercised by T17.
    }
}

struct ViewsPlugin;

export!(ViewsPlugin);