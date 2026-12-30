use basalt_types::{FileResult, SearchContentResult};

use crate::app_state::AppState;
use crate::error::AppError;

pub async fn search_content(
    state: &AppState,
    query: String,
    limit: Option<usize>,
    options: Option<basalt_types::SearchOptions>,
    channel: Option<String>,
    context_lines: Option<usize>,
) -> Result<SearchContentResult, AppError> {
    let session = state.session()?;
    let (seq_arc, seq) = session.content_search_ticket(channel.as_deref());
    let search_arc = std::sync::Arc::clone(&session.search);
    let session = std::sync::Arc::clone(&session);
    let vault_root = session.path.clone();
    let limit = limit.unwrap_or(20);
    let options = options.unwrap_or_default();
    let context_lines = context_lines
        .unwrap_or(basalt_search::tantivy::snippets::DEFAULT_CONTEXT_LINES)
        .min(16);

    tokio::task::spawn_blocking(move || {
        if seq_arc.is_superseded(seq) {
            return Err(AppError::Superseded(
                "superseded search_content query".to_string(),
            ));
        }
        // Raw Markdown bodies are not stored in Tantivy. Resolve them from the
        // session body cache first and disk-fallback the misses in parallel.
        let loader = |paths: &[String]| -> std::collections::HashMap<String, Option<String>> {
            use rayon::prelude::*;
            let mut loaded: std::collections::HashMap<String, Option<String>> =
                std::collections::HashMap::with_capacity(paths.len());
            let mut misses: Vec<String> = Vec::new();
            for path in paths {
                if let Some(cached) = session.get_cached_note_arc(path) {
                    loaded.insert(path.clone(), Some(cached.to_string()));
                } else {
                    misses.push(path.clone());
                }
            }
            let disk: Vec<(String, Option<String>)> = misses
                .into_par_iter()
                .map(|path| {
                    let body = std::fs::read_to_string(vault_root.join(&path)).ok();
                    (path, body)
                })
                .collect();
            loaded.extend(disk);
            loaded
        };
        let result = {
            let search = search_arc.read();
            let search = search
                .as_ref()
                .ok_or_else(|| AppError::Search("search index not ready".to_string()))?;
            search.search_content_with_options_and_predicate_and_loader_context(
                &query,
                limit,
                options,
                context_lines,
                || seq_arc.is_superseded(seq),
                &loader,
            )
        };
        if seq_arc.is_superseded(seq) {
            return Err(AppError::Superseded(
                "superseded search_content query".to_string(),
            ));
        }
        Ok(result)
    })
    .await
    .map_err(|e| AppError::Search(format!("search task join failed: {e}")))?
}

fn cached_suggest_index(
    state: &AppState,
    key: &crate::app_state::SuggestCacheKey,
) -> Option<std::sync::Arc<basalt_search::SuggestIndex>> {
    state
        .link_suggest
        .read()
        .as_ref()
        .filter(|(cached_key, _)| cached_key == key)
        .map(|(_, index)| std::sync::Arc::clone(index))
}

fn suggest_cache_key(
    state: &AppState,
    session: &crate::core::session::VaultSession,
) -> crate::app_state::SuggestCacheKey {
    crate::app_state::SuggestCacheKey {
        vault_root: session.path.clone(),
        content_revision: session.vault.read().content_revision(),
        plugin_revision: state.plugin_leaf_revision(),
    }
}

/// Resolve the cached unified suggest index, or rebuild it behind a
/// single-flight build lock. Returns `None` when superseded mid-build.
fn resolve_suggest_index(
    state: &AppState,
    is_superseded: &dyn Fn() -> bool,
) -> Result<Option<std::sync::Arc<basalt_search::SuggestIndex>>, AppError> {
    let session = state.session()?;
    let key = suggest_cache_key(state, &session);
    if let Some(cached) = cached_suggest_index(state, &key) {
        return Ok(Some(cached));
    }
    let _build_guard = state.link_suggest_build.lock();
    let session = state.session()?;
    let (plugin_extensions, plugin_revision) = state.plugin_leaf_extensions();
    let plugin_refs: Vec<&str> = plugin_extensions.iter().map(String::as_str).collect();
    let (key, built) = {
        let vault = session.vault.read();
        let key = crate::app_state::SuggestCacheKey {
            vault_root: session.path.clone(),
            content_revision: vault.content_revision(),
            plugin_revision,
        };
        let cached = state
            .link_suggest
            .read()
            .as_ref()
            .filter(|(cached_key, _)| cached_key == &key)
            .map(|(_, index)| std::sync::Arc::clone(index));
        if let Some(cached) = cached {
            return Ok(Some(cached));
        }
        if is_superseded() {
            return Ok(None);
        }
        let built = basalt_search::SuggestIndex::from_vault_cancellable(
            &vault,
            &plugin_refs,
            is_superseded,
        );
        (key, built)
    };
    let Some(built) = built else {
        return Ok(None);
    };
    let built = std::sync::Arc::new(built);
    *state.link_suggest.write() = Some((key, std::sync::Arc::clone(&built)));
    Ok(Some(built))
}

