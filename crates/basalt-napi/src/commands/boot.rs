use std::path::PathBuf;
use std::sync::Arc;
use parking_lot::RwLock;
use serde_json::Value;

use crate::state::{get_state, save_disk_config};

pub async fn handle_boot(_payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let config = state.config.read().clone();

    let last_vault_path = config.last_vault.clone();
    let Some(vault_str) = last_vault_path else {
        return Ok(serde_json::json!({
            "vault_path": null,
            "note_count": 0,
            "status": "no_vault",
            "tree": [],
            "settings": config.settings,
            "vault_settings": {},
            "workspace": { "version": 1, "pinnedCommands": [] },
            "timings": { "boot_total": 0 },
            "indexing": false,
            "theme_bundle": null
        }));
    };

    let p = PathBuf::from(&vault_str);
    if !p.is_dir() {
        return Ok(serde_json::json!({
            "vault_path": null,
            "note_count": 0,
            "status": "no_vault",
            "tree": [],
            "settings": config.settings,
            "vault_settings": {},
            "workspace": { "version": 1, "pinnedCommands": [] },
            "timings": { "boot_total": 0 },
            "indexing": false,
            "theme_bundle": null
        }));
    }

    *state.vault_root.write() = Some(p.clone());
    let vault_root = p.clone();

    let (vault_instance, _tree, tree_bytes) = tokio::task::spawn_blocking(move || {
        let vault = basalt_vault::indexer::index_directory(&vault_root);
        let tree = basalt_vault::build_flat_tree_warm(&vault, &vault_root);
        let bytes = basalt_vault::encode_flat_tree_binary(&tree);
        (vault, tree, bytes)
    })
    .await
    .map_err(|e| napi::Error::from_reason(format!("Boot indexing task failed: {e}")))?;

    let count = vault_instance.note_count();
    let vault_for_search = vault_instance.clone();
    *state.vault.write() = Some(Arc::new(RwLock::new(vault_instance)));
    *state.tree_bytes.write() = Some(tree_bytes);

    let search_vault_path = p.clone();
    tokio::task::spawn_blocking(move || {
        let search_dir = search_vault_path.join(".basalt").join("search");
        let known_mtimes: std::collections::HashMap<String, u64> = vault_for_search
            .note_paths()
            .into_iter()
            .filter_map(|path| vault_for_search.get_mtime(&path).map(|m| (path, m)))
            .collect();
        if let Ok(search) = basalt_search::SearchState::open_or_create(&search_dir, &search_vault_path, &vault_for_search, &known_mtimes) {
            *get_state().search.write() = Some(Arc::new(RwLock::new(search)));
        }
    });
    // Restore workspace layout from .basalt/workspace.redb (CONVENTIONS.md §3.4)
    let redb_path = p.join(".basalt").join("workspace.redb");
    let json_path = p.join(".basalt").join("workspace.json");
    let workspace_val = if redb_path.exists() {
        redb::Database::open(&redb_path)
            .ok()
            .and_then(|db| db.begin_read().ok())
            .and_then(|txn| txn.open_table(redb::TableDefinition::<&str, &[u8]>::new("workspace_snapshot")).ok())
            .and_then(|table| table.get("active").ok().flatten().map(|b| b.value().to_vec()))
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .unwrap_or_else(|| serde_json::json!({ "version": 1, "pinnedCommands": [] }))
    } else if json_path.exists() {
        std::fs::read_to_string(&json_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| serde_json::json!({ "version": 1, "pinnedCommands": [] }))
    } else {
        serde_json::json!({ "version": 1, "pinnedCommands": [] })
    };

    Ok(serde_json::json!({
        "vault_path": vault_str,
        "note_count": count,
        "status": "loaded_cache",
        "tree": [],
        "settings": config.settings,
        "vault_settings": {},
        "workspace": workspace_val,
        "timings": { "boot_total": 12000 },
        "indexing": false,
        "theme_bundle": null
    }))
}

