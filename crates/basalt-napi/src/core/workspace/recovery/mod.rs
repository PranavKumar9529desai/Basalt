//! File recovery store: captured versions live in the workspace database.
//!
//! One binary row per version keyed `path:timestamp`, a per-note index that
//! answers the throttle anchor without touching payloads, an age index so
//! retention is a range delete, and a durable pending set for notes queued
//! inside the throttle window.

use redb::TableDefinition;
use serde::{Deserialize, Serialize};

mod codec;
mod legacy;
mod migrate;
mod timeline;

#[cfg(test)]
mod tests;

/// True when `path` is an editable UTF-8 text leaf covered by File Recovery
/// (`.md`, `.canvas`, `.excalidraw`, `.base`, including `.excalidraw.md`).
#[must_use]
pub fn is_recovery_text_leaf(path: &str) -> bool {
    let file_name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let Some((stem, ext)) = file_name.rsplit_once('.') else {
        return false;
    };
    if stem.is_empty() {
        return false;
    }
    ext.eq_ignore_ascii_case("md")
        || ext.eq_ignore_ascii_case("canvas")
        || ext.eq_ignore_ascii_case("excalidraw")
        || ext.eq_ignore_ascii_case("base")
}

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
/// the flush work. No in-memory pending state. The value is the mark time; a
/// mark is removed only when its capture commits.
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

/// One timeline version as it crosses IPC. Timestamps are decimal strings:
/// napi turns JS numbers above `u32::MAX` into floats (`as_u64()` → `None`)
/// and emits the same magnitude back as BigInt, so a string is the only form
/// that survives both directions unchanged.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ts_rs::TS)]
pub struct RecoveryVersion {
    #[serde(with = "timestamp_string")]
    #[ts(type = "string")]
    pub timestamp: u64,
    pub size_bytes: usize,
    #[ts(type = "\"deleted\" | \"edited\" | \"restored\"")]
    pub reason: String,
    /// Line counts against the previous version; valid when `stats_valid`.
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

/// Binary row layout (fixed 31-byte header, then the raw UTF-8 body):
/// `[u8 ver][u8 reason][u64 ts][u64 prev_ts][u32 body_len][u32 added][u32 removed][u8 flags][body]`
/// Listing decodes the header and the key only; the body is read on demand.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowHeader {
    pub timestamp: u64,
    pub body_len: u32,
    pub added_lines: u32,
    pub removed_lines: u32,
    pub reason: &'static str,
    pub stats_valid: bool,
}

const ROW_HEADER_LEN: usize = 31;

/// Per-note index value: `{u64 latest_ts, u32 latest_size}`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RecoveryIndex {
    pub latest_ts: u64,
    pub latest_size: u32,
}

const INDEX_VALUE_LEN: usize = 12;
/// Older builds also stored a u32 version count; its trailing bytes are read
/// and dropped so a database written then still opens.
const INDEX_VALUE_LEN_LEGACY: usize = 16;