/// Uses the unified suggest index (no separate file-search scorer). The
/// `OpenFile` mode ranks by match quality only, mapped to `FileResult`.
pub async fn search_files(
    state: &AppState,
    query: String,
    limit: Option<usize>,
    channel: Option<String>,
) -> Result<Vec<FileResult>, AppError> {
    let run = |state: &AppState, query: String, limit: Option<usize>, channel: Option<String>| {
        let session = state.session()?;
        let (seq_arc, seq) = session.file_search_ticket(channel.as_deref());
        let limit = limit.unwrap_or(10);
        let is_superseded = || seq_arc.is_superseded(seq);
        if is_superseded() {
            return Err(AppError::Superseded(
                "superseded search_files query".to_string(),
            ));
        }
        let Some(index) = resolve_suggest_index(state, &is_superseded)? else {
            return Err(AppError::Superseded(
                "superseded search_files query".to_string(),
            ));
        };
        let suggestions = index
            .suggest_with_predicate(
                &query,
                basalt_search::SuggestMode::OpenFile,
                limit,
                &is_superseded,
            )
            .ok_or_else(|| AppError::Superseded("superseded search_files query".to_string()))?;
        if is_superseded() {
            return Err(AppError::Superseded(
                "superseded search_files query".to_string(),
            ));
        }
        Ok(suggestions
            .into_iter()
            .map(|suggestion| FileResult {
                path: suggestion.path,
                title: suggestion.title,
                score: suggestion.score,
                indices: suggestion.indices,
            })
            .collect())
    };
    if std::ptr::eq(state, crate::get_state()) {
        let state = crate::get_state();
        return tokio::task::spawn_blocking(move || run(state, query, limit, channel))
            .await
            .map_err(|e| AppError::Search(format!("search_files task join failed: {e}")))?;
    }
    match tokio::runtime::Handle::try_current() {
        Ok(handle) if handle.runtime_flavor() == tokio::runtime::RuntimeFlavor::MultiThread => {
            tokio::task::block_in_place(|| run(state, query, limit, channel))
        }
        _ => run(state, query, limit, channel),
    }
}

/// Replace the synced plugin leaf extensions (ADR-0129): the renderer sends
/// the full active set whenever a plugin view registers/unregisters, and the
/// core bumps the plugin revision exactly when that set changes, which
/// invalidates the suggest cache for every `suggestFiles` caller.
pub fn set_plugin_leaf_extensions(
    state: &AppState,
    extensions: Vec<String>,
) -> Result<crate::commands::args::PluginLeafExtensionsResult, AppError> {
    let revision = state.set_plugin_leaf_extensions(extensions);
    Ok(crate::commands::args::PluginLeafExtensionsResult { revision })
}

