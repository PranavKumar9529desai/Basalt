use crate::{
    app_state::AppState,
    commands::common::{canonical_vault_path, ensure_inside_vault},
    error::{AppError, AppResult},
};

use super::{resolve_base_path, to_app_error};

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
    basalt_bases::run_base_with_search(
        &vault,
        &content,
        view.as_deref(),
        Some(&path),
        page.unwrap_or(0),
        page_size.unwrap_or(0),
        search.as_deref(),
    )
    .map_err(to_app_error)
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
    let normalized = basalt_bases::normalize_folder_path(&folder_path);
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

    let folder_state = state
        .current_workspace_db()
        .and_then(|db| db.get_folder_base_state(&normalized).ok().flatten());
    let subfolder_states = state
        .current_workspace_db()
        .and_then(|db| db.load_subfolder_base_states(&normalized).ok())
        .unwrap_or_default();

    let session = state.session()?;
    let vault = session.vault.read();
    let eval = basalt_bases::run_folder_base_with_state(
        &vault,
        Some(&vault_root),
        &normalized,
        source.as_deref(),
        self_base_rel.as_deref(),
        backing_base_path.as_deref(),
        view.as_deref(),
        page.unwrap_or(0),
        page_size.unwrap_or(0),
        search.as_deref(),
        folder_state.as_ref(),
        &subfolder_states,
    )
    .map_err(to_app_error)?;
    drop(vault);

    if let Some(pruned) = eval.pruned_manual_order {
        if let Some(db) = state.current_workspace_db() {
            let _ = db.patch_folder_base_state(&crate::workspace::FolderBaseStatePatch {
                path: normalized,
                manual_order: Some(Some(pruned)),
                ..Default::default()
            });
        }
    }

    Ok(eval.result)
}
