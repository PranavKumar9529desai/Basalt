//! `.base` file commands: read, validate/write, create, and query.
//!
//! A `.base` is a vault asset, not a note. It is never added to the note graph
//! or the search index; only the asset index is refreshed after a write.

mod create;
mod new_item;
mod open;
mod patch;
mod query;
mod write;

#[cfg(test)]
mod tests;

pub use create::{create_base, CreateBaseResult};
pub use new_item::{create_base_item, CreateBaseItemResult};
pub use open::{open_base, open_base_with_rev, OpenBaseWithRevResult};
pub use patch::patch_base;
pub use query::{run_base, run_base_window};
pub use write::{
    mutate_base_properties, save_base, BodyTagsReadOnlyNote, MutateBasePropertiesArgs,
    MutateBasePropertiesResult, NotePropertyMutation, PatchBaseAndQueryArgs,
    PatchBaseAndQueryResult, RunBaseWindowArgs, SaveBaseResult,
};

/// Apply a config patch, write through `save_base`, and return the refreshed
/// initial query window in one round-trip.
pub fn patch_base_and_query(
    path: String,
    patch: basalt_bases::BaseConfigPatch,
    count: Option<usize>,
    search: Option<String>,
    expected: crate::commands::args::ExpectedRev,
    state: &AppState,
) -> AppResult<PatchBaseAndQueryResult> {
    let (saved, result) = patch::patch_base_and_query(path, patch, count, search, expected, state)?;
    Ok(PatchBaseAndQueryResult { saved, result })
}

use std::collections::{HashSet, VecDeque};
use std::path::Path;
use std::sync::{Arc, Weak};

use basalt_types::GenerationToken;
use parking_lot::Mutex;

use crate::{app_state::AppState, error::{AppError, AppResult}};

pub(super) const DEFAULT_BASE: &str = "views:\n  - name: Default view\n    type: cards\n";

const MAX_BASE_SESSIONS: usize = 16;

pub(crate) struct BaseSessionCache {
    entries: VecDeque<BaseSessionEntry>,
}

struct BaseSessionEntry {
    path: String,
    view: Option<String>,
    source: String,
    search: Option<String>,
    vault_revision: basalt_vault::VaultGraphRevision,
    session: basalt_bases::BaseQuerySession,
    dirty_paths: HashSet<String>,
}

struct CachedWindowRequest<'a> {
    vault: &'a basalt_vault::Vault,
    path: &'a str,
    source: &'a str,
    view: Option<&'a str>,
    search: Option<&'a str>,
    offset: usize,
    count: usize,
}

