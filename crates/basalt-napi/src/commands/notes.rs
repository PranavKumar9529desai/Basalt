use serde_json::Value;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::state::{get_state, resolve_in_vault};

pub async fn handle_open(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?;

    if path.starts_with("view://") {
        return Ok(Value::String(String::new()));
    }

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let abs_path = resolve_in_vault(path, &root);
    let content = tokio::fs::read_to_string(&abs_path)
        .await
        .map_err(|e| napi::Error::from_reason(format!("Failed to open note '{path}': {e}")))?;

    Ok(Value::String(content))
}

pub async fn handle_save(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?
        .to_string();

    let content = payload.get("content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let abs_path = resolve_in_vault(&path, &root);
    if let Some(parent) = abs_path.parent() {
        let _ = tokio::fs::create_dir_all(parent).await;
    }

    tokio::fs::write(&abs_path, content.as_bytes())
        .await
        .map_err(|e| napi::Error::from_reason(format!("Failed to save note '{path}': {e}")))?;

    let now_mtime = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    // Canonical write choke-point: update in-memory Vault graph and SearchIndex synchronously
    let vault_opt = state.vault.read().clone();
    let search_opt = state.search.read().clone();
    let rel_path = path.clone();
    let content_clone = content.clone();

    tokio::task::spawn_blocking(move || {
        // 1. In-memory Vault metadata and graph links
        if let Some(vault_arc) = vault_opt {
            let mut vault = vault_arc.write();
            vault.add_note(&rel_path, &content_clone);
            vault.set_mtime(&rel_path, now_mtime);
        }

        // 2. Full-text Tantivy search index
        if let Some(search_arc) = search_opt {
            let mut search = search_arc.write();
            let _ = search.update_document(&rel_path, &content_clone, "");
        }
    });
    Ok(Value::String(content))
}

pub async fn handle_delete(payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let paths_to_delete: Vec<String> = if let Some(p) = payload.get("path").and_then(|v| v.as_str()) {
        vec![p.to_string()]
    } else if let Some(arr) = payload.get("paths").and_then(|v| v.as_array()) {
        arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect()
    } else {
        vec![]
    };

    for p in paths_to_delete {
        let abs = resolve_in_vault(&p, &root);
        if abs.exists() {
            let _ = tokio::fs::remove_file(&abs).await;
        }

        let vault_opt = state.vault.read().clone();
        let search_opt = state.search.read().clone();
        let rel_p = p.clone();

        tokio::task::spawn_blocking(move || {
            if let Some(vault_arc) = vault_opt {
                let mut vault = vault_arc.write();
                vault.remove_note(&rel_p);
            }
            if let Some(search_arc) = search_opt {
                let mut search = search_arc.write();
                let _ = search.remove_document(&rel_p);
            }
        });
    }
    crate::state::update_tree_cache();
    Ok(serde_json::json!({ "success": true }))
}
