use super::{WorkspaceDb, WorkspaceDbError};
use redb::{ReadableTable, Table, TableDefinition};
use serde::{Deserialize, Serialize};
use similar::TextDiff;

pub const FILE_RECOVERY_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("file_recovery");
/// Per-note index: path → `{latest_ts, latest_size, count}`. Maintained inside
/// the same transaction as the row it describes, so a read answers the
/// throttle anchor and version count without touching payloads.
pub const FILE_RECOVERY_INDEX: TableDefinition<&str, &[u8]> =
    TableDefinition::new("file_recovery_index");
/// Age-ordered rows: `{ts:019}{path}` → ∅. Purge deletes a range instead of
/// scanning the whole payload table.
pub const FILE_RECOVERY_BY_TS: TableDefinition<&str, &[u8]> =
    TableDefinition::new("file_recovery_by_ts");
/// Notes edited inside the throttle window; durable so a core restart keeps
/// the flush work. No in-memory pending state.
pub const FILE_RECOVERY_PENDING: TableDefinition<&str, u64> =
    TableDefinition::new("file_recovery_pending");

pub const REASON_EDITED: &str = "edited";
pub const REASON_DELETED: &str = "deleted";
pub const REASON_RESTORED: &str = "restored";

/// Minimum gap between two versions of the same note.
pub const RECOVERY_INTERVAL_MS: u64 = 5 * 60 * 1000;
/// Bodies above this size get no captured stats and no on-demand diff; the
/// renderer is told the change is too large to summarize.
pub const RECOVERY_DIFF_LIMIT: usize = 256 * 1024;

const ROW_VERSION: u8 = 1;
const CODE_EDITED: u8 = 1;
const CODE_DELETED: u8 = 2;
const CODE_RESTORED: u8 = 3;

const FLAG_STATS: u8 = 1;

fn reason_code(reason: &str) -> u8 {
    match reason {
        REASON_DELETED => CODE_DELETED,
        REASON_RESTORED => CODE_RESTORED,
        _ => CODE_EDITED,
    }
}

fn reason_str(code: u8) -> &'static str {
    match code {
        CODE_DELETED => REASON_DELETED,
        CODE_RESTORED => REASON_RESTORED,
        _ => REASON_EDITED,
    }
}

fn is_timeline_reason(reason: &str) -> bool {
    matches!(reason, REASON_EDITED | REASON_DELETED | REASON_RESTORED)
}

fn version_key(path: &str, timestamp: u64) -> String {
    format!("{path}:{timestamp}")
}

fn ts_index_key(timestamp: u64, path: &str) -> String {
    format!("{timestamp:019}{path}")
}

/// One timeline version as it crosses IPC. Timestamps are decimal strings:
/// napi turns JS numbers above `u32::MAX` into floats (`as_u64()` → `None`)
/// and emits the same magnitude back as BigInt, so a string is the only form
/// that survives both directions unchanged.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecoveryVersion {
    pub path: String,
    #[serde(with = "timestamp_string")]
    pub timestamp: u64,
    pub size_bytes: usize,
    pub reason: String,
    /// The version this one was captured against; `None` for the first.
    #[serde(default, with = "opt_timestamp_string")]
    pub prev_timestamp: Option<u64>,
    /// Line counts against `prev_timestamp`, valid when `stats_valid`.
    #[serde(default)]
    pub added_lines: u32,
    #[serde(default)]
    pub removed_lines: u32,
    #[serde(default)]
    pub stats_valid: bool,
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
}

mod opt_timestamp_string {
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(value: &Option<u64>, serializer: S) -> Result<S::Ok, S::Error> {
        match value {
            Some(timestamp) => serializer.serialize_str(&timestamp.to_string()),
            None => serializer.serialize_none(),
        }
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<u64>, D::Error> {
        let wire: Option<String> = Option::deserialize(deserializer)?;
        wire.map(|text| text.parse().map_err(serde::de::Error::custom))
            .transpose()
    }
}

/// Binary row layout (fixed 31-byte header, then the raw UTF-8 body):
/// `[u8 ver][u8 reason][u64 ts][u64 prev_ts][u32 body_len][u32 added][u32 removed][u8 flags][body]`
/// Listing decodes the header and the key only; the body is read on demand.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowHeader {
    pub timestamp: u64,
    pub prev_timestamp: Option<u64>,
    pub body_len: u32,
    pub added_lines: u32,
    pub removed_lines: u32,
    pub reason: &'static str,
    pub stats_valid: bool,
}

