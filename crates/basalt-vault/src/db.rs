//! Persistent, incremental ACID storage for vault metadata and links using `redb`.
//!
//! Provides sub-millisecond incremental updates for single-note edits and avoids
//! serializing monolithic cache files across 25k notes.

use crate::indexer::FileStamp;
use crate::note_record::{DecodedNoteRow, NoteRecord, RowFields};
use basalt_graph::{NodeId, StringArena};
use basalt_types::{AssetInfo, FileMetadata, FrontmatterPool, VaultPath};
use parking_lot::Mutex;
use rayon::prelude::*;
use redb::{Database, DatabaseError, ReadableTable, ReadableTableMetadata, TableDefinition};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use thiserror::Error;

/// On-disk schema version for the vault cache.
///
/// 4-8: see prior history (`FileMetadata` / task fields evolution).
/// 9: compact `NoteRecord` rows in postcard-varint encoding with a fixed
///    37-byte header (mtime, ctime, exact stamp, path id) sharing the flat
///    `frontmatter_pool` dictionary; assets and empty directories persist
///    alongside.
/// 10: unified `StringArena` persistence (compact length-prefixed chunks +
///    incremental delta table) and `NodeId`-based note rows; frontmatter pool
///    holds only frontmatter keys/values.
pub const DB_VERSION: u32 = 10;

/// redb's builder defaults to a 1 GiB page cache (split 90/10 read/write), so
/// for a 25k vault whose database is ~33 MB nothing bounds how much of it stays
/// resident through mimalloc. The OS page cache already holds those bytes; the
/// redb cache only needs to absorb page decode, not storage.
const DB_CACHE_BYTES: usize = 8 * 1024 * 1024;

/// One cache policy for both database lifespans (`open` and `create`).
fn db_builder() -> redb::Builder {
    let mut builder = redb::Builder::new();
    builder.set_cache_size(DB_CACHE_BYTES);
    builder
}

#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct LocalGraph {
    pub nodes: std::collections::HashSet<String>,
    pub edges: Vec<(String, String)>,
}

// Table Definitions
const META_VERSION_TABLE: TableDefinition<&str, u32> = TableDefinition::new("meta_version");
const FILE_STAMPS_TABLE: TableDefinition<&str, (u64, u64)> = TableDefinition::new("file_stamps");
/// Per-path write sequence for stamp rows (plus the `""` counter key): every
/// transaction that inserts/removes a stamp row bumps the counter and
/// records it per path, so a boot-seeding merge can tell rows written after
/// its walk began (`seq != baseline`) from untouched rows.
const FILE_STAMP_SEQ_TABLE: TableDefinition<&str, u64> = TableDefinition::new("file_stamp_seq");
const FRONTMATTER_POOL_TABLE: TableDefinition<u32, &str> = TableDefinition::new("frontmatter_pool");
/// Unified string arena persisted as compact length-prefixed chunks keyed by
/// chunk sequence, with high-water metadata in `string_arena_meta`.
const STRING_ARENA_META_TABLE: TableDefinition<&str, u64> =
    TableDefinition::new("string_arena_meta");
const STRING_ARENA_CHUNKS_TABLE: TableDefinition<u64, &[u8]> =
    TableDefinition::new("string_arena_chunks");
/// Compact sequential snapshot of all note rows for fast warm hydration.
/// Rewritten atomically by `persist_vault`; incremental mutations bump
/// `NOTES_REV_KEY` so hydration falls back to `notes_metadata` until the next
/// full persist refreshes the snapshot.
const NOTES_SNAPSHOT_META_TABLE: TableDefinition<&str, u64> =
    TableDefinition::new("notes_snapshot_meta");
const NOTES_SNAPSHOT_CHUNKS_TABLE: TableDefinition<u64, &[u8]> =
    TableDefinition::new("notes_snapshot_chunks");
const NOTES_REV_KEY: &str = "notes_rev";
const SNAPSHOT_REV_KEY: &str = "snapshot_rev";
const SNAPSHOT_CHUNKS_KEY: &str = "snapshot_chunks";
const SNAPSHOT_ROWS_KEY: &str = "snapshot_rows";
const SNAPSHOT_CHUNK_MAX_BYTES: usize = 256 * 1024;
const NOTES_METADATA_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("notes_metadata");
const ASSETS_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("assets");
const EMPTY_DIRS_TABLE: TableDefinition<&str, u8> = TableDefinition::new("empty_dirs");

/// Fixed row prefix stored before each compact `NoteRecord` payload:
/// `mtime u64 | ctime u64 (u64::MAX = None) | stamp mtime_ns u64 | stamp size u64 | has_stamp u8`.
/// Keeping timing data in the same row avoids two extra b-trees with duplicate
/// path keys, which dominated redb file size.
const NOTE_HEADER_LEN: usize = 37;
const NO_CTIME: u64 = u64::MAX;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct NoteHeader {
    mtime: u64,
    ctime: Option<u64>,
    stamp: Option<FileStamp>,
    /// Pre-resolved unified arena id for the note path, when known at write
    /// time (`persist_vault`); incremental rows fall back to key lookup.
    path_id: Option<NodeId>,
}

impl NoteHeader {
    fn to_bytes(self) -> [u8; NOTE_HEADER_LEN] {
        let mut out = [0u8; NOTE_HEADER_LEN];
        out[0..8].copy_from_slice(&self.mtime.to_le_bytes());
        out[8..16].copy_from_slice(&self.ctime.unwrap_or(NO_CTIME).to_le_bytes());
        let (stamp_ns, stamp_size, has_stamp) = match self.stamp {
            Some(stamp) => (stamp.mtime_ns, stamp.size, 1u8),
            None => (0, 0, 0u8),
        };
        out[16..24].copy_from_slice(&stamp_ns.to_le_bytes());
        out[24..32].copy_from_slice(&stamp_size.to_le_bytes());
        out[32] = has_stamp;
        out[33..37].copy_from_slice(&self.path_id.map_or(u32::MAX, NodeId::as_u32).to_le_bytes());
        out
    }

    fn from_bytes(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < NOTE_HEADER_LEN {
            return None;
        }
        let mtime = u64::from_le_bytes(bytes[0..8].try_into().ok()?);
        let ctime_raw = u64::from_le_bytes(bytes[8..16].try_into().ok()?);
        let stamp_ns = u64::from_le_bytes(bytes[16..24].try_into().ok()?);
        let stamp_size = u64::from_le_bytes(bytes[24..32].try_into().ok()?);
        let has_stamp = bytes[32] != 0;
        let path_raw = u32::from_le_bytes(bytes[33..37].try_into().ok()?);
        Some(Self {
            mtime,
            ctime: (ctime_raw != NO_CTIME).then_some(ctime_raw),
            stamp: has_stamp.then_some(FileStamp {
                mtime_ns: stamp_ns,
                size: stamp_size,
            }),
            path_id: NodeId::try_new(path_raw),
        })
    }

    fn write_prefix(self, row: &mut [u8]) {
        if row.len() >= NOTE_HEADER_LEN {
            row[..NOTE_HEADER_LEN].copy_from_slice(&self.to_bytes());
        }
    }
}

/// One worker's slice of notes read and decoded in parallel during warm boot.
#[derive(Default)]
struct WarmChunk {
    paths: String,
    vals: Vec<u8>,
    rows: Vec<WarmRow>,
    /// Canonical tag keys parsed in parallel for snapshot rows.
    tags: Vec<basalt_types::TagKey>,
    /// Snapshot rows carry their path id in the header and resolve the path
    /// from the already-loaded arena instead of storing path bytes inline.
    paths_from_arena: bool,
}

struct WarmRow {
    header: NoteHeader,
    path_start: u32,
    path_end: u32,
    val_start: u32,
    val_end: u32,
    tag_start: u32,
    tag_end: u32,
    /// Frontmatter byte span `(offset, len)` relative to the row value start.
    frontmatter: Option<(u32, u32)>,
    /// Symbol `NodeId` byte span `(offset, len)` relative to the row value start.
    symbols: (u32, u32),
    tag_len: u32,
    link_len: u32,
    embed_len: u32,
    extras: Option<Box<crate::note_record::NoteExtras>>,
    leaf_kind: Option<basalt_types::DocumentKind>,
    invalid: bool,
}

fn push_warm_row(
    chunk: &mut WarmChunk,
    path: &str,
    value: &[u8],
    pool_len: u32,
) -> Result<(), VaultDbError> {
    let val_start = chunk.vals.len();
    chunk.vals.extend_from_slice(value);
    let val_end = chunk.vals.len();
    let path_start = chunk.paths.len();
    chunk.paths.push_str(path);
    let path_end = chunk.paths.len();
    let row = decode_warm_row(
        &chunk.vals[val_start..val_end],
        path_start as u32,
        path_end as u32,
        val_start as u32,
        val_end as u32,
        pool_len,
    )?;
    chunk.rows.push(row);
    Ok(())
}

fn decode_warm_row(
    row_bytes: &[u8],
    path_start: u32,
    path_end: u32,
    val_start: u32,
    val_end: u32,
    pool_len: u32,
) -> Result<WarmRow, VaultDbError> {
    let Some(header) = NoteHeader::from_bytes(row_bytes) else {
        return Err(VaultDbError::Serialization(
            postcard::Error::DeserializeUnexpectedEnd,
        ));
    };
    let mut decoded = DecodedNoteRow::decode_row(&row_bytes[NOTE_HEADER_LEN..])?;
    let mut invalid = false;
    if let Some(blob) = decoded.frontmatter {
        if basalt_types::validate_blob(blob, pool_len).is_err() {
            decoded.frontmatter = None;
            invalid = true;
        }
    }
    let base = row_bytes.as_ptr() as usize;
    let frontmatter = decoded.frontmatter.map(|blob| {
        let offset = blob.as_ptr() as usize - base;
        (offset as u32, blob.len() as u32)
    });
    let sym_offset = decoded.symbol_bytes.as_ptr() as usize - base;
    Ok(WarmRow {
        header,
        path_start,
        path_end,
        val_start,
        val_end,
        tag_start: 0,
        tag_end: 0,
        frontmatter,
        symbols: (sym_offset as u32, decoded.symbol_bytes.len() as u32),
        tag_len: decoded.tag_len,
        link_len: decoded.link_len,
        embed_len: decoded.embed_len,
        extras: decoded.extras.take(),
        leaf_kind: decoded.leaf_kind,
        invalid,
    })
}

fn bump_notes_rev(write_txn: &mut redb::WriteTransaction) -> Result<(), VaultDbError> {
    let mut table = write_txn.open_table(NOTES_SNAPSHOT_META_TABLE)?;
    let rev = table
        .get(NOTES_REV_KEY)?
        .map(|value| value.value())
        .unwrap_or(0)
        .wrapping_add(1);
    table.insert(NOTES_REV_KEY, rev)?;
    Ok(())
}

fn encode_note_row_into(
    header: NoteHeader,
    record: &NoteRecord,
    frontmatter: Option<&[u8]>,
    symbols: &[NodeId],
    buf: &mut Vec<u8>,
) -> Result<(), postcard::Error> {
    buf.clear();
    buf.extend_from_slice(&header.to_bytes());
    record.encode_row(frontmatter, symbols, buf)
}

fn encode_note_row_fields(
    header: NoteHeader,
    fields: RowFields<'_>,
) -> Result<Vec<u8>, postcard::Error> {
    let mut buf = Vec::with_capacity(NOTE_HEADER_LEN + 128);
    buf.extend_from_slice(&header.to_bytes());
    crate::note_record::encode_row_fields(fields, &mut buf)?;
    Ok(buf)
}

/// One atomic `VaultDb` commit: note upserts/deletions plus any unpersisted
/// `FrontmatterPool` and `StringArena` suffixes read directly from the
/// caller's `&Vault` under one coherent read guard.
#[derive(Default, Clone, Copy)]
pub struct DbBatch<'a> {
    pub upserts: &'a [StampedUpsert<'a>],
    pub deletions: &'a [&'a str],
    pub stamp_baseline: Option<&'a HashMap<String, u64>>,
}

#[derive(Debug, Error)]
pub enum VaultDbError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("database open/create error: {0}")]
    Database(Box<DatabaseError>),
    #[error("transaction error: {0}")]
    Transaction(Box<redb::TransactionError>),
    #[error("table error: {0}")]
    Table(Box<redb::TableError>),
    #[error("storage error: {0}")]
    Storage(Box<redb::StorageError>),
    #[error("commit error: {0}")]
    Commit(Box<redb::CommitError>),
    #[error("serialization error: {0}")]
    Serialization(#[from] postcard::Error),
    #[error("compaction error: {0}")]
    Compaction(String),
    #[error("frontmatter pool IDs are not contiguous: expected {expected}, found {found}")]
    FrontmatterPoolGap { expected: u32, found: u32 },
    #[error("string arena IDs are not contiguous: expected {expected}, found {found}")]
    StringArenaGap { expected: u32, found: u32 },
    #[error("incompatible database version: found {found}, expected {expected}")]
    VersionMismatch { found: u32, expected: u32 },
}

/// Result of probing a cache file without keeping it open.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VaultDbProbe {
    Ready,
    Busy,
    Invalid,
}

/// Result of opening and validating an existing cache file in one step.
pub enum VaultDbOpenIfReady {
    Ready(VaultDb),
    Busy,
    Invalid,
}

impl std::fmt::Debug for VaultDbOpenIfReady {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Ready(_) => f.write_str("Ready(VaultDb)"),
            Self::Busy => f.write_str("Busy"),
            Self::Invalid => f.write_str("Invalid"),
        }
    }
}

impl VaultDbError {
    pub fn is_database_already_open(&self) -> bool {
        matches!(
            self,
            VaultDbError::Database(inner)
                if matches!(inner.as_ref(), DatabaseError::DatabaseAlreadyOpen)
        )
    }
}

fn is_recoverable_corruption(error: &VaultDbError) -> bool {
    match error {
        VaultDbError::VersionMismatch { .. }
        | VaultDbError::Storage(_)
        | VaultDbError::Table(_)
        | VaultDbError::Transaction(_) => true,
        VaultDbError::Database(inner) => matches!(
            inner.as_ref(),
            DatabaseError::Storage(_) | DatabaseError::UpgradeRequired(_)
        ),
        VaultDbError::Io(_)
        | VaultDbError::Commit(_)
        | VaultDbError::Serialization(_)
        | VaultDbError::Compaction(_)
        | VaultDbError::FrontmatterPoolGap { .. }
        | VaultDbError::StringArenaGap { .. } => false,
    }
}

