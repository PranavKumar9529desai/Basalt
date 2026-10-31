use serde_json::Value;

use crate::commands::notes::{handle_open, handle_save as save_note_impl};

pub async fn handle_read(payload: Value) -> napi::Result<Value> {
    handle_open(payload).await
}

pub async fn handle_save(payload: Value) -> napi::Result<Value> {
    let mut normalized_payload = payload.clone();
    if normalized_payload.get("content").is_none() {
        if let Some(board) = normalized_payload.get("board") {
            normalized_payload["content"] = Value::String(serde_json::to_string(board).unwrap_or_default());
        } else if let Some(model) = normalized_payload.get("model") {
            normalized_payload["content"] = Value::String(serde_json::to_string(model).unwrap_or_default());
        } else if let Some(raw) = normalized_payload.get("rawMarkdown").and_then(|v| v.as_str()) {
            normalized_payload["content"] = Value::String(raw.to_string());
        } else if let Some(data) = normalized_payload.get("dataJson").and_then(|v| v.as_str()) {
            normalized_payload["content"] = Value::String(data.to_string());
        }
    }

    save_note_impl(normalized_payload).await
}