const ROW_HEADER_LEN: usize = 31;

fn encode_row(reason: u8, timestamp: u64, prev_ts: u64, body: &str, stats: (u32, u32, bool)) -> Vec<u8> {
    let (added, removed, stats_valid) = stats;
    let mut row = Vec::with_capacity(ROW_HEADER_LEN + body.len());
    row.push(ROW_VERSION);
    row.push(reason);
    row.extend_from_slice(&timestamp.to_be_bytes());
    row.extend_from_slice(&prev_ts.to_be_bytes());
    row.extend_from_slice(&(body.len() as u32).to_be_bytes());
    row.extend_from_slice(&added.to_be_bytes());
    row.extend_from_slice(&removed.to_be_bytes());
    row.push(u8::from(stats_valid) * FLAG_STATS);
    row.extend_from_slice(body.as_bytes());
    row
}

fn decode_row_header(value: &[u8]) -> Result<RowHeader, WorkspaceDbError> {
    if value.len() < ROW_HEADER_LEN || value[0] != ROW_VERSION {
        return Err(WorkspaceDbError::Storage(
            "recovery row has an unsupported format".to_string(),
        ));
    }
    let be = |range: std::ops::Range<usize>| {
        let mut bytes = [0u8; 8];
        bytes.copy_from_slice(&value[range]);
        u64::from_be_bytes(bytes)
    };
    let reason = reason_str(value[1]);
    let body_len = u32::from_be_bytes(value[18..22].try_into().unwrap());
    if (body_len as usize) + ROW_HEADER_LEN != value.len() {
        return Err(WorkspaceDbError::Storage(
            "recovery row body length does not match".to_string(),
        ));
    }
    Ok(RowHeader {
        timestamp: be(2..10),
        prev_timestamp: match be(10..18) {
            0 => None,
            prev => Some(prev),
        },
        body_len,
        added_lines: u32::from_be_bytes(value[22..26].try_into().unwrap()),
        removed_lines: u32::from_be_bytes(value[26..30].try_into().unwrap()),
        reason,
        stats_valid: value[30] & FLAG_STATS != 0,
    })
}

fn decode_row_body(value: &[u8]) -> Result<String, WorkspaceDbError> {
    String::from_utf8(value[ROW_HEADER_LEN..].to_vec())
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
}

/// Per-note index value: `{u64 latest_ts, u32 latest_size, u32 count}`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct RecoveryIndex {
    latest_ts: u64,
    latest_size: u32,
    count: u32,
}

const INDEX_VALUE_LEN: usize = 16;

fn encode_index(index: &RecoveryIndex) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(INDEX_VALUE_LEN);
    bytes.extend_from_slice(&index.latest_ts.to_be_bytes());
    bytes.extend_from_slice(&index.latest_size.to_be_bytes());
    bytes.extend_from_slice(&index.count.to_be_bytes());
    bytes
}

fn decode_index(value: &[u8]) -> Result<RecoveryIndex, WorkspaceDbError> {
    if value.len() != INDEX_VALUE_LEN {
        return Err(WorkspaceDbError::Storage(
            "recovery index value has an unexpected size".to_string(),
        ));
    }
    Ok(RecoveryIndex {
        latest_ts: u64::from_be_bytes(value[0..8].try_into().unwrap()),
        latest_size: u32::from_be_bytes(value[8..12].try_into().unwrap()),
        count: u32::from_be_bytes(value[12..16].try_into().unwrap()),
    })
}

/// Lines added/removed between two bodies, computed in Rust at capture time.
fn storage_error<E: std::fmt::Display>(error: E) -> WorkspaceDbError {
    WorkspaceDbError::Storage(error.to_string())
}

fn line_counts(older: &str, newer: &str) -> (u32, u32) {
    let diff = TextDiff::from_lines(older, newer);
    let mut added = 0u32;
    let mut removed = 0u32;
    for change in diff.iter_all_changes() {
        match change.tag() {
            similar::ChangeTag::Delete => removed += 1,
            similar::ChangeTag::Insert => added += 1,
            similar::ChangeTag::Equal => {}
        }
    }
    (added, removed)
}

