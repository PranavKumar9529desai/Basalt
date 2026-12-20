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

use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};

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
    /// Revision span the queued `dirty_paths` are known to account for.
    /// `through` is `None` once notifications arrived with a gap between
    /// them, so the paths no longer explain every vault change in the span.
    dirty_span: Option<DirtySpan>,
}

/// The vault revision span a dirty-path notification covers: `from` is the
/// revision before the notified writes, `through` the revision after them.
#[derive(Clone, Copy)]
struct DirtySpan {
    from: basalt_vault::VaultGraphRevision,
    through: Option<basalt_vault::VaultGraphRevision>,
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
                dirty_span: None,
            },
        };
        let result = if was_cached {
            query_cached_entry(&mut entry, &req)
        } else {
            entry.session.window(req.offset, req.count)
        };
        entry.source = req.source.to_string();
        entry.search = req.search.map(str::to_string);
        if result.is_ok() {
            entry.vault_revision = req.vault.graph_revision();
        }
        if was_cached || result.is_ok() {
            if !was_cached && self.entries.len() >= MAX_BASE_SESSIONS {
                self.entries.pop_front();
            }
            self.entries.push_back(entry);
        }
        result
    }

    /// Queue an unqualified notification: the paths changed, but no revision
    /// span says they account for every vault change since the last query, so
    /// the next query resynchronizes unless every path was already queued by
    /// a span-carrying notification.
    pub(crate) fn mark_paths_changed<I, S>(&mut self, paths: I)
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let Some(paths) = normalize_paths(paths) else {
            return;
        };
        for entry in &mut self.entries {
            let mut added = false;
            for path in &paths {
                added |= entry.dirty_paths.insert(path.clone());
            }
            if added {
                entry.dirty_span = None;
            }
        }
    }

    /// Queue the paths a write batch changed, together with the exact vault
    /// revision span its writes cover (captured under the vault write lock).
    /// A later query only trusts its per-path deltas while the span starts at
    /// its own last-synced revision and ends at the current one; any
    /// interleaved watcher/delete/rename edit breaks that and forces a
    /// resynchronization instead of being silently dropped.
    pub(crate) fn mark_write_paths_changed<I, S>(
        &mut self,
        from: basalt_vault::VaultGraphRevision,
        through: basalt_vault::VaultGraphRevision,
        paths: I,
    ) where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let Some(paths) = normalize_paths(paths) else {
            return;
        };
        for entry in &mut self.entries {
            entry.dirty_paths.extend(paths.iter().cloned());
            entry.dirty_span = Some(match entry.dirty_span.take() {
                None => DirtySpan {
                    from,
                    through: Some(through),
                },
                Some(span) if span.through == Some(from) => DirtySpan {
                    from: span.from,
                    through: Some(through),
                },
                // A duplicate notification for the same span is harmless.
                Some(span) if span.through == Some(through) => span,
                Some(span) => DirtySpan {
                    from: span.from,
                    through: None,
                },
            });
        }
    }

    pub(crate) fn clear(&mut self) {
        self.entries.clear();
    }
}

fn normalize_paths<I, S>(paths: I) -> Option<Vec<String>>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let paths: Vec<String> = paths
        .into_iter()
        .map(|path| path.as_ref().to_string())
        .filter(|path| !path.is_empty())
        .collect();
    (!paths.is_empty()).then_some(paths)
}