macro_rules! impl_boxed_from {
    ($from_ty:ty, $variant:ident) => {
        impl From<$from_ty> for VaultDbError {
            fn from(err: $from_ty) -> Self {
                Self::$variant(Box::new(err))
            }
        }
    };
}

impl_boxed_from!(DatabaseError, Database);
impl_boxed_from!(redb::TransactionError, Transaction);
impl_boxed_from!(redb::TableError, Table);
impl_boxed_from!(redb::StorageError, Storage);
impl_boxed_from!(redb::CommitError, Commit);

/// Upsert tuple with an optional creation time and exact file stamp.
pub type StampedUpsert<'a> = (
    &'a str,
    u64,
    Option<u64>,
    Option<FileStamp>,
    &'a FileMetadata,
);

/// Thread-safe handle to the persistent vault database.
#[derive(Clone)]
pub struct VaultDb {
    db: Arc<Mutex<Database>>,
    /// High-water marks of frontmatter-pool and string-arena entries already
    /// committed to redb. They advance strictly after a write transaction
    /// commits and reset to the persisted table lengths on open/populate.
    persisted_frontmatter_pool_len: Arc<AtomicUsize>,
    persisted_string_arena_len: Arc<AtomicUsize>,
}

fn read_pool_from_txn(read_txn: &redb::ReadTransaction) -> Result<FrontmatterPool, VaultDbError> {
    let pool_table = read_txn.open_table(FRONTMATTER_POOL_TABLE)?;
    let mut pool = FrontmatterPool::with_capacity_hint(pool_table.len()? as usize, 0);
    for item in pool_table.iter()? {
        let (id, value) = item?;
        let expected = pool.len() as u32;
        if id.value() != expected {
            return Err(VaultDbError::FrontmatterPoolGap {
                expected,
                found: id.value(),
            });
        }
        pool.push_loaded(value.value());
    }
    Ok(pool)
}

const ARENA_LEN_KEY: &str = "len";
const ARENA_CHUNKS_KEY: &str = "chunks";
const ARENA_TAIL_ENTRIES_KEY: &str = "tail_entries";
const ARENA_CHUNK_MAX_BYTES: usize = 32 * 1024;

#[inline]
fn varint_len(mut value: usize) -> usize {
    let mut len = 1;
    while value >= 0x80 {
        value >>= 7;
        len += 1;
    }
    len
}

#[inline]
fn write_len_varint(buf: &mut Vec<u8>, mut value: usize) {
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if value == 0 {
            buf.push(byte);
            return;
        }
        buf.push(byte | 0x80);
    }
}

#[inline]
fn read_len_varint(bytes: &[u8], pos: &mut usize) -> Result<usize, postcard::Error> {
    let mut out = 0u64;
    for i in 0..10 {
        let byte = *bytes
            .get(*pos)
            .ok_or(postcard::Error::DeserializeUnexpectedEnd)?;
        *pos += 1;
        out |= ((byte & 0x7f) as u64) << (7 * i);
        if byte & 0x80 == 0 {
            if i == 9 && byte > 1 {
                return Err(postcard::Error::DeserializeBadVarint);
            }
            return usize::try_from(out).map_err(|_| postcard::Error::DeserializeBadVarint);
        }
    }
    Err(postcard::Error::DeserializeBadVarint)
}

fn arena_len_from_meta(meta_table: &redb::Table<'_, &str, u64>) -> Result<u32, VaultDbError> {
    let len = meta_table
        .get(ARENA_LEN_KEY)?
        .map(|value| value.value())
        .unwrap_or(0);
    u32::try_from(len)
        .map_err(|_| VaultDbError::Serialization(postcard::Error::DeserializeBadEncoding))
}

/// Append strings in id order to the compact persisted arena chunk tail.
fn append_arena_strings<'a, I>(
    meta_table: &mut redb::Table<'_, &str, u64>,
    chunks_table: &mut redb::Table<'_, u64, &[u8]>,
    entries: I,
) -> Result<(), VaultDbError>
where
    I: IntoIterator<Item = &'a str>,
{
    let mut len = meta_table
        .get(ARENA_LEN_KEY)?
        .map(|value| value.value())
        .unwrap_or(0);
    let mut chunks = meta_table
        .get(ARENA_CHUNKS_KEY)?
        .map(|value| value.value())
        .unwrap_or(0);
    let mut tail_entries = meta_table
        .get(ARENA_TAIL_ENTRIES_KEY)?
        .map(|value| value.value())
        .unwrap_or(0);
    let mut tail_key = chunks.saturating_sub(1);
    let mut tail_buf = if chunks > 0 {
        let Some(guard) = chunks_table.get(tail_key)? else {
            return Err(VaultDbError::Serialization(
                postcard::Error::DeserializeUnexpectedEnd,
            ));
        };
        guard.value().to_vec()
    } else {
        Vec::new()
    };
    let mut dirty = false;
    for entry in entries {
        let encoded_len = varint_len(entry.len()).saturating_add(entry.len());
        if chunks == 0 {
            chunks = 1;
            tail_key = 0;
            tail_buf.clear();
            tail_entries = 0;
        } else if !tail_buf.is_empty()
            && tail_buf.len().saturating_add(encoded_len) > ARENA_CHUNK_MAX_BYTES
        {
            chunks_table.insert(tail_key, tail_buf.as_slice())?;
            chunks += 1;
            tail_key = chunks - 1;
            tail_buf.clear();
            tail_entries = 0;
        }
        write_len_varint(&mut tail_buf, entry.len());
        tail_buf.extend_from_slice(entry.as_bytes());
        tail_entries += 1;
        len += 1;
        dirty = true;
    }
    if !dirty {
        return Ok(());
    }
    chunks_table.insert(tail_key, tail_buf.as_slice())?;
    meta_table.insert(ARENA_LEN_KEY, len)?;
    meta_table.insert(ARENA_CHUNKS_KEY, chunks)?;
    meta_table.insert(ARENA_TAIL_ENTRIES_KEY, tail_entries)?;
    Ok(())
}

fn read_arena_from_txn(read_txn: &redb::ReadTransaction) -> Result<StringArena, VaultDbError> {
    let meta_table = read_txn.open_table(STRING_ARENA_META_TABLE)?;
    let expected_len = meta_table
        .get(ARENA_LEN_KEY)?
        .map(|value| value.value())
        .unwrap_or(0) as usize;
    let expected_chunks = meta_table
        .get(ARENA_CHUNKS_KEY)?
        .map(|value| value.value())
        .unwrap_or(0) as usize;
    let chunks_table = read_txn.open_table(STRING_ARENA_CHUNKS_TABLE)?;
    if chunks_table.len()? as usize != expected_chunks {
        return Err(VaultDbError::Serialization(
            postcard::Error::DeserializeUnexpectedEnd,
        ));
    }
    let mut arena = StringArena::with_capacity_hint(expected_len, expected_len.saturating_mul(16));
    for (next_chunk, item) in chunks_table.iter()?.enumerate() {
        let (key, value) = item?;
        if key.value() != next_chunk as u64 {
            return Err(VaultDbError::Serialization(
                postcard::Error::DeserializeBadEncoding,
            ));
        }
        let bytes = value.value();
        let mut pos = 0usize;
        while pos < bytes.len() {
            let len = read_len_varint(bytes, &mut pos)?;
            let end = pos.checked_add(len).ok_or(VaultDbError::Serialization(
                postcard::Error::DeserializeUnexpectedEnd,
            ))?;
            let raw = bytes.get(pos..end).ok_or(VaultDbError::Serialization(
                postcard::Error::DeserializeUnexpectedEnd,
            ))?;
            let text = std::str::from_utf8(raw)
                .map_err(|_| VaultDbError::Serialization(postcard::Error::DeserializeBadUtf8))?;
            arena.push_loaded_unique(text);
            pos = end;
        }
    }
    if arena.len() != expected_len {
        return Err(VaultDbError::Serialization(
            postcard::Error::DeserializeBadEncoding,
        ));
    }
    Ok(arena)
}

impl VaultDb {
    /// Fast (<0.05ms) check that the vault's redb cache exists and is healthy.
    pub fn is_valid_database(path: &Path) -> bool {
        matches!(Self::probe(path), VaultDbProbe::Ready | VaultDbProbe::Busy)
    }

    /// Open and validate an existing cache file in a single step.
    #[must_use]
    pub fn open_if_ready(path: &Path) -> VaultDbOpenIfReady {
        if !path.exists() {
            return VaultDbOpenIfReady::Invalid;
        }
        match Self::open_existing(path) {
            Ok(db) => VaultDbOpenIfReady::Ready(db),
            Err(error) if error.is_database_already_open() => VaultDbOpenIfReady::Busy,
            Err(_) => VaultDbOpenIfReady::Invalid,
        }
    }

    /// Classify a cache file without keeping it open.
    pub fn probe(path: &Path) -> VaultDbProbe {
        match Self::open_if_ready(path) {
            VaultDbOpenIfReady::Ready(_) => VaultDbProbe::Ready,
            VaultDbOpenIfReady::Busy => VaultDbProbe::Busy,
            VaultDbOpenIfReady::Invalid => VaultDbProbe::Invalid,
        }
    }

    /// Open or create a `VaultDb` at the specified file path.
    pub fn open_or_create(path: &Path) -> Result<Self, VaultDbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        if !path.exists() {
            return Self::create_fresh(path);
        }