fn read_index(
    index: &Table<'_, &str, &[u8]>,
    path: &str,
) -> Result<RecoveryIndex, WorkspaceDbError> {
    match index
        .get(path)
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
    {
        Some(value) => decode_index(value.value()),
        None => Ok(RecoveryIndex {
            latest_ts: 0,
            latest_size: 0,
            count: 0,
        }),
    }
}

fn read_body(
    rows: &Table<'_, &str, &[u8]>,
    path: &str,
    timestamp: u64,
) -> Result<String, WorkspaceDbError> {
    let value = rows
        .get(version_key(path, timestamp).as_str())
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        .ok_or_else(|| WorkspaceDbError::Storage("recovery row vanished mid-transaction".to_string()))?;
    decode_row_body(value.value())
}

/// Write one row plus its index and age entries atomically.
#[allow(clippy::too_many_arguments)]
fn write_version(
    rows: &mut Table<'_, &str, &[u8]>,
    index: &mut Table<'_, &str, &[u8]>,
    by_ts: &mut Table<'_, &str, &[u8]>,
    pending: &mut Table<'_, &str, u64>,
    path: &str,
    timestamp: u64,
    prev_ts: u64,
    body: &str,
    reason: u8,
    stats: (u32, u32, bool),
) -> Result<(), WorkspaceDbError> {
    rows.insert(
        version_key(path, timestamp).as_str(),
        encode_row(reason, timestamp, prev_ts, body, stats).as_slice(),
    )
    .map_err(storage_error)?;
    let mut value = read_index(index, path)?;
    value.latest_ts = timestamp;
    value.latest_size = body.len() as u32;
    value.count += 1;
    index
        .insert(path, encode_index(&value).as_slice())
        .map_err(storage_error)?;
    by_ts
        .insert(ts_index_key(timestamp, path).as_str(), &[][..])
        .map_err(storage_error)?;
    pending.remove(path).map_err(storage_error)?;
    Ok(())
}

impl WorkspaceDb {
    /// Record one version, throttled and deduplicated, in a single
    /// transaction: the index read, the identical-content check, and the row
    /// write all see the same snapshot, so two racing saves cannot drift.
    /// Returns the timestamp the version was stored under, or `None` when the
    /// capture was skipped (identical content or inside the window unless
    /// `force`).
    pub fn capture_version(
        &self,
        path: &str,
        content: &str,
        reason: &str,
        now: u64,
        force: bool,
    ) -> Result<Option<u64>, WorkspaceDbError> {
        enum Outcome {
            Skip,
            Record(u64),
        }
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let outcome = {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let mut pending = txn.open_table(FILE_RECOVERY_PENDING).map_err(storage_error)?;

            let index_value = read_index(&index, path)?;
            let (latest_ts, latest_size) = (index_value.latest_ts, index_value.latest_size);

            let mut prev_body: Option<String> = None;
            let identical = latest_ts != 0
                && content.len() as u32 == latest_size
                && {
                    let body = read_body(&rows, path, latest_ts)?;
                    prev_body = Some(body.clone());
                    body == content
                };
            if identical {
                pending.remove(path).map_err(storage_error)?;
                Outcome::Skip
            } else if !force
                && latest_ts != 0
                && now.saturating_sub(latest_ts) < RECOVERY_INTERVAL_MS
            {
                pending.insert(path, now).map_err(storage_error)?;
                Outcome::Skip
            } else {
                let mut timestamp = now;
                while rows
                    .get(version_key(path, timestamp).as_str())
                    .map_err(storage_error)?
                    .is_some()
                {
                    timestamp += 1;
                }
                let stats = if latest_ts == 0 {
                    (0, 0, false)
                } else {
                    let prev = match prev_body {
                        Some(body) => body,
                        None => read_body(&rows, path, latest_ts)?,
                    };
                    if prev.len() <= RECOVERY_DIFF_LIMIT && content.len() <= RECOVERY_DIFF_LIMIT {
                        let (added, removed) = line_counts(&prev, content);
                        (added, removed, true)
                    } else {
                        (0, 0, false)
                    }
                };
                write_version(
                    &mut rows,
                    &mut index,
                    &mut by_ts,
                    &mut pending,
                    path,
                    timestamp,
                    latest_ts,
                    content,
                    reason_code(reason),
                    stats,
                )?;
                Outcome::Record(timestamp)
            }
        };
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(match outcome {
            Outcome::Record(timestamp) => Some(timestamp),
            Outcome::Skip => None,
        })
    }

