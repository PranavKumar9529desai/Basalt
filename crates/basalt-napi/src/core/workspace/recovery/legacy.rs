//! One-time conversion of pre-binary JSON rows into the row/index/age layout.

use redb::{ReadableTable, Table};
use serde::Deserialize;

use super::super::{WorkspaceDb, WorkspaceDbError};
use super::codec::*;
use super::*;

/// `(key, payload timestamp, content, reason code)`.
type LegacyRow = (String, u64, String, u8);

/// Rows written before the binary format existed. `path` lived in the payload
/// too, but the key has always been authoritative; serde ignores it.
#[derive(Deserialize)]
struct LegacyRecoveryRow {
    #[serde(default)]
    timestamp: u64,
    #[serde(default)]
    content: String,
    #[serde(default)]
    reason: String,
}

/// Split the table into convertible rows and rows that never belonged in a
/// timeline. Binary rows are left alone.
fn read_legacy_rows(
    rows: &Table<'_, &str, &[u8]>,
) -> Result<(Vec<LegacyRow>, Vec<String>), WorkspaceDbError> {
    let mut legacy: Vec<LegacyRow> = Vec::new();
    let mut stale_keys: Vec<String> = Vec::new();
    for entry in rows.iter().map_err(storage_error)? {
        let (key, value) = entry.map_err(storage_error)?;
        let raw = value.value();
        if raw.first() == Some(&ROW_VERSION) {
            continue;
        }
        let key_text = key.value().to_string();
        match serde_json::from_slice::<LegacyRecoveryRow>(raw) {
            Ok(record) => {
                if is_timeline_reason(&record.reason) {
                    legacy.push((
                        key_text,
                        record.timestamp,
                        record.content,
                        reason_code(&record.reason),
                    ));
                } else {
                    stale_keys.push(key_text);
                }
            }
            Err(_) => stale_keys.push(key_text),
        }
    }
    Ok((legacy, stale_keys))
}

/// Rewrite each legacy row in place under its own key: the key carries the
/// authoritative timestamp for rows whose payload predated the size field.
fn rewrite_legacy_rows(
    rows: &mut Table<'_, &str, &[u8]>,
    index: &mut Table<'_, &str, &[u8]>,
    by_ts: &mut Table<'_, &str, &[u8]>,
    legacy: &[LegacyRow],
) -> Result<(), WorkspaceDbError> {
    let mut latest: std::collections::HashMap<String, (u64, u32)> =
        std::collections::HashMap::new();
    for (key, _payload_ts, content, code) in legacy {
        let (path, key_ts) = key.rsplit_once(':').ok_or_else(|| {
            WorkspaceDbError::Storage("recovery key is missing a timestamp".to_string())
        })?;
        let timestamp: u64 = key_ts.parse().map_err(|error| {
            WorkspaceDbError::Storage(format!("bad recovery key timestamp: {error}"))
        })?;
        rows.insert(
            key.as_str(),
            encode_row(*code, timestamp, 0, content, (0, 0, false)).as_slice(),
        )
        .map_err(storage_error)?;
        by_ts
            .insert(ts_index_key(timestamp, path).as_str(), &[][..])
            .map_err(storage_error)?;
        let entry = latest.entry(path.to_string()).or_insert((0, 0));
        if timestamp > entry.0 {
            entry.0 = timestamp;
            entry.1 = content.len() as u32;
        }
    }
    for (path, (latest_ts, latest_size)) in latest {
        index
            .insert(
                path.as_str(),
                encode_index(&RecoveryIndex {
                    latest_ts,
                    latest_size,
                })
                .as_slice(),
            )
            .map_err(storage_error)?;
    }
    Ok(())
}

fn error_to_storage(error: impl ToString) -> WorkspaceDbError {
    WorkspaceDbError::Storage(error.to_string())
}

impl WorkspaceDb {
    /// One-time conversion of pre-binary rows (JSON payloads) into the binary
    /// format, building the index and age tables. Rows whose reason was never
    /// a timeline reason are dropped. Cheap no-op when the index is populated.
    pub fn backfill_legacy_recovery_rows(&self) -> Result<usize, WorkspaceDbError> {
        {
            let read_txn = self
                .db
                .begin_read()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let index = read_txn
                .open_table(FILE_RECOVERY_INDEX)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            if index
                .first()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .is_some()
            {
                return Ok(0);
            }
            // Also skip the write transaction when the recovery table is
            // empty or already binary — an empty-table boot backfill used to
            // commit an empty transaction (and fsync) on every open.
            let rows = read_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(error_to_storage)?;
            let has_legacy = rows.iter().map_err(error_to_storage)?.try_fold(
                false,
                |found, entry| -> Result<bool, WorkspaceDbError> {
                    let (_, value) = entry.map_err(error_to_storage)?;
                    Ok(found || value.value().first() != Some(&ROW_VERSION))
                },
            )?;
            if !has_legacy {
                return Ok(0);
            }
        }
        let txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let converted;
        {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let (legacy, stale_keys) = read_legacy_rows(&rows)?;
            converted = legacy.len();
            rewrite_legacy_rows(&mut rows, &mut index, &mut by_ts, &legacy)?;
            for key in stale_keys {
                rows.remove(key.as_str()).map_err(storage_error)?;
            }
        }
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(converted)
    }
}
