use super::{WorkspaceDb, WorkspaceDbError};
use redb::{ReadableTable, TableDefinition};
use serde::{Deserialize, Serialize};

pub const FILE_RECOVERY_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("file_recovery");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileRecoverySnapshot {
    pub path: String,
    pub timestamp: u64,
    pub content: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileRecoveryMeta {
    pub path: String,
    pub timestamp: u64,
    pub size_bytes: usize,
    pub reason: String,
}

impl WorkspaceDb {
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
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
