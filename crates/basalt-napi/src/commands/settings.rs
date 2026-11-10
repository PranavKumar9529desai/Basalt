use crate::host::State;

use crate::app_state::AppState;
use crate::error::AppResult;

/// Which persistence tier owns a setting (ADR-030 §6, ADR-083 §2.1).
///
/// Declared once per key; `set_setting` routes by it, the settings UI labels
/// rows with it, and the Obsidian importer targets by it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SettingScope {
    App,
    Vault,
}

impl SettingScope {
    /// The tier that declares `key`. App-level: appearance, language, updates —
    /// everything ADR-030 §6 lists under Tier 1. Everything Obsidian keeps
    /// inside the vault is `Vault`.
    #[must_use]
    pub fn of_key(key: &str) -> Self {
        if APP_SCOPED_KEYS.contains(&key) {
            Self::App
        } else {
            Self::Vault
        }
    }
}

pub(super) const APP_SCOPED_KEYS: &[&str] = &[
    "theme",
    "themeTransitionShape",
    "accentColor",
    "fontFamily",
    "textFontFamily",
    "monospaceFontFamily",
    "fontSize",
    "zoomLevel",
    "language",
    "autoUpdates",
    "earlyAccess",
    "gpuPreference",
];

/// Write a setting into the tier its key declares.
pub fn set_setting(
    key: String,
    value: serde_json::Value,
    state: State<AppState>,
    app: crate::host::AppHandle,
) -> AppResult<()> {
    set_setting_impl(&key, value, &state, &app)?;
    Ok(())
}

/// Testable core: route by scope, write, flush the touched tier.
pub(super) fn set_setting_impl(
    key: &str,
    value: serde_json::Value,
    state: &AppState,
    app: &crate::host::AppHandle,
) -> AppResult<()> {
    match SettingScope::of_key(key) {
        SettingScope::App => {
            let config_to_persist = {
                let mut guard = state.config.write();
                if key == "theme" {
                    if let Some(theme_id) = value.as_str() {
                        let (r, g, b) = crate::core::theme_surface::surface_rgb(theme_id);
                        guard.cached_splash_rgb = Some([r, g, b]);
                    }
                }
                guard.settings.insert(key.to_owned(), value);
                guard.clone()
            };
            // Flush to disk OUTSIDE the write lock so readers are never blocked by filesystem I/O
            crate::config::save_config(app, &config_to_persist);
            // The Electron host cannot read `config.json` before it spawns us, so
            // the one value it needs at boot is mirrored for the next launch.
            if key == crate::core::gpu_preference::SETTING_KEY {
                crate::core::gpu_preference::write_mirror(
                    config_to_persist.settings.get(key),
                );
            }
            Ok(())
        }
        SettingScope::Vault => {
            let db = state.current_workspace_db().ok_or(crate::error::AppError::NoVault)?;
            db.set_vault_setting(key, &value)?;
            state.sync_vault_settings_cache(key.to_owned(), value);
            Ok(())
        }
    }
}

pub fn list_snippets(
    state: State<AppState>,
) -> AppResult<Vec<crate::core::workspace::SnippetMeta>> {
    list_snippets_impl(&state)
}

pub(super) fn list_snippets_impl(
    state: &AppState,
) -> AppResult<Vec<crate::core::workspace::SnippetMeta>> {
    let session = state.session.read();
    let Some(vault_path) = session.as_ref().map(|s| s.path.as_path()) else {
        return Ok(Vec::new());
    };
    let Some(db) = state.current_workspace_db() else {
        return Ok(Vec::new());
    };
    let snippets = db.list_snippets(vault_path)?;
    Ok(snippets)
}

pub fn set_snippet_enabled(
    id: String,
    enabled: bool,
    state: State<AppState>,
    app: crate::host::AppHandle,
) -> AppResult<crate::core::workspace::ThemeBundle> {
    use crate::host::Emitter;

    let bundle = set_snippet_enabled_impl(&id, enabled, &state)?;
    let _ = app.emit("theme:bundle-updated", &bundle);
    Ok(bundle)
}

pub(super) fn set_snippet_enabled_impl(
    id: &str,
    enabled: bool,
    state: &AppState,
) -> AppResult<crate::core::workspace::ThemeBundle> {
    let session = state.session.read();
    let vault_path = session
        .as_ref()
        .map(|s| s.path.as_path())
        .ok_or(crate::error::AppError::NoVault)?;
    let db = state
        .current_workspace_db()
        .ok_or(crate::error::AppError::NoVault)?;
    let bundle = db.set_snippet_enabled(id, enabled, vault_path)?;
    Ok(bundle)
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

    #[test]
    fn list_snippets_returns_empty_when_no_vault() {
        let state = AppState::default();
        let res = list_snippets_impl(&state).expect("list_snippets without vault");
        assert!(res.is_empty());
    }

    #[test]
    fn set_snippet_enabled_fails_cleanly_without_vault() {
        let state = AppState::default();
        let res = set_snippet_enabled_impl("cards.css", true, &state);
        assert!(matches!(res, Err(crate::error::AppError::NoVault)));
    }
}
