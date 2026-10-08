use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::Manager;

/// Three-tier storage:
///   Tier 1 – app_data_dir()/config.json    → global prefs, vault list (NOT portable)
///   Tier 2 – app_cache_dir()/<hash>.json   → vault index/metadata cache (regeneratable)
///   Tier 3 – vault_path/.basalt/           → per-vault workspace & appearance (portable)
#[derive(Serialize, Deserialize, Default, Clone)]
pub struct AppConfig {
    pub last_vault: Option<String>,
    /// Modular settings map for scalability (themes, extensions, etc.)
    #[serde(default)]
    pub settings: std::collections::HashMap<String, serde_json::Value>,
}

fn config_path(app: &tauri::AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .expect("app data dir unavailable")
        .join("config.json")
}

pub fn load_config(app: &tauri::AppHandle) -> AppConfig {
    let path = config_path(app);
    read_config_at(&path)
}

/// Must stay in sync with the `identifier` in tauri.conf.json.
const APP_IDENTIFIER: &str = "com.basalt.desktop";

/// Pre-handle config read for boot-path decisions: the flat-tree walk starts
/// before the Tauri builder exists (no `AppHandle` to resolve `app_data_dir`
/// yet), so it re-derives the same directory `config_path()` uses.
/// Cross-platform per repo policy; an unreadable or absent config returns
/// `None`, which only costs the early walk — callers fall back to the
/// in-preboot path, i.e. today's behaviour.
pub fn last_vault_path_from_disk() -> Option<String> {
    let base = if cfg!(target_os = "macos") {
        std::env::var_os("HOME")
            .map(|h| std::path::Path::new(&h).join("Library/Application Support"))
    } else if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(std::path::PathBuf::from)
    } else {
        match std::env::var_os("XDG_DATA_HOME") {
            Some(xdg) if !xdg.is_empty() => Some(std::path::PathBuf::from(xdg)),
            _ => std::env::var_os("HOME")
                .map(|h| std::path::Path::new(&h).join(".local/share")),
        }
    }?;
    read_config_at(&base.join(APP_IDENTIFIER).join("config.json")).last_vault
}

fn read_config_at(path: &std::path::Path) -> AppConfig {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_config(app: &tauri::AppHandle, config: &AppConfig) {
    let path = config_path(app);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(config) {
        let _ = std::fs::write(path, json);
    }
}
