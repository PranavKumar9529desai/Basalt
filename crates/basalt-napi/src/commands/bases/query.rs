use std::collections::HashMap;

use crate::{
    app_state::AppState,
    commands::common::ensure_inside_vault,
    error::{AppError, AppResult},
};

use super::{
    query_cached_window, resolve_base_path, save_base, to_app_error, validate_folder_path,
};

/// Run a Base query in Rust and return one page (plus honest totals).
pub fn run_base(
    path: String,
    view: Option<String>,
    page: Option<usize>,
    page_size: Option<usize>,
    search: Option<String>,
    state: &AppState,
) -> AppResult<basalt_bases::BaseResult> {
    if let Some(folder_path) = path.strip_prefix("folder://") {
        return run_folder_base(
            folder_path.to_string(),
            view,
            page,
            page_size,
            search,
            state,
        );
    }
    let abs = resolve_base_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))?;
    let session = state.session()?;
    let vault = session.vault.read();
    let requested_size = page_size.unwrap_or(0);
    let effective_size = if requested_size == 0 {
        basalt_bases::DEFAULT_PAGE_LIMIT
    } else {
        requested_size.min(basalt_bases::MAX_PAGE_LIMIT)
    };
    let offset = page.unwrap_or(0).saturating_mul(effective_size);
    let result = query_cached_window(
        &session.token,
        &vault,
        &path,
        &content,
        view.as_deref(),
        search.as_deref(),
        offset,
        effective_size,
    )?;
    drop(vault);
    persist_migrated_view_manual_order(&path, &result, state);
    Ok(result)
}

/// Run a Base query with continuous `(offset, count)` viewport windowing and no
/// 200/500-row page cap.
pub fn run_base_window(
    path: String,
    view: Option<String>,
    offset: usize,
    count: usize,
    search: Option<String>,
    state: &AppState,
) -> AppResult<basalt_bases::BaseResult> {
    if let Some(folder_path) = path.strip_prefix("folder://") {
        return run_folder_base_window_inner(
            folder_path.to_string(),
            view,
            offset,
            count,
            search,
            state,
        );
    }
    let abs = resolve_base_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))?;
    let session = state.session()?;
    let vault = session.vault.read();
    let result = query_cached_window(
        &session.token,
        &vault,
        &path,
        &content,
        view.as_deref(),
        search.as_deref(),
        offset,
        count,
    )?;
    drop(vault);
    persist_migrated_view_manual_order(&path, &result, state);
    Ok(result)
}

/// Evaluate a virtual or `<folderName>.base`-backed folder base without writing
/// any file to disk.
pub fn run_folder_base(
    folder_path: String,
    view: Option<String>,
    page: Option<usize>,
    page_size: Option<usize>,
    search: Option<String>,
    state: &AppState,
) -> AppResult<basalt_bases::BaseResult> {
    run_folder_base_impl(
        folder_path,
        view,
        page.unwrap_or(0),
        page_size.unwrap_or(0),
        false,
        search,
        state,
    )
}

fn run_folder_base_window_inner(
    folder_path: String,
    view: Option<String>,
    offset: usize,
    count: usize,
    search: Option<String>,
    state: &AppState,
) -> AppResult<basalt_bases::BaseResult> {
    run_folder_base_impl(folder_path, view, offset, count, true, search, state)
}

