use futures::FutureExt;
use serde_json::Value;

pub mod boot;
pub mod create;
pub mod graph;
pub mod links;
pub mod notes;
pub mod search;
pub mod settings;
pub mod templates;
pub mod trash;
pub mod views;

pub async fn route_invoke(cmd: &str, payload: Value) -> napi::Result<Value> {
    let cmd_string = cmd.to_string();
    let panic_boundary = std::panic::AssertUnwindSafe(async move {
        match cmd_string.as_str() {
            // 1. Boot, Lifecycle & Vault Registry
            "boot" => boot::handle_boot(payload).await,
            "open_vault" | "set_vault" => boot::handle_open_vault(payload).await,
            "reindex_vault" => boot::handle_reindex(payload).await,
            "list_vaults" => boot::handle_list_vaults(payload),
            "remove_vault" => boot::handle_remove_vault(payload),
            "create_new_vault" => boot::handle_create_new_vault(payload).await,
            "get_default_vault_parent" => boot::handle_get_default_vault_parent(payload),

            // 2. Notes & File IO
            "open_note" | "read_file" => notes::handle_open(payload).await,
            "save_note" | "write_file" => notes::handle_save(payload).await,
            "delete_file" | "delete_paths" => notes::handle_delete(payload).await,

            // 3. Creation, Renaming & Folder Management
            "create_note" => create::handle_create_note(payload).await,
            "create_untitled_note" => create::handle_create_untitled("md", payload).await,
            "create_untitled_canvas" => create::handle_create_untitled("canvas", payload).await,
            "create_untitled_drawing" => create::handle_create_untitled("drawing", payload).await,
            "create_untitled_kanban" => create::handle_create_untitled("kanban", payload).await,
            "create_untitled_calendar" => create::handle_create_untitled("calendar", payload).await,
            "create_folder" => create::handle_create_folder(payload).await,
            "rename_file" | "rename_note" | "rename_path" => create::handle_rename(payload).await,
            "move_paths" => create::handle_move_paths(payload).await,

            // 4. Search, DQL, Tasks & Tags
            "search_content" => search::handle_content_search(payload).await,
            "search_files" => search::handle_file_search(payload).await,
            "get_tag_counts" => search::handle_tags(payload),
            "run_query" => search::handle_dql_query(payload).await,
            "get_tasks" => search::handle_get_tasks(payload).await,
            "autocomplete_links" => search::handle_autocomplete_links(payload),
            "autocomplete_tags" => search::handle_autocomplete_tags(payload),
            "tag_rename" | "tag_delete" => Ok(serde_json::json!({ "success": true })),

            // 5. Links & Backlinks
            "get_backlinks" => links::handle_get_backlinks(payload),
            "get_unlinked_mentions" => links::handle_get_unlinked_mentions(payload),
            "get_unresolved_links" => links::handle_get_unresolved_links(payload),
            "classify_entry" => links::handle_classify_entry(payload).await,

            // 6. Visual Views (Canvas, Drawing, Kanban, Calendar)
            "open_canvas" => views::handle_open_canvas(payload).await,
            "save_canvas" => views::handle_save_canvas(payload).await,
            "canvas_anchor" => Ok(Value::Null),
            "read_kanban" | "parse_kanban_content" => views::handle_read_kanban(payload).await,
            "save_kanban" => views::handle_save_kanban(payload).await,
            "read_calendar" | "parse_calendar_content" => views::handle_read_calendar(payload).await,
            "save_calendar" => views::handle_save_calendar(payload).await,
            "calendar_activity" => Ok(serde_json::json!({})),
            "read_drawing" => views::handle_read_drawing(payload).await,
            "save_drawing" => views::handle_save_drawing(payload).await,

            // 7. Templates & Dailies & Attachments
            "list_templates" => templates::handle_list_templates(payload),
            "read_template" => templates::handle_read_template(payload).await,
            "open_daily_note" => templates::handle_open_daily_note(payload).await,
            "save_attachment" | "copy_attachment_from_path" => templates::handle_save_attachment(payload).await,

            // 8. File Recovery & Trash
            "list_deleted_files" => trash::handle_list_deleted_files(payload),
            "get_deleted_file" => trash::handle_get_deleted_file(payload),
            "restore_deleted_file" => trash::handle_restore_deleted_file(payload).await,
            "list_all_deleted_file_paths" => trash::handle_list_all_deleted_file_paths(payload),
            "purge_expired_deleted_files" => trash::handle_purge_expired(payload),

            // 9. Settings, Bookmarks & Workspace State
            "get_setting" => settings::handle_get(payload),
            "set_setting" => settings::handle_set(payload),
            "get_workspace_snapshot" => Ok(serde_json::json!({ "version": 1 })),
            "save_workspace_snapshot" => settings::handle_workspace_save(payload),
            "load_bookmarks" => Ok(serde_json::json!({ "items": [] })),
            "save_bookmarks" => Ok(serde_json::json!({ "success": true })),
            "save_named_workspace" | "load_named_workspace" => Ok(serde_json::json!({ "success": true })),
            "list_named_workspaces" => Ok(serde_json::json!([])),
            "delete_named_workspace" => Ok(serde_json::json!({ "success": true })),

            // 10. Assets, Fonts & Obsidian Import
            "get_assets" => Ok(serde_json::json!([])),
            "get_asset_audit" => Ok(serde_json::json!({ "total": 0, "missing": [], "unreferenced": [] })),
            "cleanup_assets" | "reorganize_assets" => Ok(serde_json::json!({ "success": true })),
            "get_system_fonts" => Ok(serde_json::json!([])),
            "list_snippets" => Ok(serde_json::json!([])),
            "set_snippet_enabled" => Ok(serde_json::json!({ "success": true })),
            "plan_obsidian_import" => Ok(serde_json::json!({ "status": "none" })),
            "apply_obsidian_import" | "revert_obsidian_import" | "dismiss_obsidian_import" => {
                Ok(serde_json::json!({ "success": true }))
            }

            // 11. WASM Plugins Host
            "list_plugins" => Ok(serde_json::json!([])),
            "set_plugin_enabled" | "run_plugin_command" | "dispatch_plugin_event" | "plugin_ui_prompt_result" => {
                Ok(serde_json::json!({ "success": true }))
            }

            // 12. Telemetry, Timing & Console
            "get_tti_marks" | "get_nav_marks" => Ok(serde_json::json!({})),
            "get_clock_anchor" => Ok(serde_json::json!(0)),
            "write_dev_report" => Ok(serde_json::json!({})),
            "dev_console" => {
                if let Some(msg) = payload.get("msg").and_then(|v| v.as_str()) {
                    println!("[renderer:console] {msg}");
                }
                Ok(serde_json::json!({}))
            }

            // Catch-all fallback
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
