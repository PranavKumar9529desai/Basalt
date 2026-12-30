//! Persistent, incremental ACID storage for vault metadata and links using `redb`.
//!
//! Provides sub-millisecond incremental updates for single-note edits and avoids
//! serializing monolithic cache files across 25k notes.

use crate::indexer::FileStamp;
use crate::note_record::NoteRecord;
use basalt_graph::NodeId;
use basalt_types::{AssetInfo, FileMetadata, FrontmatterPool, VaultPath};
use parking_lot::Mutex;
use rayon::prelude::*;
use redb::{Database, DatabaseError, ReadableTable, ReadableTableMetadata, TableDefinition};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use thiserror::Error;

/// On-disk schema version for the vault cache.
///
/// 4-8: see prior history (`FileMetadata` / task fields evolution).
/// 9: compact `NoteRecord` rows in postcard-varint encoding with a fixed
///    33-byte header (mtime, ctime, exact stamp) sharing the flat
///    `frontmatter_pool` dictionary; assets and empty directories persist
///    alongside.
pub const DB_VERSION: u32 = 9;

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
const NOTES_METADATA_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("notes_metadata");
const ASSETS_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("assets");
const EMPTY_DIRS_TABLE: TableDefinition<&str, u8> = TableDefinition::new("empty_dirs");

/// Fixed row prefix stored before each compact `NoteRecord` payload:
/// `mtime u64 | ctime u64 (u64::MAX = None) | stamp mtime_ns u64 | stamp size u64 | has_stamp u8`.
/// Keeping timing data in the same row avoids two extra b-trees with duplicate
/// path keys, which dominated redb file size.
const NOTE_HEADER_LEN: usize = 33;
const NO_CTIME: u64 = u64::MAX;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct NoteHeader {
    mtime: u64,
    ctime: Option<u64>,
    stamp: Option<FileStamp>,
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
        Some(Self {
            mtime,
            ctime: (ctime_raw != NO_CTIME).then_some(ctime_raw),
            stamp: has_stamp.then_some(FileStamp {
                mtime_ns: stamp_ns,
                size: stamp_size,
            }),
        })
    }

    fn write_prefix(self, row: &mut [u8]) {
        if row.len() >= NOTE_HEADER_LEN {
            row[..NOTE_HEADER_LEN].copy_from_slice(&self.to_bytes());
        }
    }
}

type ParsedNote = (NoteRecord, bool, NoteHeader, u32, u32);

fn encode_note_row_into(
    header: NoteHeader,
    record: &NoteRecord,
    buf: &mut Vec<u8>,
) -> Result<(), postcard::Error> {
    buf.clear();
    buf.extend_from_slice(&header.to_bytes());
    record.encode_row(buf)
}

fn encode_note_row(header: NoteHeader, record: &NoteRecord) -> Result<Vec<u8>, postcard::Error> {
    let mut buf = Vec::with_capacity(NOTE_HEADER_LEN + 128);
    encode_note_row_into(header, record, &mut buf)?;
    Ok(buf)
}

/// Incremental frontmatter-pool sync payload for hot-path `VaultDb` writes.
///
/// Carries only entries appended since the last persisted high-water mark plus
/// pre-resolved symbol IDs for the notes in the current batch, avoiding both a
/// full `FrontmatterPool` clone and duplicate symbol insertions on steady saves.
#[derive(Debug, Default, Clone)]
pub struct PoolDelta {
    pub appended: Vec<(u32, String)>,
    pub known_symbols: HashMap<String, u32>,
}