    /// Capture the content of notes removed by a delete, in one transaction:
    /// a folder delete must not pay a durable commit per note.
    pub fn record_deleted_files(&self, files: &[(String, String)]) -> Result<(), WorkspaceDbError> {
        if files.is_empty() {
            return Ok(());
        }
        let now = crate::commands::recovery::now_ms();
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let mut pending = txn.open_table(FILE_RECOVERY_PENDING).map_err(storage_error)?;
            for (path, content) in files {
                let value = read_index(&index, path)?;
                let stats = if value.latest_ts == 0 {
                    (0, 0, false)
                } else {
                    let prev = read_body(&rows, path, value.latest_ts)?;
                    if prev.len() <= RECOVERY_DIFF_LIMIT && content.len() <= RECOVERY_DIFF_LIMIT {
                        let (added, removed) = line_counts(&prev, content);
                        (added, removed, true)
                    } else {
                        (0, 0, false)
                    }
                };
                let mut timestamp = now;
                while rows
                    .get(version_key(path, timestamp).as_str())
                    .map_err(storage_error)?
                    .is_some()
                {
                    timestamp += 1;
                }
                write_version(
                    &mut rows,
                    &mut index,
                    &mut by_ts,
                    &mut pending,
                    path,
                    timestamp,
                    value.latest_ts,
                    content,
                    CODE_DELETED,
                    stats,
                )?;
            }
        }
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
    }

    /// Every timeline version for one note, newest first. Decodes 31-byte row
    /// headers; bodies stay on disk.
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
            let header = decode_row_header(value.value())?;
            list.push(version_from_key_and_header(key.value(), &header));
        }
        list.sort_by_key(|entry| std::cmp::Reverse(entry.timestamp));
        Ok(list)
    }

    /// The newest version for one note: one index read, no payload scan.
    pub fn latest_recovery_version(
        &self,
        path: &str,
    ) -> Result<Option<RecoveryVersion>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let index = read_txn
            .open_table(FILE_RECOVERY_INDEX)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let latest = index
            .get(path)
            .map_err(storage_error)?
            .map(|value| decode_index(value.value()))
            .transpose()?
            .map(|index| index.latest_ts)
            .unwrap_or(0);
        if latest == 0 {
            return Ok(None);
        }
        let rows = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let value = rows
            .get(version_key(path, latest).as_str())
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            .ok_or_else(|| {
                WorkspaceDbError::Storage("recovery index points at a missing row".to_string())
            })?;
        let header = decode_row_header(value.value())?;
        Ok(Some(version_from_key_and_header(
            &version_key(path, latest),
            &header,
        )))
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
        match table
            .get(version_key(path, timestamp).as_str())
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            Some(value) => Ok(Some(decode_row_body(value.value())?)),
            None => Ok(None),
        }
    }

    /// Every note with at least one timeline version, from keys alone.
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
            let (key, _) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            if let Some((path, _)) = key.value().rsplit_once(':') {
                paths.insert(path.to_string());
            }
        }
        Ok(paths.into_iter().collect())
    }

    /// Drop pending marks, returning the paths that were queued.
    pub fn drain_pending(&self) -> Result<Vec<String>, WorkspaceDbError> {
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let paths = {
            let mut pending = txn
                .open_table(FILE_RECOVERY_PENDING)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let mut paths = Vec::new();
            for entry in pending
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                let (key, _) =
                    entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                paths.push(key.value().to_string());
            }
            for path in &paths {
                pending
                    .remove(path.as_str())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            paths
        };
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(paths)
    }

    /// Reclaim versions older than the cutoff via the age index.
    pub fn purge_expired_versions(&self, max_age_secs: u64) -> Result<usize, WorkspaceDbError> {
        let cutoff = crate::commands::recovery::now_ms()
            .saturating_sub(max_age_secs.saturating_mul(1000));
        let upper = ts_index_key(cutoff.saturating_add(1), "");
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut count = 0;
        {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let mut expired: Vec<(u64, String)> = Vec::new();
            for entry in by_ts
                .range(..upper.as_str())
                .map_err(storage_error)?
            {
                let (key, _) = entry.map_err(storage_error)?;
                let raw = key.value();
                let timestamp: u64 = raw[..19].parse().map_err(|error| {
                    WorkspaceDbError::Storage(format!("bad recovery age key: {error}"))
                })?;
                expired.push((timestamp, raw[19..].to_string()));
            }
            for (timestamp, path) in &expired {
                rows.remove(version_key(path, *timestamp).as_str()).map_err(storage_error)?;
                by_ts.remove(ts_index_key(*timestamp, path).as_str()).map_err(storage_error)?;
                count += 1;
            }
            // Reset indexes for paths whose rows were reclaimed.
            let mut touched: Vec<String> = expired.iter().map(|(_, path)| path.clone()).collect();
            touched.sort();
            touched.dedup();
            for path in touched {
                let prefix = format!("{path}:");
                let mut latest_ts = 0u64;
                let mut latest_size = 0u32;
                let mut remaining = 0u32;
                for entry in rows
                    .range(prefix.as_str()..)
                    .map_err(storage_error)?
                {
                    let (key, value) = entry.map_err(storage_error)?;
                    if !key.value().starts_with(&prefix) {
                        break;
                    }
                    let header = decode_row_header(value.value())?;
                    remaining += 1;
                    if header.timestamp > latest_ts {
                        latest_ts = header.timestamp;
                        latest_size = header.body_len;
                    }
                }
                if remaining == 0 {
                    index.remove(path.as_str()).map_err(storage_error)?;
                } else {
                    index
                        .insert(
                            path.as_str(),
                            encode_index(&RecoveryIndex {
                                latest_ts,
                                latest_size,
                                count: remaining,
                            })
                            .as_slice(),
                        )
                        .map_err(storage_error)?;
                }
            }
        }
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(count)
    }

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
        }
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let converted;
        {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let mut legacy: Vec<(String, u64, String, u8)> = Vec::new();
            let mut stale_keys: Vec<String> = Vec::new();
            for entry in rows
                .iter()
                .map_err(storage_error)?
            {
                let (key, value) = entry.map_err(storage_error)?;
                let raw = value.value();
                if raw.first() == Some(&ROW_VERSION) {
                    continue;
                }
                let key_text = key.value().to_string();
                match serde_json::from_slice::<LegacyRecoveryRow>(raw) {
                    Ok(record) => {
                        if is_timeline_reason(&record.reason) {
                            legacy.push((key_text, record.timestamp, record.content, reason_code(&record.reason)));
                        } else {
                            stale_keys.push(key_text);
                        }
                    }
                    Err(_) => stale_keys.push(key_text),
                }
            }
            converted = legacy.len();
            // Rewrite each legacy row in place under its own key: the key
            // carries the authoritative timestamp for rows whose payload
            // predated the stored-size field.
            let mut latest: std::collections::HashMap<String, (u64, u32, u32)> =
                std::collections::HashMap::new();
            for (key, _payload_ts, content, code) in &legacy {
                let (path, key_ts) = key
                    .rsplit_once(':')
                    .ok_or_else(|| {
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
                let entry = latest.entry(path.to_string()).or_insert((0, 0, 0));
                if timestamp > entry.0 {
                    entry.0 = timestamp;
                    entry.1 = content.len() as u32;
                }
                entry.2 += 1;
            }
            for (path, (latest_ts, latest_size, count)) in latest {
                index
                    .insert(
                        path.as_str(),
                        encode_index(&RecoveryIndex {
                            latest_ts,
                            latest_size,
                            count,
                        })
                        .as_slice(),
                    )
                    .map_err(storage_error)?;
            }
            for key in stale_keys {
                rows.remove(key.as_str()).map_err(storage_error)?;
            }
        }
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(converted)
    }
}

