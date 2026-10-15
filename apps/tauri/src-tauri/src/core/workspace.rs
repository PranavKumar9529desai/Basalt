use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use redb::{Database, ReadableTable, TableDefinition};
use serde_json::Value;
use thiserror::Error;

const WORKSPACE_DB_VERSION: u64 = 1;
const META_TABLE: TableDefinition<&str, u64> = TableDefinition::new("meta");
const VALUES_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_values");
const RECOVERY_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_recovery");
mod named;
mod paths;
mod persistence;
mod recovery;

pub use named::NAMED_WORKSPACES_TABLE;
pub use paths::normalize_workspace_paths;
pub use persistence::{load_workspace, open_workspace_db, save_workspace};
pub use recovery::{DeletedFileMeta, FILE_RECOVERY_TABLE};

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

    pub fn replace(&self, workspace: &HashMap<String, Value>) -> Result<(), WorkspaceDbError> {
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
                .insert(
                    "tabsWorkspace",
                    b"{\"activePaneId\":\"corrupted\"}".as_slice(),
                )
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
    fn corrupt_values_table_recovers_from_recovery_table() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        db.set(
            "tabsWorkspace",
            &serde_json::json!({"activePaneId": "good_state"}),
        )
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
}
