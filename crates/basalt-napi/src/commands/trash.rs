use serde_json::Value;

use crate::state::get_state;

pub fn handle_list_deleted_files(_payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let root_opt = state.vault_root.read().clone();
    let Some(root) = root_opt else {
        return Ok(serde_json::json!([]));
    };

    let trash_dir = root.join(".basalt").join("trash");
    if !trash_dir.is_dir() {
        return Ok(serde_json::json!([]));
    }

    let mut files = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&trash_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    files.push(serde_json::json!({
                        "path": name,
                        "timestamp": entry.metadata().ok().and_then(|m| m.modified().ok())
                            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                            .map(|d| d.as_secs())
                            .unwrap_or(0)
                    }));
                }
            }
        }
    }
    Ok(serde_json::json!(files))
}

pub fn handle_get_deleted_file(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
    let state = get_state();
    let root_opt = state.vault_root.read().clone();
    let Some(root) = root_opt else {
        return Ok(Value::Null);
    };

    let trash_file = root.join(".basalt").join("trash").join(path);
    if trash_file.is_file() {
        if let Ok(content) = std::fs::read_to_string(&trash_file) {
            return Ok(Value::String(content));
        }
    }
    Ok(Value::Null)
}

pub async fn handle_restore_deleted_file(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?;

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let trash_file = root.join(".basalt").join("trash").join(path);
    let content = if trash_file.is_file() {
        let text = tokio::fs::read_to_string(&trash_file).await
            .map_err(|e| napi::Error::from_reason(format!("Failed to read deleted file from trash: {e}")))?;
        let _ = tokio::fs::remove_file(&trash_file).await;
        text
    } else {
        return Err(napi::Error::from_reason(format!("No trash record found for '{path}'")));
    };

    crate::commands::notes::handle_save(serde_json::json!({ "path": path, "content": content })).await
}

pub fn handle_list_all_deleted_file_paths(payload: Value) -> napi::Result<Value> {
    handle_list_deleted_files(payload)
}

pub fn handle_purge_expired(_payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let root_opt = state.vault_root.read().clone();
    let Some(root) = root_opt else {
        return Ok(serde_json::json!(0));
    };

    let trash_dir = root.join(".basalt").join("trash");
    if trash_dir.is_dir() {
        let _ = std::fs::remove_dir_all(&trash_dir);
    }
    Ok(serde_json::json!(0))
}