impl BaseSessionCache {
    pub(crate) fn new() -> Self {
        Self {
            entries: VecDeque::with_capacity(MAX_BASE_SESSIONS),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn query_window(
        &mut self,
        vault: &basalt_vault::Vault,
        path: &str,
        source: &str,
        view: Option<&str>,
        search: Option<&str>,
        offset: usize,
        count: usize,
    ) -> Result<basalt_bases::BaseResult, basalt_bases::BaseError> {
        let req = CachedWindowRequest {
            vault,
            path,
            source,
            view,
            search,
            offset,
            count,
        };
        let view_owned = req.view.map(str::to_string);
        let cached_pos = self
            .entries
            .iter()
            .position(|entry| entry.path == req.path && entry.view == view_owned);
        let was_cached = cached_pos.is_some();
        let mut entry = match cached_pos {
            Some(pos) => self.entries.remove(pos).expect("pos checked"),
            None => BaseSessionEntry {
                path: req.path.to_string(),
                view: view_owned,
                source: req.source.to_string(),
                search: req.search.map(str::to_string),
                vault_revision: req.vault.graph_revision(),
                session: basalt_bases::BaseQuerySession::new(
                    req.vault,
                    req.source,
                    req.view,
                    Some(req.path),
                    req.search,
                )?,
                dirty_paths: HashSet::new(),
            },
        };
        let result = if was_cached {
            query_cached_entry(&mut entry, &req)
        } else {
            entry.session.window(req.offset, req.count)
        };
        entry.source = req.source.to_string();
        entry.search = req.search.map(str::to_string);
        entry.vault_revision = req.vault.graph_revision();
        if was_cached || result.is_ok() {
            if !was_cached && self.entries.len() >= MAX_BASE_SESSIONS {
                self.entries.pop_front();
            }
            self.entries.push_back(entry);
        }
        result
    }

    pub(crate) fn mark_paths_changed<I, S>(&mut self, paths: I)
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        if self.entries.is_empty() {
            return;
        }
        let paths: Vec<String> = paths
            .into_iter()
            .map(|path| path.as_ref().to_string())
            .filter(|path| !path.is_empty())
            .collect();
        if paths.is_empty() {
            return;
        }
        for entry in &mut self.entries {
            entry.dirty_paths.extend(paths.iter().cloned());
        }
    }

    pub(crate) fn clear(&mut self) {
        self.entries.clear();
    }
}

fn query_cached_entry(
    entry: &mut BaseSessionEntry,
    req: &CachedWindowRequest<'_>,
) -> Result<basalt_bases::BaseResult, basalt_bases::BaseError> {
    let dirty_paths = std::mem::take(&mut entry.dirty_paths);
    let links_changed =
        req.vault.graph_revision().link_revision != entry.vault_revision.link_revision;
    let config_same = entry.source == req.source && entry.search.as_deref() == req.search;
    let mut delta_ok = true;
    for path in &dirty_paths {
        if entry.session.apply_file_delta(req.vault, path).is_err() {
            delta_ok = false;
            break;
        }
    }
    if dirty_paths.is_empty() || !config_same || !delta_ok || links_changed {
        return entry
            .session
            .sync_with_vault(req.vault, req.source, req.view, Some(req.path), req.search)
            .and_then(|()| entry.session.window(req.offset, req.count));
    }
    entry.session.window(req.offset, req.count)
}

/// Weak lookup from generation token to the owning session's cache. The cache
/// entries live inside `VaultSession`; this only lets the existing
/// `query_cached_window(token, ..)` call sites resolve the active owner.
static BASE_SESSION_CACHE_REGISTRY: Mutex<Vec<(GenerationToken, Weak<Mutex<BaseSessionCache>>)>> =
    Mutex::new(Vec::new());

pub(crate) fn register_base_session_cache(
    token: &GenerationToken,
    cache: Weak<Mutex<BaseSessionCache>>,
) {
    let mut registry = BASE_SESSION_CACHE_REGISTRY.lock();
    registry.retain(|(_, weak)| weak.strong_count() > 0);
    registry.retain(|(existing, _)| existing != token);
    registry.push((token.clone(), cache));
}

fn base_session_cache_for(token: &GenerationToken) -> Option<Arc<Mutex<BaseSessionCache>>> {
    let mut registry = BASE_SESSION_CACHE_REGISTRY.lock();
    registry.retain(|(_, weak)| weak.strong_count() > 0);
    let pos = registry
        .iter()
        .position(|(existing, _)| existing == token)?;
    let cache = registry[pos].1.upgrade();
    if cache.is_none() {
        registry.remove(pos);
    }
    cache
}

#[allow(clippy::too_many_arguments)]
pub(super) fn query_cached_window(
    token: &GenerationToken,
    vault: &basalt_vault::Vault,
    path: &str,
    source: &str,
    view: Option<&str>,
    search: Option<&str>,
    offset: usize,
    count: usize,
) -> AppResult<basalt_bases::BaseResult> {
    let cache = base_session_cache_for(token).ok_or(AppError::NoVault)?;
    let result = cache
        .lock()
        .query_window(vault, path, source, view, search, offset, count)
        .map_err(to_app_error);
    result
}

pub(super) fn invalidate_base_sessions() {
    // Expand-phase shim for unmigrated global invalidation call sites: clear
    // every live VaultSession-owned cache until T7/T11 replace these calls with
    // per-path notifications.
    let caches: Vec<_> = {
        let mut registry = BASE_SESSION_CACHE_REGISTRY.lock();
        registry.retain(|(_, weak)| weak.strong_count() > 0);
        registry
            .iter()
            .filter_map(|(_, weak)| weak.upgrade())
            .collect()
    };
    for cache in caches {
        cache.lock().clear();
    }
}

pub(super) fn resolve_base_path(path: &str, state: &AppState) -> AppResult<std::path::PathBuf> {
    if Path::new(path).extension().and_then(|e| e.to_str()) != Some("base") {
        return Err(AppError::Validation(
            "only .base files are supported".to_string(),
        ));
    }
    super::common::resolve_vault_path(path, state)
}

pub(super) fn to_app_error(error: basalt_bases::BaseError) -> AppError {
    AppError::Validation(error.to_string())
}

#[cfg(test)]
mod cache_tests {
    use super::*;
    use crate::core::session::VaultSession;
    use basalt_types::{GenerationSource, TypedValue};

