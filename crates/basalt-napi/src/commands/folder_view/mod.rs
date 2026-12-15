//! Native folder-view commands: windowed folder evaluation with
//! `WorkspaceDb`-persisted per-folder state. These commands never write any
//! `.base` or vault file — state lives only in `WorkspaceDb`, entries come
//! from the in-memory vault.

use std::collections::{HashMap, VecDeque};
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use basalt_folder_view::{
    evaluate_folder_view, normalize_folder_path, slice_folder_view_window, FolderViewLayout,
    FolderViewResult, FolderViewSort, FolderViewState,
};
use basalt_types::GenerationToken;
use basalt_vault::VaultGraphRevision;
use serde::Deserialize;

use crate::app_state::AppState;
use crate::commands::common::{canonical_vault_path, ensure_inside_vault};
use crate::error::{AppError, AppResult};
use crate::workspace::FolderViewStatePatch;

#[cfg(test)]
mod tests;

/// Default window size for patch/reset responses when the caller omits one.
const DEFAULT_COUNT: u32 = 200;

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct RunFolderViewWindowArgs {
    pub path: String,
    pub offset: u32,
    pub count: u32,
    #[ts(optional)]
    #[serde(default)]
    pub search: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PatchFolderViewArgs {
    pub path: String,
    #[ts(optional)]
    #[serde(default)]
    pub layout: Option<FolderViewLayout>,
    #[ts(optional)]
    #[serde(default)]
    pub sort: Option<FolderViewSort>,
    #[ts(optional)]
    #[serde(default)]
    pub folders_first: Option<bool>,
    #[ts(optional)]
    #[serde(default)]
    pub manual_order: Option<Vec<String>>,
    #[ts(optional)]
    #[serde(default)]
    pub offset: Option<u32>,
    #[ts(optional)]
    #[serde(default)]
    pub count: Option<u32>,
    #[ts(optional)]
    #[serde(default)]
    pub search: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct ResetFolderViewArgs {
    pub path: String,
    #[ts(optional)]
    #[serde(default)]
    pub offset: Option<u32>,
    #[ts(optional)]
    #[serde(default)]
    pub count: Option<u32>,
    #[ts(optional)]
    #[serde(default)]
    pub search: Option<String>,
}

fn validate_folder_path(raw: &str, state: &AppState) -> AppResult<(String, PathBuf)> {
    let normalized = normalize_folder_path(raw);
    let vault_root = canonical_vault_path(state)?;
    if !normalized.is_empty() {
        let vp = basalt_types::VaultPath::new(&normalized)
            .map_err(|e| AppError::Validation(format!("invalid folder path: {e}")))?;
        let abs = vp.to_fs_path(&vault_root);
        ensure_inside_vault(&abs, &vault_root)?;
    }
    Ok((normalized, vault_root))
}

/// Evaluated-folder cache key (ADR-0140 §54): one full evaluation per
/// (session, vault, folder, search, persisted state, subfolder states,
/// vault revision); paging slices the cached list instead of re-scanning
/// the vault per page.
#[derive(PartialEq, Eq, Clone)]
struct FolderCacheKey {
    token: GenerationToken,
    vault_root: String,
    folder: String,
    search: Option<String>,
    state: FolderViewState,
    subfolder_states_hash: u64,
    revision: VaultGraphRevision,
}

struct FolderEvaluationCache {
    entries: VecDeque<(FolderCacheKey, Arc<FolderViewResult>)>,
}

const MAX_FOLDER_CACHE_ENTRIES: usize = 16;

fn folder_evaluation_cache() -> &'static parking_lot::Mutex<FolderEvaluationCache> {
    static CACHE: OnceLock<parking_lot::Mutex<FolderEvaluationCache>> = OnceLock::new();
    CACHE.get_or_init(|| {
        parking_lot::Mutex::new(FolderEvaluationCache {
            entries: VecDeque::with_capacity(MAX_FOLDER_CACHE_ENTRIES),
        })
    })
}

fn subfolder_states_hash(states: &HashMap<String, FolderViewState>) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    let mut keys: Vec<&String> = states.keys().collect();
    keys.sort();
    for key in keys {
        key.hash(&mut hasher);
        format!("{:?}", states[key]).hash(&mut hasher);
    }
    hasher.finish()
}

