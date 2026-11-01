use futures::FutureExt;
use serde_json::Value;

use super::*;
use crate::get_state;

pub async fn route_invoke(cmd: &str, payload: Value) -> napi::Result<Value> {
    let cmd_string = cmd.to_string();
    let panic_boundary = std::panic::AssertUnwindSafe(async move {
        let state = get_state();
        let st = crate::State(state);
        match cmd_string.as_str() {
            "boot" => {
                let res = boot(st, crate::tauri::AppHandle::default())?;
                Ok(serde_json::to_value(res)?)
            }
            "open_vault" | "set_vault" => {
                let path = payload.get("path").and_then(|v| v.as_str()).ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
                let res = set_vault(path.to_string(), st, crate::tauri::AppHandle::default()).await?;
                Ok(serde_json::to_value(res)?)
            }
            "reindex_vault" => { reindex_vault(st, crate::tauri::AppHandle::default())?; Ok(serde_json::json!({ "success": true })) }
            "list_vaults" => { let res = list_vaults(st); Ok(serde_json::to_value(res)?) }
            "remove_vault" => {
                let id = payload.get("id").and_then(|v| v.as_str()).ok_or_else(|| napi::Error::from_reason("Missing 'id'"))?;
                let res = remove_vault(id.to_string(), st, crate::tauri::AppHandle::default());
                Ok(serde_json::to_value(res)?)
            }
            "create_new_vault" => {
                let parent = payload.get("parentPath").or_else(|| payload.get("parent_path")).and_then(|v| v.as_str()).unwrap_or("");
                let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let res = create_new_vault(parent.to_string(), name.to_string(), st, crate::tauri::AppHandle::default()).await?;
                Ok(serde_json::to_value(res)?)
            }
            "get_default_vault_parent" => {
                let res = get_default_vault_parent(crate::tauri::AppHandle::default());
                Ok(serde_json::to_value(res)?)
            }
            "open_note" | "read_file" => {
                let path = payload.get("path").and_then(|v| v.as_str()).ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
                let res = open_note(path.to_string(), st)?;
                Ok(Value::String(res))
            }
            "save_note" | "write_file" => {
                let path = payload.get("path").and_then(|v| v.as_str()).ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
                let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");
                let res = save_note(path.to_string(), content.to_string(), st)?;
                Ok(Value::String(res))
            }
            "delete_file" => {
                let path = payload.get("path").and_then(|v| v.as_str()).ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
                delete_file(path.to_string(), st)?;
                Ok(serde_json::json!({ "success": true }))
            }
            "delete_paths" => {
                let paths: Vec<String> = serde_json::from_value(payload.get("paths").cloned().unwrap_or(Value::Array(vec![]))).map_err(|e| napi::Error::from_reason(e.to_string()))?;
                delete_paths(paths, st)?;
                Ok(serde_json::json!({ "success": true }))
            }
            "create_note" => {
                let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_note(name.to_string(), parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_untitled_note" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_note(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_untitled_canvas" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_canvas(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_untitled_drawing" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_drawing(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_untitled_kanban" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_kanban(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_untitled_calendar" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_calendar(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_folder" => {
                let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                create_folder(name.to_string(), parent, st)?;
                Ok(serde_json::json!({ "success": true }))
            }
            "rename_path" | "rename_file" => {
                let path = payload.get("path").and_then(|v| v.as_str()).ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
                let new_name = payload.get("newName").or_else(|| payload.get("new_name")).and_then(|v| v.as_str()).unwrap_or("");
                let res = rename_path(path.to_string(), new_name.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "move_paths" => {
                let source_paths: Vec<String> = serde_json::from_value(payload.get("sourcePaths").or_else(|| payload.get("source_paths")).cloned().unwrap_or(Value::Array(vec![]))).map_err(|e| napi::Error::from_reason(e.to_string()))?;
                let destination_rel_path = payload.get("destinationRelPath").or_else(|| payload.get("destination_rel_path")).and_then(|v| v.as_str()).map(str::to_string);
                move_paths(source_paths, destination_rel_path, st)?;
                Ok(serde_json::json!({ "success": true }))
            }
            "search_content" => {
                let query = payload.get("query").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let limit = payload.get("limit").and_then(|v| v.as_u64()).map(|n| n as usize);
                let res = search_content(st, query, limit, None).await?;
                Ok(serde_json::to_value(res)?)
            }
            "search_files" => {
                let query = payload.get("query").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let limit = payload.get("limit").and_then(|v| v.as_u64()).map(|n| n as usize);
                let res = search_files(st, query, limit).await?;
                Ok(serde_json::to_value(res)?)
            }
            "get_tag_counts" => { let res = get_tag_counts(st)?; Ok(serde_json::to_value(res)?) }
            "tag_rename" => {
                let old_tag = payload.get("oldTag").or_else(|| payload.get("old_tag")).and_then(|v| v.as_str()).unwrap_or("");
                let new_tag = payload.get("newTag").or_else(|| payload.get("new_tag")).and_then(|v| v.as_str()).unwrap_or("");
                let count = tag_rename(old_tag.to_string(), new_tag.to_string(), st)?;
                Ok(serde_json::json!({ "count": count }))
            }
            "tag_delete" => {
                let tag = payload.get("tag").and_then(|v| v.as_str()).unwrap_or("");
                let count = tag_delete(tag.to_string(), st)?;
                Ok(serde_json::json!({ "count": count }))
            }
            "run_query" => {
                let query = payload.get("dql").or_else(|| payload.get("query")).and_then(|v| v.as_str()).unwrap_or("");
                let res = run_query(query.to_string(), st).await?;
                Ok(serde_json::to_value(res)?)
            }
            "get_tasks" => {
                let res = get_tasks(None, st).await?;
                Ok(serde_json::to_value(res)?)
            }
            "toggle_task" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let line_number = payload.get("lineNumber").or_else(|| payload.get("line_number")).and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                let res = toggle_task(path.to_string(), line_number, None, None, st).await?;
                Ok(Value::String(res))
            }
            "update_task" => {
                let input: tasks::UpdateTaskInput = serde_json::from_value(payload).map_err(|e| napi::Error::from_reason(e.to_string()))?;
                update_task(input, st).await?;
                Ok(serde_json::json!({ "success": true }))
            }
            "get_task_line" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let line_number = payload.get("lineNumber").or_else(|| payload.get("line_number")).and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                let res = get_task_line(path.to_string(), line_number).await?;
                Ok(serde_json::to_value(res)?)
            }
            "autocomplete_links" => {
                let prefix = payload.get("prefix").and_then(|v| v.as_str()).unwrap_or("");
                let res = autocomplete_links(prefix.to_string(), None, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "autocomplete_tags" => {
                let prefix = payload.get("prefix").and_then(|v| v.as_str()).unwrap_or("");
                let res = autocomplete_tags(prefix.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "get_backlinks" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let res = get_backlinks(path.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "get_unlinked_mentions" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let res = get_unlinked_mentions(path.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "get_unresolved_links" => {
                let res = get_unresolved_links(st)?;
                Ok(serde_json::to_value(res)?)
            }
            "classify_entry" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let res = classify_entry(path.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "open_canvas" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let res = open_canvas(path.to_string(), st)?;
                Ok(Value::String(res))
            }
            "save_canvas" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");
                save_canvas(path.to_string(), content.to_string(), st)?;
                Ok(serde_json::json!({ "success": true }))
            }
            "canvas_anchor" => {
                let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");
                let line = payload.get("line").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                let res = canvas_anchor(content.to_string(), line);
                Ok(serde_json::to_value(res)?)
            }
            "read_kanban" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let res = read_kanban(path.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "parse_kanban_content" => {
                let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");
                let res = parse_kanban_content(content.to_string())?;
                Ok(serde_json::to_value(res)?)
            }
            "save_kanban" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let model: basalt_kanban::KanbanBoard = serde_json::from_value(payload.get("board").or_else(|| payload.get("model")).cloned().unwrap_or(Value::Null)).map_err(|e| napi::Error::from_reason(e.to_string()))?;
                save_kanban(path.to_string(), model, st)?;
                Ok(serde_json::json!({ "success": true }))
            }
            "read_calendar" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let res = read_calendar(path.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "parse_calendar_content" => {
                let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");
                let res = parse_calendar_content(content.to_string())?;
                Ok(serde_json::to_value(res)?)
            }
            "save_calendar" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let model: basalt_calendar::CalendarModel = serde_json::from_value(payload.get("model").cloned().unwrap_or(Value::Null)).map_err(|e| napi::Error::from_reason(e.to_string()))?;
                save_calendar(path.to_string(), model, st)?;
                Ok(serde_json::json!({ "success": true }))
            }
            "calendar_activity" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let date_format = payload.get("dateFormat").or_else(|| payload.get("date_format")).and_then(|v| v.as_str()).unwrap_or("YYYY-MM-DD");
                let year = payload.get("year").and_then(|v| v.as_i64()).unwrap_or(2026) as i32;
                let month = payload.get("month").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
                let res = calendar_activity(parent, date_format.to_string(), year, month, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "read_drawing" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let res = read_drawing(path.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "save_drawing" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let data_json = payload.get("dataJson").or_else(|| payload.get("data_json")).and_then(|v| v.as_str()).unwrap_or("{}");
                let raw_markdown = payload.get("rawMarkdown").or_else(|| payload.get("raw_markdown")).and_then(|v| v.as_str()).map(str::to_string);
                save_drawing(path.to_string(), data_json.to_string(), raw_markdown, st).await?;
                Ok(serde_json::json!({ "success": true }))
            }
            "parse_drawing" => {
                let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");
                let res = parse_drawing(content.to_string());
                Ok(serde_json::to_value(res)?)
            }
            "serialize_drawing" => {
                let data_json = payload.get("dataJson").or_else(|| payload.get("data_json")).and_then(|v| v.as_str()).unwrap_or("{}");
                let existing_markdown = payload.get("existingMarkdown").or_else(|| payload.get("existing_markdown")).and_then(|v| v.as_str()).map(str::to_string);
                Ok(Value::String(serialize_drawing(data_json.to_string(), existing_markdown)))
            }
            "create_untitled_drawing" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_drawing(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_untitled_kanban" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_kanban(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_untitled_calendar" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_calendar(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "create_untitled_canvas" => {
                let parent = payload.get("parent").and_then(|v| v.as_str()).map(str::to_string);
                let res = create_untitled_canvas(parent, st)?;
                Ok(serde_json::to_value(res)?)
            }
            "get_graph" => {
                let res = get_graph(st).await?;
                Ok(serde_json::json!({ "data": res.0 }))
            }
            "get_vault_tree" => {
                let res = get_vault_tree(st)?;
                Ok(serde_json::json!({ "data": res.0 }))
            }
            "classify_entry" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                let res = classify_entry(path.to_string(), st)?;
                Ok(serde_json::to_value(res)?)
            }
            "open_in_system" => {
                let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
                open_in_system(path.to_string(), crate::tauri::AppHandle::default(), st)?;
                Ok(serde_json::json!({ "success": true }))
            }
            "get_system_fonts" => {
                let res = get_system_fonts().await.map_err(|e| napi::Error::from_reason(e))?;
                Ok(serde_json::to_value(res)?)
            }
            "write_dev_report" => {
                let file_name = payload.get("fileName").or_else(|| payload.get("file_name")).and_then(|v| v.as_str()).unwrap_or("");
                let contents = payload.get("contents").and_then(|v| v.as_str()).unwrap_or("");
                let res = write_dev_report(file_name.to_string(), contents.to_string())?;
                Ok(serde_json::to_value(res)?)
            }
            "dev_console" => {
                let msg = payload.get("msg").and_then(|v| v.as_str()).unwrap_or("");
                dev_console(msg.to_string());
                Ok(serde_json::json!({ "success": true }))
            }
            _ => Err(napi::Error::from_reason(format!("Unknown command: {}", cmd))),
        }
    });
    panic_boundary.await
}

pub async fn route_invoke_binary(cmd: &str, _payload: Value) -> napi::Result<napi::bindgen_prelude::Buffer> {
    Err(napi::Error::from_reason(format!("invoke_binary not implemented: {}", cmd)))
}