fn query_cached_entry(
    entry: &mut BaseSessionEntry,
    req: &CachedWindowRequest<'_>,
) -> Result<basalt_bases::BaseResult, basalt_bases::BaseError> {
    let dirty_paths = std::mem::take(&mut entry.dirty_paths);
    let span = entry.dirty_span.take();
    let current = req.vault.graph_revision();
    let links_changed = current.link_revision != entry.vault_revision.link_revision;
    let config_same = entry.source == req.source && entry.search.as_deref() == req.search;
    // The queued paths explain every revision since the last query only when
    // the span starts exactly there and nothing changed after it.
    let paths_cover_vault =
        span.is_some_and(|span| span.from == entry.vault_revision && span.through == Some(current));
    let mut delta_ok = true;
    for path in &dirty_paths {
        if entry.session.apply_file_delta(req.vault, path).is_err() {
            delta_ok = false;
            break;
        }
    }
    if dirty_paths.is_empty() || !config_same || !delta_ok || links_changed || !paths_cover_vault {
        return entry
            .session
            .sync_with_vault(req.vault, req.source, req.view, Some(req.path), req.search)
            .and_then(|()| entry.session.window(req.offset, req.count));
    }
    entry.session.window(req.offset, req.count)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn query_cached_window(
    session: &crate::core::session::VaultSession,
    vault: &basalt_vault::Vault,
    path: &str,
    source: &str,
    view: Option<&str>,
    search: Option<&str>,
    offset: usize,
    count: usize,
) -> AppResult<basalt_bases::BaseResult> {
    session
        .base_sessions
        .lock()
        .query_window(vault, path, source, view, search, offset, count)
        .map_err(to_app_error)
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
    use std::sync::Arc;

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

    fn asset(path: &str) -> basalt_types::AssetInfo {
        basalt_types::AssetInfo {
            path: path.to_string(),
            file_name: path.rsplit('/').next().unwrap_or(path).to_string(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".to_string(),
            size_bytes: 1,
            content_hash: String::new(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        }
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

        session_a.notify_base_sessions_changed(
            vault_a.graph_revision(),
            vault_a.graph_revision(),
            ["alpha.md"],
        );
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

        let before = vault.graph_revision();
        vault.add_note("alpha.md", "---\nstatus: done\n---\n# Alpha");
        let after = vault.graph_revision();
        session.notify_base_sessions_changed(before, after, ["alpha.md"]);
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

        let before = vault.graph_revision();
        vault.remove_note("beta.md");
        let after = vault.graph_revision();
        session.notify_base_sessions_changed(before, after, ["beta.md"]);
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

    /// A watcher add/delete/rename edit that lands after a dirty-path
    /// notification (and never notifies) advances the vault past the
    /// notification's span: the next query must resynchronize instead of
    /// applying only the queued paths and dropping the edit.
    #[test]
    fn interleaved_unnotified_edit_after_notification_forces_resync() {
        let dir = tempfile::tempdir().unwrap();
        let session = VaultSession::new(dir.path().to_path_buf(), GenerationSource::new(0).token());
        let mut vault = vault_with(&[("alpha.md", "---\nstatus: todo\n---\n# Alpha")]);
        session
            .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("warm query");

        let before = vault.graph_revision();
        vault.add_note("alpha.md", "---\nstatus: done\n---\n# Alpha");
        let after = vault.graph_revision();
        session.notify_base_sessions_changed(before, after, ["alpha.md"]);

        // Interleaved external edit: a new note advances the vault revision,
        // nothing notifies the Base cache.
        vault.add_note("gamma.md", "---\nstatus: done\n---\n# Gamma");

        let result = session
            .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("query after the interleaved edit");
        assert_eq!(
            status_of(&result, "alpha.md"),
            Some(TypedValue::Text {
                value: "done".to_string()
            })
        );
        assert_eq!(
            status_of(&result, "gamma.md"),
            Some(TypedValue::Text {
                value: "done".to_string()
            }),
            "the unnotified edit must not be silently dropped"
        );
    }

    /// The same guarantee when the unnotified edit lands *before* the notified
    /// write: the notification's span starts past the entry's last sync, so it
    /// cannot vouch for the edit either.
    #[test]
    fn interleaved_unnotified_edit_before_notification_forces_resync() {
        let dir = tempfile::tempdir().unwrap();
        let session = VaultSession::new(dir.path().to_path_buf(), GenerationSource::new(0).token());
        let mut vault = vault_with(&[("alpha.md", "---\nstatus: todo\n---\n# Alpha")]);
        session
            .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("warm query");

        vault.add_note("gamma.md", "---\nstatus: done\n---\n# Gamma");
        let before = vault.graph_revision();
        vault.add_note("alpha.md", "---\nstatus: done\n---\n# Alpha");
        let after = vault.graph_revision();
        session.notify_base_sessions_changed(before, after, ["alpha.md"]);

        let result = session
            .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("query after the interleaved edit");
        assert_eq!(
            status_of(&result, "gamma.md"),
            Some(TypedValue::Text {
                value: "done".to_string()
            }),
            "an edit older than the notification span still forces a resync"
        );
    }

    /// End to end through the write lane: a committed batch queues its paths
    /// with the revision span its writes cover, so a later interleaved
    /// asset-only change is not hidden behind those dirty paths.
    #[test]
    fn lane_notification_does_not_hide_an_interleaved_asset_change() {
        let dir = tempfile::tempdir().unwrap();
        let session = Arc::new(VaultSession::new(
            dir.path().to_path_buf(),
            GenerationSource::new(0).token(),
        ));
        {
            let mut vault = session.vault.write();
            vault.add_note("alpha.md", "---\nstatus: todo\n---\n# Alpha");
            vault.upsert_asset(asset("pic.png"));
        }
        {
            let vault = session.vault.read();
            let warm = session
                .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
                .expect("warm query");
            assert!(warm.rows.iter().any(|row| row.path == "pic.png"));
        }

        let abs = dir.path().join("alpha.md");
        std::fs::write(&abs, "---\nstatus: done\n---\n# Alpha").unwrap();
        crate::core::write_choke::WriteState::from_session(&session)
            .commit_batch(
                vec![crate::core::write_lane::BatchCommitRequest::new(abs)],
                crate::core::write_lane::BatchCommitOptions::default(),
                |_request, _existing| {
                    Ok(crate::core::write_lane::PrepareOutcome::Apply(
                        "---\nstatus: done\n---\n# Alpha".to_string(),
                    ))
                },
            )
            .expect("batch commits");

        // Interleaved watcher edit: an asset disappears without a notification.
        session.vault.write().remove_asset("pic.png");

        let vault = session.vault.read();
        let result = session
            .query_base_window(&vault, "board.base", BASE_SOURCE, None, None, 0, 50)
            .expect("query after the interleaved asset change");
        assert_eq!(
            status_of(&result, "alpha.md"),
            Some(TypedValue::Text {
                value: "done".to_string()
            })
        );
        assert!(
            !result.rows.iter().any(|row| row.path == "pic.png"),
            "the unnotified asset removal must not be dropped"
        );
    }
}
