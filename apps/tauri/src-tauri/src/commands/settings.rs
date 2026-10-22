use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SettingScope {
    App,
    Vault,
}

impl SettingScope {
    fn of_key(key: &str) -> Self {
        match key {
            "attachmentFolder"
            | "attachmentOrganization"
            | "attachmentNaming"
            | "renameAttachmentsWithNote"
            | "newLinkFormat"
            | "defaultNoteLocation"
            | "readableLineLength"
            | "strictLineBreaks"
            | "showLineNumbers"
            | "foldHeading"
            | "autoPairBrackets"
            | "vimMode"
            | "tabSize"
            | "tabWidth"
            | "defaultViewMode"
            | "defaultViewModeNote"
            | "fileSortOrder"
            | "autoRevealActiveFile"
            | "dailyNotesFolder"
            | "dailyNoteDateFormat"
            | "dailyNoteTemplate"
            | "templateFolder"
            | "weeklyNotesEnabled"
            | "enabledPlugins" => Self::Vault,
            _ => Self::App,
        }
    }
}

#[tauri::command]
pub fn set_setting(
    key: String,
    value: serde_json::Value,
    state: State<AppState>,
    app: tauri::AppHandle,
) -> AppResult<()> {
    match SettingScope::of_key(&key) {
        SettingScope::App => {
            let config_to_persist = {
                let mut guard = state.config.write();
                guard.settings.insert(key, value);
                guard.clone()
            };
            // Flush outside the write lock so settings readers never block on I/O.
            crate::config::save_config(&app, &config_to_persist);
        }
        SettingScope::Vault => {
            let db = state.current_workspace_db().ok_or(AppError::NoVault)?;
            db.set_vault_setting(&key, &value)
                .map_err(|error| AppError::Workspace(error.to_string()))?;
            state.sync_vault_settings_cache(key, value);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appearance_and_machine_preferences_are_app_scoped() {
        for key in [
            "theme",
            "accentColor",
            "fontSize",
            "language",
            "autoUpdates",
        ] {
            assert_eq!(SettingScope::of_key(key), SettingScope::App);
        }
    }

    #[test]
    fn workspace_preferences_are_vault_scoped() {
        for key in [
            "attachmentFolder",
            "templateFolder",
            "dailyNotesFolder",
            "newLinkFormat",
            "enabledPlugins",
        ] {
            assert_eq!(SettingScope::of_key(key), SettingScope::Vault);
        }
    }

    #[test]
    fn unknown_keys_default_to_app_scope() {
        assert_eq!(SettingScope::of_key("misspelledKey"), SettingScope::App);
        assert_eq!(SettingScope::of_key("futureSetting"), SettingScope::App);
    }
    #[test]
    fn effective_vault_setting_overrides_app_value() {
        let state = AppState::default();
        state
            .config
            .write()
            .settings
            .insert("attachmentFolder".into(), serde_json::json!("global"));
        state
            .sync_vault_settings_cache("attachmentFolder".into(), serde_json::json!("vault"));
        assert_eq!(
            state.effective_setting("attachmentFolder"),
            Some(serde_json::json!("vault"))
        );
    }
}

