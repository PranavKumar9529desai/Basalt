//! Vault-scoped settings — Tier 2 of the settings model (ADR-030 §6, ADR-083).
//!
//! Lives in `WorkspaceDb` rather than a JSON sidecar so per-vault state has one
//! durability model (ADR-056). Keys are the same setting names as the app tier
//! (`config.json`); values are JSON. Writes are single-key transactions — never
//! a whole-map replace — so a snapshot save cannot clobber them.

use std::collections::HashMap;

use basalt_types::settings::{
    SettingScope, SettingsMigrationConflict, SettingsMigrationReport, SettingsSchema,
};
use redb::ReadableTable;
use serde_json::Value;

use super::{WorkspaceDb, WorkspaceDbError, VAULT_SETTINGS_TABLE};
use crate::app_state::AppState;
use crate::core::config::AppConfig;

#[derive(Debug, thiserror::Error)]
pub enum VaultSettingsError {
    #[error("vault database error: {0}")]
    Storage(String),
    #[error("vault settings serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("settings config persistence error: {0}")]
    Config(String),
}

impl From<WorkspaceDbError> for VaultSettingsError {
    fn from(error: WorkspaceDbError) -> Self {
        match error {
            WorkspaceDbError::Serialization(e) => VaultSettingsError::Serialization(e),
            other => VaultSettingsError::Storage(other.to_string()),
        }
    }
}

impl WorkspaceDb {
    /// Read every vault-scoped setting without running scope migration.
    pub fn load_vault_settings_raw(
        &self,
    ) -> Result<HashMap<String, Value>, VaultSettingsError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(VAULT_SETTINGS_TABLE)
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
        let mut settings = HashMap::new();
        for entry in table
            .iter()
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?
        {
            let (key, value) =
                entry.map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
            match serde_json::from_slice(value.value()) {
                Ok(decoded) => {
                    settings.insert(key.value().to_owned(), decoded);
                }
                Err(error) => {
                    eprintln!(
                        "[vault_settings] key {:?} is malformed and ignored: {error}",
                        key.value()
                    );
                }
            }
        }
        Ok(settings)
    }

    /// Read every vault-scoped setting. A malformed value is skipped with a
    /// warning, matching the defensive parse the rest of the settings path
    /// applies — one bad key must not blank out the vault tier.
    ///
    /// Opening a vault also heals the safe direction of the scope migration:
    /// values persisted in app `config.json` for a vault-scoped key move into
    /// this vault's table. The reverse direction (a vault value for an
    /// app-scoped key) moves on `migrate_settings_scopes` / the next write so
    /// a boot-time config snapshot cannot go stale mid-session.
    pub fn load_vault_settings(&self) -> Result<HashMap<String, Value>, VaultSettingsError> {
        let mut settings = self.load_vault_settings_raw()?;
        let state = crate::get_state();
        let needs_app_to_vault_migration = {
            let config = state.config.read();
            config.settings.keys().any(|key| {
                SettingsSchema::scope_of(key) == Some(SettingScope::Vault)
            })
        };
        if needs_app_to_vault_migration {
            match self.migrate_settings_scopes_inner(
                state,
                |config| crate::core::config::persist_config(state, config),
                false,
            ) {
                Ok(report) if report.changed() => {
                    settings = self.load_vault_settings_raw()?;
                }
                Ok(_) => {}
                Err(error) => {
                    eprintln!("[vault_settings] scope migration failed: {error}");
                }
            }
        }
        Ok(settings)
    }

    /// Write one vault-scoped setting.
    pub fn set_vault_setting(&self, key: &str, value: &Value) -> Result<(), VaultSettingsError> {
        self.set_vault_settings(&HashMap::from([(key.to_owned(), value.clone())]))
    }

    /// Commit a set of imported settings in one redb transaction.
    pub fn set_vault_settings(
        &self,
        settings: &HashMap<String, Value>,
    ) -> Result<(), VaultSettingsError> {
        self.apply_vault_settings_patch(settings, &[])
    }

    /// Revert imported vault settings in one redb transaction.
    pub fn remove_vault_settings(&self, keys: &[String]) -> Result<(), VaultSettingsError> {
        self.apply_vault_settings_patch(&HashMap::new(), keys)
    }

    /// Apply a set of writes and removals in one redb transaction.
    pub fn apply_vault_settings_patch(
        &self,
        settings: &HashMap<String, Value>,
        removed_keys: &[String],
    ) -> Result<(), VaultSettingsError> {
        let encoded: Vec<(String, Vec<u8>)> = settings
            .iter()
            .map(|(key, value)| Ok((key.clone(), serde_json::to_vec(value)?)))
            .collect::<Result<_, serde_json::Error>>()?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(VAULT_SETTINGS_TABLE)
                .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
            for (key, value) in &encoded {
                table
                    .insert(key.as_str(), value.as_slice())
                    .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
            }
            for key in removed_keys {
                table
                    .remove(key.as_str())
                    .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
            }
        }
        write_txn
            .commit()
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
        Ok(())
    }

    /// Losslessly migrate settings persisted in the wrong tier to the tier the
    /// canonical schema declares. Deterministic conflict policy: the current
    /// effective value (vault overlay wins over app, matching
    /// `DEFAULTS ⊕ app ⊕ vault`) is kept, written to the declared tier, every
    /// conflicting key is reported, and the stale wrong-tier copy is removed.
    /// Unknown/internal keys (for example `enabled_snippets`) are preserved.
    pub fn migrate_settings_scopes(
        &self,
        state: &AppState,
        save_config: impl FnMut(&AppConfig) -> Result<(), String>,
    ) -> Result<SettingsMigrationReport, VaultSettingsError> {
        self.migrate_settings_scopes_inner(state, save_config, true)
    }

    fn migrate_settings_scopes_inner(
        &self,
        state: &AppState,
        mut save_config: impl FnMut(&AppConfig) -> Result<(), String>,
        migrate_vault_to_app: bool,
    ) -> Result<SettingsMigrationReport, VaultSettingsError> {
        let previous_config = state.config.read().clone();
        let app_settings = previous_config.settings.clone();
        let vault_settings = self.load_vault_settings_raw()?;
        let mut next_config = previous_config.clone();
        let mut vault_set = HashMap::new();
        let mut vault_remove = Vec::new();
        let mut report = SettingsMigrationReport::default();

        for entry in SettingsSchema::ENTRIES {
            let key = entry.key;
            let app_value = app_settings.get(key).cloned();
            let vault_value = vault_settings.get(key).cloned();
            if let (Some(app), Some(vault)) = (app_value.as_ref(), vault_value.as_ref()) {
                if app != vault {
                    report.conflicts.push(SettingsMigrationConflict {
                        key: key.to_owned(),
                        declared_scope: entry.scope,
                        app_value: app.clone(),
                        vault_value: vault.clone(),
                        kept_value: vault.clone(),
                    });
                }
            }
            match entry.scope {
                SettingScope::App => {
                    let Some(vault) = vault_value else {
                        continue;
                    };
                    if !migrate_vault_to_app {
                        continue;
                    }
                    if app_value.as_ref() != Some(&vault) {
                        next_config.settings.insert(key.to_owned(), vault);
                        report.moved_to_app.push(key.to_owned());
                    }
                    vault_remove.push(key.to_owned());
                    report.removed_stale.push(key.to_owned());
                }
                SettingScope::Vault => {
                    let Some(app) = app_value else {
                        continue;
                    };
                    if vault_value.is_none() {
                        vault_set.insert(key.to_owned(), app);
                        report.moved_to_vault.push(key.to_owned());
                    }
                    next_config.settings.remove(key);
                    report.removed_stale.push(key.to_owned());
                }
            }
        }

        let config_changed = next_config.settings != previous_config.settings;
        if config_changed {
            save_config(&next_config).map_err(VaultSettingsError::Config)?;
        }
        if !vault_set.is_empty() || !vault_remove.is_empty() {
            if let Err(error) = self.apply_vault_settings_patch(&vault_set, &vault_remove) {
                if config_changed {
                    if let Err(rollback) = save_config(&previous_config) {
                        return Err(VaultSettingsError::Storage(format!(
                            "{error}; config rollback failed: {rollback}"
                        )));
                    }
                }
                return Err(error);
            }
        }
        Ok(report)
    }
}

