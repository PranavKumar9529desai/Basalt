use std::path::Path;
use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

/// Load bookmarks for the active vault.
/// Checks `.obsidian/bookmarks.json` first (Obsidian compatibility), then `.basalt/bookmarks.json`.
#[tauri::command]
pub fn load_bookmarks(state: State<AppState>) -> AppResult<serde_json::Value> {
    let vault_path = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault_path"))?
        .clone();

    let vault_path = match vault_path {
        Some(vp) => vp,
        None => return Ok(serde_json::json!({ "items": [] })),
    };

    let obsidian_file = Path::new(&vault_path)
        .join(".obsidian")
        .join("bookmarks.json");
    if obsidian_file.exists() {
        if let Ok(content) = std::fs::read_to_string(&obsidian_file) {
            if let Ok(mut json) = serde_json::from_str::<serde_json::Value>(&content) {
                normalize_bookmark_paths(&mut json, Path::new(&vault_path), true)?;
                return Ok(json);
            }
        }
    }

    let basalt_file = Path::new(&vault_path)
        .join(".basalt")
        .join("bookmarks.json");
    if basalt_file.exists() {
        if let Ok(content) = std::fs::read_to_string(&basalt_file) {
            if let Ok(mut json) = serde_json::from_str::<serde_json::Value>(&content) {
                normalize_bookmark_paths(&mut json, Path::new(&vault_path), true)?;
                return Ok(json);
            }
        }
    }

    Ok(serde_json::json!({ "items": [] }))
}
fn normalize_bookmark_paths(
    val: &mut serde_json::Value,
    vault_root: &Path,
    allow_legacy_absolute: bool,
) -> AppResult<()> {
    match val {
        serde_json::Value::Object(map) => {
            if let Some(serde_json::Value::Array(items)) = map.get_mut("items") {
                normalize_bookmark_items(items, vault_root, allow_legacy_absolute)?;
            }
        }
        serde_json::Value::Array(items) => {
            normalize_bookmark_items(items, vault_root, allow_legacy_absolute)?;
        }
        _ => {}
    }
    Ok(())
}

fn normalize_bookmark_items(
    items: &mut Vec<serde_json::Value>,
    vault_root: &Path,
    allow_legacy_absolute: bool,
) -> AppResult<()> {
    let mut kept = Vec::with_capacity(items.len());
    for mut item in std::mem::take(items) {
        if normalize_bookmark_item(&mut item, vault_root, allow_legacy_absolute)? {
            kept.push(item);
        }
    }
    *items = kept;
    Ok(())
}

fn normalize_bookmark_item(
    item: &mut serde_json::Value,
    vault_root: &Path,
    allow_legacy_absolute: bool,
) -> AppResult<bool> {
    let serde_json::Value::Object(map) = item else {
        return Ok(true);
    };
    if let Some(serde_json::Value::String(path)) = map.get_mut("path") {
        match basalt_types::VaultPath::new(path) {
            Ok(relative) => *path = relative.into_inner(),
            Err(_error) if allow_legacy_absolute => {
                let Ok(relative) =
                    basalt_types::VaultPath::from_fs_path(vault_root, Path::new(path))
                else {
                    return Ok(false);
                };
                *path = relative.into_inner();
            }
            Err(error) => {
                return Err(AppError::Validation(format!(
                    "invalid vault-relative bookmark path '{path}': {error}"
                )));
            }
        }
    }
    if let Some(serde_json::Value::Array(items)) = map.get_mut("items") {
        normalize_bookmark_items(items, vault_root, allow_legacy_absolute)?;
    }
    Ok(true)
}

/// Save bookmarks for the active vault.
/// Writes to `.obsidian/bookmarks.json` if `.obsidian` exists, and always writes to `.basalt/bookmarks.json`.
#[tauri::command]
pub fn save_bookmarks(state: State<AppState>, mut data: serde_json::Value) -> AppResult<()> {
    let vault_path = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault_path"))?
        .clone();

    let vault_path = match vault_path {
        Some(vp) => vp,
        None => return Ok(()),
    };

    let root_path = Path::new(&vault_path);
    normalize_bookmark_paths(&mut data, root_path, false)?;

    let json_str = serde_json::to_string_pretty(&data)
        .map_err(|e| AppError::Other(format!("failed to serialize bookmarks: {e}")))?;

    // If .obsidian folder exists, write to .obsidian/bookmarks.json
    let obsidian_dir = root_path.join(".obsidian");
    if obsidian_dir.exists() {
        let obsidian_file = obsidian_dir.join("bookmarks.json");
        let _ = std::fs::write(&obsidian_file, &json_str);
    }

    // Always ensure .basalt exists and write to .basalt/bookmarks.json
    let basalt_dir = root_path.join(".basalt");
    let _ = std::fs::create_dir_all(&basalt_dir);
    let basalt_file = basalt_dir.join("bookmarks.json");
    std::fs::write(&basalt_file, &json_str)
        .map_err(|e| AppError::Io(format!("failed to write bookmarks: {e}")))?;

    Ok(())
}