fn run_folder_base_impl(
    folder_path: String,
    view: Option<String>,
    offset_or_page: usize,
    count_or_page_size: usize,
    is_window: bool,
    search: Option<String>,
    state: &AppState,
) -> AppResult<basalt_bases::BaseResult> {
    let (normalized, vault_root, folder_abs) = validate_folder_path(&folder_path, state)?;
    if !folder_abs.is_dir() {
        return Err(AppError::Validation(format!(
            "folder not found: {normalized}"
        )));
    }

    let self_base_rel = basalt_bases::folder_base_path(&normalized);
    let (source, backing_base_path) = match &self_base_rel {
        Some(rel) => {
            let base_abs = basalt_types::VaultPath::new(rel)
                .map_err(|e| AppError::Validation(format!("invalid base path: {e}")))?
                .to_fs_path(&vault_root);
            if base_abs.is_file() {
                ensure_inside_vault(&base_abs, &vault_root)?;
                let content = std::fs::read_to_string(&base_abs)
                    .map_err(|e| AppError::Io(format!("failed to read base file: {e}")))?;
                (Some(content), Some(rel.clone()))
            } else {
                (None, None)
            }
        }
        None => (None, None),
    };

    let workspace_db = state.current_workspace_db();
    // When `<folderName>.base` exists on disk it is authoritative; bypass any stale `WorkspaceDb` overrides.
    let folder_state = if backing_base_path.is_some() {
        None
    } else if let Some(db) = workspace_db.as_ref() {
        match db.get_folder_base_state(&normalized) {
            Ok(found) => found,
            Err(error) => {
                tracing::warn!(path = %normalized, %error, "failed to read folder_base state from WorkspaceDb");
                None
            }
        }
    } else {
        None
    };
    let subfolder_states = if let Some(db) = workspace_db.as_ref() {
        match db.load_subfolder_base_states(&normalized) {
            Ok(states) => states,
            Err(error) => {
                tracing::warn!(path = %normalized, %error, "failed to load subfolder_base states from WorkspaceDb");
                HashMap::new()
            }
        }
    } else {
        HashMap::new()
    };

    let session = state.session()?;
    let vault = session.vault.read();
    let eval = if is_window {
        basalt_bases::run_folder_base_window(
            &vault,
            Some(&vault_root),
            &normalized,
            source.as_deref(),
            self_base_rel.as_deref(),
            backing_base_path.as_deref(),
            view.as_deref(),
            offset_or_page,
            count_or_page_size,
            search.as_deref(),
            folder_state.as_ref(),
            &subfolder_states,
        )
    } else {
        basalt_bases::run_folder_base_with_state(
            &vault,
            Some(&vault_root),
            &normalized,
            source.as_deref(),
            self_base_rel.as_deref(),
            backing_base_path.as_deref(),
            view.as_deref(),
            offset_or_page,
            count_or_page_size,
            search.as_deref(),
            folder_state.as_ref(),
            &subfolder_states,
        )
    }
    .map_err(to_app_error)?;
    drop(vault);

    if let Some(migrated) = eval.migrated_manual_order {
        if let Some(db) = workspace_db {
            if let Err(error) =
                db.patch_folder_base_state(&crate::workspace::FolderBaseStatePatch {
                    path: normalized.clone(),
                    manual_order: Some(Some(migrated)),
                    ..Default::default()
                })
            {
                tracing::warn!(path = %normalized, %error, "failed to persist migrated folder manual_order to WorkspaceDb");
            }
        }
    }

    if let Some(backing) = &backing_base_path {
        persist_migrated_view_manual_order(backing, &eval.result, state);
    }

    Ok(eval.result)
}

/// Persist a view's migrated `manualOrder` (row keys) into its data-bag in the
/// `.base` file, so the legacy-to-row-key migration runs once instead of on
/// every query. Best-effort like the folder-state write-back above: a failure
/// warns and the query result (already carrying the migrated order) stands.
fn persist_migrated_view_manual_order(
    path: &str,
    result: &basalt_bases::BaseResult,
    state: &AppState,
) {
    let Some(migrated) = result.manual_order.as_ref() else {
        return;
    };
    let Some(raw) = result
        .view_data
        .get("manualOrder")
        .and_then(|value| value.as_sequence())
    else {
        return;
    };
    let Some(raw): Option<Vec<String>> = raw
        .iter()
        .map(|item| item.as_str().map(str::to_string))
        .collect()
    else {
        return;
    };
    if raw == *migrated {
        return;
    }
    let patch: basalt_bases::BaseConfigPatch = match serde_json::from_value(serde_json::json!({
        "view": result.view,
        "view_data": { "manualOrder": migrated },
    })) {
        Ok(patch) => patch,
        Err(error) => {
            tracing::warn!(path, %error, "failed to build migrated manual_order patch");
            return;
        }
    };
    let abs = match resolve_base_path(path, state) {
        Ok(abs) => abs,
        Err(error) => {
            tracing::warn!(path, %error, "failed to resolve base for manual_order write-back");
            return;
        }
    };
    let content = match std::fs::read_to_string(&abs) {
        Ok(content) => content,
        Err(error) => {
            tracing::warn!(path, %error, "failed to read base for manual_order write-back");
            return;
        }
    };
    let written = match basalt_bases::BaseConfig::parse(&content).and_then(|c| c.patch(&patch)) {
        Ok(written) => written,
        Err(error) => {
            tracing::warn!(path, %error, "failed to patch migrated manual_order into base");
            return;
        }
    };
    if let Err(error) = save_base(path.to_string(), written, state) {
        tracing::warn!(path, %error, "failed to persist migrated view manual_order");
    }
}
