use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::app_state::AppState;

/// Three-tier storage:
///   Tier 1 – app_data_dir()/config.json    → global prefs, vault list (NOT portable)
///   Tier 2 – app_cache_dir()/<hash>.json   → vault index/metadata cache (regeneratable)
///   Tier 3 – vault_path/.basalt/           → per-vault workspace & appearance (portable)
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, ts_rs::TS)]
pub struct VaultRegistryEntry {
    pub id: String,
    pub path: String,
    pub name: String,
    #[ts(type = "number")]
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

fn config_path() -> PathBuf {
    crate::core::paths::app_data_dir()
        .expect("app data dir unavailable")
        .join("config.json")
}

pub fn load_config() -> AppConfig {
    read_config_at(&config_path()).unwrap_or_else(|error| {
        eprintln!("[config] {error}; starting with defaults");
        AppConfig::default()
    })
}

/// Must stay in sync with `appId` in `apps/desktop/electron-builder.yml`.
pub(crate) const APP_IDENTIFIER: &str = "com.basalt.desktop";

/// Pre-host app data directory, resolved exactly as `config_path()` resolves
/// it: the pre-paint splash colour (`theme_from_disk`) runs before the host
/// window exists, so it cannot ask the Electron runtime for paths.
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
    let config = read_config_at(&data_dir.join("config.json")).unwrap_or_default();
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
        .unwrap_or_default()
        .settings
        .get("theme")
        .and_then(|value| value.as_str())
        .map(str::to_owned)
        .unwrap_or_else(|| "dark".to_owned())
}

fn read_config_at(path: &Path) -> Result<AppConfig, String> {
    if !path.exists() {
        return Ok(AppConfig::default());
    }
    let bytes = std::fs::read(path).map_err(|error| error.to_string())?;
    let config = serde_json::from_slice(&bytes).map_err(|error| {
        let quarantine = path.with_extension(format!(
            "corrupt-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        if let Err(rename_error) = std::fs::rename(path, &quarantine) {
            eprintln!("[config] could not quarantine {}: {rename_error}", path.display());
        }
        format!("{} is unreadable: {error}", path.display())
    })?;
    Ok(config)
}

fn save_config_at(path: &Path, config: &AppConfig) -> Result<(), String> {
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

/// Mutate and persist config as one operation. The write lock covers disk I/O
/// so two writers cannot persist stale copies of the same config, and a failed
/// write restores the in-memory value instead of leaving it ahead of disk.
pub fn update_config_at<R>(
    state: &AppState,
    path: &Path,
    update: impl FnOnce(&mut AppConfig) -> R,
) -> Result<R, String> {
    let mut config = state.config.write();
    let previous = config.clone();
    let result = update(&mut config);
    if let Err(error) = save_config_at(path, &config) {
        *config = previous;
        return Err(error);
    }
    Ok(result)
}

pub fn update_config<R>(
    state: &AppState,
    update: impl FnOnce(&mut AppConfig) -> R,
) -> Result<R, String> {
    update_config_at(state, &config_path(), update)
}

pub fn persist_config(state: &AppState, config: &AppConfig) -> Result<(), String> {
    update_config(state, |current| *current = config.clone())
}

pub(crate) fn register_vault_entry_in(config: &mut AppConfig, path: &str) {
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
}

pub fn remove_vault_entry(id: &str, state: &AppState) -> bool {
    update_config(state, |config| {
        let before = config.vaults.len();
        config.vaults.retain(|v| v.id != id);
        before > config.vaults.len()
    })
    .unwrap_or_else(|error| {
        eprintln!("[config] failed to remove vault entry: {error}");
        false
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_config_path(label: &str) -> PathBuf {
        let n = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("basalt-config-{label}-{n}.json"))
    }

    #[test]
    fn corrupt_config_is_quarantined_instead_of_becoming_defaults() {
        let path = temp_config_path("corrupt");
        std::fs::write(&path, b"{ this is not json").unwrap();

        let result = read_config_at(&path);
        assert!(result.is_err());
        assert!(!path.exists());
        let quarantined = std::fs::read_dir(path.parent().unwrap())
            .unwrap()
            .filter_map(Result::ok)
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .any(|name| name.starts_with("basalt-config-corrupt-") && name.contains("corrupt-"));
        assert!(quarantined, "the corrupt file must be preserved for recovery");
    }

    #[test]
    fn concurrent_updates_are_serialized_under_one_lock() {
        let path = temp_config_path("concurrent");
        let state = Arc::new(AppState::default());
        let mut threads = Vec::new();
        for index in 0..8u32 {
            let state = Arc::clone(&state);
            let path = path.clone();
            threads.push(std::thread::spawn(move || {
                update_config_at(&state, &path, |config| {
                    config
                        .settings
                        .insert(format!("key-{index}"), serde_json::json!(index));
                })
                .unwrap();
            }));
        }
        for thread in threads {
            thread.join().unwrap();
        }

        let persisted = read_config_at(&path).unwrap();
        assert_eq!(persisted.settings.len(), 8);
        assert_eq!(state.config.read().settings.len(), 8);
    }
}
