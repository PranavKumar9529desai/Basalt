use serde_json::Value;

use crate::state::{get_state, resolve_in_vault};

pub fn handle_get_backlinks(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?;

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let vault_opt = state.vault.read().clone();
    let Some(vault_arc) = vault_opt else {
        return Ok(serde_json::json!([]));
    };

    let vault = vault_arc.read();
    let contexts = vault.backlink_contexts_with_root(path, Some(&root));
    serde_json::to_value(&contexts)
        .map_err(|e| napi::Error::from_reason(format!("Backlink serialization error: {e}")))
}

pub fn handle_get_unresolved_links(_payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let vault_opt = state.vault.read().clone();
    let Some(vault_arc) = vault_opt else {
        return Ok(serde_json::json!({}));
    };

    let vault = vault_arc.read();
    let links = vault.unresolved_links();
    serde_json::to_value(&links)
        .map_err(|e| napi::Error::from_reason(format!("Unresolved link serialization error: {e}")))
}

pub fn handle_get_unlinked_mentions(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?;

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let vault_opt = state.vault.read().clone();
    let Some(vault_arc) = vault_opt else {
        return Ok(serde_json::json!([]));
    };

    let vault = vault_arc.read();
    let note_paths = vault.note_paths();
    let mentions = vault.unlinked_mentions_with_root(path, &note_paths, Some(&root));
    serde_json::to_value(&mentions)
        .map_err(|e| napi::Error::from_reason(format!("Unlinked mentions serialization error: {e}")))
}

pub async fn handle_classify_entry(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?;

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let abs = resolve_in_vault(path, &root);
    let content = tokio::fs::read_to_string(&abs).await.unwrap_or_default();
    let doc_kind = basalt_vault::classify_document(std::path::Path::new(path), Some(&content));
    let facts = basalt_types::EntryFacts {
        document: doc_kind,
        content: basalt_types::sniff_content(content.as_bytes()),
    };

    serde_json::to_value(&facts)
        .map_err(|e| napi::Error::from_reason(format!("Serialization error: {e}")))
}
