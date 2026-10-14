use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use redb::{Database, ReadableTable, TableDefinition};
use serde_json::Value;
use thiserror::Error;

const WORKSPACE_DB_VERSION: u64 = 1;
const META_TABLE: TableDefinition<&str, u64> = TableDefinition::new("meta");
const VALUES_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_values");
const RECOVERY_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("workspace_recovery");
mod named;
mod paths;
mod recovery;

pub use named::NAMED_WORKSPACES_TABLE;
pub use paths::normalize_workspace_paths;
pub use recovery::{FileRecoveryMeta, FileRecoverySnapshot, FILE_RECOVERY_TABLE};

#[derive(Debug, Error)]
pub enum WorkspaceDbError {
    #[error("workspace database I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("workspace database error: {0}")]
    Storage(String),
    #[error("unsupported workspace database version {0}")]
    UnsupportedVersion(u64),
    #[error("workspace snapshot serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
}

#[derive(Clone)]
pub struct WorkspaceDb {
    db: Arc<Database>,
}

impl WorkspaceDb {
    pub fn open_or_create(path: &Path) -> Result<Self, WorkspaceDbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let db = if path.exists() {
            Database::open(path).map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        } else {
            Database::create(path).map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        };
        let db = Self { db: Arc::new(db) };
        db.initialize_schema()?;
        Ok(db)
    }

    fn initialize_schema(&self) -> Result<(), WorkspaceDbError> {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut meta = write_txn
                .open_table(META_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let version = meta
                .get("version")
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .map(|value| value.value())
                .unwrap_or(WORKSPACE_DB_VERSION);
            if version != WORKSPACE_DB_VERSION {
                return Err(WorkspaceDbError::UnsupportedVersion(version));
            }
            meta.insert("version", WORKSPACE_DB_VERSION)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .open_table(VALUES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn load(&self) -> Result<HashMap<String, Value>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(VALUES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut workspace = HashMap::new();
        let entries = table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for entry in entries {
            let (key, value) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let decoded = serde_json::from_slice(value.value())?;
            workspace.insert(key.value().to_owned(), decoded);
        }
        Ok(workspace)
    }

    pub fn load_recovery(&self) -> Result<Option<HashMap<String, Value>>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let Some(entry) = table
            .get("last_known_good")
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let decoded = serde_json::from_slice(entry.value())?;
        Ok(Some(decoded))
    }

    pub fn load_or_recover(&self) -> Result<HashMap<String, Value>, WorkspaceDbError> {
        match self.load() {
            Ok(workspace) if !workspace.is_empty() => Ok(workspace),
            Ok(workspace) => {
                if let Ok(Some(recovered)) = self.load_recovery() {
                    if !recovered.is_empty() {
                        return Ok(recovered);
                    }
                }
                Ok(workspace)
            }
            Err(load_err) => {
                eprintln!("[workspace] values table error, attempting recovery: {load_err}");
                if let Ok(Some(recovered)) = self.load_recovery() {
                    return Ok(recovered);
                }
                Err(load_err)
            }
        }
    }

    pub fn set(&self, key: &str, value: &Value) -> Result<(), WorkspaceDbError> {
        let encoded = serde_json::to_vec(value)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(VALUES_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(key, encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;

            let mut current = HashMap::new();
            let entries = table
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            for entry in entries {
                let (k, v) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                if let Ok(decoded) = serde_json::from_slice::<Value>(v.value()) {
                    current.insert(k.value().to_owned(), decoded);
                }
            }
            if let Ok(backup) = serde_json::to_vec(&current) {
                let mut recovery = write_txn
                    .open_table(RECOVERY_TABLE)
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                recovery
                    .insert("last_known_good", backup.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn replace(
        &self,
        workspace: &HashMap<String, Value>,
    ) -> Result<(), WorkspaceDbError> {
        let encoded: Vec<(String, Vec<u8>)> = workspace
            .iter()
            .map(|(key, value)| Ok((key.clone(), serde_json::to_vec(value)?)))
            .collect::<Result<_, serde_json::Error>>()?;
        let backup = serde_json::to_vec(workspace)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(VALUES_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let keys: Vec<String> = table
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .map(|entry| {
                    entry
                        .map(|(key, _)| key.value().to_owned())
                        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
                })
                .collect::<Result<_, _>>()?;
            for key in keys {
                table
                    .remove(key.as_str())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            for (key, value) in encoded {
                table
                    .insert(key.as_str(), value.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            let mut recovery = write_txn
                .open_table(RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            recovery
                .insert("last_known_good", backup.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }
    pub fn save_file_recovery_snapshot(
        &self,
        path: &str,
        content: &str,
        reason: &str,
    ) -> Result<u64, WorkspaceDbError> {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let key = format!("{path}:{ts}");
        let record = FileRecoverySnapshot {
            path: path.to_string(),
            timestamp: ts,
            content: content.to_string(),
            reason: reason.to_string(),
        };
        let encoded = serde_json::to_vec(&record)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(key.as_str(), encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(ts)
    }

    pub fn list_file_recovery_snapshots(
        &self,
        path: &str,
    ) -> Result<Vec<FileRecoveryMeta>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let prefix = format!("{path}:");
        let mut list = Vec::new();
        let entries = table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for entry in entries {
            let (key, value) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            if key.value().starts_with(&prefix) {
                if let Ok(rec) = serde_json::from_slice::<FileRecoverySnapshot>(value.value()) {
                    list.push(FileRecoveryMeta {
                        path: rec.path,
                        timestamp: rec.timestamp,
                        size_bytes: rec.content.len(),
                        reason: rec.reason,
                    });
                }
            }
        }
        list.sort_by_key(|a| std::cmp::Reverse(a.timestamp));
        Ok(list)
    }

    pub fn get_file_recovery_snapshot(
        &self,
        path: &str,
        timestamp: u64,
    ) -> Result<Option<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let key = format!("{path}:{timestamp}");
        let Some(entry) = table
            .get(key.as_str())
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let record = serde_json::from_slice::<FileRecoverySnapshot>(entry.value())?;
        Ok(Some(record.content))
    }
    pub(crate) fn list_all_file_recovery_paths(&self) -> Result<Vec<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut paths = std::collections::BTreeSet::new();
        let entries = table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for entry in entries {
            let (key, _) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let key_str = key.value();
            if let Some((path, _)) = key_str.rsplit_once(':') {
                paths.insert(path.to_string());
            }
        }
        Ok(paths.into_iter().collect())
    }

    pub(crate) fn purge_expired_file_recovery_snapshots(
        &self,
        max_age_secs: u64,
    ) -> Result<usize, WorkspaceDbError> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let cutoff = now.saturating_sub(max_age_secs);

        let expired_keys: Vec<String> = {
            let read_txn = self
                .db
                .begin_read()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let table = read_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let entries = table
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let mut keys = Vec::new();
            for entry in entries {
                let (key, _) =
                    entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                let key_str = key.value();
                if let Some((_, ts_str)) = key_str.rsplit_once(':') {
                    if let Ok(ts) = ts_str.parse::<u64>() {
                        if ts <= cutoff {
                            keys.push(key_str.to_string());
                        }
                    }
                }
            }
            keys
        };

        if expired_keys.is_empty() {
            return Ok(0);
        }

        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let count = expired_keys.len();
        {
            let mut table = write_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            for key in expired_keys {
                table
                    .remove(key.as_str())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(count)
    }

    pub fn save_named_workspace(
        &self,
        name: &str,
        value: &Value,
    ) -> Result<(), WorkspaceDbError> {
        let encoded = serde_json::to_vec(value)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(NAMED_WORKSPACES_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(name, encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn load_named_workspace(
        &self,
        name: &str,
    ) -> Result<Option<Value>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let Some(entry) = table
            .get(name)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let decoded = serde_json::from_slice(entry.value())?;
        Ok(Some(decoded))
    }

    pub fn list_named_workspaces(&self) -> Result<Vec<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut list = Vec::new();
        let entries = table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for entry in entries {
            let (key, _) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            list.push(key.value().to_string());
        }
        list.sort();
        Ok(list)
    }

    pub fn delete_named_workspace(&self, name: &str) -> Result<bool, WorkspaceDbError> {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut table = write_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let existed = table
            .remove(name)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            .is_some();
        drop(table);
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(existed)
    }
}


/// Returns the path to the `.basalt/` directory inside a vault root.
fn basalt_dir(vault_path: &str) -> PathBuf {
    Path::new(vault_path).join(".basalt")
}

fn workspace_db_path(vault_path: &str) -> PathBuf {
    basalt_dir(vault_path).join("workspace.redb")
}

fn legacy_workspace_path(vault_path: &str) -> PathBuf {
    basalt_dir(vault_path).join("workspace.json")
}

pub fn open_workspace_db(vault_path: &str) -> Result<WorkspaceDb, WorkspaceDbError> {
    let db = WorkspaceDb::open_or_create(&workspace_db_path(vault_path))?;
    let legacy_path = legacy_workspace_path(vault_path);
    if db.load()?.is_empty() && legacy_path.exists() {
        let legacy = std::fs::read_to_string(legacy_path)?;
        let mut workspace = serde_json::from_str::<HashMap<String, Value>>(&legacy)?;
        let vault_p = Path::new(vault_path);
        for val in workspace.values_mut() {
            normalize_workspace_paths(vault_p, val);
        }
        db.replace(&workspace)?;
    }
    Ok(db)
}

/// Load the per-vault workspace state. The JSON file is read only as a
/// migration fallback; live state is stored in the ACID workspace database.
pub fn load_workspace(vault_path: &str) -> HashMap<String, Value> {
    match open_workspace_db(vault_path).and_then(|db| db.load_or_recover()) {
        Ok(workspace) => workspace,
        Err(error) => {
            eprintln!("failed to load workspace database: {error}");
            let legacy_path = legacy_workspace_path(vault_path);
            if let Ok(contents) = std::fs::read_to_string(&legacy_path) {
                if let Ok(mut legacy) = serde_json::from_str::<HashMap<String, Value>>(&contents) {
                    let vault_p = Path::new(vault_path);
                    for val in legacy.values_mut() {
                        normalize_workspace_paths(vault_p, val);
                    }
                    return legacy;
                }
            }
            HashMap::new()
        }
    }
}

/// Compatibility helper for callers that still persist a complete snapshot.
pub fn save_workspace(vault_path: &str, workspace: &HashMap<String, Value>) {
    let mut normalized = workspace.clone();
    let vault_p = Path::new(vault_path);
    for val in normalized.values_mut() {
        normalize_workspace_paths(vault_p, val);
    }
    match open_workspace_db(vault_path).and_then(|db| db.replace(&normalized)) {
        Ok(()) => {}
        Err(error) => eprintln!("failed to save workspace database: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_values_survive_reopen() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        db.set("tabsWorkspace", &serde_json::json!({"activePaneId": "p1"}))
            .expect("set");
        drop(db);

        let reopened = WorkspaceDb::open_or_create(&path).expect("reopen");
        assert_eq!(
            reopened.load().expect("load")["tabsWorkspace"],
            serde_json::json!({"activePaneId": "p1"})
        );
    }

    #[test]
    fn legacy_json_is_migrated_without_deleting_the_source() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(vault.join(".basalt")).expect("create vault");
        let legacy_path = vault.join(".basalt/workspace.json");
        std::fs::write(&legacy_path, r#"{"tabsWorkspace":{"activePaneId":"p1"}}"#)
            .expect("write legacy");

        let db = open_workspace_db(vault.to_str().expect("utf8")).expect("open");
        assert_eq!(
            db.load().expect("load")["tabsWorkspace"],
            serde_json::json!({"activePaneId": "p1"})
        );
        assert!(legacy_path.exists());
    }

    #[test]
    fn uncommitted_transaction_does_not_expose_partial_snapshot() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        db.set("tabsWorkspace", &serde_json::json!({"activePaneId": "p1"}))
            .expect("set initial");

        // Start an aborted write transaction
        let write_txn = db.db.begin_write().expect("begin write");
        {
            let mut table = write_txn.open_table(VALUES_TABLE).expect("open table");
            table
                .insert("tabsWorkspace", b"{\"activePaneId\":\"corrupted\"}".as_slice())
                .expect("insert");
        }
        drop(write_txn); // Abort/rollback without commit

        let loaded = db.load().expect("load");
        assert_eq!(
            loaded["tabsWorkspace"],
            serde_json::json!({"activePaneId": "p1"})
        );
    }

    #[test]
    fn legacy_json_migration_normalizes_absolute_vault_paths() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("my-vault");
        std::fs::create_dir_all(vault.join(".basalt")).expect("create vault");
        let vault_str = vault.to_str().expect("utf8");

        let note_in_vault = vault.join("notes/daily.md");
        let note_in_vault_str = note_in_vault.to_str().expect("utf8");
        let outside_note = "/other/folder/external.md";

        let legacy_json = serde_json::json!({
            "tabsWorkspace": {
                "activePaneId": "p1",
                "tabs": [
                    {
                        "id": "t1",
                        "path": note_in_vault_str,
                        "history": [note_in_vault_str, outside_note]
                    }
                ]
            }
        });

        let legacy_path = vault.join(".basalt/workspace.json");
        std::fs::write(&legacy_path, serde_json::to_string(&legacy_json).unwrap())
            .expect("write legacy");

        let db = open_workspace_db(vault_str).expect("open");
        let loaded = db.load().expect("load");
        let tab = &loaded["tabsWorkspace"]["tabs"][0];
        assert_eq!(tab["path"], "notes/daily.md");
        assert_eq!(tab["history"][0], "notes/daily.md");
        assert_eq!(tab["history"][1], outside_note);
    }

    #[test]
    fn corrupt_values_table_recovers_from_recovery_table() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        db.set("tabsWorkspace", &serde_json::json!({"activePaneId": "good_state"}))
            .expect("set");

        // Corrupt VALUES_TABLE with non-JSON bytes
        let write_txn = db.db.begin_write().expect("begin write");
        {
            let mut table = write_txn.open_table(VALUES_TABLE).expect("open table");
            table
                .insert("tabsWorkspace", b"this is not valid json".as_slice())
                .expect("corrupt insert");
        }
        write_txn.commit().expect("commit corruption");

        // Direct load() should fail due to invalid JSON
        assert!(db.load().is_err());

        // load_or_recover() recovers the last known good snapshot from RECOVERY_TABLE
        let recovered = db.load_or_recover().expect("load or recover");
        assert_eq!(
            recovered["tabsWorkspace"],
            serde_json::json!({"activePaneId": "good_state"})
        );
    }

    #[test]
    fn corrupt_database_does_not_delete_file_and_falls_back_to_legacy() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(vault.join(".basalt")).expect("create vault");
        let vault_str = vault.to_str().expect("utf8");

        let db_path = vault.join(".basalt/workspace.redb");
        std::fs::write(&db_path, b"garbage data not a redb file").expect("write garbage db");

        let legacy_path = vault.join(".basalt/workspace.json");
        std::fs::write(&legacy_path, r#"{"tabsWorkspace":{"activePaneId":"fallback"}}"#)
            .expect("write legacy");

        let loaded = load_workspace(vault_str);
        assert_eq!(
            loaded["tabsWorkspace"],
            serde_json::json!({"activePaneId": "fallback"})
        );
        // Critical: corrupt database file was NOT silently deleted
        assert!(db_path.exists());
    }

    #[test]
    fn concurrent_saves_produce_valid_snapshots() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let mut handles = Vec::new();
        for i in 0..10 {
            let db_clone = db.clone();
            handles.push(std::thread::spawn(move || {
                let mut map = HashMap::new();
                map.insert(
                    "tabsWorkspace".to_string(),
                    serde_json::json!({"thread": i}),
                );
                db_clone.replace(&map)
            }));
        }

        for handle in handles {
            handle.join().unwrap().expect("thread save");
        }

        let loaded = db.load().expect("load");
        assert!(loaded.contains_key("tabsWorkspace"));
        let val = &loaded["tabsWorkspace"]["thread"];
        assert!(val.is_number());
    }
    #[test]
    fn file_recovery_snapshots_roundtrip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let ts = db
            .save_file_recovery_snapshot("notes/hello.md", "# Hello world\nInitial draft", "autosave")
            .expect("save snapshot");

        let list = db
            .list_file_recovery_snapshots("notes/hello.md")
            .expect("list snapshots");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].path, "notes/hello.md");
        assert_eq!(list[0].reason, "autosave");

        let content = db
            .get_file_recovery_snapshot("notes/hello.md", ts)
            .expect("get snapshot")
            .expect("content exists");
        assert_eq!(content, "# Hello world\nInitial draft");

        // Non-existent timestamp
        assert_eq!(
            db.get_file_recovery_snapshot("notes/hello.md", ts + 9999).unwrap(),
            None
        );
        let paths = db.list_all_file_recovery_paths().expect("list paths");
        assert_eq!(paths, vec!["notes/hello.md"]);

        // Purge with max_age = 0 should remove the snapshot created just now (or with max_age = 1 after sleep)
        let purged = db
            .purge_expired_file_recovery_snapshots(0)
            .expect("purge snapshots");
        assert_eq!(purged, 1);
        assert_eq!(
            db.list_file_recovery_snapshots("notes/hello.md").unwrap(),
            Vec::new()
        );
        assert_eq!(db.list_all_file_recovery_paths().unwrap(), Vec::<String>::new());
    }

    #[test]
    fn named_workspaces_crud() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        assert_eq!(db.list_named_workspaces().unwrap(), Vec::<String>::new());

        let layout = serde_json::json!({
            "root": {"id": "p1", "type": "leaf"},
            "activePaneId": "p1"
        });
        db.save_named_workspace("writing", &layout).expect("save named");
        db.save_named_workspace("coding", &layout).expect("save named");

        let names = db.list_named_workspaces().expect("list named");
        assert_eq!(names, vec!["coding", "writing"]);

        let loaded = db.load_named_workspace("writing").expect("load").expect("exists");
        assert_eq!(loaded, layout);

        assert!(db.delete_named_workspace("writing").expect("delete"));
        assert_eq!(db.list_named_workspaces().expect("list named"), vec!["coding"]);
        assert!(!db.delete_named_workspace("writing").expect("delete absent"));
    }
}
