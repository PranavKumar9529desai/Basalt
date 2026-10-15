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
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&content) {
                return Ok(json);
            }
        }
    }

    let basalt_file = Path::new(&vault_path)
        .join(".basalt")
        .join("bookmarks.json");
    if basalt_file.exists() {
        if let Ok(content) = std::fs::read_to_string(&basalt_file) {
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&content) {
                return Ok(json);
            }
        }
    }

    Ok(serde_json::json!({ "items": [] }))
}

/// Save bookmarks for the active vault.
/// Writes to `.obsidian/bookmarks.json` if `.obsidian` exists, and always writes to `.basalt/bookmarks.json`.
#[tauri::command]
pub fn save_bookmarks(state: State<AppState>, data: serde_json::Value) -> AppResult<()> {
    let vault_path = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault_path"))?
        .clone();

    let vault_path = match vault_path {
        Some(vp) => vp,
        None => return Ok(()),
    };

    let json_str = serde_json::to_string_pretty(&data)
        .map_err(|e| AppError::Other(format!("failed to serialize bookmarks: {e}")))?;

    // If .obsidian folder exists, write to .obsidian/bookmarks.json
    let obsidian_dir = Path::new(&vault_path).join(".obsidian");
    if obsidian_dir.exists() {
        let obsidian_file = obsidian_dir.join("bookmarks.json");
        let _ = std::fs::write(&obsidian_file, &json_str);
    }

    // Always ensure .basalt exists and write to .basalt/bookmarks.json
    let basalt_dir = Path::new(&vault_path).join(".basalt");
    let _ = std::fs::create_dir_all(&basalt_dir);
    let basalt_file = basalt_dir.join("bookmarks.json");
    std::fs::write(&basalt_file, &json_str)
        .map_err(|e| AppError::Io(format!("failed to write bookmarks: {e}")))?;

    Ok(())
}
