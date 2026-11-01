use redb::{Database, TableDefinition};
use serde_json::Value;

use crate::state::{get_state, save_disk_config};

const SNAPSHOT_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_snapshot");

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
        let snapshot = payload.get("snapshot").unwrap_or(&payload);

        if let Ok(json_bytes) = serde_json::to_vec(snapshot) {
            // 1. Transactional persistence in .basalt/workspace.redb (CONVENTIONS.md §3.4)
            let db_path = basalt_dir.join("workspace.redb");
            if let Ok(db) = Database::create(&db_path) {
                if let Ok(write_txn) = db.begin_write() {
                    if let Ok(mut table) = write_txn.open_table(SNAPSHOT_TABLE) {
                        let _ = table.insert("active", json_bytes.as_slice());
                    }
                    let _ = write_txn.commit();
                }
            }
            // 2. Also keep workspace.json
            let _ = std::fs::write(basalt_dir.join("workspace.json"), &json_bytes);
        }
    }
    Ok(serde_json::json!({ "success": true }))
}