#[cfg(test)]
mod tests {
    use super::super::WorkspaceDb;
    use serde_json::json;
    use std::path::Path;

    fn open(dir: &Path) -> WorkspaceDb {
        WorkspaceDb::open_or_create(&dir.join("workspace.redb")).expect("open workspace db")
    }

    #[test]
    fn set_and_load_round_trip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = open(dir.path());
        db.set_vault_setting("attachmentFolder", &json!("assets"))
            .expect("set");
        db.set_vault_setting("tabSize", &json!("2")).expect("set");

        let settings = db.load_vault_settings().expect("load");
        assert_eq!(settings.get("attachmentFolder"), Some(&json!("assets")));
        assert_eq!(settings.get("tabSize"), Some(&json!("2")));
        assert_eq!(settings.len(), 2);
    }

    #[test]
    fn remove_restores_absence() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = open(dir.path());
        db.set_vault_setting("templateFolder", &json!("Templates"))
            .expect("set");
        db.remove_vault_settings(&["templateFolder".to_owned()])
            .expect("remove");
        assert!(db.load_vault_settings().expect("load").is_empty());
    }

    #[test]
    fn v1_database_migrates_in_place() {
        // A v1 database (written before `vault_settings` existed) must open,
        // gain the table, and keep its data — not be rejected.
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        {
            let db = WorkspaceDb::open_or_create(&path).expect("open");
            db.set_vault_setting("dailyNotesFolder", &json!("Daily"))
                .expect("set");
            // Downgrade the recorded version to simulate a pre-v2 database.
            let txn = db.db.begin_write().expect("txn");
            {
                let mut meta = txn.open_table(super::super::META_TABLE).expect("meta");
                meta.insert("version", 1u64).expect("insert");
            }
            txn.commit().expect("commit");
        }
        let reopened = WorkspaceDb::open_or_create(&path).expect("reopen migrates");
        let settings = reopened
            .load_vault_settings()
            .expect("load after migration");
        assert_eq!(settings.get("dailyNotesFolder"), Some(&json!("Daily")));
    }

    #[test]
    fn malformed_value_is_skipped_not_fatal() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = open(dir.path());
        db.set_vault_setting("good", &json!(true)).expect("set");
        {
            let txn = db.db.begin_write().expect("txn");
            {
                let mut table = txn
                    .open_table(super::super::VAULT_SETTINGS_TABLE)
                    .expect("table");
                table
                    .insert("bad", b"\xff\xfe not json".as_slice())
                    .expect("insert");
            }
            txn.commit().expect("commit");
        }
        let settings = db.load_vault_settings().expect("load skips malformed");
        assert_eq!(settings.get("good"), Some(&json!(true)));
        assert!(!settings.contains_key("bad"));
    }
}
