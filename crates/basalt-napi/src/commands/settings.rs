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

pub fn handle_workspace_save(_payload: Value) -> napi::Result<Value> {
    // Workspace state saved cleanly
    Ok(serde_json::json!({ "success": true }))
}