        match Self::open_existing(path) {
            Ok(db) => Ok(db),
            Err(error) if is_recoverable_corruption(&error) => {
                eprintln!(
                    "[vault-db] recreating corrupted or outdated database at {}: {error}",
                    path.display()
                );
                std::fs::remove_file(path)?;
                Self::create_fresh(path)
            }
            Err(error) => Err(error),
        }
    }

    fn open_existing(path: &Path) -> Result<Self, VaultDbError> {
        let db = db_builder().open(path)?;
        let read_txn = db.begin_read()?;
        let version_table = read_txn.open_table(META_VERSION_TABLE)?;
        let version = version_table
            .get("version")?
            .map(|v| v.value())
            .unwrap_or(0);

        if version != DB_VERSION {
            return Err(VaultDbError::VersionMismatch {
                found: version,
                expected: DB_VERSION,
            });
        }

        let persisted_pool_len = read_txn.open_table(FRONTMATTER_POOL_TABLE)?.len()? as usize;
        let arena_meta = read_txn.open_table(STRING_ARENA_META_TABLE)?;
        let persisted_arena_len = usize::try_from(
            arena_meta
                .get(ARENA_LEN_KEY)?
                .map(|value| value.value())
                .unwrap_or(0),
        )
        .map_err(|_| VaultDbError::Serialization(postcard::Error::DeserializeBadEncoding))?;
        drop(arena_meta);
        drop(read_txn);

        Ok(Self::from_database(
            db,
            persisted_pool_len,
            persisted_arena_len,
        ))
    }

    fn create_fresh(path: &Path) -> Result<Self, VaultDbError> {
        let db = db_builder().create(path)?;
        let write_txn = db.begin_write()?;
        {
            let mut version_table = write_txn.open_table(META_VERSION_TABLE)?;
            version_table.insert("version", DB_VERSION)?;
            let _ = write_txn.open_table(NOTES_METADATA_TABLE)?;
            let _ = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
            let _ = write_txn.open_table(STRING_ARENA_META_TABLE)?;
            let _ = write_txn.open_table(STRING_ARENA_CHUNKS_TABLE)?;
            let _ = write_txn.open_table(NOTES_SNAPSHOT_META_TABLE)?;
            let _ = write_txn.open_table(NOTES_SNAPSHOT_CHUNKS_TABLE)?;
            let _ = write_txn.open_table(FILE_STAMPS_TABLE)?;
            let _ = write_txn.open_table(FILE_STAMP_SEQ_TABLE)?;
            let _ = write_txn.open_table(ASSETS_TABLE)?;
            let _ = write_txn.open_table(EMPTY_DIRS_TABLE)?;
        }
        write_txn.commit()?;

        Ok(Self::from_database(db, 0, 0))
    }

    fn from_database(db: Database, pool_len: usize, arena_len: usize) -> Self {
        Self {
            db: Arc::new(Mutex::new(db)),
            persisted_frontmatter_pool_len: Arc::new(AtomicUsize::new(pool_len)),
            persisted_string_arena_len: Arc::new(AtomicUsize::new(arena_len)),
        }
    }

    fn store_watermarks(&self, pool_len: usize, arena_len: usize) {
        self.persisted_frontmatter_pool_len
            .store(pool_len, Ordering::Release);
        self.persisted_string_arena_len
            .store(arena_len, Ordering::Release);
    }

    fn advance_watermarks(&self, pool_len: usize, arena_len: usize) {
        self.persisted_frontmatter_pool_len
            .fetch_max(pool_len, Ordering::AcqRel);
        self.persisted_string_arena_len
            .fetch_max(arena_len, Ordering::AcqRel);
    }

    /// Compact the redb file, reclaiming free pages after large deletions.
    pub fn compact(&self) -> Result<bool, VaultDbError> {
        let mut db = self.db.lock();
        db.compact()
            .map_err(|error| VaultDbError::Compaction(error.to_string()))
    }

    /// Read last-modified timestamp (seconds since Unix epoch) for a note.
    pub fn get_mtime(&self, path: &str) -> Result<Option<u64>, VaultDbError> {
        let db = self.db.lock();
        let read_txn = db.begin_read()?;
        let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
        let Some(bytes) = table.get(path)? else {
            return Ok(None);
        };
        Ok(NoteHeader::from_bytes(bytes.value()).map(|header| header.mtime))
    }

    /// Read all recorded mtimes across the entire vault.
    pub fn get_all_mtimes(&self) -> Result<HashMap<String, u64>, VaultDbError> {
        let db = self.db.lock();
        let read_txn = db.begin_read()?;
        let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
        let mut map = HashMap::new();
        for item in table.iter()? {
            let (k, v) = item?;
            if let Some(header) = NoteHeader::from_bytes(v.value()) {
                map.insert(k.value().to_string(), header.mtime);
            }
        }
        Ok(map)
    }

    /// Read all persisted exact file stamps `(mtime_ns, size)` per path.
    pub fn get_all_stamps(&self) -> Result<HashMap<String, FileStamp>, VaultDbError> {
        let db = self.db.lock();
        let read_txn = db.begin_read()?;
        let mut map = HashMap::new();
        {
            let notes = read_txn.open_table(NOTES_METADATA_TABLE)?;
            for item in notes.iter()? {
                let (k, v) = item?;
                if let Some(header) = NoteHeader::from_bytes(v.value()) {
                    if let Some(stamp) = header.stamp {
                        map.insert(k.value().to_string(), stamp);
                    }
                }
            }
        }
        let extra = read_txn.open_table(FILE_STAMPS_TABLE)?;
        for item in extra.iter()? {
            let (k, v) = item?;
            let (mtime_ns, size) = v.value();
            map.insert(k.value().to_string(), FileStamp { mtime_ns, size });
        }
        Ok(map)
    }

    /// Replace the persisted exact stamps with `stamps` (one transaction).
    pub fn replace_stamps(&self, stamps: &HashMap<String, FileStamp>) -> Result<(), VaultDbError> {
        let mut ordered: Vec<(&String, &FileStamp)> = stamps.iter().collect();
        ordered.sort_unstable_by(|a, b| a.0.cmp(b.0));
        let db = self.db.lock();
        let mut write_txn = db.begin_write()?;
        {
            let mut notes_table = write_txn.open_table(NOTES_METADATA_TABLE)?;
            let mut extra_table = write_txn.open_table(FILE_STAMPS_TABLE)?;
            let existing_extra: Vec<String> = extra_table
                .iter()?
                .map(|item| item.map(|(k, _)| k.value().to_string()))
                .collect::<Result<Vec<_>, _>>()?;
            for path in existing_extra {
                if !stamps.contains_key(&path) {
                    extra_table.remove(path.as_str())?;
                }
            }
            let mut existing_note_paths: Vec<String> =
                Vec::with_capacity(notes_table.len()? as usize);
            for item in notes_table.iter()? {
                let (k, v) = item?;
                let path = k.value().to_string();
                let should_have = stamps.contains_key(path.as_str());
                let current = NoteHeader::from_bytes(v.value());
                if should_have || current.as_ref().is_some_and(|h| h.stamp.is_some()) {
                    existing_note_paths.push(path);
                }
            }
            for path in existing_note_paths {
                let Some(guard) = notes_table.get(path.as_str())? else {
                    continue;
                };
                let mut row = guard.value().to_vec();
                drop(guard);
                let Some(mut header) = NoteHeader::from_bytes(&row) else {
                    continue;
                };
                header.stamp = stamps.get(path.as_str()).copied();
                header.write_prefix(&mut row);
                notes_table.insert(path.as_str(), row.as_slice())?;
            }
            for (path, stamp) in ordered {
                if notes_table.get(path.as_str())?.is_none() {
                    extra_table.insert(path.as_str(), (stamp.mtime_ns, stamp.size))?;
                }
            }
        }
        bump_notes_rev(&mut write_txn)?;
        write_txn.commit()?;
        Ok(())
    }

    /// Snapshot of the stamp-write sequence map.
    pub fn stamp_seq_baseline(&self) -> Result<HashMap<String, u64>, VaultDbError> {
        let db = self.db.lock();
        let read_txn = db.begin_read()?;
        let table = read_txn.open_table(FILE_STAMP_SEQ_TABLE)?;
        let mut map = HashMap::new();
        for item in table.iter()? {
            let (k, v) = item?;
            let path = k.value();
            if !path.is_empty() {
                map.insert(path.to_string(), v.value());
            }
        }
        Ok(map)
    }

    /// Boot-seeding stamp replacement that merges instead of clobbering.
    pub fn replace_stamps_merging(
        &self,
        stamps: &HashMap<String, FileStamp>,
        baseline: Option<&HashMap<String, u64>>,
    ) -> Result<(), VaultDbError> {
        let mut ordered: Vec<(&String, &FileStamp)> = stamps.iter().collect();
        ordered.sort_unstable_by(|a, b| a.0.cmp(b.0));
        let db = self.db.lock();
        let mut write_txn = db.begin_write()?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut notes_table = write_txn.open_table(NOTES_METADATA_TABLE)?;
            let mut extra_table = write_txn.open_table(FILE_STAMPS_TABLE)?;
            match write_txn.open_table(FILE_STAMP_SEQ_TABLE) {
                Ok(mut seq_table) => {
                    let counter = seq_table
                        .get("")?
                        .map(|v| v.value())
                        .unwrap_or(0)
                        .saturating_add(1);
                    seq_table.insert("", counter)?;
                    let is_protected = |seq_table: &redb::Table<'_, &str, u64>,
                                        path: &str|
                     -> Result<bool, VaultDbError> {
                        Ok(match baseline {
                            Some(baseline) => {
                                seq_table.get(path)?.map(|v| v.value())
                                    != baseline.get(path).copied()
                            }
                            None => false,
                        })
                    };

                    // Extra stamp rows (non-note paths).
                    let existing_extra: Vec<String> = extra_table
                        .iter()?
                        .map(|item| item.map(|(k, _)| k.value().to_string()))
                        .collect::<Result<Vec<_>, _>>()?;
                    for path in existing_extra {
                        if stamps.contains_key(&path) {
                            continue;
                        }
                        if !is_protected(&seq_table, &path)? {
                            extra_table.remove(path.as_str())?;
                            seq_table.remove(path.as_str())?;
                        }
                    }

                    // Note rows: update or clear header stamps.
                    let mut note_updates: Vec<(String, Vec<u8>)> = Vec::new();
                    let mut note_paths: HashSet<String> =
                        HashSet::with_capacity(notes_table.len()? as usize);
                    for item in notes_table.iter()? {
                        let (k, v) = item?;
                        let path = k.value().to_string();
                        note_paths.insert(path.clone());
                        let Some(mut header) = NoteHeader::from_bytes(v.value()) else {
                            continue;
                        };
                        if is_protected(&seq_table, &path)? {
                            continue;
                        }
                        let desired = stamps.get(path.as_str()).copied();
                        if header.stamp == desired {
                            continue;
                        }
                        header.stamp = desired;
                        let mut row = v.value().to_vec();
                        header.write_prefix(&mut row);
                        note_updates.push((path, row));
                    }
                    for (path, row) in note_updates {
                        notes_table.insert(path.as_str(), row.as_slice())?;
                        seq_table.insert(path.as_str(), counter)?;
                    }

                    // New non-note stamp rows for paths absent from notes.
                    for (path, stamp) in &ordered {
                        if note_paths.contains(path.as_str()) {
                            continue;
                        }
                        if is_protected(&seq_table, path)? {
                            continue;
                        }
                        extra_table.insert(path.as_str(), (stamp.mtime_ns, stamp.size))?;
                        seq_table.insert(path.as_str(), counter)?;
                    }
                }
                Err(e) => {
                    eprintln!("[vault-db] stamp seq table open failed, plain replace: {e}");
                    let existing_extra: Vec<String> = extra_table
                        .iter()?
                        .map(|item| item.map(|(k, _)| k.value().to_string()))
                        .collect::<Result<Vec<_>, _>>()?;
                    for path in existing_extra {
                        if !stamps.contains_key(&path) {
                            extra_table.remove(path.as_str())?;
                        }
                    }
                    let mut note_updates: Vec<(String, Vec<u8>)> = Vec::new();
                    let mut note_paths: HashSet<String> = HashSet::new();
                    for item in notes_table.iter()? {
                        let (k, v) = item?;
                        let path = k.value().to_string();
                        note_paths.insert(path.clone());
                        let Some(mut header) = NoteHeader::from_bytes(v.value()) else {
                            continue;
                        };
                        let desired = stamps.get(path.as_str()).copied();
                        if header.stamp == desired {
                            continue;
                        }
                        header.stamp = desired;
                        let mut row = v.value().to_vec();
                        header.write_prefix(&mut row);
                        note_updates.push((path, row));
                    }
                    for (path, row) in note_updates {
                        notes_table.insert(path.as_str(), row.as_slice())?;
                    }
                    for (path, stamp) in &ordered {
                        if !note_paths.contains(path.as_str()) {
                            extra_table.insert(path.as_str(), (stamp.mtime_ns, stamp.size))?;
                        }
                    }
                }
            }
        }
        bump_notes_rev(&mut write_txn)?;
        write_txn.commit()?;
        Ok(())
    }

    /// Write one file's exact stamp row (asset-shaped writes that carry no
    /// note metadata, e.g. `.base` saves through the write lane).
    pub fn set_stamp(&self, path: &str, stamp: Option<FileStamp>) -> Result<(), VaultDbError> {
        let Some(stamp) = stamp else {
            return Ok(());
        };
        let db = self.db.lock();
        let mut write_txn = db.begin_write()?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut table = write_txn.open_table(FILE_STAMPS_TABLE)?;
            table.insert(path, (stamp.mtime_ns, stamp.size))?;
            match write_txn.open_table(FILE_STAMP_SEQ_TABLE) {
                Ok(mut seq_table) => {
                    let counter = seq_table
                        .get("")?
                        .map(|v| v.value())
                        .unwrap_or(0)
                        .saturating_add(1);
                    seq_table.insert("", counter)?;
                    seq_table.insert(path, counter)?;
                }
                Err(e) => eprintln!("[vault-db] stamp seq write failed for {path}: {e}"),
            }
        }
        write_txn.commit()?;
        Ok(())
    }

    /// Read creation timestamp (seconds since Unix epoch) for a note, if recorded.
    pub fn get_ctime(&self, path: &str) -> Result<Option<u64>, VaultDbError> {
        let db = self.db.lock();
        let read_txn = db.begin_read()?;
        let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
        let Some(bytes) = table.get(path)? else {
            return Ok(None);
        };
        Ok(NoteHeader::from_bytes(bytes.value()).and_then(|header| header.ctime))
    }

    /// Read all recorded ctimes across the entire vault.
    pub fn get_all_ctimes(&self) -> Result<HashMap<String, u64>, VaultDbError> {
        let db = self.db.lock();
        let read_txn = db.begin_read()?;
        let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
        let mut map = HashMap::new();
        for item in table.iter()? {
            let (k, v) = item?;
            if let Some(ctime) = NoteHeader::from_bytes(v.value()).and_then(|h| h.ctime) {
                map.insert(k.value().to_string(), ctime);
            }
        }
        Ok(map)
    }

    /// Get total count of indexed notes in the database.
    pub fn note_count(&self) -> Result<usize, VaultDbError> {
        let db = self.db.lock();
        let read_txn = db.begin_read()?;
        let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
        Ok(table.len()? as usize)
    }

    /// Read metadata for a single note.
    pub fn get_note_metadata(&self, path: &str) -> Result<Option<FileMetadata>, VaultDbError> {
        let (row, arena) = {
            let db = self.db.lock();
            let read_txn = db.begin_read()?;
            let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
            let Some(val) = table.get(path)? else {
                return Ok(None);
            };
            let row = val.value().to_vec();
            drop(table);
            let arena = read_arena_from_txn(&read_txn)?;
            (row, arena)
        };
        if row.len() < NOTE_HEADER_LEN {
            return Ok(None);
        }
        let decoded = DecodedNoteRow::decode_row(&row[NOTE_HEADER_LEN..])?;
        Ok(Some(decoded.to_metadata(&arena)))
    }

    /// Read all notes and populate an in-memory `Vault`.
    pub fn populate_vault(&self, vault: &mut crate::Vault) -> Result<(), VaultDbError> {
        let invalid_paths = {
            let db_guard = self.db.lock();
            let db_ref: &Database = &db_guard;
            let read_txn = db_ref.begin_read()?;
            let pool = read_pool_from_txn(&read_txn)?;
            let arena = read_arena_from_txn(&read_txn)?;
            vault.frontmatter_pool = pool;
            vault.arena = arena;
            let persisted_pool_len = vault.frontmatter_pool.len();
            let persisted_arena_len = vault.arena.len();
            self.store_watermarks(persisted_pool_len, persisted_arena_len);
            let pool_len = persisted_pool_len as u32;

            let snapshot_plan = {
                let meta = read_txn.open_table(NOTES_SNAPSHOT_META_TABLE)?;
                let srev = meta.get(SNAPSHOT_REV_KEY)?.map(|value| value.value());
                let nrev = meta
                    .get(NOTES_REV_KEY)?
                    .map(|value| value.value())
                    .unwrap_or(0);
                let rows_match = meta.get(SNAPSHOT_ROWS_KEY)?.map(|value| value.value())
                    == Some(read_txn.open_table(NOTES_METADATA_TABLE)?.len()?);
                match srev {
                    Some(srev) if srev == nrev && rows_match => {
                        meta.get(SNAPSHOT_CHUNKS_KEY)?.map(|value| value.value())
                    }
                    _ => None,
                }
            };
            let chunks: Result<Vec<WarmChunk>, VaultDbError> = if let Some(chunk_count) =
                snapshot_plan
            {
                let snap_table = read_txn.open_table(NOTES_SNAPSHOT_CHUNKS_TABLE)?;
                let snap_table = &snap_table;
                let arena_ref = &vault.arena;
                let workers = std::thread::available_parallelism()
                    .map(|n| n.get())
                    .unwrap_or(4)
                    .clamp(1, 8)
                    .min(chunk_count.max(1) as usize);
                std::thread::scope(|scope| {
                    let mut handles = Vec::with_capacity(workers);
                    for wi in 0..workers {
                        let first = (wi * chunk_count as usize / workers) as u64;
                        let last = ((wi + 1) * chunk_count as usize / workers) as u64;
                        handles.push(scope.spawn(move || -> Result<WarmChunk, VaultDbError> {
                            let mut chunk = WarmChunk {
                                paths_from_arena: true,
                                ..WarmChunk::default()
                            };
                            let mut tag_scratch: Vec<basalt_types::TagKey> = Vec::new();
                            for key in first..last {
                                let guard =
                                    snap_table.get(key)?.ok_or(VaultDbError::Serialization(
                                        postcard::Error::DeserializeUnexpectedEnd,
                                    ))?;
                                let bytes = guard.value();
                                let base = chunk.vals.len();
                                let mut pos = 0usize;
                                while pos < bytes.len() {
                                    let row_len = read_len_varint(bytes, &mut pos)?;
                                    let row_start = base + pos;
                                    let row_end = row_start.checked_add(row_len).ok_or(
                                        VaultDbError::Serialization(
                                            postcard::Error::DeserializeUnexpectedEnd,
                                        ),
                                    )?;
                                    if row_end > base + bytes.len() {
                                        return Err(VaultDbError::Serialization(
                                            postcard::Error::DeserializeUnexpectedEnd,
                                        ));
                                    }
                                    let row_slice = &bytes[pos..pos + row_len];
                                    pos += row_len;
                                    let mut row = decode_warm_row(
                                        row_slice,
                                        0,
                                        0,
                                        row_start as u32,
                                        row_end as u32,
                                        pool_len,
                                    )?;
                                    if row.header.path_id.is_none() {
                                        return Err(VaultDbError::Serialization(
                                            postcard::Error::DeserializeBadEncoding,
                                        ));
                                    }
                                    let tag_start = chunk.tags.len() as u32;
                                    let tag_bytes = row.tag_len as usize * 4;
                                    let sym_start = row.symbols.0 as usize;
                                    let sym_end = sym_start + row.symbols.1 as usize;
                                    if sym_start + tag_bytes > sym_end {
                                        return Err(VaultDbError::Serialization(
                                            postcard::Error::DeserializeBadEncoding,
                                        ));
                                    }
                                    tag_scratch.clear();
                                    for chunk_bytes in row_slice[sym_start..sym_start + tag_bytes]
                                        .as_chunks::<4>()
                                        .0
                                    {
                                        let raw = u32::from_le_bytes(*chunk_bytes);
                                        let Some(id) = basalt_graph::NodeId::try_new(raw) else {
                                            continue;
                                        };
                                        let Some(text) = arena_ref.get_string(id) else {
                                            continue;
                                        };
                                        if let Ok(key) = basalt_types::TagKey::parse(text) {
                                            tag_scratch.push(key);
                                        }
                                    }
                                    if tag_scratch.len() > 1 {
                                        tag_scratch.sort_unstable();
                                        tag_scratch.dedup();
                                    }
                                    chunk.tags.extend_from_slice(&tag_scratch);
                                    let tag_end = chunk.tags.len() as u32;
                                    row.tag_start = tag_start;
                                    row.tag_end = tag_end;
                                    chunk.rows.push(row);
                                }
                                chunk.vals.extend_from_slice(bytes);
                            }
                            Ok(chunk)
                        }));
                    }
                    let mut out = Vec::with_capacity(workers);
                    for handle in handles {
                        match handle.join() {
                            Ok(Ok(chunk)) => out.push(chunk),
                            Ok(Err(error)) => return Err(error),
                            Err(_) => {
                                return Err(VaultDbError::Serialization(
                                    postcard::Error::DeserializeUnexpectedEnd,
                                ))
                            }
                        }
                    }
                    Ok(out)
                })
            } else {
                // Fixed lexicographic key-range partitions cover all UTF-8 paths
                // without a preliminary full-table scan, letting each worker open
                // its own range over the shared read-only table.
                const BOUNDS: &[&str] = &[
                    "B", "D", "F", "H", "J", "L", "N", "P", "R", "T", "V", "X", "Z", "[",
                ];
                let range_count = BOUNDS.len() + 1;
                let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
                let table = &table;
                (0..range_count)
                    .into_par_iter()
                    .map(|ri| {
                        let lower = ri.checked_sub(1).map(|idx| BOUNDS[idx]);
                        let upper = BOUNDS.get(ri).copied();
                        let start_bound =
                            lower.map_or(std::ops::Bound::Unbounded, std::ops::Bound::Included);
                        let end_bound =
                            upper.map_or(std::ops::Bound::Unbounded, std::ops::Bound::Excluded);
                        let iter = table.range::<&str>((start_bound, end_bound))?;
                        let mut chunk = WarmChunk::default();
                        for item in iter {
                            let (k, v) = item?;
                            push_warm_row(&mut chunk, k.value(), v.value(), pool_len)?;
                        }
                        Ok(chunk)
                    })
                    .collect()
            };
            let chunks = chunks?;

            let mut invalid_paths = Vec::new();
            let mut hydrate_scratch = crate::vault::HydrateScratch::new();
            vault.begin_note_batch();
            {
                struct PopulateBatchGuard<'a>(&'a mut crate::Vault);
                impl Drop for PopulateBatchGuard<'_> {
                    fn drop(&mut self) {
                        self.0.end_note_batch_hydrated();
                    }
                }
                let batch_guard = PopulateBatchGuard(vault);
                let total_notes = chunks.iter().map(|chunk| chunk.rows.len()).sum();
                let mut fm_hint = 0usize;
                let mut sym_hint = 0usize;
                for chunk in &chunks {
                    for row in &chunk.rows {
                        fm_hint += row.frontmatter.map_or(0, |(_, len)| len as usize);
                        sym_hint += (row.symbols.1 / 4) as usize;
                    }
                }
                batch_guard
                    .0
                    .reserve_for_populate(total_notes, fm_hint, sym_hint);
                for chunk in chunks {
                    let WarmChunk {
                        paths,
                        vals,
                        rows,
                        tags,
                        paths_from_arena,
                    } = chunk;
                    let vals_buf = vals.as_slice();
                    for mut row in rows {
                        let path = if paths_from_arena {
                            None
                        } else {
                            Some(&paths[row.path_start as usize..row.path_end as usize])
                        };
                        let row_tags = paths_from_arena
                            .then(|| &tags[row.tag_start as usize..row.tag_end as usize]);
                        if row.invalid {
                            if let Some(path) = path {
                                invalid_paths.push(path.to_owned());
                            } else if let Some(id) = row.header.path_id {
                                if let Some(text) = batch_guard.0.interned_string(id.as_u32()) {
                                    invalid_paths.push(text.to_owned());
                                }
                            }
                        }
                        let row_bytes = &vals_buf[row.val_start as usize..row.val_end as usize];
                        let frontmatter = row.frontmatter.map(|(off, len)| {
                            &row_bytes[off as usize..(off as usize + len as usize)]
                        });
                        let symbols = &row_bytes[row.symbols.0 as usize
                            ..(row.symbols.0 as usize + row.symbols.1 as usize)];
                        let decoded = DecodedNoteRow {
                            frontmatter,
                            symbol_bytes: symbols,
                            tag_len: row.tag_len,
                            link_len: row.link_len,
                            embed_len: row.embed_len,
                            extras: row.extras.take(),
                            leaf_kind: row.leaf_kind,
                        };
                        batch_guard.0.hydrate_note_row(
                            path,
                            row.header.path_id,
                            decoded,
                            Some(row.header.mtime),
                            row.header.ctime,
                            row.header.stamp,
                            row_tags,
                            &mut hydrate_scratch,
                        )?;
                    }
                }
            }

            {
                let assets_table = read_txn.open_table(ASSETS_TABLE)?;
                for item in assets_table.iter()? {
                    let (_, bytes) = item?;
                    let info: AssetInfo = postcard::from_bytes(bytes.value())?;
                    vault.asset_index.upsert(info);
                }
                if !vault.asset_index.is_empty() {
                    vault.asset_index.mark_relationships_complete();
                }
            }

            {
                let dirs_table = read_txn.open_table(EMPTY_DIRS_TABLE)?;
                let mut dirs = Vec::new();
                for item in dirs_table.iter()? {
                    let (key, _) = item?;
                    dirs.push(key.value().to_owned());
                }
                vault.set_empty_dirs(dirs);
            }

            invalid_paths
        };
        if !invalid_paths.is_empty() {
            let refs: Vec<&str> = invalid_paths.iter().map(String::as_str).collect();
            self.apply_batch(
                vault,
                DbBatch {
                    deletions: &refs,
                    ..Default::default()
                },
            )?;
        }
        vault.prune_orphan_tags();
        Ok(())
    }

    /// Persist an in-memory `Vault` to the database in one sorted write
    /// transaction: note rows (record + header timing/stamp), unified arena
    /// and frontmatter pool growth, assets, empty directories and non-note
    /// stamps.
    pub fn persist_vault(
        &self,
        vault: &crate::Vault,
        vault_root: &Path,
    ) -> Result<(), VaultDbError> {
        let mut note_records: Vec<(basalt_graph::NodeId, &str, &NoteRecord)> =
            Vec::with_capacity(vault.note_count());
        for (id, path, record) in vault.note_records() {
            note_records.push((id, path, record));
        }
        note_records.sort_unstable_by_key(|entry| entry.1);

        let mut assets: Vec<&AssetInfo> = vault.asset_index.iter().collect();
        assets.sort_unstable_by(|a, b| a.path.as_str().cmp(b.path.as_str()));
        let mut active_assets: HashSet<&str> = HashSet::with_capacity(assets.len());
        for asset in &assets {
            active_assets.insert(asset.path.as_str());
        }
        let mut dirs: Vec<&str> = vault.empty_dirs().collect();
        dirs.sort_unstable();

        let asset_stamp_keys: HashSet<&str> = assets
            .iter()
            .map(|asset| asset.path.as_str())
            .filter(|path| vault.note_id_for_path(path).is_none())
            .collect();
        let asset_headers: Vec<(&str, NoteHeader)> = assets
            .par_iter()
            .filter_map(|asset| {
                let path = asset.path.as_str();
                if !asset_stamp_keys.contains(path) {
                    return None;
                }
                let fs_path = match VaultPath::new(path) {
                    Ok(vp) => vp.to_fs_path(vault_root),
                    Err(_) => vault_root.join(path),
                };
                let (mtime, ctime) = match vault.get_timestamps(path) {
                    Some(pair) => pair,
                    None => crate::tree::path_timestamps(&fs_path),
                };
                let stamp = crate::indexer::file_stamp(&fs_path).unwrap_or(FileStamp {
                    mtime_ns: mtime.unwrap_or(0).saturating_mul(1_000_000_000),
                    size: 0,
                });
                Some((
                    path,
                    NoteHeader {
                        mtime: mtime.unwrap_or(0),
                        ctime,
                        stamp: Some(stamp),
                        path_id: None,
                    },
                ))
            })
            .collect();
        let header_for_asset = |path: &str| -> NoteHeader {
            asset_headers
                .binary_search_by(|entry| entry.0.cmp(path))
                .ok()
                .map(|idx| asset_headers[idx].1)
                .unwrap_or_default()
        };
        let db = self.db.lock();
        let mut write_txn = db.begin_write()?;
        write_txn.set_durability(redb::Durability::Eventual);
        let persisted_pool_len;
        let persisted_arena_len;
        {
            {
                let mut arena_meta = write_txn.open_table(STRING_ARENA_META_TABLE)?;
                let mut arena_chunks = write_txn.open_table(STRING_ARENA_CHUNKS_TABLE)?;
                let db_arena_len = arena_len_from_meta(&arena_meta)? as usize;
                let arena_len = vault.arena.len();
                if arena_len < db_arena_len {
                    let keys: Vec<u64> = arena_chunks
                        .iter()?
                        .map(|item| item.map(|(k, _)| k.value()))
                        .collect::<Result<_, _>>()?;
                    for key in keys {
                        arena_chunks.remove(key)?;
                    }
                    arena_meta.insert(ARENA_LEN_KEY, 0u64)?;
                    arena_meta.insert(ARENA_CHUNKS_KEY, 0u64)?;
                    arena_meta.insert(ARENA_TAIL_ENTRIES_KEY, 0u64)?;
                    append_arena_strings(
                        &mut arena_meta,
                        &mut arena_chunks,
                        vault.arena.all_strings(),
                    )?;
                } else if arena_len > db_arena_len {
                    append_arena_strings(
                        &mut arena_meta,
                        &mut arena_chunks,
                        vault.arena.all_strings().skip(db_arena_len),
                    )?;
                }
                persisted_arena_len = arena_len_from_meta(&arena_meta)? as usize;
            }

            let mut pool_table = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
            let db_pool_len = pool_table.len()? as u32;
            for id in db_pool_len..vault.frontmatter_pool.len() as u32 {
                pool_table.insert(
                    id,
                    vault.frontmatter_pool.get_str(id).expect("pool id valid"),
                )?;
            }
            persisted_pool_len = pool_table.len()? as usize;
            drop(pool_table);

            let mut snap_meta_table = write_txn.open_table(NOTES_SNAPSHOT_META_TABLE)?;
            let mut snap_chunks_table = write_txn.open_table(NOTES_SNAPSHOT_CHUNKS_TABLE)?;
            let notes_rev = snap_meta_table
                .get(NOTES_REV_KEY)?
                .map(|value| value.value())
                .unwrap_or(0);
            let mut snap_buf: Vec<u8> = Vec::with_capacity(SNAPSHOT_CHUNK_MAX_BYTES + 1024);
            let mut snap_chunk_idx = 0u64;
            let mut meta_table = write_txn.open_table(NOTES_METADATA_TABLE)?;
            if meta_table.len()? > 0 {
                let active_notes: HashSet<&str> =
                    note_records.iter().map(|entry| entry.1).collect();
                let stale_notes: Vec<String> = {
                    let mut stale = Vec::new();
                    for item in meta_table.iter()? {
                        let (k, _) = item?;
                        let key = k.value();
                        if !active_notes.contains(key) {
                            stale.push(key.to_owned());
                        }
                    }
                    stale
                };
                for path in stale_notes {
                    meta_table.remove(path.as_str())?;
                }
            }
            let mut row_buf = Vec::with_capacity(NOTE_HEADER_LEN + 128);
            for (id, path, record) in &note_records {
                let timestamps = vault.timestamps_for_id(*id);
                let (mut mtime, mut ctime) = timestamps.unwrap_or((None, None));
                let stamp = if let Some(stamp) = vault.observed_stamp_for_id(*id) {
                    stamp
                } else {
                    let fs_path = match VaultPath::new(path) {
                        Ok(vp) => vp.to_fs_path(vault_root),
                        Err(_) => vault_root.join(path),
                    };
                    if timestamps.is_none() {
                        let (mtime_fb, ctime_fb) = crate::tree::path_timestamps(&fs_path);
                        mtime = mtime_fb;
                        ctime = ctime_fb;
                    }
                    crate::indexer::file_stamp(&fs_path).unwrap_or(FileStamp {
                        mtime_ns: mtime.unwrap_or(0).saturating_mul(1_000_000_000),
                        size: 0,
                    })
                };
                let header = NoteHeader {
                    mtime: mtime.unwrap_or(0),
                    ctime,
                    stamp: Some(stamp),
                    path_id: Some(*id),
                };
                encode_note_row_into(
                    header,
                    record,
                    record.fm_bytes(&vault.fm_bytes),
                    record.symbol_slice(&vault.note_symbols),
                    &mut row_buf,
                )?;
                meta_table.insert(*path, row_buf.as_slice())?;
                write_len_varint(&mut snap_buf, row_buf.len());
                snap_buf.extend_from_slice(&row_buf);
                if snap_buf.len() >= SNAPSHOT_CHUNK_MAX_BYTES {
                    snap_chunks_table.insert(snap_chunk_idx, snap_buf.as_slice())?;
                    snap_chunk_idx += 1;
                    snap_buf.clear();
                }
            }
            if !snap_buf.is_empty() {
                snap_chunks_table.insert(snap_chunk_idx, snap_buf.as_slice())?;
                snap_chunk_idx += 1;
            }
            let stale_snap_chunks: Vec<u64> = snap_chunks_table
                .iter()?
                .map(|item| item.map(|(k, _)| k.value()))
                .collect::<Result<Vec<u64>, _>>()?
                .into_iter()
                .filter(|key| *key >= snap_chunk_idx)
                .collect();
            for key in stale_snap_chunks {
                snap_chunks_table.remove(key)?;
            }
            snap_meta_table.insert(SNAPSHOT_REV_KEY, notes_rev)?;
            snap_meta_table.insert(SNAPSHOT_CHUNKS_KEY, snap_chunk_idx)?;
            snap_meta_table.insert(SNAPSHOT_ROWS_KEY, note_records.len() as u64)?;
            drop(snap_chunks_table);
            drop(snap_meta_table);
            drop(meta_table);

            let mut stamps_table = write_txn.open_table(FILE_STAMPS_TABLE)?;
            let stale_stamps: Vec<String> = {
                let mut stale = Vec::new();
                for item in stamps_table.iter()? {
                    let (k, _) = item?;
                    let key = k.value();
                    if !asset_stamp_keys.contains(key) {
                        stale.push(key.to_owned());
                    }
                }
                stale
            };
            for path in stale_stamps {
                stamps_table.remove(path.as_str())?;
            }
            for asset in &assets {
                let path = asset.path.as_str();
                if asset_stamp_keys.contains(path) {
                    if let Some(header) = header_for_asset(path).stamp {
                        stamps_table.insert(path, (header.mtime_ns, header.size))?;
                    }
                }
            }
            drop(stamps_table);

            let mut assets_table = write_txn.open_table(ASSETS_TABLE)?;
            let stale_assets: Vec<String> = {
                let mut stale = Vec::new();
                for item in assets_table.iter()? {
                    let (k, _) = item?;
                    let key = k.value();
                    if !active_assets.contains(key) {
                        stale.push(key.to_owned());
                    }
                }
                stale
            };
            for path in stale_assets {
                assets_table.remove(path.as_str())?;
            }
            let mut asset_buf: Vec<u8> = Vec::with_capacity(256);
            for asset in &assets {
                asset_buf.clear();
                asset_buf = postcard::to_extend(*asset, asset_buf)?;
                assets_table.insert(asset.path.as_str(), asset_buf.as_slice())?;
            }
            drop(assets_table);

            let mut dirs_table = write_txn.open_table(EMPTY_DIRS_TABLE)?;
            let dir_set: HashSet<&str> = dirs.iter().copied().collect();
            let stale_dirs: Vec<String> = {
                let mut stale = Vec::new();
                for item in dirs_table.iter()? {
                    let (k, _) = item?;
                    let key = k.value();
                    if !dir_set.contains(key) {
                        stale.push(key.to_owned());
                    }
                }
                stale
            };
            for path in stale_dirs {
                dirs_table.remove(path.as_str())?;
            }
            for dir in dirs {
                dirs_table.insert(dir, 1u8)?;
            }
            drop(dirs_table);
        }
        write_txn.commit()?;
        self.store_watermarks(persisted_pool_len, persisted_arena_len);
        Ok(())
    }

    /// Persist the current `ASSETS_TABLE` and `EMPTY_DIRS_TABLE` (plus optional
    /// non-note stamp updates/removals in `FILE_STAMPS_TABLE`) in one fast
    /// transaction so warm-boot hydration and `MtimeSyncPlan::EarlyReturn`
    /// remain accurate after incremental asset or folder changes.
    pub fn sync_assets_and_empty_dirs(
        &self,
        assets: &[AssetInfo],
        empty_dirs: &[String],
        asset_stamp_upserts: &[(&str, FileStamp)],
        asset_stamp_removals: &[&str],
    ) -> Result<(), VaultDbError> {
        let mut sorted_assets: Vec<&AssetInfo> = assets.iter().collect();
        sorted_assets.sort_unstable_by(|a, b| a.path.as_str().cmp(b.path.as_str()));
        let active_assets: HashSet<&str> = sorted_assets
            .iter()
            .map(|asset| asset.path.as_str())
            .collect();

        let mut sorted_dirs: Vec<&str> = empty_dirs.iter().map(String::as_str).collect();
        sorted_dirs.sort_unstable();
        sorted_dirs.dedup();
        let dir_set: HashSet<&str> = sorted_dirs.iter().copied().collect();

        let db = self.db.lock();
        let mut write_txn = db.begin_write()?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut assets_table = write_txn.open_table(ASSETS_TABLE)?;
            let stale_assets: Vec<String> = {
                let mut stale = Vec::new();
                for item in assets_table.iter()? {
                    let (k, _) = item?;
                    let key = k.value();
                    if !active_assets.contains(key) {
                        stale.push(key.to_owned());
                    }
                }
                stale
            };
            for path in stale_assets {
                assets_table.remove(path.as_str())?;
            }
            let mut asset_buf: Vec<u8> = Vec::with_capacity(256);
            for asset in &sorted_assets {
                asset_buf.clear();
                asset_buf = postcard::to_extend(*asset, asset_buf)?;
                assets_table.insert(asset.path.as_str(), asset_buf.as_slice())?;
            }
            drop(assets_table);

            let mut dirs_table = write_txn.open_table(EMPTY_DIRS_TABLE)?;
            let stale_dirs: Vec<String> = {
                let mut stale = Vec::new();
                for item in dirs_table.iter()? {
                    let (k, _) = item?;
                    let key = k.value();
                    if !dir_set.contains(key) {
                        stale.push(key.to_owned());
                    }
                }
                stale
            };
            for path in stale_dirs {
                dirs_table.remove(path.as_str())?;
            }
            for dir in sorted_dirs {
                dirs_table.insert(dir, 1u8)?;
            }
            drop(dirs_table);

            if !asset_stamp_upserts.is_empty() || !asset_stamp_removals.is_empty() {
                let mut stamps_table = write_txn.open_table(FILE_STAMPS_TABLE)?;
                for path in asset_stamp_removals {
                    stamps_table.remove(*path)?;
                }
                for &(path, stamp) in asset_stamp_upserts {
                    stamps_table.insert(path, (stamp.mtime_ns, stamp.size))?;
                }
            }
        }
        write_txn.commit()?;
        Ok(())
    }

    /// Commit one coherent batch of note changes and the vault's unpersisted
    /// frontmatter-pool/string-arena suffixes in one ACID transaction. The
    /// caller holds a single `Vault` read guard for the entire call; internal
    /// watermarks advance only after `write_txn.commit()` succeeds.
    pub fn apply_batch(
        &self,
        vault: &crate::Vault,
        batch: DbBatch<'_>,
    ) -> Result<(), VaultDbError> {
        let DbBatch {
            upserts,
            deletions,
            stamp_baseline,
        } = batch;
        let mut upsert_order: Vec<usize> = (0..upserts.len()).collect();
        upsert_order.sort_unstable_by(|&a, &b| upserts[a].0.cmp(upserts[b].0));
        let mut deletion_order: Vec<usize> = (0..deletions.len()).collect();
        deletion_order.sort_unstable_by(|&a, &b| deletions[a].cmp(deletions[b]));

        let db = self.db.lock();
        let vault_pool_len = vault.frontmatter_pool().len();
        let vault_arena_len = vault.interned_string_count();
        let pool_start = self
            .persisted_frontmatter_pool_len
            .load(Ordering::Acquire)
            .min(vault_pool_len);
        let arena_start = self
            .persisted_string_arena_len
            .load(Ordering::Acquire)
            .min(vault_arena_len);
        if upserts.is_empty()
            && deletions.is_empty()
            && pool_start == vault_pool_len
            && arena_start == vault_arena_len
        {
            return Ok(());
        }

        let mut write_txn = db.begin_write()?;
        write_txn.set_durability(redb::Durability::Eventual);
        if !upserts.is_empty() || !deletions.is_empty() {
            bump_notes_rev(&mut write_txn)?;
        }
        let persisted_pool_len;
        let persisted_arena_len;
        let mut next_arena_id;
        {
            let mut pool_table = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
            let mut expected = pool_table.len()? as u32;
            for id in pool_start..vault_pool_len {
                let id = id as u32;
                if id < expected {
                    continue;
                }
                if id > expected {
                    return Err(VaultDbError::FrontmatterPoolGap {
                        expected,
                        found: id,
                    });
                }
                let value = vault
                    .frontmatter_pool()
                    .get_str(id)
                    .expect("pool index is valid");
                pool_table.insert(id, value)?;
                expected += 1;
            }
            persisted_pool_len = pool_table.len()? as usize;
            drop(pool_table);

            let mut arena_meta = write_txn.open_table(STRING_ARENA_META_TABLE)?;
            let mut arena_chunks = write_txn.open_table(STRING_ARENA_CHUNKS_TABLE)?;
            let mut expected = arena_len_from_meta(&arena_meta)?;
            let mut pending: Vec<&str> = Vec::with_capacity(vault_arena_len - arena_start);
            for id in arena_start..vault_arena_len {
                let id = id as u32;
                if id < expected {
                    continue;
                }
                if id > expected {
                    return Err(VaultDbError::StringArenaGap {
                        expected,
                        found: id,
                    });
                }
                pending.push(
                    vault
                        .interned_string(id)
                        .expect("arena id is within vault length"),
                );
                expected += 1;
            }
            if !pending.is_empty() {
                append_arena_strings(&mut arena_meta, &mut arena_chunks, pending)?;
            }
            next_arena_id = arena_len_from_meta(&arena_meta)?;

            let mut meta_table = write_txn.open_table(NOTES_METADATA_TABLE)?;

            let stamps_requested =
                !deletions.is_empty() || upserts.iter().any(|upsert| upsert.3.is_some());
            let mut stamps_table = if stamps_requested {
                match write_txn.open_table(FILE_STAMPS_TABLE) {
                    Ok(table) => Some(table),
                    Err(e) => {
                        eprintln!("[vault-db] stamp table open failed: {e}");
                        None
                    }
                }
            } else {
                None
            };

            let seq_requested = stamps_requested || stamp_baseline.is_some();
            let mut seq_table = if seq_requested {
                match write_txn.open_table(FILE_STAMP_SEQ_TABLE) {
                    Ok(table) => Some(table),
                    Err(e) => {
                        eprintln!("[vault-db] stamp seq table open failed: {e}");
                        None
                    }
                }
            } else {
                None
            };
            let stamp_counter: Option<u64> = match seq_table.as_mut() {
                Some(table) => {
                    let current: Option<u64> = match table.get("") {
                        Ok(existing) => Some(existing.map(|v| v.value()).unwrap_or(0)),
                        Err(e) => {
                            eprintln!("[vault-db] stamp seq counter read failed: {e}");
                            None
                        }
                    };
                    current.and_then(|cur| {
                        let counter = cur.saturating_add(1);
                        match table.insert("", counter) {
                            Ok(_) => Some(counter),
                            Err(e) => {
                                eprintln!("[vault-db] stamp seq counter failed: {e}");
                                None
                            }
                        }
                    })
                }
                None => None,
            };

            let mut extra_nodes: HashMap<String, u32> = HashMap::new();
            let mut arena_loaded = false;
            for &idx in &upsert_order {
                let &(path, mtime, ctime, stamp, meta) = &upserts[idx];
                if let Some(baseline) = stamp_baseline {
                    let current_seq = match &seq_table {
                        Some(table) => match table.get(path) {
                            Ok(existing) => existing.map(|v| v.value()),
                            Err(_) => None,
                        },
                        None => None,
                    };
                    if current_seq != baseline.get(path).copied() {
                        continue;
                    }
                }
                let old_header = meta_table
                    .get(path)?
                    .and_then(|guard| NoteHeader::from_bytes(guard.value()))
                    .unwrap_or_default();

                let mut symbols: Vec<NodeId> =
                    Vec::with_capacity(meta.tags.len() + meta.links.len() + meta.embeds.len());
                for s in meta
                    .tags
                    .iter()
                    .chain(meta.links.iter())
                    .chain(meta.embeds.iter())
                    .map(|s| s.as_str())
                {
                    let mut resolved: Option<u32> = None;
                    if let Some(id) = vault.interned_id(s) {
                        if id < next_arena_id {
                            resolved = Some(id);
                        } else if id == next_arena_id {
                            append_arena_strings(
                                &mut arena_meta,
                                &mut arena_chunks,
                                std::iter::once(s),
                            )?;
                            next_arena_id = next_arena_id.saturating_add(1);
                            resolved = Some(id);
                        } else {
                            return Err(VaultDbError::StringArenaGap {
                                expected: next_arena_id,
                                found: id,
                            });
                        }
                    }
                    let id = match resolved {
                        Some(id) => id,
                        None => {
                            if let Some(&id) = extra_nodes.get(s) {
                                id
                            } else {
                                if !arena_loaded {
                                    let mut id = 0u32;
                                    for item in arena_chunks.iter()? {
                                        let (_, value) = item?;
                                        let bytes = value.value();
                                        let mut pos = 0usize;
                                        while pos < bytes.len() {
                                            let len = read_len_varint(bytes, &mut pos)?;
                                            let end = pos.checked_add(len).ok_or(
                                                VaultDbError::Serialization(
                                                    postcard::Error::DeserializeUnexpectedEnd,
                                                ),
                                            )?;
                                            let raw = bytes.get(pos..end).ok_or(
                                                VaultDbError::Serialization(
                                                    postcard::Error::DeserializeUnexpectedEnd,
                                                ),
                                            )?;
                                            let text = std::str::from_utf8(raw).map_err(|_| {
                                                VaultDbError::Serialization(
                                                    postcard::Error::DeserializeBadUtf8,
                                                )
                                            })?;
                                            extra_nodes.entry(text.to_owned()).or_insert(id);
                                            id = id.saturating_add(1);
                                            pos = end;
                                        }
                                    }
                                    arena_loaded = true;
                                }
                                if let Some(&id) = extra_nodes.get(s) {
                                    id
                                } else {
                                    let id = next_arena_id;
                                    append_arena_strings(
                                        &mut arena_meta,
                                        &mut arena_chunks,
                                        std::iter::once(s),
                                    )?;
                                    next_arena_id = next_arena_id.saturating_add(1);
                                    extra_nodes.insert(s.to_owned(), id);
                                    id
                                }
                            }
                        }
                    };
                    let node = NodeId::try_new(id).ok_or(VaultDbError::Serialization(
                        postcard::Error::DeserializeBadEncoding,
                    ))?;
                    symbols.push(node);
                }

                let tag_len = meta.tags.len() as u32;
                let link_len = meta.links.len() as u32;
                let embed_len = meta.embeds.len() as u32;
                let header = NoteHeader {
                    mtime,
                    ctime: ctime.or(old_header.ctime),
                    stamp: stamp.or(old_header.stamp),
                    path_id: None,
                };
                let row = encode_note_row_fields(
                    header,
                    RowFields {
                        frontmatter: meta.frontmatter.as_ref().map(|blob| blob.as_slice()),
                        symbols: &symbols,
                        tag_len,
                        link_len,
                        embed_len,
                        aliases: meta.aliases.as_slice(),
                        inline_fields: meta.inline_fields.as_slice(),
                        tasks: meta.tasks.as_slice(),
                        leaf_kind: meta.leaf_kind,
                    },
                )?;
                meta_table.insert(path, row.as_slice())?;
                if stamp.is_some() {
                    if let Some(seq) = &mut seq_table {
                        if let Some(counter) = stamp_counter {
                            if let Err(e) = seq.insert(path, counter) {
                                eprintln!("[vault-db] stamp seq write failed for {path}: {e}");
                            }
                        }
                    }
                    let _ = stamps_table.as_mut().map(|table| {
                        table.remove(path).map_err(|e| {
                            eprintln!("[vault-db] note stamp cleanup failed for {path}: {e}");
                            e
                        })
                    });
                }
            }

            for &idx in &deletion_order {
                let path = deletions[idx];
                if let Some(baseline) = stamp_baseline {
                    let current_seq = match &seq_table {
                        Some(table) => match table.get(path) {
                            Ok(existing) => existing.map(|v| v.value()),
                            Err(_) => None,
                        },
                        None => None,
                    };
                    if current_seq != baseline.get(path).copied() {
                        continue;
                    }
                }
                meta_table.remove(path)?;
                if let Some(table) = &mut stamps_table {
                    if let Err(e) = table.remove(path) {
                        eprintln!("[vault-db] stamp delete failed for {path}: {e}");
                    }
                }
                if let (Some(seq), Some(counter)) = (&mut seq_table, stamp_counter) {
                    if let Err(e) = seq.insert(path, counter) {
                        eprintln!("[vault-db] stamp seq write failed for {path}: {e}");
                    }
                }
            }
            persisted_arena_len = next_arena_id as usize;
        }
        write_txn.commit()?;
        self.advance_watermarks(persisted_pool_len, persisted_arena_len);

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::DocumentKind;
    use tempfile::NamedTempFile;

    fn up<'a>(path: &'a str, mtime: u64, meta: &'a FileMetadata) -> StampedUpsert<'a> {
        (path, mtime, None, None, meta)
    }

    fn up_stamp<'a>(
        path: &'a str,
        mtime: u64,
        stamp: Option<FileStamp>,
        meta: &'a FileMetadata,
    ) -> StampedUpsert<'a> {
        (path, mtime, None, stamp, meta)
    }

    fn commit<'a>(
        db: &VaultDb,
        upserts: &[StampedUpsert<'a>],
        deletions: &[&str],
    ) -> Result<(), VaultDbError> {
        let vault = crate::Vault::new();
        db.apply_batch(
            &vault,
            DbBatch {
                upserts,
                deletions,
                stamp_baseline: None,
            },
        )
    }

    fn commit_guarded<'a>(
        db: &VaultDb,
        upserts: &[StampedUpsert<'a>],
        deletions: &[&str],
        stamp_baseline: Option<&HashMap<String, u64>>,
    ) -> Result<(), VaultDbError> {
        let vault = crate::Vault::new();
        db.apply_batch(
            &vault,
            DbBatch {
                upserts,
                deletions,
                stamp_baseline,
            },
        )
    }

    #[test]
    fn file_stamps_round_trip_and_replace_prunes() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let mut stamps = HashMap::new();
        stamps.insert(
            "a.md".to_string(),
            crate::indexer::FileStamp {
                mtime_ns: 123,
                size: 45,
            },
        );
        stamps.insert(
            "b.png".to_string(),
            crate::indexer::FileStamp {
                mtime_ns: 999,
                size: 7,
            },
        );
        db.replace_stamps(&stamps).unwrap();
        assert_eq!(db.get_all_stamps().unwrap(), stamps);

        // Reopen (warm boot) and replace with a pruned set.
        drop(db);
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        assert_eq!(db.get_all_stamps().unwrap(), stamps);
        let mut next = HashMap::new();
        next.insert(
            "a.md".to_string(),
            crate::indexer::FileStamp {
                mtime_ns: 124,
                size: 46,
            },
        );
        db.replace_stamps(&next).unwrap();
        assert_eq!(db.get_all_stamps().unwrap(), next);
    }

    #[test]
    fn stamp_leg_writes_rows_with_the_note_and_prunes_on_delete() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let meta = FileMetadata::new();
        let stamp_a = crate::indexer::FileStamp {
            mtime_ns: 111,
            size: 5,
        };

        // The stamp rides the same transaction as the note row.
        commit(&db, &[up_stamp("a.md", 10, Some(stamp_a), &meta)], &[]).unwrap();
        assert_eq!(db.get_mtime("a.md").unwrap(), Some(10));
        assert_eq!(db.get_all_stamps().unwrap().get("a.md"), Some(&stamp_a));

        // `stamp: None` saves the note without clobbering the existing row.
        commit(&db, &[up_stamp("a.md", 11, None, &meta)], &[]).unwrap();
        assert_eq!(db.get_mtime("a.md").unwrap(), Some(11));
        assert_eq!(db.get_all_stamps().unwrap().get("a.md"), Some(&stamp_a));

        // Batch form: b.md stamped, a.md deleted — its stamp row goes too.
        let stamp_b = crate::indexer::FileStamp {
            mtime_ns: 222,
            size: 6,
        };
        commit(
            &db,
            &[up_stamp("b.md", 20, Some(stamp_b), &meta)],
            &["a.md"],
        )
        .unwrap();
        let stamps = db.get_all_stamps().unwrap();
        assert_eq!(stamps.get("b.md"), Some(&stamp_b));
        assert!(
            !stamps.contains_key("a.md"),
            "deleted path keeps no stamp row"
        );
        assert_eq!(db.get_mtime("a.md").unwrap(), None);

        // The stamp-less entry points leave stamp rows untouched.
        commit(&db, &[up("b.md", 21, &meta)], &[]).unwrap();
        assert_eq!(db.get_all_stamps().unwrap().get("b.md"), Some(&stamp_b));
    }

    #[test]
    fn stamp_merge_preserves_rows_written_after_baseline() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let meta = FileMetadata::new();
        let stamp = |mtime_ns, size| crate::indexer::FileStamp { mtime_ns, size };
        let (a_old, b_old) = (stamp(100, 1), stamp(200, 2));
        commit(&db, &[up_stamp("a.md", 10, Some(a_old), &meta)], &[]).unwrap();
        commit(&db, &[up_stamp("b.md", 10, Some(b_old), &meta)], &[]).unwrap();
        // Walk begins: baseline snapshot.
        let baseline = db.stamp_seq_baseline().unwrap();
        assert_eq!(baseline.len(), 2);
        // Commits land after the walk: a rewritten, c created, b deleted.
        let (a_new, c_new) = (stamp(300, 3), stamp(400, 4));
        commit(&db, &[up_stamp("a.md", 11, Some(a_new), &meta)], &[]).unwrap();
        commit(&db, &[up_stamp("c.md", 10, Some(c_new), &meta)], &[]).unwrap();
        commit(&db, &[], &["b.md"]).unwrap();
        // Boot seeding merges the walk snapshot (a/b as walked, c absent).
        let walk: HashMap<String, crate::indexer::FileStamp> =
            [("a.md".to_string(), a_old), ("b.md".to_string(), b_old)]
                .into_iter()
                .collect();
        db.replace_stamps_merging(&walk, Some(&baseline)).unwrap();
        let stamps = db.get_all_stamps().unwrap();
        assert_eq!(
            stamps.get("a.md"),
            Some(&a_new),
            "post-walk rewrite survives"
        );
        assert_eq!(
            stamps.get("c.md"),
            Some(&c_new),
            "post-walk create is not pruned"
        );
        assert!(
            !stamps.contains_key("b.md"),
            "post-walk delete is not resurrected"
        );

        // Without a baseline, merge replaces/prunes every row directly.
        let replaced: HashMap<String, crate::indexer::FileStamp> = [
            ("a.md".to_string(), a_old),
            ("d.md".to_string(), stamp(500, 5)),
        ]
        .into_iter()
        .collect();
        db.replace_stamps_merging(&replaced, None).unwrap();
        let after = db.get_all_stamps().unwrap();
        assert_eq!(after.get("a.md"), Some(&a_old));
        assert_eq!(after.get("d.md"), Some(&stamp(500, 5)));
        assert!(!after.contains_key("c.md"));
    }

    #[test]
    fn guarded_batch_deletion_skips_post_baseline_rows() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let meta = FileMetadata::new();
        let stamp = |mtime_ns, size| crate::indexer::FileStamp { mtime_ns, size };
        commit(
            &db,
            &[up_stamp("a.md", 10, Some(stamp(100, 1)), &meta)],
            &[],
        )
        .unwrap();
        commit(
            &db,
            &[up_stamp("b.md", 10, Some(stamp(200, 2)), &meta)],
            &[],
        )
        .unwrap();
        let baseline = db.stamp_seq_baseline().unwrap();
        let a_new = stamp(300, 3);
        commit(&db, &[up_stamp("a.md", 11, Some(a_new), &meta)], &[]).unwrap();
        // Boot sync tries to delete both from its stale walk view.
        commit_guarded(&db, &[], &["a.md", "b.md"], Some(&baseline)).unwrap();
        assert_eq!(db.get_all_stamps().unwrap().get("a.md"), Some(&a_new));
        assert!(
            db.get_note_metadata("a.md").unwrap().is_some(),
            "protected row intact"
        );
        assert!(
            db.get_note_metadata("b.md").unwrap().is_none(),
            "unprotected row deleted"
        );
        assert!(!db.get_all_stamps().unwrap().contains_key("b.md"));
    }

    #[test]
    fn guarded_batch_upsert_skips_post_baseline_rows() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let stamp = |mtime_ns, size| crate::indexer::FileStamp { mtime_ns, size };
        let mut walk_meta = FileMetadata::new();
        walk_meta.links.push("Walk.md".into());
        let mut app_meta = FileMetadata::new();
        app_meta.links.push("App.md".into());
        let (walk_stamp, app_stamp) = (stamp(100, 1), stamp(300, 3));
        commit(
            &db,
            &[up_stamp("a.md", 10, Some(walk_stamp), &walk_meta)],
            &[],
        )
        .unwrap();
        // Walk begins: baseline snapshot of the stamp sequence.
        let baseline = db.stamp_seq_baseline().unwrap();
        // An app save lands after the walk began: new bytes, new stamp.
        commit(
            &db,
            &[up_stamp("a.md", 30, Some(app_stamp), &app_meta)],
            &[],
        )
        .unwrap();
        // The boot sync then lands its stale walk view for the same path.
        commit_guarded(&db, &[up("a.md", 10, &walk_meta)], &[], Some(&baseline)).unwrap();
        // The note row keeps the app save, not the walk's old metadata.
        let meta = db.get_note_metadata("a.md").unwrap().unwrap();
        assert_eq!(
            meta.links, app_meta.links,
            "stale walk metadata must not win"
        );
        assert_eq!(db.get_mtime("a.md").unwrap(), Some(30));
        // The stamp merge keeps the fresh stamp, so the row stays coherent.
        let walk: HashMap<String, crate::indexer::FileStamp> =
            [("a.md".to_string(), walk_stamp)].into_iter().collect();
        db.replace_stamps_merging(&walk, Some(&baseline)).unwrap();
        assert_eq!(db.get_all_stamps().unwrap().get("a.md"), Some(&app_stamp));
    }

    #[test]
    fn old_version_cache_is_recreated() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let mut source = FileMetadata::new();
        source.links.push("Target.md".into());
        commit(&db, &[up("Source.md", 1, &source)], &[]).unwrap();
        drop(db);

        let old_db = Database::open(tmp.path()).unwrap();
        let write_txn = old_db.begin_write().unwrap();
        {
            let mut versions = write_txn.open_table(META_VERSION_TABLE).unwrap();
            versions.insert("version", DB_VERSION - 1).unwrap();
        }
        write_txn.commit().unwrap();
        drop(old_db);

        let rebuilt = VaultDb::open_or_create(tmp.path()).unwrap();
        assert!(rebuilt.get_note_metadata("Source.md").unwrap().is_none());
    }

    #[test]
    fn test_vault_db_basic_crud() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");

        let mut meta = FileMetadata::new();
        meta.leaf_kind = Some(DocumentKind::Markdown);
        meta.tags = vec!["rust".into(), "code".into()].into();
        meta.links = vec!["TargetNote.md".into()].into();

        // Insert
        commit(&db, &[up("Source.md", 1700000000, &meta)], &[]).expect("upsert note");

        // Read mtime
        assert_eq!(db.get_mtime("Source.md").unwrap(), Some(1700000000));
        assert_eq!(db.get_mtime("Nonexistent.md").unwrap(), None);

        // Read metadata
        let retrieved = db.get_note_metadata("Source.md").unwrap().unwrap();
        assert_eq!(retrieved.leaf_kind, Some(DocumentKind::Markdown));
        assert_eq!(retrieved.tags, vec!["rust", "code"]);
        assert_eq!(retrieved.links, vec!["TargetNote.md"]);

        // Delete
        commit(&db, &[], &["Source.md"]).expect("delete note");
        assert_eq!(db.get_mtime("Source.md").unwrap(), None);
        assert_eq!(db.get_note_metadata("Source.md").unwrap(), None);
    }

    #[test]
    fn test_vault_db_batch_upsert() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");

        let mut meta1 = FileMetadata::new();
        meta1.leaf_kind = Some(DocumentKind::Markdown);
        let mut meta2 = FileMetadata::new();
        meta2.leaf_kind = Some(DocumentKind::Canvas);

        let batch = [
            up("doc1.md", 100u64, &meta1),
            up("canvas1.canvas", 200u64, &meta2),
        ];

        commit(&db, &batch, &[]).expect("batch upsert");
        assert_eq!(db.note_count().unwrap(), 2);

        let mtimes = db.get_all_mtimes().unwrap();
        assert_eq!(mtimes.get("doc1.md").copied(), Some(100));
        assert_eq!(mtimes.get("canvas1.canvas").copied(), Some(200));
    }

    #[test]
    fn test_vault_db_apply_batch() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");

        let mut a = FileMetadata::new();
        a.tags = vec!["tag1".into()].into();
        commit(&db, &[up("A.md", 10u64, &a)], &[]).expect("initial upsert");

        let mut b = FileMetadata::new();
        b.tags = vec!["tag2".into()].into();

        // Single transaction with both an upsert and a deletion
        commit(&db, &[up("B.md", 20u64, &b)], &["A.md"]).expect("apply batch changes");

        assert_eq!(db.get_mtime("A.md").unwrap(), None);
        assert_eq!(db.get_note_metadata("A.md").unwrap(), None);
        assert_eq!(db.get_mtime("B.md").unwrap(), Some(20));
        let retrieved = db.get_note_metadata("B.md").unwrap().unwrap();
        assert_eq!(retrieved.tags, vec!["tag2"]);
    }

    #[test]
    fn test_vault_db_persist_vault() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("note1.md"), "# Note 1\n#tag1\n[[note2.md]]").unwrap();
        std::fs::write(dir.path().join("note2.md"), "# Note 2\n#tag2").unwrap();

        let mut vault = crate::Vault::new();
        vault.add_note("note1.md", "# Note 1\n#tag1\n[[note2.md]]");
        vault.add_note("note2.md", "# Note 2\n#tag2");

        db.persist_vault(&vault, dir.path()).expect("persist vault");
        assert_eq!(
            db.persisted_frontmatter_pool_len.load(Ordering::Acquire),
            vault.frontmatter_pool().len()
        );
        assert_eq!(
            db.persisted_string_arena_len.load(Ordering::Acquire),
            vault.interned_string_count()
        );
        assert_eq!(db.note_count().unwrap(), 2);
        assert!(db.get_mtime("note1.md").unwrap().unwrap() > 0);
        assert!(db.get_mtime("note2.md").unwrap().unwrap() > 0);

        let mut restored = crate::Vault::new();
        db.populate_vault(&mut restored).expect("hydrate vault");
        assert_eq!(
            db.persisted_frontmatter_pool_len.load(Ordering::Acquire),
            restored.frontmatter_pool().len()
        );
        assert_eq!(
            db.persisted_string_arena_len.load(Ordering::Acquire),
            restored.interned_string_count()
        );
        assert_eq!(restored.backlink_sources("note2.md"), vec!["note1.md"]);
        assert!(restored.tag_counts().iter().any(|(t, _, _)| t == "tag1"));
        assert!(restored.tag_counts().iter().any(|(t, _, _)| t == "tag2"));
        // Remove note1 from in-memory vault and re-persist: note1 must be pruned from db
        vault.remove_note("note1.md");
        db.persist_vault(&vault, dir.path())
            .expect("persist updated vault");
        assert_eq!(db.note_count().unwrap(), 1);
        assert_eq!(db.get_note_metadata("note1.md").unwrap(), None);

        let mut restored2 = crate::Vault::new();
        db.populate_vault(&mut restored2)
            .expect("hydrate updated vault");
        assert!(restored2.backlink_sources("note2.md").is_empty());
    }

    #[test]
    fn persist_vault_reuses_observed_stamps_without_restatting_notes() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");
        let dir = tempfile::tempdir().unwrap();
        let note = dir.path().join("note.md");
        std::fs::write(&note, "# Note\nbody").unwrap();
        let vault = crate::indexer::index_directory(dir.path());
        let observed = vault
            .observed_stamp("note.md")
            .expect("index records exact file stamp");
        // Removing the file after indexing proves persist uses the carried
        // stamp instead of re-statting the path on disk.
        std::fs::remove_file(&note).unwrap();
        db.persist_vault(&vault, dir.path()).expect("persist vault");
        let stamps = db.get_all_stamps().expect("read stamps");
        assert_eq!(stamps.get("note.md"), Some(&observed));

        // Warm hydration carries the stored stamp back into the vault.
        let mut restored = crate::Vault::new();
        db.populate_vault(&mut restored).expect("hydrate vault");
        assert_eq!(restored.observed_stamp("note.md"), Some(observed));
    }

    #[test]
    fn frontmatter_pool_and_blobs_survive_warm_boot() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");
        let dir = tempfile::tempdir().unwrap();
        let content = "---\ntitle: Pool persistence\nstatus: ready\n---\nbody";
        std::fs::write(dir.path().join("note.md"), content).unwrap();

        let mut vault = crate::Vault::new();
        vault.add_note("note.md", content);
        db.persist_vault(&vault, dir.path()).expect("persist vault");

        let mut restored = crate::Vault::new();
        db.populate_vault(&mut restored).expect("hydrate vault");
        let meta = restored
            .metadata("note.md")
            .expect("hydrated note metadata");
        let blob = meta.frontmatter().expect("hydrated frontmatter blob");
        let pairs = restored
            .frontmatter_pairs(blob)
            .expect("decode hydrated frontmatter");
        assert_eq!(
            pairs[0],
            (
                "title".into(),
                basalt_types::TypedValue::Text {
                    value: "Pool persistence".into()
                }
            )
        );
        assert_eq!(
            pairs[1],
            (
                "status".into(),
                basalt_types::TypedValue::Text {
                    value: "ready".into()
                }
            )
        );
        assert_eq!(
            restored.frontmatter_pool().len(),
            vault.frontmatter_pool().len()
        );
    }
    #[test]
    fn invalid_frontmatter_id_drops_cache_row_for_reindex() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let mut pool = FrontmatterPool::new();
        let mut meta = FileMetadata::new();
        let mut blob = basalt_types::encode_typed_pairs(
            &[(
                "title".into(),
                basalt_types::TypedValue::Text {
                    value: "bad".into(),
                },
            )],
            &mut pool,
        );
        blob.0[10..14].copy_from_slice(&99u32.to_le_bytes());
        meta.frontmatter = Some(blob);
        commit(&db, &[up("bad.md", 123, &meta)], &[]).unwrap();

        let mut restored = crate::Vault::new();
        db.populate_vault(&mut restored).unwrap();
        assert!(restored.metadata("bad.md").unwrap().frontmatter().is_none());
        assert_eq!(db.get_mtime("bad.md").unwrap(), None);
    }
    #[test]
    fn second_concurrent_open_keeps_the_live_database_file() {
        // A second open of the same cache hits redb's file lock. The old
        // recreate-on-any-error policy unlinked the winner's live database.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("vault.redb");
        let first = VaultDb::open_or_create(&path).expect("first open wins");
        commit(&first, &[up("keep.md", 7, &FileMetadata::new())], &[]).unwrap();

        let error = match VaultDb::open_or_create(&path) {
            Ok(_) => panic!("second open must fail, not recreate"),
            Err(error) => error,
        };
        assert!(
            !is_recoverable_corruption(&error),
            "a lock conflict must not justify deleting the cache: {error}"
        );
        assert!(path.exists(), "the live database file must survive");
        assert!(
            first.get_note_metadata("keep.md").unwrap().is_some(),
            "the first handle's data must survive"
        );
    }

    #[test]
    fn probe_distinguishes_busy_from_invalid() {
        let dir = tempfile::tempdir().unwrap();
        let live = dir.path().join("live.redb");
        let db = VaultDb::open_or_create(&live).unwrap();

        assert_eq!(VaultDb::probe(&live), VaultDbProbe::Busy);
        assert!(
            VaultDb::is_valid_database(&live),
            "a cache in use is healthy, not invalid"
        );

        drop(db);
        assert_eq!(VaultDb::probe(&live), VaultDbProbe::Ready);
        assert_eq!(
            VaultDb::probe(&dir.path().join("missing.redb")),
            VaultDbProbe::Invalid
        );
    }

    #[test]
    fn open_if_ready_returns_live_handle_and_distinguishes_busy_from_invalid() {
        let dir = tempfile::tempdir().unwrap();
        let live = dir.path().join("live.redb");
        let db = VaultDb::open_or_create(&live).unwrap();
        assert!(matches!(
            VaultDb::open_if_ready(&live),
            VaultDbOpenIfReady::Busy
        ));

        drop(db);
        let reopened = match VaultDb::open_if_ready(&live) {
            VaultDbOpenIfReady::Ready(db) => db,
            other => panic!("expected Ready handle, got {other:?}"),
        };
        assert!(matches!(
            VaultDb::open_if_ready(&live),
            VaultDbOpenIfReady::Busy
        ));
        drop(reopened);

        assert!(matches!(
            VaultDb::open_if_ready(&dir.path().join("missing.redb")),
            VaultDbOpenIfReady::Invalid
        ));
    }

    #[test]
    fn failed_recreate_does_not_create_over_the_bad_path() {
        // A directory cannot be opened as a database, and it cannot be
        // unlinked with `remove_file` either. The recreate path must surface
        // the unlink failure instead of calling `create_fresh` as if the path
        // were gone.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("vault.redb");
        std::fs::create_dir(&path).unwrap();

        let error = match VaultDb::open_or_create(&path) {
            Ok(_) => panic!("a directory is not a database"),
            Err(error) => error,
        };
        assert!(matches!(error, VaultDbError::Io(_)), "got {error}");
        assert!(
            path.is_dir(),
            "a failed unlink must not be followed by create_fresh"
        );
    }

    #[test]
    fn non_contiguous_pool_ids_fail_closed_without_large_allocation() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let write_txn = db.db.lock().begin_write().unwrap();
        {
            let mut table = write_txn.open_table(FRONTMATTER_POOL_TABLE).unwrap();
            table.insert(u32::MAX, "corrupt").unwrap();
        }
        write_txn.commit().unwrap();

        let error = db.populate_vault(&mut crate::Vault::new()).unwrap_err();
        assert!(matches!(
            error,
            VaultDbError::FrontmatterPoolGap {
                expected: 0,
                found: u32::MAX
            }
        ));
    }

    #[test]
    fn repeated_autosave_reuses_persisted_pool_and_arena_symbols() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let dir = tempfile::tempdir().unwrap();

        let pool_len = |db: &VaultDb| -> u64 {
            let txn = db.db.lock().begin_read().unwrap();
            let table = txn.open_table(FRONTMATTER_POOL_TABLE).unwrap();
            table.len().unwrap()
        };

        let mut vault = crate::Vault::new();
        let body1 = "---\nstatus: open\nowner: alice\n---\nhello\n";
        std::fs::write(dir.path().join("a.md"), body1).unwrap();
        vault.add_note("a.md", body1);
        db.persist_vault(&vault, dir.path()).unwrap();
        let initial_pool_len = pool_len(&db);
        assert!(initial_pool_len >= 4);

        // Autosaves on unchanged symbols must reuse existing pool IDs instead
        // of minting duplicates.
        let meta = vault.metadata("a.md").unwrap().to_file_metadata();
        for i in 0..5u64 {
            let upserts = [up("a.md", 100 + i, &meta)];
            db.apply_batch(
                &vault,
                DbBatch {
                    upserts: &upserts,
                    ..Default::default()
                },
            )
            .unwrap();
        }
        assert_eq!(
            pool_len(&db),
            initial_pool_len,
            "autosave with existing symbols must not grow FRONTMATTER_POOL_TABLE"
        );

        // Adding a new frontmatter key/value appends only the new symbols.
        let before_pool_len = vault.frontmatter_pool().len();
        let body2 = "---\nstatus: open\nowner: bob\npriority: high\n---\nhello\n";
        vault.add_note("a.md", body2);
        let meta2 = vault.metadata("a.md").unwrap().to_file_metadata();
        let upserts = [up("a.md", 200, &meta2)];
        db.apply_batch(
            &vault,
            DbBatch {
                upserts: &upserts,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            pool_len(&db),
            vault.frontmatter_pool().len() as u64,
            "only the newly appended pool entries are persisted"
        );
        assert!(vault.frontmatter_pool().len() > before_pool_len);

        // Hydrating into a fresh vault must round-trip every property accurately.
        let mut hydrated = crate::Vault::new();
        db.populate_vault(&mut hydrated).unwrap();
        let restored = hydrated.metadata("a.md").unwrap();
        let blob = restored.frontmatter().expect("frontmatter blob");
        let props = hydrated
            .frontmatter_pairs(blob)
            .expect("decode hydrated frontmatter");
        assert!(props.iter().any(|(k, v)| k == "owner"
            && matches!(v, basalt_types::TypedValue::Text { value } if value == "bob")));
        assert!(props.iter().any(|(k, v)| k == "priority"
            && matches!(v, basalt_types::TypedValue::Text { value } if value == "high")));
    }

    #[test]
    fn corrupt_short_note_row_returns_error_instead_of_panicking() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let write_txn = db.db.lock().begin_write().unwrap();
        {
            let mut table = write_txn.open_table(NOTES_METADATA_TABLE).unwrap();
            table.insert("corrupt.md", &[1u8, 2, 3][..]).unwrap();
        }
        write_txn.commit().unwrap();

        let err = db.populate_vault(&mut crate::Vault::new()).unwrap_err();
        assert!(matches!(err, VaultDbError::Serialization(_)), "got {err}");
    }

    #[test]
    fn sync_assets_and_empty_dirs_roundtrip() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();

        let asset = AssetInfo {
            path: "img/photo.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 123,
            content_hash: None,
            width: None,
            height: None,
            embeds_by: Vec::new().into(),
            linked_by: Vec::new().into(),
        };
        let stamp = FileStamp {
            mtime_ns: 42,
            size: 123,
        };
        db.sync_assets_and_empty_dirs(
            &[asset],
            &["empty_folder".to_string()],
            &[("img/photo.png", stamp)],
            &[],
        )
        .unwrap();

        let mut hydrated = crate::Vault::new();
        db.populate_vault(&mut hydrated).unwrap();
        assert!(hydrated.asset_index.get("img/photo.png").is_some());
        assert_eq!(
            hydrated.empty_dirs().collect::<Vec<_>>(),
            vec!["empty_folder"]
        );
        assert_eq!(
            db.get_all_stamps().unwrap().get("img/photo.png").copied(),
            Some(stamp)
        );
    }

    #[test]
    fn v10_roundtrip_snapshot_and_incremental_mutations() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("alpha.md"),
            "---\ntitle: Alpha\ntags: [alpha]\n---\n#bodyalpha [[beta.md]] ![[pic.png]]\nAuthor:: Ada\n- [ ] one task\n",
        )
        .unwrap();
        std::fs::write(
            dir.path().join("beta.md"),
            "---\ntitle: Beta\ntags: [beta]\n---\n[[alpha.md]] #bodybeta",
        )
        .unwrap();
        std::fs::write(dir.path().join("gamma.md"), "plain #gamma").unwrap();

        let mut vault = crate::indexer::index_directory(dir.path());
        // FrontmatterPool holds only frontmatter keys/values; note symbols live
        // in the unified arena solely.
        assert!(vault.frontmatter_pool().get("bodyalpha").is_none());
        assert!(vault.frontmatter_pool().get("beta.md").is_none());
        assert!(vault.frontmatter_pool().get("pic.png").is_none());
        assert!(vault.interned_id("bodyalpha").is_some());
        assert!(vault.interned_id("beta.md").is_some());

        db.persist_vault(&vault, dir.path()).unwrap();
        {
            let guard = db.db.lock();
            let txn = guard.begin_read().unwrap();
            let snap = txn.open_table(NOTES_SNAPSHOT_META_TABLE).unwrap();
            assert!(snap.get(SNAPSHOT_CHUNKS_KEY).unwrap().is_some());
            assert_eq!(
                snap.get(SNAPSHOT_REV_KEY).unwrap().map(|v| v.value()),
                snap.get(NOTES_REV_KEY)
                    .unwrap()
                    .map(|v| v.value())
                    .or(Some(0))
            );
        }

        let mut restored = crate::Vault::new();
        db.populate_vault(&mut restored).unwrap();
        assert_eq!(restored.note_count(), vault.note_count());
        assert_eq!(restored.note_paths(), vault.note_paths());
        for path in vault.note_paths() {
            assert_eq!(
                restored.file_metadata(&path),
                vault.file_metadata(&path),
                "round-trip metadata for {path}"
            );
            assert_eq!(
                restored.get_timestamps(&path),
                vault.get_timestamps(&path),
                "round-trip timestamps for {path}"
            );
            assert_eq!(
                restored.observed_stamp(&path),
                vault.observed_stamp(&path),
                "round-trip observed stamp for {path}"
            );
        }
        assert_eq!(restored.tag_counts(), vault.tag_counts());
        assert_eq!(
            restored.backlink_sources("beta.md"),
            vault.backlink_sources("beta.md")
        );

        // Incremental single-note save appends to the persisted arena and
        // invalidates the snapshot so hydration falls back to live rows.
        vault.add_note(
            "alpha.md",
            "---\ntitle: Alpha edited\ntags: [alpha, edited]\n---\n#newtag [[gamma]] ![[pic.png]]",
        );
        let edited_meta = vault.file_metadata("alpha.md").unwrap();
        let edit_upserts = [up("alpha.md", 500, &edited_meta)];
        db.apply_batch(
            &vault,
            DbBatch {
                upserts: &edit_upserts,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            db.get_note_metadata("alpha.md").unwrap(),
            Some(edited_meta.clone())
        );
        let mut after_edit = crate::Vault::new();
        db.populate_vault(&mut after_edit).unwrap();
        assert_eq!(
            after_edit.file_metadata("alpha.md"),
            Some(edited_meta.clone())
        );
        assert_eq!(after_edit.get_mtime("alpha.md"), Some(500));
        assert_eq!(
            after_edit.get_timestamps("beta.md"),
            vault.get_timestamps("beta.md")
        );

        // Incremental delete.
        db.apply_batch(
            &vault,
            DbBatch {
                deletions: &["beta.md"],
                ..Default::default()
            },
        )
        .unwrap();
        assert!(db.get_note_metadata("beta.md").unwrap().is_none());
        let mut after_delete = crate::Vault::new();
        db.populate_vault(&mut after_delete).unwrap();
        assert!(after_delete.metadata("beta.md").is_none());
        assert_eq!(
            after_delete.file_metadata("alpha.md"),
            Some(edited_meta.clone())
        );
        assert_eq!(
            after_delete.file_metadata("gamma.md"),
            vault.file_metadata("gamma.md")
        );

        // Incremental rename (upsert new path + delete old path atomically).
        let gamma_meta = vault.file_metadata("gamma.md").unwrap();
        let rename_upserts = [up("renamed.md", 700, &gamma_meta)];
        db.apply_batch(
            &vault,
            DbBatch {
                upserts: &rename_upserts,
                deletions: &["gamma.md"],
                ..Default::default()
            },
        )
        .unwrap();
        assert!(db.get_note_metadata("gamma.md").unwrap().is_none());
        assert_eq!(
            db.get_note_metadata("renamed.md").unwrap(),
            Some(gamma_meta.clone())
        );
        let mut after_rename = crate::Vault::new();
        db.populate_vault(&mut after_rename).unwrap();
        assert!(after_rename.metadata("gamma.md").is_none());
        assert_eq!(after_rename.file_metadata("renamed.md"), Some(gamma_meta));
    }

    #[test]
    fn v9_database_is_rebuilt_as_v10() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        commit(&db, &[up("old.md", 10, &FileMetadata::new())], &[]).unwrap();
        drop(db);

        let old_db = Database::open(tmp.path()).unwrap();
        let write_txn = old_db.begin_write().unwrap();
        {
            let mut versions = write_txn.open_table(META_VERSION_TABLE).unwrap();
            versions.insert("version", 9).unwrap();
        }
        write_txn.commit().unwrap();
        drop(old_db);

        let rebuilt = VaultDb::open_or_create(tmp.path()).unwrap();
        assert!(rebuilt.get_note_metadata("old.md").unwrap().is_none());
        drop(rebuilt);
        let check = Database::open(tmp.path()).unwrap();
        let txn = check.begin_read().unwrap();
        let versions = txn.open_table(META_VERSION_TABLE).unwrap();
        assert_eq!(
            versions.get("version").unwrap().unwrap().value(),
            DB_VERSION
        );
    }

    #[test]
    fn large_snapshot_and_arena_chunks_round_trip() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let mut vault = crate::Vault::new();
        for i in 0..300 {
            let tag = format!("longtag{i:03}{}", "z".repeat(220));
            let content = format!(
                "---\ntitle: Note {i}\ntags: [{}]\n---\n[[target-{i}.md]] #{} \n- [ ] {}\n",
                tag,
                tag,
                "t".repeat(1200)
            );
            vault.add_note(&format!("folder/note-{i:03}.md"), &content);
        }
        db.persist_vault(&vault, dir.path()).unwrap();
        {
            let guard = db.db.lock();
            let txn = guard.begin_read().unwrap();
            let snap_meta = txn.open_table(NOTES_SNAPSHOT_META_TABLE).unwrap();
            assert!(snap_meta.get(SNAPSHOT_CHUNKS_KEY).unwrap().unwrap().value() > 1);
            let snap_chunks = txn.open_table(NOTES_SNAPSHOT_CHUNKS_TABLE).unwrap();
            assert!(snap_chunks.len().unwrap() > 1);
            let arena_meta = txn.open_table(STRING_ARENA_META_TABLE).unwrap();
            assert!(arena_meta.get(ARENA_CHUNKS_KEY).unwrap().unwrap().value() > 1);
        }
        drop(db);
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let mut restored = crate::Vault::new();
        db.populate_vault(&mut restored).unwrap();
        assert_eq!(restored.note_count(), vault.note_count());
        for i in [0usize, 149, 299] {
            let path = format!("folder/note-{i:03}.md");
            assert_eq!(
                restored.file_metadata(&path),
                vault.file_metadata(&path),
                "metadata for {path}"
            );
        }
    }

    #[test]
    fn fresh_db_against_populated_vault_persists_full_prefix_and_advances_after_commit() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        assert_eq!(
            db.persisted_frontmatter_pool_len.load(Ordering::Acquire),
            0,
            "fresh db starts with empty pool watermark"
        );
        assert_eq!(
            db.persisted_string_arena_len.load(Ordering::Acquire),
            0,
            "fresh db starts with empty arena watermark"
        );
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.md"), "placeholder").unwrap();

        let mut vault = crate::Vault::new();
        vault.add_note(
            "a.md",
            "---\ntitle: Alpha\nstatus: draft\n---\n#tag [[b.md]]",
        );
        assert!(vault.frontmatter_pool().len() >= 4);
        assert!(vault.interned_string_count() >= 4);

        let meta = vault.metadata("a.md").unwrap().to_file_metadata();
        let upserts = [up("a.md", 10, &meta)];
        db.apply_batch(
            &vault,
            DbBatch {
                upserts: &upserts,
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(
            db.persisted_frontmatter_pool_len.load(Ordering::Acquire),
            vault.frontmatter_pool().len()
        );
        assert_eq!(
            db.persisted_string_arena_len.load(Ordering::Acquire),
            vault.interned_string_count()
        );

        let mut hydrated = crate::Vault::new();
        db.populate_vault(&mut hydrated).unwrap();
        assert_eq!(
            hydrated.frontmatter_pool().len(),
            vault.frontmatter_pool().len(),
            "full frontmatter pool prefix persisted without gaps"
        );
        assert_eq!(
            hydrated.interned_string_count(),
            vault.interned_string_count(),
            "full string arena prefix persisted without gaps"
        );
        assert_eq!(
            hydrated.file_metadata("a.md"),
            Some(meta),
            "note metadata round-trips"
        );
    }

    #[test]
    fn incremental_commits_persist_only_new_suffix_entries_across_reopen() {
        let tmp = NamedTempFile::new().unwrap();
        let db_path = tmp.path();
        let db = VaultDb::open_or_create(db_path).unwrap();
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.md"), "placeholder").unwrap();

        let persisted_lens = |db: &VaultDb| -> (usize, usize) {
            let guard = db.db.lock();
            let read_txn = guard.begin_read().unwrap();
            let pool = read_txn.open_table(FRONTMATTER_POOL_TABLE).unwrap();
            let arena_meta = read_txn.open_table(STRING_ARENA_META_TABLE).unwrap();
            let arena_len = arena_meta
                .get(ARENA_LEN_KEY)
                .unwrap()
                .map(|value| value.value())
                .unwrap_or(0) as usize;
            (pool.len().unwrap() as usize, arena_len)
        };

        let mut vault = crate::Vault::new();
        vault.add_note("a.md", "---\ntitle: Alpha\n---\n#t1 [[b.md]]");
        let meta_a = vault.metadata("a.md").unwrap().to_file_metadata();
        let first_upserts = [up("a.md", 1, &meta_a)];
        db.apply_batch(
            &vault,
            DbBatch {
                upserts: &first_upserts,
                ..Default::default()
            },
        )
        .unwrap();
        let first_lens = persisted_lens(&db);
        assert_eq!(
            first_lens,
            (
                vault.frontmatter_pool().len(),
                vault.interned_string_count()
            )
        );
        assert_eq!(
            db.persisted_frontmatter_pool_len.load(Ordering::Acquire),
            first_lens.0
        );
        assert_eq!(
            db.persisted_string_arena_len.load(Ordering::Acquire),
            first_lens.1
        );

        // Re-saving unchanged symbols appends nothing and leaves watermarks at
        // the persisted lengths.
        let repeat_upserts = [up("a.md", 2, &meta_a)];
        db.apply_batch(
            &vault,
            DbBatch {
                upserts: &repeat_upserts,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(persisted_lens(&db), first_lens);

        // Newly interned symbols extend the persisted tables by only the
        // appended suffix.
        vault.add_note("c.md", "---\ntitle: Gamma\n---\n#t2 [[d.md]]");
        assert!(vault.frontmatter_pool().len() > first_lens.0);
        assert!(vault.interned_string_count() > first_lens.1);
        let meta_c = vault.metadata("c.md").unwrap().to_file_metadata();
        let second_upserts = [up("c.md", 3, &meta_c)];
        db.apply_batch(
            &vault,
            DbBatch {
                upserts: &second_upserts,
                ..Default::default()
            },
        )
        .unwrap();
        let second_lens = persisted_lens(&db);
        assert_eq!(
            second_lens,
            (
                vault.frontmatter_pool().len(),
                vault.interned_string_count()
            )
        );
        assert_eq!(
            db.persisted_frontmatter_pool_len.load(Ordering::Acquire),
            second_lens.0
        );
        assert_eq!(
            db.persisted_string_arena_len.load(Ordering::Acquire),
            second_lens.1
        );

        drop(db);
        let reopened = VaultDb::open_or_create(db_path).unwrap();
        assert_eq!(
            reopened
                .persisted_frontmatter_pool_len
                .load(Ordering::Acquire),
            second_lens.0,
            "open seeds watermarks from the persisted pool table"
        );
        assert_eq!(
            reopened.persisted_string_arena_len.load(Ordering::Acquire),
            second_lens.1,
            "open seeds watermarks from persisted arena metadata"
        );
    }

    #[test]
    fn aborted_transaction_leaves_watermarks_unchanged() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let mut vault = crate::Vault::new();
        vault.add_note("a.md", "---\ntitle: Alpha\n---\n#tag [[b.md]]");
        let meta = vault.metadata("a.md").unwrap().to_file_metadata();

        // Corrupt the arena chunk metadata so appending the suffix fails after
        // the pool table has already been written inside the transaction.
        {
            let write_txn = db.db.lock().begin_write().unwrap();
            {
                let mut arena_meta = write_txn.open_table(STRING_ARENA_META_TABLE).unwrap();
                arena_meta.insert(ARENA_CHUNKS_KEY, 1u64).unwrap();
            }
            write_txn.commit().unwrap();
        }

        let upserts = [up("a.md", 10, &meta)];
        let error = db
            .apply_batch(
                &vault,
                DbBatch {
                    upserts: &upserts,
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert!(
            matches!(error, VaultDbError::Serialization(_)),
            "got {error}"
        );
        assert_eq!(
            db.persisted_frontmatter_pool_len.load(Ordering::Acquire),
            0,
            "aborted transaction must not advance the pool watermark"
        );
        assert_eq!(
            db.persisted_string_arena_len.load(Ordering::Acquire),
            0,
            "aborted transaction must not advance the arena watermark"
        );
        let read_txn = db.db.lock().begin_read().unwrap();
        let pool_table = read_txn.open_table(FRONTMATTER_POOL_TABLE).unwrap();
        assert_eq!(
            pool_table.len().unwrap(),
            0,
            "aborted pool writes rolled back"
        );
    }
}
