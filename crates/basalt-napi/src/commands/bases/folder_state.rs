use basalt_bases::{normalize_folder_path, render_folder_base_yaml, FolderBaseState};

use crate::{
    app_state::AppState,
    commands::{
        args::SuccessResult,
        common::{
            canonical_vault_path, ensure_inside_vault, first_available_untitled_name,
        },
    },
    error::{AppError, AppResult},
    workspace::FolderBaseStatePatch,
};

use super::{save_base, to_app_error, SaveBaseResult};

fn validate_folder_path(raw: &str, state: &AppState) -> AppResult<String> {
    let normalized = normalize_folder_path(raw);
    let vault_root = canonical_vault_path(state)?;
    if !normalized.is_empty() {
        let vp = basalt_types::VaultPath::new(&normalized)
            .map_err(|e| AppError::Validation(format!("invalid folder path: {e}")))?;
        let abs = vp.to_fs_path(&vault_root);
        ensure_inside_vault(&abs, &vault_root)?;
    }
    Ok(normalized)
}

/// Patch persisted `folder base` state in `WorkspaceDb` without creating any `.base` file.
pub fn patch_folder_base(
    mut patch: FolderBaseStatePatch,
    state: &AppState,
) -> AppResult<FolderBaseState> {
    let _session = state.session()?;
    let normalized = validate_folder_path(&patch.path, state)?;
    if let Some(Some(view_type)) = &patch.view_type {
        if !matches!(
            view_type.to_ascii_lowercase().as_str(),
            "cards" | "list" | "table" | "kanban"
        ) {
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
    let normalized = validate_folder_path(&path, state)?;
    let db = state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))?;
    db.reset_folder_base_state(&normalized)?;
    Ok(SuccessResult { success: true })
}

/// Explicitly export a `folder base` to an Obsidian-compatible `.base` file (`Save as .base`).
pub fn save_folder_as_base(path: String, state: &AppState) -> AppResult<SaveBaseResult> {
    let normalized = validate_folder_path(&path, state)?;
    let vault_root = canonical_vault_path(state)?;
    let folder_abs = if normalized.is_empty() {
        vault_root.clone()
    } else {
        basalt_types::VaultPath::new(&normalized)
            .map_err(|e| AppError::Validation(format!("invalid folder path: {e}")))?
            .to_fs_path(&vault_root)
    };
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

    let saved_state = state
        .current_workspace_db()
        .and_then(|db| db.get_folder_base_state(&normalized).ok().flatten())
        .unwrap_or_default();

    let yaml = render_folder_base_yaml(&normalized, &saved_state).map_err(to_app_error)?;
    save_base(target_rel, yaml, state)
}
