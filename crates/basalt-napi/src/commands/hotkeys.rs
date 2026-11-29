use std::path::Path;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

const HOTKEY_FILE: &str = "hotkeys.json";

/// Load persisted hotkey overrides for the active vault.
pub fn load_hotkeys(state: &AppState) -> AppResult<serde_json::Value> {
    let Some(vault_path) = state.vault_path() else {
        return Ok(serde_json::json!([]));
    };
    let path = Path::new(&vault_path).join(".basalt").join(HOTKEY_FILE);
    if !path.exists() {
        return Ok(serde_json::json!([]));
    }
    let content = std::fs::read_to_string(&path)
        .map_err(|e| AppError::Io(format!("failed to read hotkeys: {e}")))?;
    serde_json::from_str(&content)
        .map_err(|e| AppError::Validation(format!("invalid hotkeys file: {e}")))
}

/// Persist hotkey overrides to `.basalt/hotkeys.json` for the active vault.
pub fn save_hotkeys(state: &AppState, data: serde_json::Value) -> AppResult<()> {
    let Some(vault_path) = state.vault_path() else {
        return Ok(());
    };
    let dir = Path::new(&vault_path).join(".basalt");
    std::fs::create_dir_all(&dir)
        .map_err(|e| AppError::Io(format!("failed to create hotkey directory: {e}")))?;
    let content = serde_json::to_string_pretty(&data)
        .map_err(|e| AppError::Other(format!("failed to serialize hotkeys: {e}")))?;
    std::fs::write(dir.join(HOTKEY_FILE), content)
        .map_err(|e| AppError::Io(format!("failed to write hotkeys: {e}")))
}
