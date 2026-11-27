//! Tag records — the user-owned per-tag data: color, display casing,
//! description, and pin (ADR-108). One row per tag, single-key transactions,
//! so a color edit never rewrites a whole map (ADR-056 §2.7).

use redb::ReadableTable;
use serde::{Deserialize, Deserializer, Serialize};

use super::{WorkspaceDb, WorkspaceDbError, TAG_RECORDS_TABLE};

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
pub struct TagRecord {
    /// Canonical tag key (ADR-108).
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub pinned: bool,
}

/// `Option<Option<T>>` with `null` meaning "clear": serde's derive maps null
/// to the outer `None`, so the field's presence has to opt into `Some`.
fn deserialize_some<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

/// Field-level patch: a missing field is unchanged, JSON `null` clears an
/// optional field. `pinned` has no null state.
#[derive(Clone, Debug, Default, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct TagRecordPatch {
    pub key: String,
    #[ts(optional)]
    #[serde(default, deserialize_with = "deserialize_some")]
    pub color: Option<Option<String>>,
    #[ts(optional)]
    #[serde(default, deserialize_with = "deserialize_some")]
    pub display: Option<Option<String>>,
    #[ts(optional)]
    #[serde(default, deserialize_with = "deserialize_some")]
    pub description: Option<Option<String>>,
    #[ts(optional)]
    #[serde(default)]
    pub pinned: Option<bool>,
}

impl TagRecordPatch {
    fn apply(&self, record: &mut TagRecord) {
        record.key = self.key.clone();
        if let Some(color) = &self.color {
            record.color = color.clone();
        }
        if let Some(display) = &self.display {
            record.display = display.clone();
        }
        if let Some(description) = &self.description {
            record.description = description.clone();
        }
        if let Some(pinned) = self.pinned {
            record.pinned = pinned;
        }
    }
}

impl WorkspaceDb {
    /// Every persisted record. A malformed row is skipped with a warning, the
    /// same defensive read the settings tier applies.
    pub fn load_tag_records(&self) -> Result<Vec<TagRecord>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(TAG_RECORDS_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut records = Vec::new();
        for entry in table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            let (key, value) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            match serde_json::from_slice::<TagRecord>(value.value()) {
                Ok(record) => records.push(record),
                Err(error) => {
                    eprintln!(
                        "[tag_records] key {:?} is malformed and ignored: {error}",
                        key.value()
                    );
                }
            }
        }
        Ok(records)
    }

    /// Apply a field patch in one single-key transaction and return the stored
    /// record.
    pub fn set_tag_record(&self, patch: &TagRecordPatch) -> Result<TagRecord, WorkspaceDbError> {
        let existing: Option<Vec<u8>> = {
            let read_txn = self
                .db
                .begin_read()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let table = read_txn
                .open_table(TAG_RECORDS_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .get(patch.key.as_str())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .map(|value| value.value().to_vec())
        };
        let mut record = existing
            .map(|bytes| serde_json::from_slice::<TagRecord>(&bytes).unwrap_or_default())
            .unwrap_or_default();
        patch.apply(&mut record);
        let encoded = serde_json::to_vec(&record)?;
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn.set_durability(redb::Durability::Immediate);
        {
            let mut table = write_txn
                .open_table(TAG_RECORDS_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(patch.key.as_str(), encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(record)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn open(dir: &Path) -> WorkspaceDb {
        WorkspaceDb::open_or_create(&dir.join("workspace.redb")).expect("open workspace db")
    }

    #[test]
    fn patch_merges_fields_and_clears_with_null() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = open(dir.path());
        let patch: TagRecordPatch = serde_json::from_value(serde_json::json!({
            "key": "mainframe/test",
            "color": "#7aa2f7",
            "pinned": true,
        }))
        .expect("patch");
        let first = db.set_tag_record(&patch).expect("set");
        assert_eq!(first.color.as_deref(), Some("#7aa2f7"));
        assert!(first.pinned);

        let clear: TagRecordPatch = serde_json::from_value(serde_json::json!({
            "key": "mainframe/test",
            "color": null,
        }))
        .expect("patch");
        let second = db.set_tag_record(&clear).expect("set");
        assert_eq!(second.color, None);
        assert!(second.pinned, "untouched fields survive a patch");

        let records = db.load_tag_records().expect("load");
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].key, "mainframe/test");
    }
}
