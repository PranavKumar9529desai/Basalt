use futures::FutureExt;
use serde_json::Value;

pub mod boot;
pub mod create;
pub mod graph;
pub mod notes;
pub mod search;
pub mod settings;
pub mod views;

pub async fn route_invoke(cmd: &str, payload: Value) -> napi::Result<Value> {
    let cmd_string = cmd.to_string();
    let panic_boundary = std::panic::AssertUnwindSafe(async move {
        match cmd_string.as_str() {
            // Boot & Lifecycle
            "boot" => boot::handle_boot(payload).await,
            "open_vault" | "set_vault" => boot::handle_open_vault(payload).await,
            "reindex_vault" => boot::handle_reindex(payload).await,

            // Notes & File IO
            "open_note" | "read_file" => notes::handle_open(payload).await,
            "save_note" | "write_file" => notes::handle_save(payload).await,
            "delete_file" | "delete_paths" => notes::handle_delete(payload).await,
            "create_note" => create::handle_create_note(payload).await,
            "create_untitled_note" => create::handle_create_untitled("md", payload).await,
            "create_untitled_canvas" => create::handle_create_untitled("canvas", payload).await,
            "create_untitled_drawing" => create::handle_create_untitled("drawing", payload).await,
            "create_untitled_kanban" => create::handle_create_untitled("kanban", payload).await,
            "create_untitled_calendar" => create::handle_create_untitled("calendar", payload).await,
            "create_folder" => create::handle_create_folder(payload).await,
            "rename_file" | "rename_note" | "rename_path" => create::handle_rename(payload).await,
            "move_paths" => create::handle_move_paths(payload).await,
            // Search (Tantivy & Nucleo)
            "search_content" => search::handle_content_search(payload).await,
            "search_files" => search::handle_file_search(payload).await,
            "get_tag_counts" => search::handle_tags(payload),
            "run_query" => search::handle_dql_query(payload).await,
            "autocomplete_links" => search::handle_autocomplete_links(payload),
            "autocomplete_tags" => search::handle_autocomplete_tags(payload),
            "get_tasks" => search::handle_get_tasks(payload).await,
            // Settings & Workspace
            "get_setting" => settings::handle_get(payload),
            "set_setting" => settings::handle_set(payload),
            "save_workspace_snapshot" => settings::handle_workspace_save(payload),
            "load_bookmarks" => Ok(serde_json::json!({ "items": [] })),
            "save_bookmarks" => Ok(serde_json::json!({ "success": true })),

            // Views (Canvas, Drawing, Kanban, Calendar)
            "open_canvas" => views::handle_open_canvas(payload).await,
            "save_canvas" => views::handle_save_canvas(payload).await,
            "read_kanban" => views::handle_read_kanban(payload).await,
            "save_kanban" => views::handle_save_kanban(payload).await,
            "read_calendar" => views::handle_read_calendar(payload).await,
            "save_calendar" => views::handle_save_calendar(payload).await,
            "read_drawing" => views::handle_read_drawing(payload).await,
            "save_drawing" => views::handle_save_drawing(payload).await,

            // Secondary feature handlers & Telemetry (Graceful fallbacks)
            "list_plugins" => Ok(serde_json::json!([])),
            "plan_obsidian_import" => Ok(serde_json::json!({ "status": "none" })),
            "get_tti_marks" => Ok(serde_json::json!({})),
            "get_nav_marks" => Ok(serde_json::json!({})),
            "get_clock_anchor" => Ok(serde_json::json!(0)),
            "write_dev_report" => Ok(serde_json::json!({})),
            "calendar_activity" => Ok(serde_json::json!({})),
            "get_assets" => Ok(serde_json::json!([])),
            "get_asset_audit" => Ok(serde_json::json!({ "total": 0, "missing": [], "unreferenced": [] })),
            "dev_console" => {
                if let Some(msg) = payload.get("msg").and_then(|v| v.as_str()) {
                    println!("[renderer:console] {msg}");
                }
                Ok(serde_json::json!({}))
            }

            // Unhandled command fallback: log and return Null rather than throwing
            other => {
                eprintln!("[basalt-napi] Unhandled invoke command: '{other}'");
                Ok(Value::Null)
            }
        }
    });

    let res = panic_boundary.catch_unwind().await;
    match res {
        Ok(inner_res) => inner_res,
        Err(_) => Err(napi::Error::from_reason(format!("Native panic caught in command '{cmd}'"))),
    }
}

pub async fn route_invoke_binary(cmd: &str, payload: Value) -> napi::Result<napi::bindgen_prelude::Buffer> {
    let cmd_string = cmd.to_string();
    let panic_boundary = std::panic::AssertUnwindSafe(async move {
        match cmd_string.as_str() {
            "get_graph" => graph::handle_get_graph(payload).await,
            "get_vault_tree" => boot::handle_get_vault_tree(payload).await,
            other => Err(napi::Error::from_reason(format!("Unknown binary command '{other}'"))),
        }
    });

    let res = panic_boundary.catch_unwind().await;
    match res {
        Ok(inner_res) => inner_res,
        Err(_) => Err(napi::Error::from_reason(format!("Native panic caught in binary command '{cmd}'"))),
    }
}
