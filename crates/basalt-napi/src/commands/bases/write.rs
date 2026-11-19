use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
    host::State,
};
use serde::Serialize;

use super::resolve_base_path;
use crate::commands::common::{
    atomic_write_file, canonical_vault_path, register_self_writes, relative_vault_path,
    rollback_self_write,
};

#[derive(Debug, Serialize)]
pub struct SaveBaseResult {
    pub path: String,
    pub saved: bool,
}

/// Validate a `.base` document, then write the **raw source** unchanged.
///
/// Parsing is validation only: the serializer is deliberately not used, so
/// unknown keys, key order, quoting, and comments round-trip byte-for-byte.
/// The write follows the ADR-063 choke point: self-write marker, atomic disk
/// write with rollback on failure, then asset-index refresh. No search-index
/// write: `.base` files are not searchable.
pub fn save_base(path: String, content: String, state: State<AppState>) -> AppResult<SaveBaseResult> {
    basalt_bases::BaseConfig::parse(&content)
        .map_err(|error| AppError::Validation(error.to_string()))?;

    let abs = resolve_base_path(&path, &state)?;
    let vault_root = canonical_vault_path(&state)?;
    let relative_path = relative_vault_path(&abs, &vault_root)?;

    register_self_writes(&state, std::slice::from_ref(&abs));
    if let Err(error) = atomic_write_file(&abs, &content) {
        rollback_self_write(&state, &abs);
        return Err(AppError::Io(format!("failed to write base file: {error}")));
    }

    if let Some(info) = basalt_vault::build_asset_info(&abs, &vault_root) {
        let session = state.session()?;
        session.vault.write().upsert_asset(info);
    }

    Ok(SaveBaseResult {
        path: relative_path,
        saved: true,
    })
}
