use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use basalt_types::{PersistedGraphState, TabsWorkspaceSnapshot, WorkspaceSnapshot};
use redb::{Database, ReadableTable, TableDefinition};
use serde_json::Value;
use thiserror::Error;

const WORKSPACE_DB_VERSION: u64 = 5;
const META_TABLE: TableDefinition<&str, u64> = TableDefinition::new("meta");
const VALUES_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_values");
const RECOVERY_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_recovery");
const SNAPSHOT_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_snapshot");
const SNAPSHOT_RECOVERY_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("workspace_snapshot_recovery");
const VAULT_SETTINGS_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("vault_settings");
const ONBOARDING_STATE_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("onboarding_state");
pub const THEME_BUNDLE_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("theme_bundle");
pub const FILE_MEMENTO_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("file_memento");
/// Per-tag user data (color, display, description, pin). One row per tag
/// (ADR-056 §2.7: no sidecar, no whole-map rewrite).
pub const TAG_RECORDS_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("tag_records");
/// Per-folder `folder base` customization (`view_type`, `sort`, `folders_first`, `manual_order`).
pub const FOLDER_BASE_STATE_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("folder_base_state");
mod folder_base;
mod named;
mod onboarding_state;
mod paths;
mod persistence;
mod recovery;
mod tag_records;
mod theme;
mod vault_settings;

