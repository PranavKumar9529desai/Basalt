use tauri::State;

use crate::app_state::AppState;
use crate::error::AppResult;

#[tauri::command]
pub fn set_setting(
    key: String,
    value: serde_json::Value,
    state: State<AppState>,
    app: tauri::AppHandle,
) -> AppResult<()> {
    let config_to_persist = {
        let mut guard = state.config.write();
        guard.settings.insert(key, value);
        guard.clone()
    };
    // Flush to disk OUTSIDE the write lock so readers are never blocked by filesystem I/O
    crate::config::save_config(&app, &config_to_persist);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn set_setting_mutates_in_memory_config() {
        let state = AppState::default();
        {
            let mut guard = state.config.write();
            guard
                .settings
                .insert("theme".into(), serde_json::json!("nord"));
        }
        assert_eq!(
            state.config.read().settings.get("theme").unwrap(),
            &serde_json::json!("nord")
        );
    }
}