fn evaluate_window(
    state: &AppState,
    vault_root: &std::path::Path,
    normalized: &str,
    search: Option<&str>,
    offset: usize,
    count: usize,
) -> AppResult<FolderViewResult> {
    let workspace_db = state.current_workspace_db();
    let folder_state = match workspace_db.as_ref() {
        Some(db) => match db.get_folder_view_state(normalized) {
            Ok(found) => found.unwrap_or_default(),
            Err(error) => {
                tracing::warn!(path = %normalized, %error, "failed to read folder_view state from WorkspaceDb");
                FolderViewState::default()
            }
        },
        None => FolderViewState::default(),
    };
    let subfolder_states = match workspace_db.as_ref() {
        Some(db) => match db.load_subfolder_view_states(normalized) {
            Ok(states) => states,
            Err(error) => {
                tracing::warn!(path = %normalized, %error, "failed to load subfolder folder_view states from WorkspaceDb");
                HashMap::new()
            }
        },
        None => HashMap::new(),
    };

    let session = state.session()?;
    let vault = session.vault.read();
    let key = FolderCacheKey {
        token: session.token.clone(),
        vault_root: vault_root.to_string_lossy().into_owned(),
        folder: normalized.to_string(),
        search: search.map(str::to_string),
        state: folder_state.clone(),
        subfolder_states_hash: subfolder_states_hash(&subfolder_states),
        revision: vault.graph_revision(),
    };
    let cache = folder_evaluation_cache();
    {
        let guard = cache.lock();
        if let Some((_, full)) = guard.entries.iter().find(|(k, _)| k == &key) {
            return Ok(slice_folder_view_window(full, offset, count));
        }
    }
    // Cache miss: evaluate the whole folder once, slice this page out of
    // it, and keep the full list for the following pages.
    let full = evaluate_folder_view(
        &vault,
        Some(vault_root),
        normalized,
        &folder_state,
        &subfolder_states,
        search,
        0,
        usize::MAX,
    );
    let window = slice_folder_view_window(&full, offset, count);
    {
        let mut guard = cache.lock();
        guard.entries.retain(|(k, _)| k != &key);
        if guard.entries.len() >= MAX_FOLDER_CACHE_ENTRIES {
            guard.entries.pop_front();
        }
        guard.entries.push_back((key, Arc::new(full)));
    }
    Ok(window)
}

/// Evaluate one `(offset, count)` window of a folder with its persisted state.
pub fn run_folder_view_window(
    args: RunFolderViewWindowArgs,
    state: &AppState,
) -> AppResult<FolderViewResult> {
    let (normalized, vault_root) = validate_folder_path(&args.path, state)?;
    evaluate_window(
        state,
        &vault_root,
        &normalized,
        args.search.as_deref(),
        args.offset as usize,
        args.count as usize,
    )
}

/// Patch a folder's persisted state in `WorkspaceDb` (writing no vault file)
/// and return the resulting window.
pub fn patch_folder_view(
    args: PatchFolderViewArgs,
    state: &AppState,
) -> AppResult<FolderViewResult> {
    let _session = state.session()?;
    let (normalized, vault_root) = validate_folder_path(&args.path, state)?;
    let offset = args.offset.unwrap_or(0);
    let count = args.count.unwrap_or(DEFAULT_COUNT);
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?;
    db.patch_folder_view_state(&FolderViewStatePatch {
        path: normalized.clone(),
        layout: args.layout,
        sort: args.sort,
        folders_first: args.folders_first,
        manual_order: args.manual_order,
    })?;
    evaluate_window(
        state,
        &vault_root,
        &normalized,
        args.search.as_deref(),
        offset as usize,
        count as usize,
    )
}

/// Clear a folder's persisted state and return the resulting default window.
pub fn reset_folder_view(
    args: ResetFolderViewArgs,
    state: &AppState,
) -> AppResult<FolderViewResult> {
    let _session = state.session()?;
    let (normalized, vault_root) = validate_folder_path(&args.path, state)?;
    let offset = args.offset.unwrap_or(0);
    let count = args.count.unwrap_or(DEFAULT_COUNT);
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?;
    db.reset_folder_view_state(&normalized)?;
    evaluate_window(
        state,
        &vault_root,
        &normalized,
        args.search.as_deref(),
        offset as usize,
        count as usize,
    )
}