enum PoolSync<'a> {
    Full(&'a FrontmatterPool),
    Delta(&'a PoolDelta),
    None,
}

impl PoolSync<'_> {
    fn is_none(&self) -> bool {
        matches!(self, Self::None)
    }

    fn lookup(&self, s: &str) -> Option<u32> {
        match self {
            Self::Full(pool) => pool.get(s),
            Self::Delta(delta) => delta.known_symbols.get(s).copied(),
            Self::None => None,
        }
    }

    fn min_next_id(&self) -> u32 {
        match self {
            Self::Full(pool) => pool.len() as u32,
            Self::Delta(delta) => delta
                .appended
                .last()
                .map_or(0, |(id, _)| id.saturating_add(1)),
            Self::None => 0,
        }
    }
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
        | VaultDbError::FrontmatterPoolGap { .. } => false,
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

/// Upsert tuple accepted by batch note writers.
pub type NoteUpsert<'a> = (&'a str, u64, &'a FileMetadata);
/// Upsert tuple with an optional creation time.
pub type NoteUpsertWithCtime<'a> = (&'a str, u64, Option<u64>, &'a FileMetadata);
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

        Ok(Self {
            db: Arc::new(Mutex::new(db)),
        })
    }

    fn create_fresh(path: &Path) -> Result<Self, VaultDbError> {
        let db = db_builder().create(path)?;
        let write_txn = db.begin_write()?;
        {
            let mut version_table = write_txn.open_table(META_VERSION_TABLE)?;
            version_table.insert("version", DB_VERSION)?;
            let _ = write_txn.open_table(NOTES_METADATA_TABLE)?;
            let _ = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
            let _ = write_txn.open_table(FILE_STAMPS_TABLE)?;
            let _ = write_txn.open_table(FILE_STAMP_SEQ_TABLE)?;
            let _ = write_txn.open_table(ASSETS_TABLE)?;
            let _ = write_txn.open_table(EMPTY_DIRS_TABLE)?;
        }
        write_txn.commit()?;

        Ok(Self {
            db: Arc::new(Mutex::new(db)),
        })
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
        let write_txn = db.begin_write()?;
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
        let db = self.db.lock();
        let read_txn = db.begin_read()?;
        let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
        let Some(val) = table.get(path)? else {
            return Ok(None);
        };
        let bytes = val.value();
        if bytes.len() < NOTE_HEADER_LEN {
            return Ok(None);
        }
        let record = NoteRecord::decode_row(&bytes[NOTE_HEADER_LEN..])?;
        drop(table);
        let pool = read_pool_from_txn(&read_txn)?;
        Ok(Some(record.to_metadata(&pool)))
    }

    /// Read all notes and populate an in-memory `Vault`.
    pub fn populate_vault(&self, vault: &mut crate::Vault) -> Result<(), VaultDbError> {
        const HYDRATE_CHUNK: usize = 2048;
        let invalid_paths = {
            let db = self.db.lock();
            let read_txn = db.begin_read()?;
            let pool = read_pool_from_txn(&read_txn)?;
            vault.frontmatter_pool = pool;
            let pool_len = vault.frontmatter_pool.len() as u32;

            let mut invalid_paths = Vec::new();
            let mut hydrate_scratch =
                crate::vault::HydrateScratch::new(vault.frontmatter_pool.len());
            let mut paths_buf = String::with_capacity(HYDRATE_CHUNK * 64);
            let mut path_ends: Vec<u32> = Vec::with_capacity(HYDRATE_CHUNK);
            let mut vals_buf: Vec<u8> = Vec::with_capacity(HYDRATE_CHUNK * 220);
            let mut val_ends: Vec<u32> = Vec::with_capacity(HYDRATE_CHUNK);
            vault.begin_note_batch();
            {
                struct PopulateBatchGuard<'a>(&'a mut crate::Vault);
                impl Drop for PopulateBatchGuard<'_> {
                    fn drop(&mut self) {
                        self.0.end_note_batch();
                    }
                }
                let batch_guard = PopulateBatchGuard(vault);
                let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
                batch_guard.0.reserve_for_populate(table.len()? as usize);
                let mut iter = table.iter()?;
                loop {
                    paths_buf.clear();
                    path_ends.clear();
                    vals_buf.clear();
                    val_ends.clear();
                    while path_ends.len() < HYDRATE_CHUNK {
                        match iter.next() {
                            Some(Ok((k, v))) => {
                                let value = v.value();
                                paths_buf.push_str(k.value());
                                path_ends.push(paths_buf.len() as u32);
                                vals_buf.extend_from_slice(value);
                                val_ends.push(vals_buf.len() as u32);
                            }
                            Some(Err(err)) => return Err(err.into()),
                            None => break,
                        }
                    }
                    if path_ends.is_empty() {
                        break;
                    }
                    let parsed: Result<Vec<ParsedNote>, VaultDbError> = (0..path_ends.len())
                        .into_par_iter()
                        .map(|i| {
                            let pstart = if i == 0 { 0 } else { path_ends[i - 1] };
                            let pend = path_ends[i];
                            let vstart = if i == 0 { 0 } else { val_ends[i - 1] } as usize;
                            let vend = val_ends[i] as usize;
                            let bytes = &vals_buf[vstart..vend];
                            let Some(header) = NoteHeader::from_bytes(bytes) else {
                                return Err(VaultDbError::Serialization(
                                    postcard::Error::DeserializeUnexpectedEnd,
                                ));
                            };
                            let mut record = NoteRecord::decode_row(&bytes[NOTE_HEADER_LEN..])?;
                            let mut invalid = false;
                            if let Some(blob) = record.frontmatter() {
                                if basalt_types::validate_blob(blob.as_slice(), pool_len).is_err() {
                                    record.clear_invalid_frontmatter();
                                    invalid = true;
                                }
                            }
                            Ok((record, invalid, header, pstart, pend))
                        })
                        .collect();
                    for (record, invalid, header, pstart, pend) in parsed? {
                        let path = &paths_buf[pstart as usize..pend as usize];
                        if invalid {
                            invalid_paths.push(path.to_owned());
                        }
                        batch_guard.0.hydrate_note_record(
                            path,
                            record,
                            Some(header.mtime),
                            header.ctime,
                            header.stamp,
                            &mut hydrate_scratch,
                        );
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
            self.delete_notes(&refs)?;
        }
        vault.prune_orphan_tags();
        Ok(())
    }

    /// Persist an in-memory `Vault` to the database in one sorted write
    /// transaction: note rows (record + header timing/stamp), pool growth,
    /// assets, empty directories and non-note stamps.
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
        {
            let mut pool_table = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
            let db_pool_len = pool_table.len()? as u32;
            for id in db_pool_len..vault.frontmatter_pool.len() as u32 {
                pool_table.insert(
                    id,
                    vault.frontmatter_pool.get_str(id).expect("pool id valid"),
                )?;
            }
            drop(pool_table);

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
                };
                encode_note_row_into(header, record, &mut row_buf)?;
                meta_table.insert(*path, row_buf.as_slice())?;
            }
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

    /// Atomically insert or update a single note's metadata, mtime, edges, and tags.
    pub fn upsert_note(
        &self,
        path: &str,
        mtime: u64,
        meta: &FileMetadata,
        pool: Option<&FrontmatterPool>,
    ) -> Result<(), VaultDbError> {
        self.apply_batch_changes(&[(path, mtime, meta)], &[], pool)
    }

    /// [`Self::upsert_note`] plus the file's exact stamp.
    pub fn upsert_note_with_stamp(
        &self,
        path: &str,
        mtime: u64,
        stamp: Option<FileStamp>,
        meta: &FileMetadata,
        pool: Option<&FrontmatterPool>,
    ) -> Result<(), VaultDbError> {
        self.apply_batch_changes_with_ctimes_and_stamps(
            &[(path, mtime, None, stamp, meta)],
            &[],
            pool,
        )
    }

    /// Atomically insert or update multiple notes in a single ACID transaction.
    pub fn batch_upsert_notes(&self, notes: &[NoteUpsert<'_>]) -> Result<(), VaultDbError> {
        self.apply_batch_changes(notes, &[], None)
    }

    /// Atomically delete notes and clean up edges and tags.
    pub fn delete_notes(&self, paths: &[&str]) -> Result<(), VaultDbError> {
        self.apply_batch_changes(&[], paths, None)
    }
    /// Atomically insert, update, and delete notes with optional creation times.
    pub fn apply_batch_changes_with_ctimes(
        &self,
        upserts: &[NoteUpsertWithCtime<'_>],
        deletions: &[&str],
        pool: Option<&FrontmatterPool>,
    ) -> Result<(), VaultDbError> {
        let expanded: Vec<StampedUpsert<'_>> = upserts
            .iter()
            .map(|&(p, m, c, meta)| (p, m, c, None, meta))
            .collect();
        self.apply_batch_changes_with_ctimes_and_stamps(&expanded, deletions, pool)
    }

    /// [`Self::apply_batch_changes_with_ctimes`] with optional exact stamps.
    pub fn apply_batch_changes_with_ctimes_and_stamps(
        &self,
        upserts: &[StampedUpsert<'_>],
        deletions: &[&str],
        pool: Option<&FrontmatterPool>,
    ) -> Result<(), VaultDbError> {
        self.apply_batch_changes_with_ctimes_and_stamps_guarded(upserts, deletions, pool, None)
    }

    /// Hot-path batch write using a [`PoolDelta`] (only newly appended pool
    /// entries + pre-resolved symbol IDs for the batch), avoiding full
    /// `FrontmatterPool` clones and preventing duplicate symbol inserts on
    /// steady autosaves.
    pub fn apply_batch_changes_with_pool_delta(
        &self,
        upserts: &[StampedUpsert<'_>],
        deletions: &[&str],
        pool_delta: &PoolDelta,
    ) -> Result<(), VaultDbError> {
        self.apply_batch_changes_inner(upserts, deletions, PoolSync::Delta(pool_delta), None)
    }

    /// Guarded batch form keyed on the stamp sequence baseline.
    pub fn apply_batch_changes_with_ctimes_and_stamps_guarded(
        &self,
        upserts: &[StampedUpsert<'_>],
        deletions: &[&str],
        pool: Option<&FrontmatterPool>,
        stamp_baseline: Option<&HashMap<String, u64>>,
    ) -> Result<(), VaultDbError> {
        let sync = match pool {
            Some(pool) => PoolSync::Full(pool),
            None => PoolSync::None,
        };
        self.apply_batch_changes_inner(upserts, deletions, sync, stamp_baseline)
    }

    fn apply_batch_changes_inner(
        &self,
        upserts: &[StampedUpsert<'_>],
        deletions: &[&str],
        pool: PoolSync<'_>,
        stamp_baseline: Option<&HashMap<String, u64>>,
    ) -> Result<(), VaultDbError> {
        if upserts.is_empty() && deletions.is_empty() && pool.is_none() {
            return Ok(());
        }

        let mut upsert_order: Vec<usize> = (0..upserts.len()).collect();
        upsert_order.sort_unstable_by(|&a, &b| upserts[a].0.cmp(upserts[b].0));
        let mut deletion_order: Vec<usize> = (0..deletions.len()).collect();
        deletion_order.sort_unstable_by(|&a, &b| deletions[a].cmp(deletions[b]));

        let db = self.db.lock();
        let mut write_txn = db.begin_write()?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut pool_table = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
            match pool {
                PoolSync::Full(pool) => {
                    let db_len = pool_table.len()? as u32;
                    for id in db_len..pool.len() as u32 {
                        pool_table.insert(id, pool.get_str(id).expect("pool index is valid"))?;
                    }
                }
                PoolSync::Delta(delta) => {
                    if !delta.appended.is_empty() {
                        let mut expected = pool_table.len()? as u32;
                        for (id, value) in &delta.appended {
                            if *id < expected {
                                continue;
                            }
                            if *id > expected {
                                return Err(VaultDbError::FrontmatterPoolGap {
                                    expected,
                                    found: *id,
                                });
                            }
                            pool_table.insert(*id, value.as_str())?;
                            expected += 1;
                        }
                    }
                }
                PoolSync::None => {}
            }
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

            let db_pool_len = pool_table.len()? as u32;
            let mut next_symbol_id = db_pool_len.max(pool.min_next_id());
            let mut extra_symbols: HashMap<String, u32> = HashMap::new();
            let mut db_pool_loaded = false;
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
                let mut symbol_cache: HashMap<&str, u32> = HashMap::new();
                for s in meta
                    .tags
                    .iter()
                    .chain(meta.links.iter())
                    .chain(meta.embeds.iter())
                    .map(|s| s.as_str())
                {
                    if symbol_cache.contains_key(s) {
                        continue;
                    }
                    let id = if let Some(id) = pool.lookup(s) {
                        id
                    } else if let Some(&id) = extra_symbols.get(s) {
                        id
                    } else {
                        // Lazily consult existing DB pool entries before
                        // minting a new ID so callers without an in-memory
                        // pool never append duplicate symbols.
                        if !db_pool_loaded {
                            for item in pool_table.iter()? {
                                let (existing_id, existing_str) = item?;
                                extra_symbols
                                    .entry(existing_str.value().to_owned())
                                    .or_insert(existing_id.value());
                            }
                            db_pool_loaded = true;
                        }
                        if let Some(&id) = extra_symbols.get(s) {
                            id
                        } else {
                            let id = next_symbol_id;
                            next_symbol_id = next_symbol_id.saturating_add(1);
                            pool_table.insert(id, s)?;
                            extra_symbols.insert(s.to_owned(), id);
                            id
                        }
                    };
                    symbol_cache.insert(s, id);
                }
                let record =
                    NoteRecord::from_metadata_with_ids(NodeId::default(), meta.clone(), |s| {
                        *symbol_cache.get(s).expect("symbol interned above")
                    });
                let header = NoteHeader {
                    mtime,
                    ctime: ctime.or(old_header.ctime),
                    stamp: stamp.or(old_header.stamp),
                };
                let row = encode_note_row(header, &record)?;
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
        }
        write_txn.commit()?;

        Ok(())
    }

    /// Atomically insert, update, and delete notes in a single ACID transaction.
    pub fn apply_batch_changes(
        &self,
        upserts: &[NoteUpsert<'_>],
        deletions: &[&str],
        pool: Option<&FrontmatterPool>,
    ) -> Result<(), VaultDbError> {
        let expanded: Vec<NoteUpsertWithCtime<'_>> = upserts
            .iter()
            .map(|&(p, m, meta)| (p, m, None, meta))
            .collect();
        self.apply_batch_changes_with_ctimes(&expanded, deletions, pool)
    }

    /// Guarded form of [`Self::apply_batch_changes`].
    pub fn apply_batch_changes_guarded(
        &self,
        upserts: &[NoteUpsert<'_>],
        deletions: &[&str],
        pool: Option<&FrontmatterPool>,
        stamp_baseline: Option<&HashMap<String, u64>>,
    ) -> Result<(), VaultDbError> {
        let expanded: Vec<StampedUpsert<'_>> = upserts
            .iter()
            .map(|&(p, m, meta)| (p, m, None, None, meta))
            .collect();
        self.apply_batch_changes_with_ctimes_and_stamps_guarded(
            &expanded,
            deletions,
            pool,
            stamp_baseline,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::DocumentKind;
    use tempfile::NamedTempFile;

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
        db.upsert_note_with_stamp("a.md", 10, Some(stamp_a), &meta, None)
            .unwrap();
        assert_eq!(db.get_mtime("a.md").unwrap(), Some(10));
        assert_eq!(db.get_all_stamps().unwrap().get("a.md"), Some(&stamp_a));

        // `stamp: None` saves the note without clobbering the existing row.
        db.upsert_note_with_stamp("a.md", 11, None, &meta, None)
            .unwrap();
        assert_eq!(db.get_mtime("a.md").unwrap(), Some(11));
        assert_eq!(db.get_all_stamps().unwrap().get("a.md"), Some(&stamp_a));

        // Batch form: b.md stamped, a.md deleted — its stamp row goes too.
        let stamp_b = crate::indexer::FileStamp {
            mtime_ns: 222,
            size: 6,
        };
        db.apply_batch_changes_with_ctimes_and_stamps(
            &[("b.md", 20, None, Some(stamp_b), &meta)],
            &["a.md"],
            None,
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
        db.apply_batch_changes_with_ctimes(&[("b.md", 21, None, &meta)], &[], None)
            .unwrap();
        assert_eq!(db.get_all_stamps().unwrap().get("b.md"), Some(&stamp_b));
    }

    #[test]
    fn stamp_merge_preserves_rows_written_after_baseline() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();
        let meta = FileMetadata::new();
        let stamp = |mtime_ns, size| crate::indexer::FileStamp { mtime_ns, size };
        let (a_old, b_old) = (stamp(100, 1), stamp(200, 2));
        db.upsert_note_with_stamp("a.md", 10, Some(a_old), &meta, None)
            .unwrap();
        db.upsert_note_with_stamp("b.md", 10, Some(b_old), &meta, None)
            .unwrap();
        // Walk begins: baseline snapshot.
        let baseline = db.stamp_seq_baseline().unwrap();
        assert_eq!(baseline.len(), 2);
        // Commits land after the walk: a rewritten, c created, b deleted.
        let (a_new, c_new) = (stamp(300, 3), stamp(400, 4));
        db.upsert_note_with_stamp("a.md", 11, Some(a_new), &meta, None)
            .unwrap();
        db.upsert_note_with_stamp("c.md", 10, Some(c_new), &meta, None)
            .unwrap();
        db.apply_batch_changes(&[], &["b.md"], None).unwrap();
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
        db.upsert_note_with_stamp("a.md", 10, Some(stamp(100, 1)), &meta, None)
            .unwrap();
        db.upsert_note_with_stamp("b.md", 10, Some(stamp(200, 2)), &meta, None)
            .unwrap();
        let baseline = db.stamp_seq_baseline().unwrap();
        let a_new = stamp(300, 3);
        db.upsert_note_with_stamp("a.md", 11, Some(a_new), &meta, None)
            .unwrap();
        // Boot sync tries to delete both from its stale walk view.
        db.apply_batch_changes_guarded(&[], &["a.md", "b.md"], None, Some(&baseline))
            .unwrap();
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
        db.upsert_note_with_stamp("a.md", 10, Some(walk_stamp), &walk_meta, None)
            .unwrap();
        // Walk begins: baseline snapshot of the stamp sequence.
        let baseline = db.stamp_seq_baseline().unwrap();
        // An app save lands after the walk began: new bytes, new stamp.
        db.upsert_note_with_stamp("a.md", 30, Some(app_stamp), &app_meta, None)
            .unwrap();
        // The boot sync then lands its stale walk view for the same path.
        db.apply_batch_changes_guarded(&[("a.md", 10, &walk_meta)], &[], None, Some(&baseline))
            .unwrap();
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
        db.upsert_note("Source.md", 1, &source, None).unwrap();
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
        db.upsert_note("Source.md", 1700000000, &meta, None)
            .expect("upsert note");

        // Read mtime
        assert_eq!(db.get_mtime("Source.md").unwrap(), Some(1700000000));
        assert_eq!(db.get_mtime("Nonexistent.md").unwrap(), None);

        // Read metadata
        let retrieved = db.get_note_metadata("Source.md").unwrap().unwrap();
        assert_eq!(retrieved.leaf_kind, Some(DocumentKind::Markdown));
        assert_eq!(retrieved.tags, vec!["rust", "code"]);
        assert_eq!(retrieved.links, vec!["TargetNote.md"]);

        // Delete
        db.delete_notes(&["Source.md"]).expect("delete note");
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

        let batch = vec![
            ("doc1.md", 100u64, &meta1),
            ("canvas1.canvas", 200u64, &meta2),
        ];

        db.batch_upsert_notes(&batch).expect("batch upsert");
        assert_eq!(db.note_count().unwrap(), 2);

        let mtimes = db.get_all_mtimes().unwrap();
        assert_eq!(mtimes.get("doc1.md").copied(), Some(100));
        assert_eq!(mtimes.get("canvas1.canvas").copied(), Some(200));
    }

    #[test]
    fn test_vault_db_apply_batch_changes() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");

        let mut a = FileMetadata::new();
        a.tags = vec!["tag1".into()].into();
        db.batch_upsert_notes(&[("A.md", 10u64, &a)])
            .expect("initial upsert");

        let mut b = FileMetadata::new();
        b.tags = vec!["tag2".into()].into();

        // Single transaction with both an upsert and a deletion
        db.apply_batch_changes(&[("B.md", 20u64, &b)], &["A.md"], None)
            .expect("apply batch changes");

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
        assert_eq!(db.note_count().unwrap(), 2);
        assert!(db.get_mtime("note1.md").unwrap().unwrap() > 0);
        assert!(db.get_mtime("note2.md").unwrap().unwrap() > 0);

        let mut restored = crate::Vault::new();
        db.populate_vault(&mut restored).expect("hydrate vault");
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
        db.upsert_note("bad.md", 123, &meta, Some(&pool)).unwrap();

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
        first
            .upsert_note("keep.md", 7, &FileMetadata::new(), None)
            .unwrap();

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
    fn repeated_autosave_with_pool_none_and_pool_delta_does_not_duplicate_pool_symbols() {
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

        // Autosave without passing a pool (pool = None) on unchanged symbols
        // must reuse existing pool IDs instead of minting duplicates.
        let meta = vault.metadata("a.md").unwrap().to_file_metadata();
        for i in 0..5u64 {
            db.upsert_note("a.md", 100 + i, &meta, None).unwrap();
        }
        assert_eq!(
            pool_len(&db),
            initial_pool_len,
            "autosave with existing symbols must not grow FRONTMATTER_POOL_TABLE"
        );

        // Adding a new frontmatter key/value via PoolDelta appends only the new symbols.
        let before_pool_len = vault.frontmatter_pool().len();
        let body2 = "---\nstatus: open\nowner: bob\npriority: high\n---\nhello\n";
        vault.add_note("a.md", body2);
        let meta2 = vault.metadata("a.md").unwrap().to_file_metadata();
        let mut appended = Vec::new();
        for id in before_pool_len..vault.frontmatter_pool().len() {
            if let Some(s) = vault.frontmatter_pool().get_str(id as u32) {
                appended.push((id as u32, s.to_string()));
            }
        }
        let mut known_symbols = HashMap::new();
        for id in 0..vault.frontmatter_pool().len() {
            if let Some(s) = vault.frontmatter_pool().get_str(id as u32) {
                known_symbols.insert(s.to_string(), id as u32);
            }
        }
        let delta = PoolDelta {
            appended,
            known_symbols,
        };
        db.apply_batch_changes_with_pool_delta(&[("a.md", 200, None, None, &meta2)], &[], &delta)
            .unwrap();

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
    fn pool_delta_rejects_non_contiguous_id_gap_and_sync_assets_roundtrips() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).unwrap();

        let meta = FileMetadata::new();
        let gapped_delta = PoolDelta {
            appended: vec![(5, "gap".to_string())],
            known_symbols: HashMap::new(),
        };
        let err = db
            .apply_batch_changes_with_pool_delta(
                &[("a.md", 10, None, None, &meta)],
                &[],
                &gapped_delta,
            )
            .unwrap_err();
        assert!(
            matches!(
                err,
                VaultDbError::FrontmatterPoolGap {
                    expected: 0,
                    found: 5
                }
            ),
            "got {err}"
        );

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
}
