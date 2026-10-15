//! Canonical write choke-point contract and owned state handle (ADR-041).
//!
//! Enforces the write contract:
//! 1. Register self-write marker BEFORE touching disk so the watcher stays silent.
//! 2. Write to disk.
//! 3. Update vault cache and search index directly.
//! 4. If disk write fails, roll back self-write marker.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use basalt_search::SearchState;
use basalt_vault::Vault;

use crate::app_state::AppState;

/// Owned handles for write operations — lets write commands run off the
/// WebView's main thread inside `spawn_blocking` (ADR-038) while keeping
/// the canonical contract compiler-enforced.
#[derive(Clone)]
pub(crate) struct WriteState {
    pub(crate) vault: Arc<RwLock<Vault>>,
    pub(crate) search: Arc<RwLock<Option<SearchState>>>,
    pub(crate) self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    pub(crate) vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    pub(crate) app_handle: Arc<RwLock<Option<tauri::AppHandle>>>,
    pub(crate) vault_path: Arc<RwLock<Option<String>>>,
}

impl WriteState {
    pub(crate) fn from_state(state: &AppState) -> Self {
        Self {
            vault: Arc::clone(&state.vault),
            search: Arc::clone(&state.search),
            self_writes: Arc::clone(&state.self_writes),
            vault_db: Arc::clone(&state.vault_db),
            app_handle: Arc::clone(&state.app_handle),
            vault_path: Arc::clone(&state.vault_path),
        }
    }

    pub(crate) fn sync_note_to_db(
        &self,
        path_str: &str,
        abs: &Path,
        meta: &basalt_types::FileMetadata,
    ) {
        sync_note_to_vault_db(
            &self.vault_db,
            &self.app_handle,
            &self.vault_path,
            path_str,
            abs,
            meta,
        );
    }

    pub(crate) fn remove_note_from_db(&self, path_str: &str) {
        remove_note_from_vault_db(&self.vault_db, &self.app_handle, &self.vault_path, path_str);
    }
}

pub(crate) fn resolve_or_open_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    app_handle: &RwLock<Option<tauri::AppHandle>>,
    vault_path: &RwLock<Option<String>>,
) -> Option<basalt_vault::VaultDb> {
    let cached = vault_db.read().ok().and_then(|g| g.clone());
    if cached.is_some() {
        return cached;
    }
    let (Some(app), Some(vp)) = (
        app_handle.read().ok().and_then(|g| g.clone()),
        vault_path.read().ok().and_then(|g| g.clone()),
    ) else {
        return None;
    };
    let redb_file = crate::cache::db_path(&app, &vp);
    if let Ok(db) = basalt_vault::VaultDb::open_or_create(&redb_file) {
        if let Ok(mut g) = vault_db.write() {
            *g = Some(db.clone());
        }
        Some(db)
    } else {
        None
    }
}

pub(crate) fn sync_note_to_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    app_handle: &RwLock<Option<tauri::AppHandle>>,
    vault_path: &RwLock<Option<String>>,
    path_str: &str,
    abs: &Path,
    meta: &basalt_types::FileMetadata,
) {
    if let Some(db) = resolve_or_open_vault_db(vault_db, app_handle, vault_path) {
        let mtime = basalt_types::mtime_secs(abs).unwrap_or(0);
        let key = if let Ok(guard) = vault_path.read() {
            if let Some(vp) = guard.as_ref() {
                basalt_types::VaultPath::from_fs_path(Path::new(vp), abs)
                    .map(|v| v.into_inner())
                    .unwrap_or_else(|_| path_str.to_string())
            } else {
                path_str.to_string()
            }
        } else {
            path_str.to_string()
        };
        if let Err(e) = db.upsert_note(&key, mtime, meta) {
            eprintln!("[vault-db] incremental note save failed: {e}");
        }
    }
}

pub(crate) fn remove_note_from_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    app_handle: &RwLock<Option<tauri::AppHandle>>,
    vault_path: &RwLock<Option<String>>,
    path_str: &str,
) {
    if let Some(db) = resolve_or_open_vault_db(vault_db, app_handle, vault_path) {
        let key = if let Ok(guard) = vault_path.read() {
            if let Some(vp) = guard.as_ref() {
                basalt_types::VaultPath::from_fs_path(Path::new(vp), Path::new(path_str))
                    .map(|v| v.into_inner())
                    .unwrap_or_else(|_| path_str.to_string())
            } else {
                path_str.to_string()
            }
        } else {
            path_str.to_string()
        };
        if let Err(e) = db.delete_notes(&[&key]) {
            eprintln!("[vault-db] incremental note remove failed: {e}");
        }
    }
}

pub(crate) fn register_self_write_on(self_writes: &Arc<Mutex<HashSet<PathBuf>>>, path: &Path) {
    if let Ok(mut guard) = self_writes.lock() {
        guard.insert(path.to_path_buf());
    }
}

pub(crate) fn register_self_writes_on(
    self_writes: &Arc<Mutex<HashSet<PathBuf>>>,
    paths: &[PathBuf],
) {
    if let Ok(mut guard) = self_writes.lock() {
        for p in paths {
            guard.insert(p.clone());
        }
    }
}

pub(crate) fn rollback_self_write_on(self_writes: &Arc<Mutex<HashSet<PathBuf>>>, path: &Path) {
    if let Ok(mut guard) = self_writes.lock() {
        guard.remove(path);
    }
}

pub(crate) fn index_upsert_on(
    search: &Arc<RwLock<Option<SearchState>>>,
    path: &str,
    content: &str,
) {
    if let Ok(mut guard) = search.write() {
        if let Some(search) = &mut *guard {
            // Same authority as indexing: extract_metadata merges declared
            // frontmatter tags with the inline #hashtag scan, so a note's
            // frontmatter tags survive a save (see commands/common.rs).
            let tags = basalt_parser::extract_metadata(content).tags.join(" ");
            let _ = search.update_document(path, content, &tags);
            let _ = search.flush_if_due();
        }
    }
}

pub(crate) fn index_remove_on(search: &Arc<RwLock<Option<SearchState>>>, path: &str) {
    if let Ok(mut guard) = search.write() {
        if let Some(search) = &mut *guard {
            let _ = search.remove_document(path);
            let _ = search.flush_if_due();
        }
    }
}
