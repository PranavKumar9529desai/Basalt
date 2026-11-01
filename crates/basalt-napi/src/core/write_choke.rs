//! Canonical write choke-point contract and owned state handle (ADR-041).
//!
//! Enforces the write contract:
//! 1. Register self-write marker BEFORE touching disk so the watcher stays silent.
//! 2. Write to disk.
//! 3. Update vault cache and search index directly.
//! 4. If disk write fails, roll back self-write marker.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_search::SearchState;
use basalt_vault::Vault;
use parking_lot::{Mutex, RwLock};

use crate::app_state::AppState;
use crate::core::session::VaultSession;

/// Owned handles for write operations — lets write commands run off the
/// WebView's main thread inside `spawn_blocking` (ADR-038) while keeping
/// the canonical contract compiler-enforced.
#[derive(Clone)]
pub(crate) struct WriteState {
    pub(crate) vault: Arc<RwLock<Vault>>,
    pub(crate) search: Arc<RwLock<Option<SearchState>>>,
    pub(crate) self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    pub(crate) vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    pub(crate) body_cache: moka::sync::Cache<String, std::sync::Arc<str>>,
    pub(crate) app_handle: Arc<RwLock<Option<crate::tauri::AppHandle>>>,
    pub(crate) vault_path: PathBuf,
}

impl WriteState {
    pub(crate) fn from_session(
        session: &VaultSession,
        app_handle: Arc<RwLock<Option<crate::tauri::AppHandle>>>,
    ) -> Self {
        Self {
            vault: Arc::clone(&session.vault),
            search: Arc::clone(&session.search),
            self_writes: Arc::clone(&session.self_writes),
            vault_db: Arc::clone(&session.vault_db),
            app_handle,
            body_cache: session.body_cache.clone(),
            vault_path: session.path.clone(),
        }
    }

    pub(crate) fn from_state(state: &AppState) -> Result<Self, crate::error::AppError> {
        let session = state.session()?;
        Ok(Self::from_session(&session, Arc::clone(&state.app_handle)))
    }

    pub(crate) fn sync_note_to_db(
        &self,
        path_str: &str,
        abs: &Path,
        meta: &basalt_types::FileMetadata,
    ) {
        let vault = self.vault.read();
        sync_note_to_vault_db(
            &self.vault_db,
            &self.app_handle,
            &self.vault_path,
            path_str,
            abs,
            meta,
            vault.frontmatter_pool(),
        );
    }
    pub(crate) fn remove_note_from_db(&self, path_str: &str) {
        remove_note_from_vault_db(&self.vault_db, &self.app_handle, &self.vault_path, path_str);
    }
}

pub(crate) fn resolve_or_open_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    app_handle: &RwLock<Option<crate::tauri::AppHandle>>,
    vault_path: &Path,
) -> Option<basalt_vault::VaultDb> {
    let cached = vault_db.read().clone();
    if cached.is_some() {
        return cached;
    }
    let app = app_handle.read().clone()?;
    let redb_file = crate::cache::db_path(&app, &vault_path.to_string_lossy());
    if let Ok(db) = basalt_vault::VaultDb::open_or_create(&redb_file) {
        *vault_db.write() = Some(db.clone());
        Some(db)
    } else {
        None
    }
}

pub(crate) fn sync_note_to_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    app_handle: &RwLock<Option<crate::tauri::AppHandle>>,
    vault_path: &Path,
    path_str: &str,
    abs: &Path,
    meta: &basalt_types::FileMetadata,
    pool: &basalt_types::FrontmatterPool,
) {
    if let Some(db) = resolve_or_open_vault_db(vault_db, app_handle, vault_path) {
        let mtime = basalt_types::mtime_secs(abs).unwrap_or(0);
        let key = basalt_types::VaultPath::from_fs_path(vault_path, abs)
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| path_str.to_string());
        if let Err(e) = db.upsert_note(&key, mtime, meta, Some(pool)) {
            eprintln!("[vault-db] incremental note save failed: {e}");
        }
    }
}

pub(crate) fn remove_note_from_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    app_handle: &RwLock<Option<crate::tauri::AppHandle>>,
    vault_path: &Path,
    path_str: &str,
) {
    if let Some(db) = resolve_or_open_vault_db(vault_db, app_handle, vault_path) {
        let key = basalt_types::VaultPath::from_fs_path(vault_path, Path::new(path_str))
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| path_str.to_string());
        if let Err(e) = db.delete_notes(&[&key]) {
            eprintln!("[vault-db] incremental note remove failed: {e}");
        }
    }
}

pub(crate) fn register_self_write_on(self_writes: &Arc<Mutex<HashSet<PathBuf>>>, path: &Path) {
    self_writes.lock().insert(path.to_path_buf());
}

pub(crate) fn register_self_writes_on(
    self_writes: &Arc<Mutex<HashSet<PathBuf>>>,
    paths: &[PathBuf],
) {
    let mut guard = self_writes.lock();
    for p in paths {
        guard.insert(p.clone());
    }
}

pub(crate) fn rollback_self_write_on(self_writes: &Arc<Mutex<HashSet<PathBuf>>>, path: &Path) {
    self_writes.lock().remove(path);
}

pub(crate) fn index_upsert_on(
    search: &Arc<RwLock<Option<SearchState>>>,
    path: &str,
    content: &str,
) {
    let mut guard = search.write();
    if let Some(search) = guard.as_mut() {
        let tags = basalt_parser::extract_metadata(content).tags.join(" ");
        let _ = search.update_document(path, content, &tags);
        let _ = search.flush_if_due();
    }
}

pub(crate) fn index_remove_on(search: &Arc<RwLock<Option<SearchState>>>, path: &str) {
    let mut guard = search.write();
    if let Some(search) = guard.as_mut() {
        let _ = search.remove_document(path);
        let _ = search.flush_if_due();
    }
}
