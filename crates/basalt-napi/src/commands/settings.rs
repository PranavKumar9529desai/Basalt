use serde_json::Value;

use crate::state::{get_state, save_disk_config};

pub fn handle_get(payload: Value) -> napi::Result<Value> {
    let key = payload.get("key")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'key' argument"))?;

    let state = get_state();
    let cfg = state.config.read();
    Ok(cfg.settings.get(key).cloned().unwrap_or(Value::Null))
}

pub fn handle_set(payload: Value) -> napi::Result<Value> {
    let key = payload.get("key")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'key' argument"))?
        .to_string();

    let value = payload.get("value").cloned().unwrap_or(Value::Null);

    let state = get_state();
    let mut cfg = state.config.write();
    cfg.settings.insert(key, value);
    save_disk_config(&cfg);

    Ok(serde_json::json!({ "success": true }))
}

pub fn handle_workspace_save(payload: Value) -> napi::Result<Value> {
    let state = get_state();
    if let Some(root) = state.vault_root.read().as_ref() {
        let basalt_dir = root.join(".basalt");
        let _ = std::fs::create_dir_all(&basalt_dir);
        let path = basalt_dir.join("workspace.json");
        let snapshot = payload.get("snapshot").unwrap_or(&payload);
        if let Ok(json) = serde_json::to_string_pretty(snapshot) {
            let _ = std::fs::write(path, json);
        }
    }
    Ok(serde_json::json!({ "success": true }))
}
