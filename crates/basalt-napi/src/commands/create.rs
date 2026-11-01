use serde_json::Value;

use crate::state::{get_state, resolve_in_vault};

pub async fn handle_create_note(payload: Value) -> napi::Result<Value> {
    let raw_name = payload.get("name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'name' argument"))?;

    let parent = payload.get("parent").and_then(|v| v.as_str());

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let (_dir, file, clean_name) = basalt_types::resolve_creation_path(&root, parent, raw_name, false)
        .map_err(|e| napi::Error::from_reason(format!("Invalid note name or path: {e}")))?;

    if let Some(parent_dir) = file.parent() {
        let _ = tokio::fs::create_dir_all(parent_dir).await;
    }

    if !file.exists() {
        tokio::fs::write(&file, b"")
            .await
            .map_err(|e| napi::Error::from_reason(format!("Failed to create note: {e}")))?;
    }

    let rel_path = file.strip_prefix(&root)
        .map(|p| p.to_string_lossy().to_string().replace('\\', "/"))
        .unwrap_or_else(|_| clean_name.clone());

    if let Some(vault_arc) = state.vault.read().clone() {
        vault_arc.write().add_note(&rel_path, "");
    }
    crate::state::update_tree_cache();
    Ok(serde_json::json!({
        "path": rel_path,
        "name": clean_name
    }))
}

pub async fn handle_create_untitled(ext: &str, payload: Value) -> napi::Result<Value> {
    let parent = payload.get("parent").and_then(|v| v.as_str());

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let parent_dir = if let Some(p) = parent {
        resolve_in_vault(p, &root)
    } else {
        root.clone()
    };

    let _ = tokio::fs::create_dir_all(&parent_dir).await;

    let base_prefix = "Untitled";
    let is_canvas = ext == "canvas";
    let extension = if is_canvas { "canvas" } else { "md" };

    let mut candidate_name = format!("{base_prefix}.{extension}");
    let mut candidate_clean_name = base_prefix.to_string();

    let mut counter = 1;
    while parent_dir.join(&candidate_name).exists() {
        candidate_clean_name = format!("{base_prefix} {counter}");
        candidate_name = format!("{candidate_clean_name}.{extension}");
        counter += 1;
    }

    let file_path = parent_dir.join(&candidate_name);
    let initial_content: &[u8] = if is_canvas {
        b"{\"nodes\":[],\"edges\":[]}"
    } else if ext == "drawing" {
        b"---\nexcalidraw-plugin: parsed\n---\n# Text Elements\n%%\n# Excalidraw Data\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"version\":2,\"source\":\"https://excalidraw.com\",\"elements\":[],\"appState\":{\"viewBackgroundColor\":\"#1e1e1e\",\"gridSize\":20},\"files\":{}}\n```\n%%\n"
    } else if ext == "kanban" {
        b"---\nkanban-plugin: basic\n---\n\n## Todo\n\n## In Progress\n\n## Done\n"
    } else {
        b""
    };

    tokio::fs::write(&file_path, initial_content)
        .await
        .map_err(|e| napi::Error::from_reason(format!("Failed to create untitled {ext}: {e}")))?;

    let rel_path = file_path.strip_prefix(&root)
        .map(|p| p.to_string_lossy().to_string().replace('\\', "/"))
        .unwrap_or_else(|_| candidate_name.clone());

    if let Some(vault_arc) = state.vault.read().clone() {
        let content_str = String::from_utf8_lossy(initial_content);
        vault_arc.write().add_note(&rel_path, &content_str);
    }
    crate::state::update_tree_cache();
    Ok(serde_json::json!({
        "path": rel_path,
        "name": candidate_clean_name
    }))
}

pub async fn handle_create_folder(payload: Value) -> napi::Result<Value> {
    let raw_name = payload.get("name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'name' argument"))?;

    let parent = payload.get("parent").and_then(|v| v.as_str());

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let (_dir, file, clean_name) = basalt_types::resolve_creation_path(&root, parent, raw_name, true)
        .map_err(|e| napi::Error::from_reason(format!("Invalid folder name or path: {e}")))?;

    tokio::fs::create_dir_all(&file)
        .await
        .map_err(|e| napi::Error::from_reason(format!("Failed to create folder: {e}")))?;

    let rel_path = file.strip_prefix(&root)
        .map(|p| p.to_string_lossy().to_string().replace('\\', "/"))
        .unwrap_or_else(|_| clean_name);
    crate::state::update_tree_cache();
    Ok(serde_json::json!(rel_path))
}

pub async fn handle_rename(payload: Value) -> napi::Result<Value> {
    let old_path_str = payload.get("path")
        .or_else(|| payload.get("old_path"))
        .or_else(|| payload.get("oldPath"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path' argument"))?;

    let new_name = payload.get("newName")
        .or_else(|| payload.get("new_name"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'newName' argument"))?;

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let old_abs = resolve_in_vault(old_path_str, &root);
    let parent_dir = old_abs.parent().unwrap_or(&root);

    let ext = old_abs.extension().and_then(|e| e.to_str()).unwrap_or("");
    let new_filename = if new_name.contains('.') || ext.is_empty() {
        new_name.to_string()
    } else {
        format!("{new_name}.{ext}")
    };

    let new_abs = parent_dir.join(&new_filename);
    tokio::fs::rename(&old_abs, &new_abs)
        .await
        .map_err(|e| napi::Error::from_reason(format!("Rename failed: {e}")))?;

    let new_rel_path = new_abs.strip_prefix(&root)
        .map(|p| p.to_string_lossy().to_string().replace('\\', "/"))
        .unwrap_or_else(|_| new_filename.clone());

    if let Some(vault_arc) = state.vault.read().clone() {
        let mut vault = vault_arc.write();
        vault.remove_note(old_path_str);
        if let Ok(content) = std::fs::read_to_string(&new_abs) {
            vault.add_note(&new_rel_path, &content);
        }
    }
    crate::state::update_tree_cache();

    Ok(serde_json::json!({
        "old_path": old_path_str,
        "new_path": new_rel_path,
        "name": new_name,
        "moved": [[old_path_str, new_rel_path]]
    }))
}

pub async fn handle_move_paths(payload: Value) -> napi::Result<Value> {
    let source_paths = payload.get("sourcePaths")
        .or_else(|| payload.get("source_paths"))
        .and_then(|v| v.as_array())
        .ok_or_else(|| napi::Error::from_reason("Missing 'sourcePaths' argument"))?;

    let dest_dir_str = payload.get("destinationPath")
        .or_else(|| payload.get("destination_path"))
        .and_then(|v| v.as_str())
        .unwrap_or("");

    let state = get_state();
    let root = state.vault_root.read().clone()
        .ok_or_else(|| napi::Error::from_reason("No vault currently open"))?;

    let dest_dir_abs = resolve_in_vault(dest_dir_str, &root);
    let _ = tokio::fs::create_dir_all(&dest_dir_abs).await;

    for src_val in source_paths {
        if let Some(src_str) = src_val.as_str() {
            let src_abs = resolve_in_vault(src_str, &root);
            if let Some(file_name) = src_abs.file_name() {
                let target_abs = dest_dir_abs.join(file_name);
                let _ = tokio::fs::rename(&src_abs, &target_abs).await;
            }
        }
    }

    Ok(serde_json::json!({ "success": true }))
}
