use super::{WorkspaceDb, WorkspaceDbError};
use redb::{ReadableTable, TableDefinition};
use serde::{Deserialize, Serialize};

pub const FILE_RECOVERY_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("file_recovery");

/// Why a version was captured. Persisted rows from earlier builds carry
/// `"autosave"`; those are ignored by the timeline and reclaimed by the purge.
pub const REASON_EDITED: &str = "edited";
pub const REASON_DELETED: &str = "deleted";
pub const REASON_RESTORED: &str = "restored";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecoveryVersion {
    pub path: String,
    /// Milliseconds since the UNIX epoch, serialized as a decimal string.
    ///
    /// napi turns JS numbers above `u32::MAX` into `serde_json::Number`
    /// floats, and `as_u64()` then returns `None`; on the way out, the same
    /// magnitude is emitted as a JS BigInt. A string is the only form that
    /// survives both directions unchanged.
    #[serde(with = "timestamp_string")]
    pub timestamp: u64,
    pub size_bytes: usize,
    pub reason: String,
}

mod timestamp_string {
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(timestamp: &u64, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&timestamp.to_string())
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u64, D::Error> {
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Wire {
            Text(String),
            Number(u64),
        }

        match Wire::deserialize(deserializer)? {
            Wire::Text(text) => text.parse().map_err(serde::de::Error::custom),
            Wire::Number(value) => Ok(value),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::super::{RecoveryVersion, REASON_EDITED};

        #[test]
        fn timestamp_crosses_ipc_as_a_decimal_string() {
            let meta = RecoveryVersion {
                path: "notes/hello.md".to_string(),
                timestamp: 1_763_489_946_123,
                size_bytes: 42,
                reason: REASON_EDITED.to_string(),
            };
            let encoded = serde_json::to_value(&meta).unwrap();
            assert_eq!(encoded["timestamp"], "1763489946123");
            let decoded: RecoveryVersion = serde_json::from_value(encoded).unwrap();
            assert_eq!(decoded.timestamp, 1_763_489_946_123);
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct RecoveryRecord {
    path: String,
    timestamp: u64,
    content: String,
    reason: String,
    /// Content length, stored at write time so listings decode a header only.
    /// Rows written before this field existed deserialize to 0.
    #[serde(default)]
    size_bytes: usize,
}

/// Everything the timeline needs; serde skips the `content` value without
/// allocating it. Rows predating the stored size fall back to a full decode.
#[derive(Deserialize)]
struct RecoveryHeader {
    path: String,
    timestamp: u64,
    reason: String,
    #[serde(default)]
    size_bytes: usize,
}

fn header_version(header: RecoveryHeader, db_value: &[u8]) -> RecoveryVersion {
    let size_bytes = if header.size_bytes == 0 {
        serde_json::from_slice::<RecoveryRecord>(db_value)
            .map(|record| record.content.len())
            .unwrap_or(0)
    } else {
        header.size_bytes
    };
    RecoveryVersion {
        path: header.path,
        timestamp: header.timestamp,
        size_bytes,
        reason: header.reason,
    }
}

fn is_timeline_reason(reason: &str) -> bool {
    matches!(reason, REASON_EDITED | REASON_DELETED | REASON_RESTORED)
}

fn version_key(path: &str, timestamp: u64) -> String {
    format!("{path}:{timestamp}")
}

impl WorkspaceDb {
    /// Store one version and return the timestamp it was written under.
    ///
    /// Keys are `{path}:{timestamp}`; a collision on the same millisecond
    /// bumps the timestamp so two versions never overwrite each other.
    pub fn record_recovery_version(
        &self,
        path: &str,
        content: &str,
        reason: &str,
        timestamp: u64,
    ) -> Result<u64, WorkspaceDbError> {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut written = timestamp;
        {
            let mut table = write_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            written = loop {
                let key = version_key(path, written);
                if table
                    .get(key.as_str())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                    .is_none()
                {
                    break written;
                }
                written += 1;
            };
            let record = RecoveryRecord {
                path: path.to_string(),
                timestamp: written,
                content: content.to_string(),
                reason: reason.to_string(),
                size_bytes: content.len(),
            };
            let encoded = serde_json::to_vec(&record)?;
            table
                .insert(version_key(path, written).as_str(), encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(written)
    }

    /// Capture the content of notes removed by a delete, in one transaction:
    /// a folder delete must not pay a durable commit per note.
    pub fn record_deleted_files(&self, files: &[(String, String)]) -> Result<(), WorkspaceDbError> {
        if files.is_empty() {
            return Ok(());
        }
        let base_timestamp = crate::commands::recovery::now_ms();
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            for (path, content) in files {
                // The payload is the source of truth: resolve the collision
                // first, then encode the row with the timestamp the key uses.
                let mut timestamp = base_timestamp;
                let key = loop {
                    let key = version_key(path, timestamp);
                    if table
                        .get(key.as_str())
                        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                        .is_none()
                    {
                        break key;
                    }
                    timestamp += 1;
                };
                let record = RecoveryRecord {
                    path: path.clone(),
                    timestamp,
                    content: content.clone(),
                    reason: REASON_DELETED.to_string(),
                    size_bytes: content.len(),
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

    /// Every timeline version for one note, newest first.
    pub fn list_recovery_versions(
        &self,
        path: &str,
    ) -> Result<Vec<RecoveryVersion>, WorkspaceDbError> {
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
            .range(prefix.as_str()..)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            let (key, value) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            if !key.value().starts_with(&prefix) {
                break;
            }
            if let Ok(header) = serde_json::from_slice::<RecoveryHeader>(value.value()) {
                if is_timeline_reason(&header.reason) {
                    list.push(header_version(header, value.value()));
                }
            }
        }
        list.sort_by_key(|entry| std::cmp::Reverse(entry.timestamp));
        Ok(list)
    }

    /// The newest timeline version for one note.
    pub fn latest_recovery_version(
        &self,
        path: &str,
    ) -> Result<Option<RecoveryVersion>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let prefix = format!("{path}:");
        let mut latest = None;
        for entry in table
            .range(prefix.as_str()..)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            let (key, value) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            if !key.value().starts_with(&prefix) {
                break;
            }
            if let Ok(header) = serde_json::from_slice::<RecoveryHeader>(value.value()) {
                if is_timeline_reason(&header.reason) {
                    latest = Some(header_version(header, value.value()));
                }
            }
        }
        Ok(latest)
    }

    pub fn get_recovery_version(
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
        let key = version_key(path, timestamp);
        let Some(entry) = table
            .get(key.as_str())
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let record = serde_json::from_slice::<RecoveryRecord>(entry.value())?;
        Ok(is_timeline_reason(&record.reason).then_some(record.content))
    }

    /// Every note with at least one timeline version, sorted.
    pub fn list_recovery_files(&self) -> Result<Vec<String>, WorkspaceDbError> {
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
            if let Ok(header) = serde_json::from_slice::<RecoveryHeader>(value.value()) {
                if is_timeline_reason(&header.reason) {
                    paths.insert(header.path);
                }
            }
        }
        Ok(paths.into_iter().collect())
    }

    pub(crate) fn purge_expired_versions(
        &self,
        max_age_secs: u64,
    ) -> Result<usize, WorkspaceDbError> {
        let cutoff = crate::commands::recovery::now_ms()
            .saturating_sub(max_age_secs.saturating_mul(1000));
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

    fn open() -> (tempfile::TempDir, WorkspaceDb) {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
        (dir, db)
    }

    #[test]
    fn versions_roundtrip_in_newest_first_order() {
        let (_dir, db) = open();
        db.record_recovery_version("notes/hello.md", "first", REASON_EDITED, 1_000)
            .expect("record first");
        db.record_recovery_version("notes/hello.md", "second", REASON_DELETED, 2_000)
            .expect("record second");

        let list = db.list_recovery_versions("notes/hello.md").unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].timestamp, 2_000);
        assert_eq!(list[0].reason, REASON_DELETED);
        assert_eq!(list[0].size_bytes, "second".len());

        let content = db
            .get_recovery_version("notes/hello.md", 1_000)
            .unwrap()
            .expect("content");
        assert_eq!(content, "first");
        assert_eq!(
            db.get_recovery_version("notes/hello.md", 999).unwrap(),
            None
        );
        assert_eq!(
            db.list_recovery_files().unwrap(),
            vec!["notes/hello.md".to_string()]
        );
    }

    #[test]
    fn same_millisecond_versions_do_not_overwrite_each_other() {
        let (_dir, db) = open();
        let first = db
            .record_recovery_version("a.md", "one", REASON_EDITED, 5_000)
            .unwrap();
        let second = db
            .record_recovery_version("a.md", "two", REASON_EDITED, 5_000)
            .unwrap();
        assert_eq!((first, second), (5_000, 5_001));
        assert_eq!(db.list_recovery_versions("a.md").unwrap().len(), 2);
    }

    #[test]
    fn latest_version_skips_non_timeline_reasons() {
        let (_dir, db) = open();
        db.record_recovery_version("a.md", "kept", REASON_EDITED, 1_000)
            .unwrap();
        let legacy = serde_json::to_vec(&serde_json::json!({
            "path": "a.md",
            "timestamp": 2_000,
            "content": "autosave",
            "reason": "autosave"
        }))
        .unwrap();
        let write_txn = db.db.begin_write().unwrap();
        {
            let mut table = write_txn.open_table(FILE_RECOVERY_TABLE).unwrap();
            table.insert("a.md:2000", legacy.as_slice()).unwrap();
        }
        write_txn.commit().unwrap();

        let latest = db.latest_recovery_version("a.md").unwrap().unwrap();
        assert_eq!(latest.timestamp, 1_000);
        assert!(db.list_recovery_files().unwrap().len() == 1);
    }

    #[test]
    fn deletion_records_share_one_timestamp() {
        let (_dir, db) = open();
        db.record_deleted_files(&[
            ("notes/a.md".to_string(), "a".to_string()),
            ("notes/b.md".to_string(), "b".to_string()),
        ])
        .unwrap();
        let a = db.list_recovery_versions("notes/a.md").unwrap();
        let b = db.list_recovery_versions("notes/b.md").unwrap();
        assert_eq!(a.len(), 1);
        assert_eq!(b.len(), 1);
        assert_eq!(a[0].reason, REASON_DELETED);
    }

    #[test]
    fn deletion_records_carry_the_key_timestamp_in_their_payload() {
        let (_dir, db) = open();
        db.record_deleted_files(&[("notes/a.md".to_string(), "a".to_string())])
            .unwrap();
        let list = db.list_recovery_versions("notes/a.md").unwrap();
        assert!(list[0].timestamp > 1_700_000_000_000, "payload timestamp must be epoch ms, got {}", list[0].timestamp);
        let content = db
            .get_recovery_version("notes/a.md", list[0].timestamp)
            .unwrap();
        assert_eq!(content.as_deref(), Some("a"));
    }

    #[test]
    fn legacy_rows_without_a_stored_size_still_report_content_length() {
        let (_dir, db) = open();
        let legacy = serde_json::to_vec(&serde_json::json!({
            "path": "a.md",
            "timestamp": 1_000,
            "content": "12345",
            "reason": "edited"
        }))
        .unwrap();
        let write_txn = db.db.begin_write().unwrap();
        {
            let mut table = write_txn.open_table(FILE_RECOVERY_TABLE).unwrap();
            table.insert("a.md:1000", legacy.as_slice()).unwrap();
        }
        write_txn.commit().unwrap();

        let list = db.list_recovery_versions("a.md").unwrap();
        assert_eq!(list[0].size_bytes, 5);
        let latest = db.latest_recovery_version("a.md").unwrap().unwrap();
        assert_eq!(latest.size_bytes, 5);
    }

    #[test]
    fn versions_expire_at_the_retention_cutoff() {
        let (_dir, db) = open();
        db.record_recovery_version("notes/old.md", "old", REASON_EDITED, 1_000)
            .unwrap();
        assert_eq!(db.purge_expired_versions(0).unwrap(), 1);
        assert!(db.list_recovery_files().unwrap().is_empty());
    }
}
