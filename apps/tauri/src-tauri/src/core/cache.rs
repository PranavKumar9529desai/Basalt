use std::path::{Path, PathBuf};

use basalt_vault::VaultDb;
use tauri::Manager;

use crate::app_state::AppState;
use crate::config::{load_config, save_config};

/// Simple djb2 hash — no external dep needed.
fn djb2_hash(s: &str) -> u32 {
    s.bytes().fold(5381u32, |acc, b| {
        acc.wrapping_mul(33).wrapping_add(b as u32)
    })
}

/// Derives a stable filename for the vault's redb cache from the vault's root
/// path. Uses the folder name + a simple 8-char hex hash of the full path so
/// two vaults with the same folder name don't collide.
fn db_filename(vault_path: &str) -> String {
    let folder_name = Path::new(vault_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("vault");

    format!("{}_{:08x}.redb", folder_name, djb2_hash(vault_path))
}

pub(crate) fn db_path(app: &tauri::AppHandle, vault_path: &str) -> PathBuf {
    app.path()
        .app_cache_dir()
        .expect("app cache dir unavailable")
        .join(db_filename(vault_path))
}

/// Fast (<0.05ms) check that the vault's redb cache exists and is valid.
/// Boot-path cache probe: the cached note count when the redb cache is
/// readable, `None` otherwise (missing/corrupt → cold boot). One open; the
/// full populate stays on the background lane.
pub fn cached_note_count(app: &tauri::AppHandle, vault_path: &str) -> Option<u64> {
    VaultDb::cached_note_count(&db_path(app, vault_path))
}

/// Fast cache load (redb). Populates `state.vault` directly from the redb
/// cache without running synchronous disk scans or cache reserialization
/// during boot.
pub fn load_cached_vault(
    vault_path: &str,
    state: &AppState,
    app: &tauri::AppHandle,
) -> Result<(usize, std::collections::HashMap<String, u64>), String> {
    load_cached_vault_timed(vault_path, state, app, None)
}

/// Timed variant of [`load_cached_vault`] — records the redb deserialize
/// and state-populate phase durations (µs) into `timings` when provided (boot
/// TTI instrumentation, ADR-010).
pub(crate) fn load_cached_vault_timed(
    vault_path: &str,
    state: &AppState,
    app: &tauri::AppHandle,
    mut timings: Option<&mut std::collections::HashMap<String, u64>>,
) -> Result<(usize, std::collections::HashMap<String, u64>), String> {
    let redb_file = db_path(app, vault_path);
    if !VaultDb::is_valid_database(&redb_file) {
        return Err("cache missing or invalid".to_string());
    }
    let t = std::time::Instant::now();
    if let Ok(db) = VaultDb::open_or_create(&redb_file) {
        let mut vault = basalt_vault::Vault::new();
        if db.populate_vault(&mut vault).is_ok() {
            if let Some(timings) = timings.as_mut() {
                timings.insert(
                    "rust:cache_deserialize".into(),
                    t.elapsed().as_micros() as u64,
                );
            }
            let t_pop = std::time::Instant::now();
            let note_count = vault.note_count();
            let mtimes = db.get_all_mtimes().unwrap_or_default();
            *state
                .vault
                .write()
                .map_err(|_| "vault lock poisoned".to_string())? = vault;
            if let Some(timings) = timings.as_mut() {
                timings.insert(
                    "rust:cache_populate_state".into(),
                    t_pop.elapsed().as_micros() as u64,
                );
            }
            return Ok((note_count, mtimes));
        }
    }
    Err("cache missing or invalid".to_string())
}

pub fn update_last_vault(app: &tauri::AppHandle, vault_path: &str) {
    let mut config = load_config(app);
    config.last_vault = Some(vault_path.to_string());
    save_config(app, &config);
}
/// Returns the directory where the tantivy search index for `vault_path` is stored.
/// Uses the same djb2 hash as `db_filename` so the index lives alongside the redb cache.
pub(crate) fn search_index_dir(app: &tauri::AppHandle, vault_path: &str) -> std::path::PathBuf {
    app.path()
        .app_cache_dir()
        .expect("app cache dir unavailable")
        .join(format!("search_{:08x}", djb2_hash(vault_path)))
}
