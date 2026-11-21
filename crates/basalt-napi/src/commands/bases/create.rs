use std::path::PathBuf;

use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
    host::State,
};
use serde::Serialize;

use super::DEFAULT_BASE;
use crate::commands::common::{
    atomic_write_file, canonical_vault_path, first_available_untitled_name, register_self_writes,
    relative_vault_path, resolve_parent_dir, rollback_self_write,
};

#[derive(Serialize)]
pub struct CreateBaseResult {
    /// Vault-relative path of the newly created file.
    pub path: String,
    pub name: String,
}

/// Create a new untitled `.base` with a single default table view.
pub fn create_base(parent: Option<String>, state: State<AppState>) -> AppResult<CreateBaseResult> {
    let vault_root = canonical_vault_path(&state)?;
    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;
    let name = first_available_untitled_name(&parent_dir, |dir, name| {
        Ok(dir.join(format!("{name}.base")).exists())
    })?;
    let file_path = parent_dir.join(format!("{name}.base"));

    if !parent_dir.exists() {
        std::fs::create_dir_all(&parent_dir)
            .map_err(|e| AppError::Io(format!("failed to create directory: {e}")))?;
    }

    register_self_writes(&state, std::slice::from_ref(&file_path));
    if let Err(error) = atomic_write_file(&file_path, DEFAULT_BASE) {
        rollback_self_write(&state, &file_path);
        return Err(AppError::Io(format!("failed to write base file: {error}")));
    }

    let abs_path: PathBuf = basalt_types::path_utils::canonicalize(&file_path)
        .map_err(|e| AppError::Io(format!("canonicalize failed: {e}")))?;
    let path = relative_vault_path(&abs_path, &vault_root)?;

    if let Some(info) = basalt_vault::build_asset_info(&abs_path, &vault_root) {
        let session = state.session()?;
        session.vault.write().upsert_asset(info);
    }

    Ok(CreateBaseResult { path, name })
}
