use napi::bindgen_prelude::*;
use napi_derive::napi;
use serde_json::Value;

#[napi]
pub fn init_app() -> Result<String> {
    Ok("Basalt native engine initialized".to_string())
}

#[napi]
pub async fn invoke(command: String, payload: Value) -> Result<Value> {
    match command.as_str() {
        "read_drawing" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_drawing::read_drawing
            Ok(Value::Null)
        }
        "save_drawing" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            let data_json = payload.get("dataJson").or_else(|| payload.get("data_json")).and_then(|v| v.as_str()).unwrap_or("{}");
            let raw_markdown = payload.get("rawMarkdown").or_else(|| payload.get("raw_markdown")).and_then(|v| v.as_str()).map(str::to_string);
            // TODO: wire to basalt_drawing::save_drawing
            Ok(serde_json::json!({ "success": true }))
        }
        "parse_drawing" => {
            let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");
            Ok(serde_json::to_value(basalt_drawing::parse_drawing_content(content)).unwrap())
        }
        "serialize_drawing" => {
            let data_json = payload.get("dataJson").or_else(|| payload.get("data_json")).and_then(|v| v.as_str()).unwrap_or("{}");
            let existing_markdown = payload.get("existingMarkdown").or_else(|| payload.get("existing_markdown")).and_then(|v| v.as_str()).map(str::to_string);
            Ok(Value::String(basalt_drawing::serialize_drawing_content(data_json, existing_markdown.as_deref())))
        }
        "open_note" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_vault::open_note
            Ok(Value::String("".to_string()))
        }
        "save_note" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_vault::write_note
            Ok(Value::String(path.to_string()))
        }
        "search_content" => {
            let query = payload.get("query").and_then(|v| v.as_str()).unwrap_or("").to_string();
            // TODO: wire to basalt_search::search_content
            Ok(Value::Null)
        }
        "read_kanban" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_kanban::read_kanban
            Ok(Value::Null)
        }
        "save_kanban" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_kanban::save_kanban
            Ok(serde_json::json!({ "success": true }))
        }
        "read_calendar" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_calendar::read_calendar
            Ok(Value::Null)
        }
        "save_calendar" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_calendar::save_calendar
            Ok(serde_json::json!({ "success": true }))
        }
        "get_tasks" => {
            // TODO: wire to basalt_task::get_tasks
            Ok(Value::Null)
        }
        "run_query" => {
            let query = payload.get("query").or_else(|| payload.get("dql")).and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_tables::run_query
            Ok(Value::Null)
        }
        "classify_entry" => {
            let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
            // TODO: wire to basalt_vault::classify_entry
            Ok(Value::Null)
        }
        _ => Err(napi::Error::from_reason(format!("Unknown command: {}", command))),
    }
}

#[napi]
pub async fn invoke_binary(command: String, payload: Value) -> Result<Buffer> {
    Err(napi::Error::from_reason("invoke_binary not implemented yet".to_string()))
}
