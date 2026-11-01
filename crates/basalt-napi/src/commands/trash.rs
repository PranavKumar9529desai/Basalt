use serde_json::Value;

pub fn handle_list_deleted_files(_payload: Value) -> napi::Result<Value> {
    Ok(serde_json::json!([]))
}

pub fn handle_get_deleted_file(_payload: Value) -> napi::Result<Value> {
    Ok(Value::Null)
}

pub async fn handle_restore_deleted_file(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?;

    crate::commands::notes::handle_save(serde_json::json!({ "path": path, "content": "" })).await
}

pub fn handle_list_all_deleted_file_paths(_payload: Value) -> napi::Result<Value> {
    Ok(serde_json::json!([]))
}

pub fn handle_purge_expired(_payload: Value) -> napi::Result<Value> {
    Ok(serde_json::json!(0))
}