pub fn suggest(
    state: &AppState,
    args: crate::commands::args::SuggestArgs,
) -> Result<Vec<basalt_search::Suggestion>, AppError> {
    let limit = args.limit.unwrap_or(20).clamp(1, 100);
    let mode = match args.mode.as_deref() {
        Some("open") => basalt_search::SuggestMode::OpenFile,
        _ => basalt_search::SuggestMode::InsertLink,
    };
    let ticket = state.suggest_cancel.next();
    let is_superseded = || state.suggest_cancel.is_superseded(ticket);
    if is_superseded() {
        return Err(AppError::Superseded("superseded suggest query".to_string()));
    }
    let Some(index) = resolve_suggest_index(state, &is_superseded)? else {
        return Err(AppError::Superseded("superseded suggest query".to_string()));
    };
    let suggestions = index
        .suggest_with_predicate(&args.query, mode, limit, &is_superseded)
        .ok_or_else(|| AppError::Superseded("superseded suggest query".to_string()))?;
    if is_superseded() {
        return Err(AppError::Superseded("superseded suggest query".to_string()));
    }
    Ok(suggestions)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::Arc;

    use basalt_types::{AssetInfo, FileType};

    use super::*;
    use crate::core::session::VaultSession;

    fn asset(path: &str) -> AssetInfo {
        AssetInfo {
            path: path.into(),
            file_type: FileType::Other,
            mime_type: "application/octet-stream".into(),
            size_bytes: 0,
            content_hash: None,
            width: None,
            height: None,
            embeds_by: Vec::new().into(),
            linked_by: Vec::new().into(),
        }
    }

    fn state_with_vault() -> AppState {
        let state = AppState::default();
        let session = Arc::new(VaultSession::new(
            PathBuf::from("/vault"),
            state.generation_token(),
        ));
        {
            let mut vault = session.vault.write();
            vault.add_note("note.md", "# Note\n");
            vault.upsert_asset(asset("Projects.base"));
            vault.upsert_asset(asset("sketch.tldraw"));
        }
        *state.session.write() = Some(session);
        state
    }

    fn open_query(state: &AppState, query: &str) -> Vec<basalt_search::Suggestion> {
        suggest(
            state,
            crate::commands::args::SuggestArgs {
                query: query.to_string(),
                limit: Some(20),
                mode: Some("open".to_string()),
            },
        )
        .expect("suggest")
    }

    /// Flush-on-query through the command path (ADR-0140 §13): the query
    /// runs under the session read lock, yet an edit applied just before
    /// it (no commit) must be found — flushing is interior to
    /// `SearchState`, not a caller obligation to take the write lock.
    #[test]
    fn content_query_finds_uncommitted_edit_under_read_lock() {
        let dir = tempfile::tempdir().unwrap();
        let state = AppState::default();
        let session = Arc::new(VaultSession::new(
            dir.path().to_path_buf(),
            state.generation_token(),
        ));
        let mut search =
            basalt_search::SearchState::open_fast(&dir.path().join("index"), dir.path(), vec![])
                .unwrap();
        search
            .update(
                "note.md",
                basalt_search::SearchUpdate::Raw {
                    content: "alpha commandtoken",
                    tags: "",
                },
            )
            .unwrap();
        *session.search.write() = Some(search);
        *state.session.write() = Some(session);

        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let found = runtime
            .block_on(search_content(
                &state,
                "commandtoken".to_string(),
                None,
                None,
                None,
                None,
            ))
            .expect("content search");
        assert_eq!(found.total_hits, 1, "query must flush the pending edit");
        assert_eq!(found.files[0].path, "note.md");

        // A second edit lands and is likewise visible without any commit.
        {
            let session = state.session().unwrap();
            let mut guard = session.search.write();
            guard
                .as_mut()
                .unwrap()
                .update(
                    "note.md",
                    basalt_search::SearchUpdate::Raw {
                        content: "alpha secondcommandtoken",
                        tags: "",
                    },
                )
                .unwrap();
        }
        let found = runtime
            .block_on(search_content(
                &state,
                "secondcommandtoken".to_string(),
                None,
                None,
                None,
                Some(2),
            ))
            .expect("content search");
        assert_eq!(found.total_hits, 1);
        let stale = runtime
            .block_on(search_content(
                &state,
                "commandtoken".to_string(),
                None,
                None,
                None,
                None,
            ))
            .expect("content search");
        assert_eq!(stale.total_hits, 0, "replaced content must not answer");
    }

    #[test]
    fn base_mutation_invalidates_cached_suggest_index() {
        let state = state_with_vault();
        let before = open_query(&state, "Projects");
        assert!(
            before.iter().any(|s| s.path == "Projects.base"),
            ".base is an open-file candidate: {before:?}"
        );

        let session = state.session().unwrap();
        session.vault.write().upsert_asset(asset("New.base"));

        let after = open_query(&state, "New");
        assert!(
            after.iter().any(|s| s.path == "New.base"),
            "creating a .base must not serve the stale cached index: {after:?}"
        );
    }

    #[test]
    fn plugin_extension_revision_bump_invalidates_cached_suggest_index() {
        let state = state_with_vault();
        // Empty plugin set by default: the plugin file is invisible.
        assert!(
            open_query(&state, "sketch").is_empty(),
            "plugin files stay out until their extension is synced"
        );

        let revision = state.set_plugin_leaf_extensions(vec!["tldraw".to_string()]);
        let after = open_query(&state, "sketch");
        assert!(
            after
                .iter()
                .any(|s| s.path == "sketch.tldraw" && s.kind == basalt_search::SuggestKind::Asset),
            "syncing the plugin extension surfaces its files: {after:?}"
        );

        // Re-syncing the identical set is a no-op for the cache key.
        assert_eq!(
            state.set_plugin_leaf_extensions(vec![".tldraw".to_string()]),
            revision
        );
    }

    #[test]
    fn set_plugin_leaf_extensions_endpoint_syncs_set_and_bumps_revision_exactly_on_change() {
        let state = state_with_vault();
        assert!(
            open_query(&state, "sketch").is_empty(),
            "no plugin files before the first sync"
        );

        // Register: ".TLDRAW"/duplicates normalize to one bare extension.
        let first =
            set_plugin_leaf_extensions(&state, vec![".TLDRAW".to_string(), "tldraw".to_string()])
                .expect("endpoint sync");
        assert_eq!(first.revision, 1);
        assert_eq!(
            state.plugin_leaf_extensions(),
            (vec!["tldraw".to_string()], 1)
        );
        assert!(
            open_query(&state, "sketch")
                .iter()
                .any(|s| s.path == "sketch.tldraw"),
            "registered plugin leaf files appear in open-file suggest"
        );

        // Identical (normalized) set: no bump.
        let again =
            set_plugin_leaf_extensions(&state, vec!["tldraw".to_string()]).expect("endpoint sync");
        assert_eq!(
            again.revision, first.revision,
            "unchanged set keeps revision"
        );

        // Unregister/disable: empty set clears, bumps once, files disappear.
        let cleared = set_plugin_leaf_extensions(&state, vec![]).expect("endpoint sync");
        assert_eq!(cleared.revision, first.revision + 1);
        assert_eq!(
            state.plugin_leaf_extensions(),
            (Vec::new(), cleared.revision)
        );
        assert!(
            open_query(&state, "sketch").is_empty(),
            "unregistering the last plugin leaf removes its files"
        );

        // Re-syncing the empty set is again a no-op.
        let recleared = set_plugin_leaf_extensions(&state, vec![" ".to_string()]).expect("sync");
        assert_eq!(recleared.revision, cleared.revision);
    }
    #[test]
    fn timestamp_only_autosave_keeps_cached_suggest_index() {
        let state = state_with_vault();
        let before = open_query(&state, "Note");
        assert!(before.iter().any(|s| s.path == "note.md"));
        let (key_before, index_before) = {
            let guard = state.link_suggest.read();
            let (key, index) = guard.as_ref().expect("suggest cache populated");
            (key.clone(), Arc::clone(index))
        };

        {
            let session = state.session().unwrap();
            let mut vault = session.vault.write();
            vault.set_timestamps("note.md", Some(42), Some(43));
        }

        let after = open_query(&state, "Note");
        assert!(after.iter().any(|s| s.path == "note.md"));
        let (key_after, index_after) = {
            let guard = state.link_suggest.read();
            let (key, index) = guard.as_ref().expect("suggest cache still populated");
            (key.clone(), Arc::clone(index))
        };
        assert_eq!(key_before, key_after);
        assert!(
            Arc::ptr_eq(&index_before, &index_after),
            "timestamp-only bump must not rebuild the 25k suggest index"
        );
    }

    #[test]
    fn search_files_routes_through_unified_suggest_index() {
        let state = state_with_vault();
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let results = runtime
            .block_on(search_files(
                &state,
                "note".to_string(),
                Some(10),
                Some("agent".to_string()),
            ))
            .expect("search_files");
        assert_eq!(results.len(), 1, "{results:?}");
        assert_eq!(results[0].path, "note.md");
        assert_eq!(results[0].title, "note");
        // Folder suggestions never leak into open-file results.
        assert!(runtime
            .block_on(search_files(
                &state,
                "Projects".to_string(),
                Some(10),
                Some("agent".to_string()),
            ))
            .expect("search_files")
            .iter()
            .all(|r| !r.path.ends_with('/')));
    }
}