    const BASE_SOURCE: &str =
        "views:\n  - name: Table\n    type: table\n    order:\n      - file.name\n      - status\n";

    fn vault_with(notes: &[(&str, &str)]) -> basalt_vault::Vault {
        let mut vault = basalt_vault::Vault::new();
        for (path, content) in notes {
            vault.add_note(path, content);
        }
        vault
    }

    fn status_of(result: &basalt_bases::BaseResult, path: &str) -> Option<TypedValue> {
        result
            .rows
            .iter()
            .find(|row| row.path == path)
            .and_then(|row| row.cells.get("status"))
            .cloned()
    }

    #[test]
    fn base_query_cache_is_owned_per_session_and_dropped_on_cancel_and_drop() {
        let dir = tempfile::tempdir().unwrap();
        let session_a =
            VaultSession::new(dir.path().to_path_buf(), GenerationSource::new(0).token());
        let session_b =
            VaultSession::new(dir.path().to_path_buf(), GenerationSource::new(0).token());
        let vault_a = vault_with(&[
            ("alpha.md", "---\nstatus: todo\n---\n# Alpha"),
            ("beta.md", "---\nstatus: done\n---\n# Beta"),
        ]);
        let vault_b = vault_with(&[("gamma.md", "---\nstatus: todo\n---\n# Gamma")]);

        let result_a = session_a
            .query_base_window(&vault_a, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("session a query");
        assert_eq!(result_a.total, 2);
        assert_eq!(session_a.base_sessions.lock().entries.len(), 1);
        assert_eq!(session_b.base_sessions.lock().entries.len(), 0);

        let result_b = session_b
            .query_base_window(&vault_b, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("session b query");
        assert_eq!(result_b.total, 1);
        assert_eq!(session_a.base_sessions.lock().entries.len(), 1);
        assert_eq!(session_b.base_sessions.lock().entries.len(), 1);

        session_a.notify_base_sessions_changed(["alpha.md"]);
        assert!(session_b
            .base_sessions
            .lock()
            .entries
            .front()
            .expect("cached b")
            .dirty_paths
            .is_empty());

        session_a.clear_base_sessions();
        assert!(session_a.base_sessions.lock().entries.is_empty());
        assert_eq!(session_b.base_sessions.lock().entries.len(), 1);

        let cache_b = Arc::downgrade(&session_b.base_sessions);
        session_b.cancel();
        assert!(session_b.base_sessions.lock().entries.is_empty());
        drop(session_b);
        assert!(cache_b.upgrade().is_none());
    }

    #[test]
    fn changed_path_notification_marks_lazy_dirty_and_applies_delta_on_next_query() {
        let dir = tempfile::tempdir().unwrap();
        let session = VaultSession::new(dir.path().to_path_buf(), GenerationSource::new(0).token());
        let mut vault = vault_with(&[
            ("alpha.md", "---\nstatus: todo\n---\n# Alpha"),
            ("beta.md", "---\nstatus: todo\n---\n# Beta"),
        ]);
        let baseline = session
            .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("warm query");
        assert_eq!(
            status_of(&baseline, "alpha.md"),
            Some(TypedValue::Text {
                value: "todo".to_string()
            })
        );

        vault.add_note("alpha.md", "---\nstatus: done\n---\n# Alpha");
        session.notify_base_sessions_changed(["alpha.md"]);
        {
            let cache = session.base_sessions.lock();
            let entry = cache.entries.front().expect("cached session");
            assert!(entry.dirty_paths.contains("alpha.md"));
            assert_eq!(
                entry.session.last_rebuilt_count(),
                2,
                "notification must not rebuild before the next query"
            );
        }

        let after = session
            .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("delta query");
        assert_eq!(
            status_of(&after, "alpha.md"),
            Some(TypedValue::Text {
                value: "done".to_string()
            })
        );
        {
            let cache = session.base_sessions.lock();
            let entry = cache.entries.front().expect("cached session");
            assert!(entry.dirty_paths.is_empty());
            assert_eq!(
                entry.session.last_rebuilt_count(),
                1,
                "only the notified path should be rebuilt on the next window"
            );
        }

        vault.remove_note("beta.md");
        session.notify_base_sessions_changed(["beta.md"]);
        let deleted = session
            .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("deleted query");
        assert_eq!(deleted.total, 1);
        assert_eq!(
            status_of(&deleted, "beta.md"),
            None,
            "deleted path leaves the cached window"
        );
    }
}
