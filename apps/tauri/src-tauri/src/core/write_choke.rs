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
}

impl WriteState {
    pub(crate) fn from_state(state: &AppState) -> Self {
        Self {
            vault: Arc::clone(&state.vault),
            search: Arc::clone(&state.search),
            self_writes: Arc::clone(&state.self_writes),
        }
    }
}

pub(crate) fn register_self_write_on(self_writes: &Arc<Mutex<HashSet<PathBuf>>>, path: &Path) {
    if let Ok(mut guard) = self_writes.lock() {
        guard.insert(path.to_path_buf());
    }
}

pub(crate) fn register_self_writes_on(self_writes: &Arc<Mutex<HashSet<PathBuf>>>, paths: &[PathBuf]) {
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

pub(crate) fn index_upsert_on(search: &Arc<RwLock<Option<SearchState>>>, path: &str, content: &str) {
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