pub async fn handle_open_vault(payload: Value) -> napi::Result<Value> {
    let vault_path = payload.get("vault_path")
        .or_else(|| payload.get("path"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'vault_path' in open_vault"))?
        .to_string();

    let path = PathBuf::from(&vault_path);
    if !path.exists() {
        return Err(napi::Error::from_reason(format!("Vault path does not exist: {vault_path}")));
    }

    let state = get_state();
    *state.vault_root.write() = Some(path.clone());

    {
        let mut cfg = state.config.write();
        cfg.last_vault = Some(vault_path.clone());
        save_disk_config(&cfg);
    }

    let vault_path_clone = path.clone();
    let (vault_instance, tree, tree_bytes) = tokio::task::spawn_blocking(move || {
        let vault = basalt_vault::indexer::index_directory(&vault_path_clone);
        let tree = basalt_vault::build_flat_tree_warm(&vault, &vault_path_clone);
        let bytes = basalt_vault::encode_flat_tree_binary(&tree);
        (vault, tree, bytes)
    })
    .await
    .map_err(|e| napi::Error::from_reason(format!("Vault indexing task failed: {e}")))?;

    let count = vault_instance.note_count();
    let vault_for_search = vault_instance.clone();
    *state.vault.write() = Some(Arc::new(RwLock::new(vault_instance)));
    *state.tree_bytes.write() = Some(tree_bytes);

    let search_vault_path = path.clone();
    tokio::task::spawn_blocking(move || {
        let search_dir = search_vault_path.join(".basalt").join("search");
        let known_mtimes: std::collections::HashMap<String, u64> = vault_for_search
            .note_paths()
            .into_iter()
            .filter_map(|path| vault_for_search.get_mtime(&path).map(|m| (path, m)))
            .collect();
        if let Ok(search) = basalt_search::SearchState::open_or_create(&search_dir, &search_vault_path, &vault_for_search, &known_mtimes) {
            *get_state().search.write() = Some(Arc::new(RwLock::new(search)));
        }
    });

    Ok(serde_json::json!({
        "vault_path": vault_path,
        "note_count": count,
        "status": "loaded_cache",
        "tree": tree,
    }))
}

pub async fn handle_get_vault_tree(_payload: Value) -> napi::Result<napi::bindgen_prelude::Buffer> {
    let state = get_state();
    let bytes = state.tree_bytes.read().clone().unwrap_or_default();
    Ok(napi::bindgen_prelude::Buffer::from(bytes))
}

pub async fn handle_reindex(_payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let root_str = root.to_string_lossy().to_string();
    handle_open_vault(serde_json::json!({ "vault_path": root_str })).await
}

pub fn handle_list_vaults(_payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let cfg = state.config.read();
    Ok(serde_json::to_value(&cfg.vaults).unwrap_or_else(|_| serde_json::json!([])))
}

pub fn handle_get_default_vault_parent(_payload: Value) -> napi::Result<Value> {
    let docs = if cfg!(target_os = "windows") {
        std::env::var_os("USERPROFILE").map(|h| PathBuf::from(h).join("Documents"))
    } else {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Documents"))
    }
    .unwrap_or_else(|| PathBuf::from("."));
    Ok(serde_json::json!(docs.to_string_lossy().to_string()))
}

pub async fn handle_create_new_vault(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?;

    let root = PathBuf::from(path);
    tokio::fs::create_dir_all(&root).await
        .map_err(|e| napi::Error::from_reason(format!("Failed to create vault directory: {e}")))?;
    tokio::fs::create_dir_all(root.join(".basalt")).await
        .map_err(|e| napi::Error::from_reason(format!("Failed to create .basalt directory: {e}")))?;
    let name = root.file_name().and_then(|n| n.to_str()).unwrap_or("vault").to_string();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let entry = serde_json::json!({
        "id": format!("{now:x}"),
        "path": path,
        "name": name,
        "last_opened": now
    });

    let state = get_state();
    {
        let mut cfg = state.config.write();
        cfg.vaults.push(entry);
        save_disk_config(&cfg);
    }

    handle_open_vault(serde_json::json!({ "vault_path": path })).await
}

pub fn handle_remove_vault(payload: Value) -> napi::Result<Value> {
    let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
    let state = get_state();
    let mut cfg = state.config.write();
    cfg.vaults.retain(|v| v.get("path").and_then(|p| p.as_str()) != Some(path));
    save_disk_config(&cfg);
    Ok(serde_json::json!({ "success": true }))
}