pub use folder_base::FolderBaseStatePatch;
pub use named::NAMED_WORKSPACES_TABLE;
pub use onboarding_state::OnboardingStateError;
pub use paths::{normalize_workspace_path, normalize_workspace_paths};
pub use persistence::{load_workspace, open_workspace_db, save_workspace};
pub use recovery::{
    is_recovery_text_leaf, RecoveryVersion, FILE_RECOVERY_BY_TS, FILE_RECOVERY_INDEX,
    FILE_RECOVERY_PENDING, FILE_RECOVERY_TABLE, REASON_DELETED, REASON_EDITED, REASON_RESTORED,
    RECOVERY_DIFF_LIMIT, RECOVERY_INTERVAL_MS,
};
pub use tag_records::{TagRecord, TagRecordPatch};
pub use theme::{SnippetMeta, ThemeBundle};
pub use vault_settings::VaultSettingsError;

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
            match Database::open(path) {
                Ok(db) => db,
                Err(err) => {
                    let err_str = err.to_string();
                    let is_corrupted = err_str.to_lowercase().contains("corrupt")
                        || matches!(
                            &err,
                            redb::DatabaseError::Storage(redb::StorageError::Corrupted(_))
                        );
                    if is_corrupted {
                        eprintln!(
                            "[WorkspaceDb] Database corrupted at {}: {err}. Quarantining...",
                            path.display()
                        );
                        let timestamp = std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_secs();
                        let file_name = path
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("workspace.redb");
                        let quarantine_path =
                            path.with_file_name(format!("{file_name}.corrupt.{timestamp}"));
                        if let Err(rename_err) = std::fs::rename(path, &quarantine_path) {
                            eprintln!(
                                "[WorkspaceDb] Failed to rename corrupted database to {}: {rename_err}",
                                quarantine_path.display()
                            );
                        }
                        Database::create(path)
                            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?
                    } else {
                        return Err(WorkspaceDbError::Storage(err.to_string()));
                    }
                }
            }
        } else {
            Database::create(path).map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        };
        let db = Self { db: Arc::new(db) };
        db.initialize_schema()?;
        db.backfill_legacy_recovery_rows()?;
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
            if version > WORKSPACE_DB_VERSION {
                return Err(WorkspaceDbError::UnsupportedVersion(version));
            }
            // v1 → v2 (ADR-083): create `vault_settings` in this same transaction.
            // Older databases upgrade in place; nothing is rejected or recreated.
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
            .open_table(FILE_RECOVERY_INDEX)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(FILE_RECOVERY_BY_TS)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(FILE_RECOVERY_PENDING)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(SNAPSHOT_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(SNAPSHOT_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(VAULT_SETTINGS_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(ONBOARDING_STATE_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(THEME_BUNDLE_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(FILE_MEMENTO_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        // v3 → v4 (ADR-108): per-tag records; older databases upgrade in place.
        write_txn
            .open_table(TAG_RECORDS_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        // v4 → v5 (ADR-0121): per-folder folder_base_state; older databases upgrade in place.
        write_txn
            .open_table(FOLDER_BASE_STATE_TABLE)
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
    fn read_snapshot_entry(
        &self,
        table_def: TableDefinition<&str, &[u8]>,
        key: &str,
    ) -> Result<Option<WorkspaceSnapshot>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(table_def)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let Some(entry) = table
            .get(key)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let decoded: WorkspaceSnapshot = serde_json::from_slice(entry.value())?;
        Ok(Some(decoded))
    }

    pub fn load_snapshot(&self) -> Result<Option<WorkspaceSnapshot>, WorkspaceDbError> {
        self.read_snapshot_entry(SNAPSHOT_TABLE, "live")
    }

    pub fn load_snapshot_recovery(&self) -> Result<Option<WorkspaceSnapshot>, WorkspaceDbError> {
        self.read_snapshot_entry(SNAPSHOT_RECOVERY_TABLE, "last_known_good")
    }

    pub fn save_snapshot(&self, snapshot: &WorkspaceSnapshot) -> Result<(), WorkspaceDbError> {
        self.save_snapshot_with_durability(snapshot, false)
    }

    pub fn save_snapshot_with_durability(
        &self,
        snapshot: &WorkspaceSnapshot,
        immediate: bool,
    ) -> Result<(), WorkspaceDbError> {
        let encoded = serde_json::to_vec(snapshot)?;
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        if immediate {
            write_txn.set_durability(redb::Durability::Immediate);
        } else {
            write_txn.set_durability(redb::Durability::Eventual);
        }
        {
            let mut table = write_txn
                .open_table(SNAPSHOT_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;

            // Preserve the prior live snapshot in recovery before overwriting it
            if let Some(prev) = table
                .get("live")
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                let mut recovery = write_txn
                    .open_table(SNAPSHOT_RECOVERY_TABLE)
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                recovery
                    .insert("last_known_good", prev.value())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }

            table
                .insert("live", encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn save_file_memento(&self, path: &str, memento: &[u8]) -> Result<(), WorkspaceDbError> {
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut table = write_txn
                .open_table(FILE_MEMENTO_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(path, memento)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn get_file_memento(&self, path: &str) -> Result<Option<Vec<u8>>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_MEMENTO_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let Some(entry) = table
            .get(path)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        Ok(Some(entry.value().to_vec()))
    }

    pub fn migrate_legacy_values(&self, map: &HashMap<String, Value>) -> WorkspaceSnapshot {
        let mut snapshot = WorkspaceSnapshot::default();
        if let Some(tabs) = map.get("tabsWorkspace") {
            snapshot.tabs = serde_json::from_value::<TabsWorkspaceSnapshot>(tabs.clone()).ok();
        }
        if let Some(Value::Array(arr)) = map.get("pinnedCommands") {
            snapshot.pinned_commands = arr
                .iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect();
        }
        if let Some(Value::Array(arr)) = map.get("treeExpandedFolders") {
            snapshot.tree_expanded_folders = arr
                .iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect();
        }
        for (key, value) in map {
            if let Some(tab_path) = key.strip_prefix("graphState:") {
                if let Ok(state) = serde_json::from_value::<PersistedGraphState>(value.clone()) {
                    snapshot.graph_states.insert(tab_path.to_string(), state);
                }
            }
        }
        snapshot
    }

    pub fn load_snapshot_or_recover(&self) -> Result<WorkspaceSnapshot, WorkspaceDbError> {
        match self.load_snapshot() {
            Ok(Some(snapshot)) => Ok(snapshot),
            Ok(None) => {
                if let Ok(Some(recovered)) = self.load_snapshot_recovery() {
                    return Ok(recovered);
                }
                if let Ok(legacy_map) = self.load() {
                    if !legacy_map.is_empty() {
                        let migrated = self.migrate_legacy_values(&legacy_map);
                        let _ = self.save_snapshot(&migrated);
                        return Ok(migrated);
                    }
                }
                Ok(WorkspaceSnapshot::default())
            }
            Err(load_err) => {
                eprintln!("[workspace] snapshot table error, attempting recovery: {load_err}");
                if let Ok(Some(recovered)) = self.load_snapshot_recovery() {
                    return Ok(recovered);
                }
                if let Ok(legacy_map) = self.load() {
                    if !legacy_map.is_empty() {
                        return Ok(self.migrate_legacy_values(&legacy_map));
                    }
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

    fn test_graph_state() -> PersistedGraphState {
        serde_json::from_value(serde_json::json!({
            "query": "tag:notes",
            "local": false,
            "localDepth": 2,
            "localRoot": null,
            "showOrphans": true,
            "showFolders": false,
            "showAttach": false,
            "colorMode": "single",
            "controlsOpen": true,
            "camera": { "scale": 1.5, "ox": 0.0, "oy": 0.0 }
        }))
        .expect("graph state")
    }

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

    #[test]
    fn snapshot_atomic_save_load_roundtrip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let mut graph_states = HashMap::new();
        graph_states.insert("note.md".to_string(), test_graph_state());

        let snapshot = WorkspaceSnapshot {
            version: 1,
            tabs: Some(
                serde_json::from_value(
                    serde_json::json!({"version": 2, "tabs": [], "activePaneId": "p2"}),
                )
                .expect("tabs"),
            ),
            pinned_commands: vec!["pin-1".to_string()],
            tree_expanded_folders: vec!["folderA".to_string()],
            graph_states,
            ..Default::default()
        };

        db.save_snapshot(&snapshot).expect("save snapshot");

        let loaded = db.load_snapshot_or_recover().expect("load snapshot");
        assert_eq!(loaded, snapshot);

        assert!(db.load().expect("legacy values").is_empty());
    }

    #[test]
    fn migration_from_legacy_values_table() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        // Write old-style keys directly to VALUES_TABLE
        db.set(
            "tabsWorkspace",
            &serde_json::json!({"version": 2, "tabs": [], "activePaneId": "old"}),
        )
        .expect("set tabs");
        db.set("pinnedCommands", &serde_json::json!(["cmd1", "cmd2"]))
            .expect("set pins");
        db.set("treeExpandedFolders", &serde_json::json!(["dir1"]))
            .expect("set folders");
        db.set(
            "graphState:daily.md",
            &serde_json::to_value(test_graph_state()).unwrap(),
        )
        .expect("set graph");

        // load_snapshot() should be None initially because SNAPSHOT_TABLE hasn't been written
        assert_eq!(db.load_snapshot().expect("direct"), None);

        // load_snapshot_or_recover() automatically migrates legacy values into a typed snapshot
        let migrated = db.load_snapshot_or_recover().expect("migrate");
        assert_eq!(
            migrated.tabs.as_ref().unwrap().active_pane_id.as_deref(),
            Some("old")
        );
        assert_eq!(migrated.pinned_commands, vec!["cmd1", "cmd2"]);
        assert_eq!(migrated.tree_expanded_folders, vec!["dir1"]);
        assert_eq!(
            migrated.graph_states.get("daily.md"),
            Some(&test_graph_state())
        );

        // After migration, SNAPSHOT_TABLE is now populated
        assert!(db.load_snapshot().expect("direct").is_some());
    }

    #[test]
    fn snapshot_corrupt_live_recovers_from_prior_last_known_good() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let first = WorkspaceSnapshot {
            version: 1,
            tabs: None,
            pinned_commands: vec!["pin-first".to_string()],
            tree_expanded_folders: vec!["folder1".to_string()],
            ..Default::default()
        };
        db.save_snapshot(&first).expect("save first");

        let second = WorkspaceSnapshot {
            version: 1,
            tabs: None,
            pinned_commands: vec!["pin-second".to_string()],
            tree_expanded_folders: vec!["folder2".to_string()],
            ..Default::default()
        };
        db.save_snapshot(&second).expect("save second");

        // Recovery table now holds `first` (the prior working snapshot)
        let recovery_loaded = db.load_snapshot_recovery().expect("load recovery");
        assert_eq!(recovery_loaded, Some(first.clone()));

        // Corrupt SNAPSHOT_TABLE with non-JSON bytes
        let write_txn = db.db.begin_write().expect("begin write");
        {
            let mut table = write_txn.open_table(SNAPSHOT_TABLE).expect("open table");
            table
                .insert("live", b"not valid json".as_slice())
                .expect("corrupt");
        }
        write_txn.commit().expect("commit corruption");

        // Direct load_snapshot() fails
        assert!(db.load_snapshot().is_err());

        // load_snapshot_or_recover() recovers `first`
        let recovered = db.load_snapshot_or_recover().expect("recover");
        assert_eq!(recovered, first);
    }

    #[test]
    fn file_memento_roundtrip_and_durability() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let memento = serde_json::json!({
            "type": "markdown",
            "scroll": { "top": 142, "anchorLine": 12, "anchorOffset": 4 },
            "selection": { "anchor": 250, "head": 250 },
            "folds": { "lines": 50, "folds": [{ "from": 5, "to": 10 }] }
        });
        let bytes = serde_json::to_vec(&memento).expect("to_vec");

        // Non-existent path returns None
        assert_eq!(db.get_file_memento("non_existent.md").expect("get"), None);

        // Save and load
        db.save_file_memento("Notes/Daily.md", &bytes)
            .expect("save_file_memento");
        let loaded_bytes = db
            .get_file_memento("Notes/Daily.md")
            .expect("get_file_memento")
            .expect("some");
        let loaded_memento: serde_json::Value =
            serde_json::from_slice(&loaded_bytes).expect("from_slice");
        assert_eq!(loaded_memento, memento);
    }
}
