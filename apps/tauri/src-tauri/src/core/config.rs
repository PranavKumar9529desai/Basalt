use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::Manager;

/// Three-tier storage:
///   Tier 1 – app_data_dir()/config.json    → global prefs, vault list (NOT portable)
///   Tier 2 – app_cache_dir()/<hash>.json   → vault index/metadata cache (regeneratable)
///   Tier 3 – vault_path/.basalt/           → per-vault workspace & appearance (portable)
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct VaultRegistryEntry {
    pub id: String,
    pub path: String,
    pub name: String,
    pub last_opened: u64,
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct AppConfig {
    pub last_vault: Option<String>,
    #[serde(default)]
    pub vaults: Vec<VaultRegistryEntry>,
    /// Modular settings map for scalability (themes, extensions, etc.)
    #[serde(default)]
    pub settings: std::collections::HashMap<String, serde_json::Value>,
}

impl AppConfig {
    /// Extracts the note linting flags directly from `settings` with zero heap allocation.
    pub fn lint_options(&self) -> basalt_vault::linter::LintOptions {
        let get = |name: &str| self.settings.get(name).and_then(|v| v.as_bool());
        basalt_vault::linter::LintOptions {
            trailing_whitespace: get("lintTrailingWhitespace").unwrap_or(true),
            collapse_blank_lines: get("lintCollapseBlankLines").unwrap_or(true),
            heading_spacing: get("lintHeadingSpacing").unwrap_or(true),
            list_markers: get("lintListMarkers").unwrap_or(false),
            yaml_sort: get("lintYamlSort").unwrap_or(false),
        }
    }

    pub fn set_setting(&mut self, key: String, value: serde_json::Value) {
        self.settings.insert(key, value);
    }

    pub fn register_vault(&mut self, path: &str) {
        let name = std::path::Path::new(path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(path)
            .to_string();
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();

        let hash = path.bytes().fold(5381u64, |acc, b| {
            acc.wrapping_mul(33).wrapping_add(b as u64)
        });
        let id = format!("{:016x}", hash);
        if let Some(entry) = self
            .vaults
            .iter_mut()
            .find(|v| v.path == path || v.id == id)
        {
            entry.last_opened = ts;
            entry.name = name;
        } else {
            self.vaults.push(VaultRegistryEntry {
                id,
                path: path.to_string(),
                name,
                last_opened: ts,
            });
        }
        self.vaults
            .sort_by_key(|a| std::cmp::Reverse(a.last_opened));
    }

    pub fn remove_vault(&mut self, id: &str) -> bool {
        let len_before = self.vaults.len();
        self.vaults.retain(|v| v.id != id);
        self.vaults.len() < len_before
    }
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

/// Reads `config.json` before Tauri builder initialization (e.g. for window splash & early boot).
pub fn load_config_from_disk() -> AppConfig {
    let Some(data_dir) = app_data_dir_from_disk() else {
        return AppConfig::default();
    };
    read_config_at(&data_dir.join("config.json"))
}

/// Must stay in sync with the `identifier` in tauri.conf.json.
const APP_IDENTIFIER: &str = "com.basalt.desktop";

/// Pre-handle app data directory, resolved exactly as `config_path()` resolves
/// it: the pre-paint splash colour (`theme_from_disk`) and the single-instance
/// slot (`single_instance`) both run before the Tauri builder exists, so neither
/// has an `AppHandle` to ask.
pub(crate) fn app_data_dir_from_disk() -> Option<PathBuf> {
    let base = if cfg!(target_os = "macos") {
        std::env::var_os("HOME")
            .map(|h| std::path::Path::new(&h).join("Library/Application Support"))
    } else if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(std::path::PathBuf::from)
    } else {
        match std::env::var_os("XDG_DATA_HOME") {
            Some(xdg) if !xdg.is_empty() => Some(std::path::PathBuf::from(xdg)),
            _ => std::env::var_os("HOME").map(|h| std::path::Path::new(&h).join(".local/share")),
        }
    }?;
    Some(base.join(APP_IDENTIFIER))
}

/// Theme id for the pre-paint window colour, read before the Tauri builder
/// exists so the main window can be created already carrying the right clear
/// colour. `config.json` is written by `set_setting`, so the key is the
/// frontend's `DEFAULTS.theme` name; anything absent, unreadable or not a
/// string yields `"dark"` - the Basalt baseline, matching that default.
pub fn theme_from_disk() -> String {
    load_config_from_disk()
        .settings
        .get("theme")
        .and_then(|value| value.as_str())
        .map(str::to_owned)
        .unwrap_or_else(|| "dark".to_owned())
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
pub fn register_vault_entry(app: &tauri::AppHandle, path: &str) {
    let mut config = load_config(app);
    config.register_vault(path);
    save_config(app, &config);
}

pub fn remove_vault_entry(app: &tauri::AppHandle, id: &str) -> bool {
    let mut config = load_config(app);
    let removed = config.remove_vault(id);
    if removed {
        save_config(app, &config);
    }
    removed
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lint_options_defaults() {
        let config = AppConfig::default();
        let opts = config.lint_options();
        assert!(opts.trailing_whitespace);
        assert!(opts.collapse_blank_lines);
        assert!(opts.heading_spacing);
        assert!(!opts.list_markers);
        assert!(!opts.yaml_sort);
    }

    #[test]
    fn lint_options_overrides() {
        let mut config = AppConfig::default();
        config.set_setting("lintTrailingWhitespace".into(), serde_json::json!(false));
        config.set_setting("lintListMarkers".into(), serde_json::json!(true));
        let opts = config.lint_options();
        assert!(!opts.trailing_whitespace);
        assert!(opts.list_markers);
        assert!(opts.collapse_blank_lines);
    }

    #[test]
    fn vault_registration_and_removal() {
        let mut config = AppConfig::default();
        config.register_vault("/tmp/vault-a");
        assert_eq!(config.vaults.len(), 1);
        assert_eq!(config.vaults[0].path, "/tmp/vault-a");
        assert_eq!(config.vaults[0].name, "vault-a");

        let id = config.vaults[0].id.clone();
        config.register_vault("/tmp/vault-b");
        assert_eq!(config.vaults.len(), 2);

        // Re-registering existing vault updates timestamp, doesn't duplicate
        config.register_vault("/tmp/vault-a");
        assert_eq!(config.vaults.len(), 2);

        // Removal
        assert!(config.remove_vault(&id));
        assert_eq!(config.vaults.len(), 1);
        assert_eq!(config.vaults[0].path, "/tmp/vault-b");
        assert!(!config.remove_vault(&id));
    }
}
