use std::path::PathBuf;

use crate::host::Manager;
use serde::{Deserialize, Serialize};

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
    #[serde(default)]
    pub cached_splash_rgb: Option<[u8; 3]>,
    /// Modular settings map for scalability (themes, extensions, etc.)
    #[serde(default)]
    pub settings: std::collections::HashMap<String, serde_json::Value>,
}

fn config_path(app: &crate::host::AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .expect("app data dir unavailable")
        .join("config.json")
}

pub fn load_config(app: &crate::host::AppHandle) -> AppConfig {
    let path = config_path(app);
    read_config_at(&path)
}

/// Must stay in sync with `appId` in `apps/desktop/electron-builder.yml`.
pub(crate) const APP_IDENTIFIER: &str = "com.basalt.desktop";

/// Pre-handle app data directory, resolved exactly as `config_path()` resolves
/// it: the pre-paint splash colour (`theme_from_disk`) and the single-instance
/// slot (`single_instance`) both run before the host builder exists, so neither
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

/// Pre-paint window background RGB, read before the host builder exists so the
/// main window can be created already carrying the right clear colour.
/// Prefers `cached_splash_rgb`, otherwise derives from `settings["theme"]`.
pub fn splash_rgb_from_disk() -> (u8, u8, u8) {
    let Some(data_dir) = app_data_dir_from_disk() else {
        return crate::core::theme_surface::ROOT_SURFACE_RGB;
    };
    let config = read_config_at(&data_dir.join("config.json"));
    if let Some([r, g, b]) = config.cached_splash_rgb {
        return (r, g, b);
    }
    let theme_id = config
        .settings
        .get("theme")
        .and_then(|value| value.as_str())
        .unwrap_or("dark");
    crate::core::theme_surface::surface_rgb(theme_id)
}

/// Theme id for the pre-paint window colour, read before the host builder
/// exists so the main window can be created already carrying the right clear
/// colour. `config.json` is written by `set_setting`, so the key is the
/// frontend's `DEFAULTS.theme` name; anything absent, unreadable or not a
/// string yields `"dark"` - the Basalt baseline, matching that default.
pub fn theme_from_disk() -> String {
    let Some(data_dir) = app_data_dir_from_disk() else {
        return "dark".to_owned();
    };
    read_config_at(&data_dir.join("config.json"))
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

pub fn save_config_checked(app: &crate::host::AppHandle, config: &AppConfig) -> Result<(), String> {
    save_config_at(&config_path(app), config)
}

fn save_config_at(path: &std::path::Path, config: &AppConfig) -> Result<(), String> {
    use std::io::Write;

    let parent = path
        .parent()
        .ok_or_else(|| "config path has no parent directory".to_owned())?;
    std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let json = serde_json::to_vec_pretty(config).map_err(|error| error.to_string())?;
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(|error| error.to_string())?;
    temp.write_all(&json).map_err(|error| error.to_string())?;
    temp.as_file()
        .sync_all()
        .map_err(|error| error.to_string())?;
    temp.persist(path)
        .map_err(|error| error.error.to_string())?;
    Ok(())
}

pub fn save_config(app: &crate::host::AppHandle, config: &AppConfig) {
    if let Err(error) = save_config_checked(app, config) {
        eprintln!("[config] failed to save config: {error}");
    }
}
pub fn register_vault_entry(app: &crate::host::AppHandle, path: &str) {
    let mut config = load_config(app);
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
    if let Some(entry) = config
        .vaults
        .iter_mut()
        .find(|v| v.path == path || v.id == id)
    {
        entry.last_opened = ts;
        entry.name = name;
    } else {
        config.vaults.push(VaultRegistryEntry {
            id,
            path: path.to_string(),
            name,
            last_opened: ts,
        });
    }
    config
        .vaults
        .sort_by_key(|a| std::cmp::Reverse(a.last_opened));
    save_config(app, &config);
}

pub fn remove_vault_entry(app: &crate::host::AppHandle, id: &str) -> bool {
    let mut config = load_config(app);
    let len_before = config.vaults.len();
    config.vaults.retain(|v| v.id != id);
    let removed = config.vaults.len() < len_before;
    if removed {
        save_config(app, &config);
    }
    removed
}
