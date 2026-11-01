use super::{WorkspaceDb, WorkspaceDbError};
use redb::{ReadableTable, TableDefinition};
use serde::{Deserialize, Serialize};

pub const FILE_RECOVERY_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("file_recovery");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DeletedFileMeta {
    pub path: String,
    pub timestamp: u64,
    pub size_bytes: usize,
}

#[derive(Debug, Serialize, Deserialize)]
struct DeletedFileRecord {
    path: String,
    timestamp: u64,
    content: String,
    reason: String,
}

#[derive(Serialize)]
struct DeletedFileWrite<'a> {
    path: &'a str,
    timestamp: u64,
    content: &'a str,
    reason: &'static str,
}

impl WorkspaceDb {
    pub fn record_deleted_files(&self, files: &[(String, String)]) -> Result<(), WorkspaceDbError> {
        if files.is_empty() {
            return Ok(());
        }
        let base_timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            for (path, content) in files {
                let mut timestamp = base_timestamp;
                let key = loop {
                    let key = format!("{path}:{timestamp}");
                    if table
                        .get(key.as_str())
                        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                        .is_none()
                    {
                        break key;
                    }
                    timestamp += 1;
                };
                let record = DeletedFileWrite {
                    path,
                    timestamp,
                    content,
                    reason: "deleted",
                };
                let encoded = serde_json::to_vec(&record)?;
                table
                    .insert(key.as_str(), encoded.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
    }

    pub fn list_deleted_files(&self, path: &str) -> Result<Vec<DeletedFileMeta>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let prefix = format!("{path}:");
        let mut list = Vec::new();
        for entry in table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            let (key, value) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            if !key.value().starts_with(&prefix) {
                continue;
            }
            if let Ok(record) = serde_json::from_slice::<DeletedFileRecord>(value.value()) {
                if record.reason == "deleted" {
                    list.push(DeletedFileMeta {
                        path: record.path,
                        timestamp: record.timestamp,
                        size_bytes: record.content.len(),
                    });
                }
            }
        }
        list.sort_by_key(|entry| std::cmp::Reverse(entry.timestamp));
        Ok(list)
    }

    pub fn get_deleted_file(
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
        let record = serde_json::from_slice::<DeletedFileRecord>(entry.value())?;
        Ok((record.reason == "deleted").then_some(record.content))
    }

    pub fn remove_deleted_file(&self, path: &str, timestamp: u64) -> Result<(), WorkspaceDbError> {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let key = format!("{path}:{timestamp}");
            table
                .remove(key.as_str())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
    }

    pub(crate) fn list_all_deleted_file_paths(&self) -> Result<Vec<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut paths = std::collections::BTreeSet::new();
        for entry in table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            let (_, value) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            if let Ok(record) = serde_json::from_slice::<DeletedFileRecord>(value.value()) {
                if record.reason == "deleted" {
                    paths.insert(record.path);
                }
            }
        }
        Ok(paths.into_iter().collect())
    }

    pub(crate) fn purge_expired_deleted_files(
        &self,
        max_age_secs: u64,
    ) -> Result<usize, WorkspaceDbError> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let cutoff = now.saturating_sub(max_age_secs.saturating_mul(1000));
        let expired_keys: Vec<String> = {
            let read_txn = self
                .db
                .begin_read()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let table = read_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let mut keys = Vec::new();
            for entry in table
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                let (key, _) =
                    entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                if let Some((_, timestamp)) = key.value().rsplit_once(':') {
                    if timestamp
                        .parse::<u64>()
                        .is_ok_and(|timestamp| timestamp <= cutoff)
                    {
                        keys.push(key.value().to_string());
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
    fn deleted_files_roundtrip_and_remove_after_restore() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        let files = vec![(
            "notes/hello.md".to_string(),
            "# Hello world\nInitial draft".to_string(),
        )];

        db.record_deleted_files(&files)
            .expect("record deleted file");
        let list = db
            .list_deleted_files("notes/hello.md")
            .expect("list deleted files");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].path, "notes/hello.md");
        assert_eq!(list[0].size_bytes, files[0].1.len());

        let content = db
            .get_deleted_file(&list[0].path, list[0].timestamp)
            .expect("get deleted file")
            .expect("content exists");
        assert_eq!(content, files[0].1);
        assert_eq!(
            db.get_deleted_file("notes/hello.md", list[0].timestamp + 1)
                .unwrap(),
            None
        );
        assert_eq!(
            db.list_all_deleted_file_paths().unwrap(),
            vec!["notes/hello.md"]
        );

        db.remove_deleted_file(&list[0].path, list[0].timestamp)
            .expect("remove restored record");
        assert!(db.list_all_deleted_file_paths().unwrap().is_empty());
    }
    #[test]
    fn deleted_files_expire_at_the_retention_cutoff() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
        db.record_deleted_files(&[("notes/old.md".to_string(), "old".to_string())])
            .expect("record deleted file");

        assert_eq!(db.purge_expired_deleted_files(0).unwrap(), 1);
        assert!(db.list_all_deleted_file_paths().unwrap().is_empty());
    }

    #[test]
    fn legacy_automatic_snapshots_are_not_recoverable_files() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
        let legacy = serde_json::to_vec(&serde_json::json!({
            "path": "notes/live.md",
            "timestamp": 123,
            "content": "still on disk",
            "reason": "autosave"
        }))
        .unwrap();
        let write_txn = db.db.begin_write().unwrap();
        {
            let mut table = write_txn.open_table(FILE_RECOVERY_TABLE).unwrap();
            table
                .insert("notes/live.md:123", legacy.as_slice())
                .unwrap();
        }
        write_txn.commit().unwrap();

        assert!(db.list_all_deleted_file_paths().unwrap().is_empty());
        assert!(db.list_deleted_files("notes/live.md").unwrap().is_empty());
        assert_eq!(db.get_deleted_file("notes/live.md", 123).unwrap(), None);
        assert_eq!(db.purge_expired_deleted_files(7 * 86400).unwrap(), 1);
    }
}
