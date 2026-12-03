use basalt_bases::{
    is_supported_view_type, render_folder_base_yaml, FolderBaseState,
};

use crate::{
    app_state::AppState,
    commands::{args::SuccessResult, common::first_available_untitled_name},
    error::{AppError, AppResult},
    workspace::FolderBaseStatePatch,
};

use super::{save_base, to_app_error, validate_folder_path, SaveBaseResult};

/// Patch persisted `folder base` state in `WorkspaceDb` without creating any `.base` file.
pub fn patch_folder_base(
    mut patch: FolderBaseStatePatch,
    state: &AppState,
) -> AppResult<FolderBaseState> {
    let _session = state.session()?;
    let (normalized, _, _) = validate_folder_path(&patch.path, state)?;
    if let Some(Some(view_type)) = &patch.view_type {
        if !is_supported_view_type(view_type) {
            return Err(AppError::Validation(format!(
                "unsupported folder view type: {view_type}"
            )));
        }
    }
    patch.path = normalized;
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?;
    db.patch_folder_base_state(&patch).map_err(AppError::from)
}

/// Clear a folder's `WorkspaceDb` customization row (`Reset to default`).
pub fn reset_folder_base(path: String, state: &AppState) -> AppResult<SuccessResult> {
    let _session = state.session()?;
    let (normalized, _, _) = validate_folder_path(&path, state)?;
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?;
    db.reset_folder_base_state(&normalized)?;
    Ok(SuccessResult { success: true })
}

/// Explicitly export a `folder base` to an Obsidian-compatible `.base` file (`Save as .base`).
pub fn save_folder_as_base(path: String, state: &AppState) -> AppResult<SaveBaseResult> {
    let (normalized, vault_root, folder_abs) = validate_folder_path(&path, state)?;
    if !folder_abs.is_dir() {
        return Err(AppError::Validation(format!(
            "folder not found: {normalized}"
        )));
    }

    let target_rel = match basalt_bases::folder_base_path(&normalized) {
        Some(rel) => rel,
        None => {
            let name = first_available_untitled_name(&vault_root, |dir, candidate| {
                Ok(dir.join(format!("{candidate}.base")).exists())
            })?;
            format!("{name}.base")
        }
    };

    let saved_state = match state.current_workspace_db() {
        Some(db) => match db.get_folder_base_state(&normalized) {
            Ok(Some(found)) => found,
            Ok(None) => FolderBaseState::default(),
            Err(error) => {
                tracing::warn!(path = %normalized, %error, "failed to read folder base state before export");
                FolderBaseState::default()
            }
        },
        None => FolderBaseState::default(),
    };

    let yaml = render_folder_base_yaml(&normalized, &saved_state).map_err(to_app_error)?;
    let saved = save_base(target_rel, yaml, state)?;
    if let Some(db) = state.current_workspace_db() {
        db.reset_folder_base_state(&normalized)?;
    }
    Ok(saved)
}
