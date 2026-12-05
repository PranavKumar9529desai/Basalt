//! On-disk encoding and key layout for recovery rows and the per-note index.

use redb::{ReadableTable, Table};
use similar::TextDiff;

use super::super::WorkspaceDbError;
use super::{
    RecoveryIndex, RecoveryVersion, RowHeader, CODE_DELETED, CODE_EDITED, CODE_RESTORED,
    FLAG_STATS, INDEX_VALUE_LEN, INDEX_VALUE_LEN_LEGACY, REASON_DELETED, REASON_EDITED,
    REASON_RESTORED, ROW_HEADER_LEN, ROW_VERSION,
};

pub(super) fn reason_code(reason: &str) -> u8 {
    match reason {
        REASON_DELETED => CODE_DELETED,
        REASON_RESTORED => CODE_RESTORED,
        _ => CODE_EDITED,
    }
}

pub(super) fn reason_str(code: u8) -> &'static str {
    match code {
        CODE_DELETED => REASON_DELETED,
        CODE_RESTORED => REASON_RESTORED,
        _ => REASON_EDITED,
    }
}

pub(super) fn is_timeline_reason(reason: &str) -> bool {
    matches!(reason, REASON_EDITED | REASON_DELETED | REASON_RESTORED)
}

pub(super) fn version_key(path: &str, timestamp: u64) -> String {
    format!("{path}:{timestamp}")
}

pub(super) fn split_version_key(key: &str) -> Option<(&str, u64)> {
    let (path, ts) = key.rsplit_once(':')?;
    let timestamp = ts.parse().ok()?;
    Some((path, timestamp))
}

pub(super) fn ts_index_key(timestamp: u64, path: &str) -> String {
    format!("{timestamp:019}{path}")
}

pub(super) fn rewrite_row_timestamp(raw: &mut [u8], new_ts: u64) {
    if raw.len() >= ROW_HEADER_LEN && raw[0] == ROW_VERSION {
        raw[2..10].copy_from_slice(&new_ts.to_be_bytes());
    }
}

pub(super) fn encode_row(
    reason: u8,
    timestamp: u64,
    prev_ts: u64,
    body: &str,
    stats: (u32, u32, bool),
) -> Vec<u8> {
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

pub(super) fn decode_row_header(value: &[u8]) -> Result<RowHeader, WorkspaceDbError> {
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
        body_len,
        added_lines: u32::from_be_bytes(value[22..26].try_into().unwrap()),
        removed_lines: u32::from_be_bytes(value[26..30].try_into().unwrap()),
        reason,
        stats_valid: value[30] & FLAG_STATS != 0,
    })
}

pub(super) fn decode_row_body(value: &[u8]) -> Result<String, WorkspaceDbError> {
    if value.len() < ROW_HEADER_LEN {
        return Err(WorkspaceDbError::Storage(
            "recovery row is shorter than header".to_string(),
        ));
    }
    String::from_utf8(value[ROW_HEADER_LEN..].to_vec())
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
}

pub(super) fn encode_index(index: &RecoveryIndex) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(INDEX_VALUE_LEN);
    bytes.extend_from_slice(&index.latest_ts.to_be_bytes());
    bytes.extend_from_slice(&index.latest_size.to_be_bytes());
    bytes
}

pub(super) fn decode_index(value: &[u8]) -> Result<RecoveryIndex, WorkspaceDbError> {
    if value.len() != INDEX_VALUE_LEN && value.len() != INDEX_VALUE_LEN_LEGACY {
        return Err(WorkspaceDbError::Storage(
            "recovery index value has an unexpected size".to_string(),
        ));
    }
    Ok(RecoveryIndex {
        latest_ts: u64::from_be_bytes(value[0..8].try_into().unwrap()),
        latest_size: u32::from_be_bytes(value[8..12].try_into().unwrap()),
    })
}

pub(super) fn storage_error<E: std::fmt::Display>(error: E) -> WorkspaceDbError {
    WorkspaceDbError::Storage(error.to_string())
}

/// Lines added/removed between two bodies, computed in Rust at capture time.
pub(super) fn line_counts(older: &str, newer: &str) -> (u32, u32) {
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

pub(super) fn read_index(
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
        }),
    }
}

pub(super) fn read_body(
    rows: &Table<'_, &str, &[u8]>,
    path: &str,
    timestamp: u64,
) -> Result<String, WorkspaceDbError> {
    let value = rows
        .get(version_key(path, timestamp).as_str())
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        .ok_or_else(|| {
            WorkspaceDbError::Storage("recovery row vanished mid-transaction".to_string())
        })?;
    decode_row_body(value.value())
}

/// Write one row plus its index and age entries atomically.
#[allow(clippy::too_many_arguments)]
pub(super) fn write_version(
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
    index
        .insert(path, encode_index(&value).as_slice())
        .map_err(storage_error)?;
    by_ts
        .insert(ts_index_key(timestamp, path).as_str(), &[][..])
        .map_err(storage_error)?;
    pending.remove(path).map_err(storage_error)?;
    Ok(())
}

pub(super) fn version_from_key_and_header(key: &str, header: &RowHeader) -> RecoveryVersion {
    let timestamp = split_version_key(key)
        .map(|(_, ts)| ts)
        .unwrap_or(header.timestamp);
    RecoveryVersion {
        timestamp,
        size_bytes: header.body_len as usize,
        reason: header.reason.to_string(),
        added_lines: header.added_lines,
        removed_lines: header.removed_lines,
        stats_valid: header.stats_valid,
    }
}
