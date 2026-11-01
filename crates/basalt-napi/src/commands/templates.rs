use chrono::Local;
use serde_json::Value;

use crate::state::{get_state, resolve_in_vault};

pub fn handle_list_templates(_payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let root_opt = state.vault_root.read().clone();
    let Some(root) = root_opt else {
        return Ok(serde_json::json!([]));
    };

    let dir = root.join("Templates");
    if !dir.is_dir() {
        return Ok(serde_json::json!([]));
    }

    let mut names = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("md") {
                if let Some(s) = p.file_name().and_then(|s| s.to_str()) {
                    names.push(s.to_string());
                }
            }
        }
    }
    names.sort();
    Ok(serde_json::json!(names))
}

pub async fn handle_read_template(payload: Value) -> napi::Result<Value> {
    let name = payload.get("name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'name' argument"))?;

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let template_file = root.join("Templates").join(name);
    let content = tokio::fs::read_to_string(&template_file).await
        .map_err(|e| napi::Error::from_reason(format!("Failed to read template '{name}': {e}")))?;

    Ok(Value::String(content))
}

pub async fn handle_open_daily_note(_payload: Value) -> napi::Result<Value> {
    let now = Local::now();
    let date_str = now.format("%Y-%m-%d").to_string();
    let note_name = format!("{date_str}.md");

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let daily_dir = root.join("Daily Notes");
    tokio::fs::create_dir_all(&daily_dir).await
        .map_err(|e| napi::Error::from_reason(format!("Failed to create daily notes directory: {e}")))?;

    let file_path = daily_dir.join(&note_name);
    if !file_path.exists() {
        let initial_header = format!("# {date_str}\n\n");
        tokio::fs::write(&file_path, initial_header.as_bytes()).await
            .map_err(|e| napi::Error::from_reason(format!("Failed to create daily note file: {e}")))?;
    }

    let rel_path = format!("Daily Notes/{note_name}");
    if let Ok(content) = tokio::fs::read_to_string(&file_path).await {
        if let Some(vault_arc) = state.vault.read().clone() {
            vault_arc.write().add_note(&rel_path, &content);
        }
    }

    crate::state::update_tree_cache();

    Ok(serde_json::json!({
        "path": rel_path,
        "name": date_str
    }))
}

pub async fn handle_save_attachment(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .unwrap_or("attachment.bin");

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let abs = resolve_in_vault(path, &root);
    if let Some(parent) = abs.parent() {
        tokio::fs::create_dir_all(parent).await
            .map_err(|e| napi::Error::from_reason(format!("Failed to create attachment directory: {e}")))?;
    }

    let bytes: Vec<u8> = if let Some(arr) = payload.get("data").and_then(|v| v.as_array()) {
        arr.iter().filter_map(|v| v.as_u64().map(|b| b as u8)).collect()
    } else {
        vec![]
    };

    tokio::fs::write(&abs, bytes).await
        .map_err(|e| napi::Error::from_reason(format!("Failed to save attachment: {e}")))?;

    Ok(serde_json::json!({ "path": path }))
}