fn version_from_key_and_header(key: &str, header: &RowHeader) -> RecoveryVersion {
    let (path, key_ts) = key
        .rsplit_once(':')
        .map(|(path, ts)| (path, ts.to_string()))
        .unwrap_or((key, header.timestamp.to_string()));
    RecoveryVersion {
        path: path.to_string(),
        timestamp: key_ts.parse().unwrap_or(header.timestamp),
        size_bytes: header.body_len as usize,
        reason: header.reason.to_string(),
        prev_timestamp: header.prev_timestamp,
        added_lines: header.added_lines,
        removed_lines: header.removed_lines,
        stats_valid: header.stats_valid,
    }
}

/// Rows written before the binary format existed.
#[derive(Deserialize)]
struct LegacyRecoveryRow {
    path: String,
    #[serde(default)]
    timestamp: u64,
    #[serde(default)]
    content: String,
    #[serde(default)]
    reason: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    const T0: u64 = 1_700_000_000_000;

    fn open() -> (tempfile::TempDir, WorkspaceDb) {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
        (dir, db)
    }

    fn capture(db: &WorkspaceDb, path: &str, content: &str, now: u64) -> Option<u64> {
        db.capture_version(path, content, REASON_EDITED, now, false)
            .unwrap()
    }

    #[test]
    fn versions_roundtrip_in_newest_first_order() {
        let (_dir, db) = open();
        assert_eq!(capture(&db, "notes/hello.md", "first", T0), Some(T0));
        assert_eq!(
            capture(&db, "notes/hello.md", "second", T0 + RECOVERY_INTERVAL_MS),
            Some(T0 + RECOVERY_INTERVAL_MS)
        );

        let list = db.list_recovery_versions("notes/hello.md").unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].timestamp, T0 + RECOVERY_INTERVAL_MS);
        assert_eq!(list[0].reason, REASON_EDITED);
        assert_eq!(list[0].size_bytes, "second".len());
        assert_eq!(list[0].prev_timestamp, Some(T0));

        let content = db
            .get_recovery_version("notes/hello.md", T0)
            .unwrap()
            .expect("content");
        assert_eq!(content, "first");
        assert_eq!(db.get_recovery_version("notes/hello.md", 999).unwrap(), None);
        assert_eq!(
            db.list_recovery_files().unwrap(),
            vec!["notes/hello.md".to_string()]
        );
    }

    #[test]
    fn capture_skips_identical_content_and_queues_inside_the_window() {
        let (_dir, db) = open();
        assert_eq!(capture(&db, "a.md", "one", T0), Some(T0));
        assert_eq!(capture(&db, "a.md", "one", T0 + 1_000), None);
        assert_eq!(capture(&db, "a.md", "two", T0 + 1_000), None);

        let read_txn = db.db.begin_read().unwrap();
        let pending = read_txn.open_table(FILE_RECOVERY_PENDING).unwrap();
        assert!(pending.get("a.md").unwrap().is_some());

        assert_eq!(
            capture(&db, "a.md", "two", T0 + RECOVERY_INTERVAL_MS),
            Some(T0 + RECOVERY_INTERVAL_MS)
        );
        assert_eq!(db.list_recovery_versions("a.md").unwrap().len(), 2);
    }

    #[test]
    fn pending_marks_survive_a_database_reopen() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        {
            let db = WorkspaceDb::open_or_create(&path).expect("open");
            capture(&db, "a.md", "one", T0).unwrap();
            assert_eq!(capture(&db, "a.md", "two", T0 + 1_000), None);
        }

        let reopened = WorkspaceDb::open_or_create(&path).expect("reopen");
        assert_eq!(reopened.drain_pending().unwrap(), vec!["a.md"]);
        assert_eq!(reopened.drain_pending().unwrap(), Vec::<String>::new());
    }

    #[test]
    fn index_stays_consistent_with_rows() {
        let (_dir, db) = open();
        capture(&db, "a.md", "one", T0).unwrap();
        capture(&db, "a.md", "two", T0 + RECOVERY_INTERVAL_MS).unwrap();
        capture(&db, "b.md", "other", T0 + RECOVERY_INTERVAL_MS).unwrap();

        let read_txn = db.db.begin_read().unwrap();
        let index = read_txn.open_table(FILE_RECOVERY_INDEX).unwrap();
        let a = decode_index(index.get("a.md").unwrap().unwrap().value()).unwrap();
        assert_eq!(a.latest_ts, T0 + RECOVERY_INTERVAL_MS);
        assert_eq!(a.latest_size, 3);
        assert_eq!(a.count, 2);
    }

    #[test]
    fn captured_stats_count_lines_against_the_previous_version() {
        let (_dir, db) = open();
        capture(&db, "a.md", "one\ntwo\n", T0).unwrap();
        capture(&db, "a.md", "one\nthree\nfour\n", T0 + RECOVERY_INTERVAL_MS).unwrap();

        let list = db.list_recovery_versions("a.md").unwrap();
        assert!(list[0].stats_valid);
        assert_eq!(list[0].added_lines, 2);
        assert_eq!(list[0].removed_lines, 1);
        assert_eq!(list[0].prev_timestamp, Some(T0));
    }

    #[test]
    fn deletion_records_carry_the_key_timestamp_and_stats() {
        let (_dir, db) = open();
        capture(&db, "a.md", "one\ntwo\n", T0).unwrap();
        db.record_deleted_files(&[("a.md".to_string(), "one\nchanged\n".to_string())])
            .unwrap();

        let list = db.list_recovery_versions("a.md").unwrap();
        assert_eq!(list[0].reason, REASON_DELETED);
        assert!(list[0].timestamp > 1_700_000_000_000);
        assert!(list[0].stats_valid);
        assert_eq!(list[0].removed_lines, 1);
        assert_eq!(list[0].added_lines, 1);

        let content = db.get_recovery_version("a.md", list[0].timestamp).unwrap();
        assert_eq!(content.as_deref(), Some("one\nchanged\n"));
    }

    #[test]
    fn versions_expire_at_the_retention_cutoff() {
        let (_dir, db) = open();
        capture(&db, "notes/old.md", "old", T0).unwrap();
        assert_eq!(db.purge_expired_versions(0).unwrap(), 1);
        assert!(db.list_recovery_files().unwrap().is_empty());
        let read_txn = db.db.begin_read().unwrap();
        assert!(read_txn
            .open_table(FILE_RECOVERY_INDEX)
            .unwrap()
            .get("notes/old.md")
            .unwrap()
            .is_none());
    }

    #[test]
    fn purge_only_removes_expired_rows() {
        let (_dir, db) = open();
        capture(&db, "a.md", "old", T0).unwrap();
        capture(&db, "a.md", "new", T0 + RECOVERY_INTERVAL_MS).unwrap();
        assert_eq!(db.purge_expired_versions(0).unwrap(), 2);
        assert!(db.list_recovery_versions("a.md").unwrap().is_empty());
    }

    #[test]
    fn legacy_rows_convert_to_binary_and_build_indexes() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        let legacy_edited = serde_json::to_vec(&serde_json::json!({
            "path": "a.md", "timestamp": 1_000, "content": "kept", "reason": "edited"
        }))
        .unwrap();
        let legacy_autosave = serde_json::to_vec(&serde_json::json!({
            "path": "b.md", "timestamp": 2_000, "content": "autosave", "reason": "autosave"
        }))
        .unwrap();
        let write_txn = db.db.begin_write().unwrap();
        {
            let mut rows = write_txn.open_table(FILE_RECOVERY_TABLE).unwrap();
            rows.insert("a.md:1000", legacy_edited.as_slice()).unwrap();
            rows.insert("b.md:2000", legacy_autosave.as_slice()).unwrap();
        }
        write_txn.commit().unwrap();

        assert_eq!(db.backfill_legacy_recovery_rows().unwrap(), 1);
        let list = db.list_recovery_versions("a.md").unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].timestamp, 1_000);
        assert_eq!(list[0].size_bytes, 4);
        assert_eq!(db.list_recovery_files().unwrap().len(), 1);
        assert_eq!(db.backfill_legacy_recovery_rows().unwrap(), 0);
    }

    #[test]
    fn timestamp_crosses_ipc_as_a_decimal_string() {
        let meta = RecoveryVersion {
            path: "notes/hello.md".to_string(),
            timestamp: 1_763_489_946_123,
            size_bytes: 42,
            reason: REASON_EDITED.to_string(),
            prev_timestamp: Some(1_763_489_946_000),
            added_lines: 3,
            removed_lines: 1,
            stats_valid: true,
        };
        let encoded = serde_json::to_value(&meta).unwrap();
        assert_eq!(encoded["timestamp"], "1763489946123");
        assert_eq!(encoded["prev_timestamp"], "1763489946000");
        let decoded: RecoveryVersion = serde_json::from_value(encoded).unwrap();
        assert_eq!(decoded.timestamp, 1_763_489_946_123);
        assert_eq!(decoded.prev_timestamp, Some(1_763_489_946_000));
    }
}
