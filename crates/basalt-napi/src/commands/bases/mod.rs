//! `.base` file commands: read, validate/write, create, and query.
//!
//! A `.base` is a vault asset, not a note. It is never added to the note graph
//! or the search index; only the asset index is refreshed after a write.

mod create;
mod folder_state;
mod new_item;
mod open;
mod patch;
mod query;
mod write;

#[cfg(test)]
mod tests;

pub use create::{create_base, CreateBaseResult};
pub use folder_state::{patch_folder_base, reset_folder_base, save_folder_as_base};
pub use new_item::{create_base_item, CreateBaseItemResult};
pub use open::open_base;
pub use patch::patch_base;
pub use query::{run_base, run_base_window, run_folder_base};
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
    state: &AppState,
) -> AppResult<PatchBaseAndQueryResult> {
    let (saved, result) = patch::patch_base_and_query(path, patch, count, search, state)?;
    Ok(PatchBaseAndQueryResult { saved, result })
}

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use basalt_types::GenerationToken;
use parking_lot::Mutex;

use crate::{
    app_state::AppState,
    commands::common::{canonical_vault_path, ensure_inside_vault},
    error::{AppError, AppResult},
};

pub(super) const DEFAULT_BASE: &str = "views:\n  - name: Default view\n    type: cards\n";

const MAX_BASE_SESSIONS: usize = 16;

type SessionCacheKey = (GenerationToken, String, Option<String>);

struct BaseSessionCache {
    entries: VecDeque<(SessionCacheKey, basalt_bases::BaseQuerySession)>,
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
    fn new() -> Self {
        Self {
            entries: VecDeque::with_capacity(MAX_BASE_SESSIONS),
        }
    }

    fn query_window(
        &mut self,
        token: &GenerationToken,
        req: CachedWindowRequest<'_>,
    ) -> Result<basalt_bases::BaseResult, basalt_bases::BaseError> {
        self.entries.retain(|(k, _)| k.0.is_current());
        let view_owned = req.view.map(str::to_string);
        if let Some(pos) = self
            .entries
            .iter()
            .position(|(k, _)| &k.0 == token && k.1 == req.path && k.2 == view_owned)
        {
            let (key, mut session) = self.entries.remove(pos).expect("pos checked");
            let res = session
                .sync_with_vault(req.vault, req.source, req.view, Some(req.path), req.search)
                .and_then(|()| session.window(req.offset, req.count));
            self.entries.push_back((key, session));
            return res;
        }
        let mut session = basalt_bases::BaseQuerySession::new(
            req.vault,
            req.source,
            req.view,
            Some(req.path),
            req.search,
        )?;
        let res = session.window(req.offset, req.count)?;
        if self.entries.len() >= MAX_BASE_SESSIONS {
            self.entries.pop_front();
        }
        self.entries
            .push_back(((token.clone(), req.path.to_string(), view_owned), session));
        Ok(res)
    }
}

static BASE_SESSION_CACHE: OnceLock<Mutex<BaseSessionCache>> = OnceLock::new();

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
    let cache = BASE_SESSION_CACHE.get_or_init(|| Mutex::new(BaseSessionCache::new()));
    cache
        .lock()
        .query_window(
            token,
            CachedWindowRequest {
                vault,
                path,
                source,
                view,
                search,
                offset,
                count,
            },
        )
        .map_err(to_app_error)
}

pub(super) fn invalidate_base_sessions() {
    if let Some(cache) = BASE_SESSION_CACHE.get() {
        cache.lock().entries.clear();
    }
}

pub(super) fn validate_folder_path(
    raw: &str,
    state: &AppState,
) -> AppResult<(String, PathBuf, PathBuf)> {
    let normalized = basalt_bases::normalize_folder_path(raw);
    let vault_root = canonical_vault_path(state)?;
    let folder_abs = if normalized.is_empty() {
        vault_root.clone()
    } else {
        let vp = basalt_types::VaultPath::new(&normalized)
            .map_err(|e| AppError::Validation(format!("invalid folder path: {e}")))?;
        let abs = vp.to_fs_path(&vault_root);
        ensure_inside_vault(&abs, &vault_root)?;
        abs
    };
    Ok((normalized, vault_root, folder_abs))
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
