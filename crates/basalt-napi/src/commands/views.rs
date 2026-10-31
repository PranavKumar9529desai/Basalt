use serde_json::Value;

use crate::commands::notes::{handle_open, handle_save};

// 1. Kanban
pub async fn handle_read_kanban(payload: Value) -> napi::Result<Value> {
    let raw = handle_open(payload).await?;
    let content = raw.as_str().unwrap_or("");
    let board = basalt_kanban::parse_kanban(content)
        .map_err(|e| napi::Error::from_reason(format!("Failed to parse kanban board: {e}")))?;
    serde_json::to_value(&board)
        .map_err(|e| napi::Error::from_reason(format!("Serialization failed: {e}")))
}

pub async fn handle_save_kanban(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?
        .to_string();

    let board_val = payload.get("board")
        .ok_or_else(|| napi::Error::from_reason("Missing 'board' argument"))?;

    let board: basalt_kanban::KanbanBoard = serde_json::from_value(board_val.clone())
        .map_err(|e| napi::Error::from_reason(format!("Invalid kanban board payload: {e}")))?;

    let content = basalt_kanban::serialize_kanban(&board);
    handle_save(serde_json::json!({ "path": path, "content": content })).await
}

// 2. Calendar
pub async fn handle_read_calendar(payload: Value) -> napi::Result<Value> {
    let raw = handle_open(payload).await?;
    let content = raw.as_str().unwrap_or("");
    let model = basalt_calendar::parse_calendar(content)
        .map_err(|e| napi::Error::from_reason(format!("Failed to parse calendar: {e}")))?;
    serde_json::to_value(&model)
        .map_err(|e| napi::Error::from_reason(format!("Serialization failed: {e}")))
}

pub async fn handle_save_calendar(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?
        .to_string();

    let model_val = payload.get("model")
        .ok_or_else(|| napi::Error::from_reason("Missing 'model' argument"))?;

    let model: basalt_calendar::CalendarModel = serde_json::from_value(model_val.clone())
        .map_err(|e| napi::Error::from_reason(format!("Invalid calendar model payload: {e}")))?;

    let content = basalt_calendar::serialize_calendar(&model);
    handle_save(serde_json::json!({ "path": path, "content": content })).await
}

// 3. Drawing
pub async fn handle_read_drawing(payload: Value) -> napi::Result<Value> {
    let raw = handle_open(payload).await?;
    let content = raw.as_str().unwrap_or("");
    let drawing = basalt_drawing::parse_drawing_content(content);
    serde_json::to_value(&drawing)
        .map_err(|e| napi::Error::from_reason(format!("Serialization failed: {e}")))
}

pub async fn handle_save_drawing(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?
        .to_string();

    let content = payload.get("rawMarkdown")
        .or_else(|| payload.get("dataJson"))
        .or_else(|| payload.get("content"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    handle_save(serde_json::json!({ "path": path, "content": content })).await
}

// 4. Canvas
pub async fn handle_open_canvas(payload: Value) -> napi::Result<Value> {
    handle_open(payload).await
}

pub async fn handle_save_canvas(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?
        .to_string();

    let content = payload.get("content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    handle_save(serde_json::json!({ "path": path, "content": content })).await
}
