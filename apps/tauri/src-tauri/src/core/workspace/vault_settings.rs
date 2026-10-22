//! Vault-scoped settings — Tier 2 of the settings model (ADR-030 §6, ADR-083).
//!
//! Lives in `WorkspaceDb` rather than a JSON sidecar so per-vault state has one
//! durability model (ADR-056). Keys are the same setting names as the app tier
//! (`config.json`); values are JSON. Writes are single-key transactions — never
//! a whole-map replace — so a snapshot save cannot clobber them.

use redb::ReadableTable;
use serde_json::Value;

use super::{WorkspaceDb, WorkspaceDbError, VAULT_SETTINGS_TABLE};

#[derive(Debug, thiserror::Error)]
pub enum VaultSettingsError {
    #[error("vault database error: {0}")]
    Storage(String),
    #[error("vault settings serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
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
    /// Read every vault-scoped setting. A malformed value is skipped with a
    /// warning, matching the defensive parse the rest of the settings path
    /// applies — one bad key must not blank out the vault tier.
    pub fn load_vault_settings(
        &self,
    ) -> Result<std::collections::HashMap<String, Value>, VaultSettingsError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(VAULT_SETTINGS_TABLE)
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
        let mut settings = std::collections::HashMap::new();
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

    /// Write one vault-scoped setting.
    pub fn set_vault_setting(&self, key: &str, value: &Value) -> Result<(), VaultSettingsError> {
        self.set_vault_settings(&std::collections::HashMap::from([(key.to_owned(), value.clone())]))
    }

    /// Commit a set of imported settings in one redb transaction.
    pub fn set_vault_settings(
        &self,
        settings: &std::collections::HashMap<String, Value>,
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
        }
        write_txn
            .commit()
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
        Ok(())
    }

    /// Remove one vault-scoped setting (revert path: absence means default).
    pub fn remove_vault_setting(&self, key: &str) -> Result<(), VaultSettingsError> {
        self.remove_vault_settings(&[key.to_owned()])
    }

    /// Revert imported vault settings in one redb transaction.
    pub fn remove_vault_settings(&self, keys: &[String]) -> Result<(), VaultSettingsError> {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(VAULT_SETTINGS_TABLE)
                .map_err(|error| VaultSettingsError::Storage(error.to_string()))?;
            for key in keys {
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
        db.remove_vault_setting("templateFolder").expect("remove");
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
        let settings = reopened.load_vault_settings().expect("load after migration");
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
                table.insert("bad", b"\xff\xfe not json".as_slice()).expect("insert");
            }
            txn.commit().expect("commit");
        }
        let settings = db.load_vault_settings().expect("load skips malformed");
        assert_eq!(settings.get("good"), Some(&json!(true)));
        assert!(!settings.contains_key("bad"));
    }
}
