use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};
use serde::Serialize;

use super::resolve_base_path;
use crate::commands::common::{
    atomic_write_file, canonical_vault_path, register_self_writes, relative_vault_path,
    rollback_self_write,
};

#[derive(Debug, Serialize, ts_rs::TS)]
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
pub fn save_base(path: String, content: String, state: &AppState) -> AppResult<SaveBaseResult> {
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

    if let Err(error) = crate::commands::recovery::capture_recovery_version(
        state,
        &relative_path,
        &content,
        crate::commands::recovery::REASON_EDITED,
    ) {
        eprintln!("[recovery] failed to capture {relative_path}: {error}");
    }

    Ok(SaveBaseResult {
        path: relative_path,
        saved: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;

    #[test]
    fn save_base_captures_recovery_version() {
        let (root, state) = temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        let yaml = "views:\n  - name: Grid\n    type: table\n";
        std::fs::write(root.join("tasks.base"), yaml).unwrap();

        save_base("tasks.base".to_string(), yaml.to_string(), &state).unwrap();

        let db = state.current_workspace_db().unwrap();
        let versions = db.list_recovery_versions("tasks.base").unwrap();
        assert_eq!(versions.len(), 1);
        assert_eq!(
            db.get_recovery_version("tasks.base", versions[0].timestamp)
                .unwrap()
                .as_deref(),
            Some(yaml)
        );
    }
}
