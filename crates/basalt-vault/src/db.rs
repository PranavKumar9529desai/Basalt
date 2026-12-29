//! Persistent, incremental ACID storage for vault metadata and links using `redb`.
//!
//! Provides sub-millisecond incremental updates for single-note edits and avoids
//! serializing monolithic 29MB cache files across 25k notes.

use basalt_types::{FileMetadata, FrontmatterPool, VaultPath};
use redb::{Database, DatabaseError, ReadableTable, ReadableTableMetadata, TableDefinition};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use thiserror::Error;

/// On-disk schema version for the vault cache.
///
/// Bump whenever the *serialised shape* of a stored type changes. bincode is
/// positional and (in 1.3) tolerant of trailing bytes, so a stale cache read
/// with a changed struct can decode into wrong values instead of erroring —
/// the version gate is what forces a clean rebuild.
///
/// 4: `FileMetadata` dropped five span fields and re-ordered the list fields
///    (ADR-052).
/// 5: `FileMetadata` stores encoded frontmatter blobs; the shared string pool
///    is persisted in `frontmatter_pool` (ADR-052).
/// 6: frontmatter tags are stored without a leading `#`; embeds and aliases
///    are sorted and deduped like links and tags.
/// 7: dropped dead multimap tables (EDGES_FORWARD_TABLE, EDGES_BACK_TABLE,
///    TAGS_DOCS_TABLE) in favor of in-memory graph reconstruction from
///    `FileMetadata` (ADR-038).
/// 8: `TaskData` gained `section`, `inline_fields`, `indent`, and
///    `fully_completed` for DataView-compatible task queries.
pub const DB_VERSION: u32 = 8;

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
const MTIMES_TABLE: TableDefinition<&str, u64> = TableDefinition::new("mtimes");
const CTIMES_TABLE: TableDefinition<&str, u64> = TableDefinition::new("ctimes");
const FILE_STAMPS_TABLE: TableDefinition<&str, (u64, u64)> = TableDefinition::new("file_stamps");
/// Per-path write sequence for stamp rows (plus the `""` counter key): every
/// transaction that inserts/removes a stamp row bumps the counter and
/// records it per path, so a boot-seeding merge can tell rows written after
/// its walk began (`seq != baseline`) from untouched rows \u2014 in the same
/// write transaction that decides, which redb's write serialization makes
/// race-free without any in-memory registry.
const FILE_STAMP_SEQ_TABLE: TableDefinition<&str, u64> = TableDefinition::new("file_stamp_seq");
const FRONTMATTER_POOL_TABLE: TableDefinition<u32, &str> = TableDefinition::new("frontmatter_pool");
const NOTES_METADATA_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("notes_metadata");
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
    Serialization(#[from] bincode::Error),
    #[error("frontmatter pool IDs are not contiguous: expected {expected}, found {found}")]
    FrontmatterPoolGap { expected: u32, found: u32 },
    #[error("incompatible database version: found {found}, expected {expected}")]
    VersionMismatch { found: u32, expected: u32 },
}

/// Result of probing a cache file without keeping it open.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VaultDbProbe {
    /// Openable, valid cache.
    Ready,
    /// Locked by another live handle. The file is healthy and in use — neither
    /// missing nor corrupt, so callers must not recreate or cold-rebuild.
    Busy,
    /// Missing, version-mismatched, or corrupt.
    Invalid,
}

/// Result of opening and validating an existing cache file in one step.
pub enum VaultDbOpenIfReady {
    /// Open, version-matched cache handle ready for immediate reads.
    Ready(VaultDb),
    /// Locked by another live handle. The file is healthy and in use — neither
    /// missing nor corrupt, so callers must not recreate or cold-rebuild.
    Busy,
    /// Missing, version-mismatched, or corrupt.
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
    /// True for redb's "another live handle owns this file" error.
    pub fn is_database_already_open(&self) -> bool {
        matches!(
            self,
            VaultDbError::Database(inner)
                if matches!(inner.as_ref(), DatabaseError::DatabaseAlreadyOpen)
        )
    }
}

/// Whether an open failure justifies replacing the cache file.
///
/// A cache is disposable, so an incompatible *format* or unreadable pages can
/// be recreated. A lock conflict means another live handle owns the file, and
/// an I/O error says nothing about the file's contents — neither may unlink.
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
    Option<crate::indexer::FileStamp>,
    &'a FileMetadata,
);

/// Thread-safe handle to the persistent vault database.
#[derive(Clone)]
pub struct VaultDb {
    db: Arc<Database>,
}

impl VaultDb {
    /// Fast (<0.05ms) check that the vault's redb cache exists and is healthy.
    /// A cache locked by another live handle is healthy and in use, not
    /// invalid, so it counts as valid here; callers that need to act on the
    /// difference should use [`Self::probe`].
    pub fn is_valid_database(path: &Path) -> bool {
        matches!(Self::probe(path), VaultDbProbe::Ready | VaultDbProbe::Busy)
    }

    /// Open and validate an existing cache file in a single step, returning
    /// the live handle when ready instead of opening, closing, and reopening.
    ///
    /// `DatabaseAlreadyOpen` means a live handle owns the file: the cache is
    /// healthy and callers must not delete or cold-rebuild it.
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
    ///
    /// `DatabaseAlreadyOpen` means a live handle owns the file: the cache is
    /// healthy, and treating it as missing/corrupt (the old
    /// `open_existing().is_ok()` check) downgraded boot to a cold rebuild.
    pub fn probe(path: &Path) -> VaultDbProbe {
        match Self::open_if_ready(path) {
            VaultDbOpenIfReady::Ready(_) => VaultDbProbe::Ready,
            VaultDbOpenIfReady::Busy => VaultDbProbe::Busy,
            VaultDbOpenIfReady::Invalid => VaultDbProbe::Invalid,
        }
    }

    /// Open or create a `VaultDb` at the specified file path.
    ///
    /// Only a version mismatch or confirmed corruption replaces the file. A
    /// `DatabaseAlreadyOpen` error (a second concurrent open of the same cache)
    /// and I/O failures leave the file alone — unlinking a healthy database
    /// that the live handle is still using would destroy the cache (and fail
    /// outright on Windows, where the file is locked).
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
                // A failed unlink must not be followed by `create_fresh`: the
                // bad file is still there, and creating over it either fails
                // misleadingly or leaves two owners of one path.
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

        Ok(Self { db: Arc::new(db) })
    }

    fn create_fresh(path: &Path) -> Result<Self, VaultDbError> {
        let db = db_builder().create(path)?;
        let write_txn = db.begin_write()?;
        {
            let mut version_table = write_txn.open_table(META_VERSION_TABLE)?;
            version_table.insert("version", DB_VERSION)?;
            let _ = write_txn.open_table(MTIMES_TABLE)?;
            let _ = write_txn.open_table(CTIMES_TABLE)?;
            let _ = write_txn.open_table(NOTES_METADATA_TABLE)?;
            let _ = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
        }
        write_txn.commit()?;

        Ok(Self { db: Arc::new(db) })
    }

    /// Read last-modified timestamp (seconds since Unix epoch) for a note.
    pub fn get_mtime(&self, path: &str) -> Result<Option<u64>, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_table(MTIMES_TABLE)?;
        Ok(table.get(path)?.map(|v| v.value()))
    }

    /// Read all recorded mtimes across the entire vault.
    /// Fast range scan over keys without deserializing note metadata.
    pub fn get_all_mtimes(&self) -> Result<HashMap<String, u64>, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_table(MTIMES_TABLE)?;
        let mut map = HashMap::new();
        for item in table.iter()? {
            let (k, v) = item?;
            map.insert(k.value().to_string(), v.value());
        }
        Ok(map)
    }

    /// Read all persisted exact file stamps `(mtime_ns, size)` per path.
    pub fn get_all_stamps(
        &self,
    ) -> Result<HashMap<String, crate::indexer::FileStamp>, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_table(FILE_STAMPS_TABLE)?;
        let mut map = HashMap::new();
        for item in table.iter()? {
            let (k, v) = item?;
            let (mtime_ns, size) = v.value();
            map.insert(
                k.value().to_string(),
                crate::indexer::FileStamp { mtime_ns, size },
            );
        }
        Ok(map)
    }

    /// Replace the persisted exact stamps with `stamps` (one transaction).
    pub fn replace_stamps(
        &self,
        stamps: &HashMap<String, crate::indexer::FileStamp>,
    ) -> Result<(), VaultDbError> {
        let write_txn = self.db.begin_write()?;
        {
            let mut table = write_txn.open_table(FILE_STAMPS_TABLE)?;
            let existing: Vec<String> = table
                .iter()?
                .map(|item| item.map(|(k, _)| k.value().to_string()))
                .collect::<Result<Vec<_>, _>>()?;
            for path in existing {
                if !stamps.contains_key(&path) {
                    table.remove(path.as_str())?;
                }
            }
            for (path, stamp) in stamps {
                table.insert(path.as_str(), (stamp.mtime_ns, stamp.size))?;
            }
        }
        write_txn.commit()?;
        Ok(())
    }

    /// Snapshot of the stamp-write sequence map (path \u2192 counter value of
    /// the transaction that last touched its stamp row), taken by a boot
    /// walk *before* it walks so [`Self::replace_stamps_merging`] can tell
    /// rows written after the walk began from untouched rows.
    pub fn stamp_seq_baseline(&self) -> Result<HashMap<String, u64>, VaultDbError> {
        let read_txn = self.db.begin_read()?;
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

    /// Boot-seeding stamp replacement that merges instead of clobbering:
    /// rows (or deletions) whose sequence differs from `baseline` were
    /// written after the walk began and are preserved exactly; every other
    /// row is replaced/pruned from `stamps` as in [`Self::replace_stamps`].
    /// The decision and the install happen in one write transaction, and
    /// every stamp writer bumps the sequence in its own transaction, so a
    /// concurrent commit either lands before this transaction (and is seen
    /// and preserved) or after it (and overwrites \u2014 newest wins). No
    /// in-memory registry is needed for the invariant.
    pub fn replace_stamps_merging(
        &self,
        stamps: &HashMap<String, crate::indexer::FileStamp>,
        baseline: Option<&HashMap<String, u64>>,
    ) -> Result<(), VaultDbError> {
        let mut write_txn = self.db.begin_write()?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut table = write_txn.open_table(FILE_STAMPS_TABLE)?;
            match write_txn.open_table(FILE_STAMP_SEQ_TABLE) {
                Ok(mut seq_table) => {
                    // Collect only unprotected paths absent from `stamps` instead
                    // of cloning the entire stamps and sequence tables.
                    let to_remove: Vec<String> = {
                        let mut out = Vec::new();
                        for item in table.iter()? {
                            let (k, _) = item?;
                            let path = k.value();
                            if stamps.contains_key(path) {
                                continue;
                            }
                            let protected = match baseline {
                                Some(baseline) => {
                                    seq_table.get(path)?.map(|v| v.value())
                                        != baseline.get(path).copied()
                                }
                                None => false,
                            };
                            if !protected {
                                out.push(path.to_string());
                            }
                        }
                        out
                    };
                    let counter = seq_table
                        .get("")?
                        .map(|v| v.value())
                        .unwrap_or(0)
                        .saturating_add(1);
                    seq_table.insert("", counter)?;
                    for path in to_remove {
                        table.remove(path.as_str())?;
                        seq_table.remove(path.as_str())?;
                    }
                    for (path, stamp) in stamps {
                        let protected = match baseline {
                            Some(baseline) => {
                                seq_table.get(path.as_str())?.map(|v| v.value())
                                    != baseline.get(path.as_str()).copied()
                            }
                            None => false,
                        };
                        if !protected {
                            table.insert(path.as_str(), (stamp.mtime_ns, stamp.size))?;
                            seq_table.insert(path.as_str(), counter)?;
                        }
                    }
                }
                Err(e) => {
                    eprintln!("[vault-db] stamp seq table open failed, plain replace: {e}");
                    let to_remove: Vec<String> = {
                        let mut out = Vec::new();
                        for item in table.iter()? {
                            let (k, _) = item?;
                            let path = k.value();
                            if !stamps.contains_key(path) {
                                out.push(path.to_string());
                            }
                        }
                        out
                    };
                    for path in to_remove {
                        table.remove(path.as_str())?;
                    }
                    for (path, stamp) in stamps {
                        table.insert(path.as_str(), (stamp.mtime_ns, stamp.size))?;
                    }
                }
            }
        }
        write_txn.commit()?;
        Ok(())
    }

    /// Write one file's exact stamp row (asset-shaped writes that carry no
    /// note metadata, e.g. `.base` saves through the write lane). One
    /// transaction; `stamp: None` leaves any existing row untouched. The
    /// row's sequence bumps in the same transaction, so a concurrent boot
    /// merge protects it.
    pub fn set_stamp(
        &self,
        path: &str,
        stamp: Option<crate::indexer::FileStamp>,
    ) -> Result<(), VaultDbError> {
        let Some(stamp) = stamp else {
            return Ok(());
        };
        let mut write_txn = self.db.begin_write()?;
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
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_table(CTIMES_TABLE)?;
        Ok(table.get(path)?.map(|v| v.value()))
    }

    /// Read all recorded ctimes across the entire vault.
    pub fn get_all_ctimes(&self) -> Result<HashMap<String, u64>, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_table(CTIMES_TABLE)?;
        let mut map = HashMap::new();
        for item in table.iter()? {
            let (k, v) = item?;
            map.insert(k.value().to_string(), v.value());
        }
        Ok(map)
    }

    /// Get total count of indexed notes in the database.
    pub fn note_count(&self) -> Result<usize, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_table(MTIMES_TABLE)?;
        Ok(table.len()? as usize)
    }

    /// Read metadata for a single note.
    pub fn get_note_metadata(&self, path: &str) -> Result<Option<FileMetadata>, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
        if let Some(val) = table.get(path)? {
            let meta: FileMetadata = bincode::deserialize(val.value())?;
            Ok(Some(meta))
        } else {
            Ok(None)
        }
    }

    /// Read all notes and populate an in-memory `Vault`.
    /// Used during warm boot or index reconciliation.
    pub fn populate_vault(&self, vault: &mut crate::Vault) -> Result<(), VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let mut values = Vec::new();
        {
            let pool_table = read_txn.open_table(FRONTMATTER_POOL_TABLE)?;
            for item in pool_table.iter()? {
                let (id, value) = item?;
                let id = id.value();
                if id != values.len() as u32 {
                    return Err(VaultDbError::FrontmatterPoolGap {
                        expected: values.len() as u32,
                        found: id,
                    });
                }
                values.push(value.value().to_owned());
            }
        }
        vault.frontmatter_pool = FrontmatterPool::from_values(values);
        let table = read_txn.open_table(NOTES_METADATA_TABLE)?;
        let mut invalid_paths = Vec::new();
        vault.begin_note_batch();
        for item in table.iter()? {
            let (path_guard, meta_bytes) = item?;
            let path = path_guard.value();
            let mut meta: FileMetadata = bincode::deserialize(meta_bytes.value())?;
            if meta.frontmatter.as_ref().is_some_and(|b| {
                basalt_types::validate_blob(b.as_slice(), vault.frontmatter_pool.len() as u32)
                    .is_err()
            }) {
                meta.frontmatter = None;
                invalid_paths.push(path.to_owned());
            }
            vault.add_note_metadata(path, meta);
        }
        vault.end_note_batch();
        drop(table);
        {
            let mtimes_table = read_txn.open_table(MTIMES_TABLE)?;
            for item in mtimes_table.iter()? {
                let (path_guard, mtime) = item?;
                vault.set_mtime(path_guard.value(), mtime.value());
            }
            if let Ok(ctimes_table) = read_txn.open_table(CTIMES_TABLE) {
                for item in ctimes_table.iter()? {
                    let (path_guard, ctime) = item?;
                    vault.set_ctime(path_guard.value(), ctime.value());
                }
            }
        }
        if !invalid_paths.is_empty() {
            let refs: Vec<&str> = invalid_paths.iter().map(String::as_str).collect();
            self.delete_notes(&refs)?;
        }
        vault.prune_orphan_tags();
        Ok(())
    }

    /// Persist an in-memory `Vault` to the database.
    /// Upserts all active notes with their current disk mtimes and prunes notes
    /// that no longer exist in the vault.
    pub fn persist_vault(
        &self,
        vault: &crate::Vault,
        vault_root: &Path,
    ) -> Result<(), VaultDbError> {
        let note_count = vault.note_count();
        let mut active_set = std::collections::HashSet::with_capacity(note_count);
        let mut batch = Vec::with_capacity(note_count);

        for (_id, path, meta) in vault.notes() {
            active_set.insert(path);
            let (mtime, ctime) = if let Some((m, c)) = vault.get_timestamps(path) {
                (m.unwrap_or(0), c)
            } else {
                let fs_path = match VaultPath::new(path) {
                    Ok(vp) => vp.to_fs_path(vault_root),
                    Err(_) => vault_root.join(path),
                };
                let (m, c) = crate::tree::path_timestamps(&fs_path);
                (m.unwrap_or(0), c)
            };
            batch.push((path, mtime, ctime, meta));
        }

        // Scan stale keys directly from MTIMES_TABLE without allocating a
        // full HashMap<String, u64> of existing entries.
        let stale_paths: Vec<String> = {
            let read_txn = self.db.begin_read()?;
            let table = read_txn.open_table(MTIMES_TABLE)?;
            let mut stale = Vec::new();
            for item in table.iter()? {
                let (k, _) = item?;
                let key = k.value();
                if !active_set.contains(key) {
                    stale.push(key.to_string());
                }
            }
            stale
        };
        let stale_refs: Vec<&str> = stale_paths.iter().map(String::as_str).collect();

        // Insert in key order: redb's write buffer is 0.8 MiB of the 8 MiB
        // cache and evicts least-recently-used pages, so an arbitrary order
        // makes the bulk persist re-read and rewrite the same b-tree leaves.
        batch.sort_unstable_by_key(|entry| entry.0);

        self.apply_batch_changes_with_ctimes(&batch, &stale_refs, Some(&vault.frontmatter_pool))?;
        Ok(())
    }

    /// Atomically insert or update a single note's metadata, mtime, edges, and tags.
    /// Executes in <0.2ms and writes only the affected rows to disk.
    pub fn upsert_note(
        &self,
        path: &str,
        mtime: u64,
        meta: &FileMetadata,
        pool: Option<&FrontmatterPool>,
    ) -> Result<(), VaultDbError> {
        self.apply_batch_changes(&[(path, mtime, meta)], &[], pool)
    }

    /// [`Self::upsert_note`] plus the file's exact stamp, written to
    /// `FILE_STAMPS_TABLE` in the same transaction. A stamp-write failure
    /// is logged inside the transaction and never fails the note write;
    /// `stamp: None` (file gone before the stamp read) leaves any existing
    /// stamp row untouched.
    pub fn upsert_note_with_stamp(
        &self,
        path: &str,
        mtime: u64,
        stamp: Option<crate::indexer::FileStamp>,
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
    pub fn batch_upsert_notes(
        &self,
        notes: &[NoteUpsert<'_>],
    ) -> Result<(), VaultDbError> {
        self.apply_batch_changes(notes, &[], None)
    }

    /// Atomically delete notes and clean up edges and tags.
    pub fn delete_notes(&self, paths: &[&str]) -> Result<(), VaultDbError> {
        self.apply_batch_changes(&[], paths, None)
    }
    /// Atomically insert, update, and delete notes with optional creation times (exactly 1 fsync).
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

    /// [`Self::apply_batch_changes_with_ctimes`] with an optional exact
    /// `FileStamp` per upsert, written to `FILE_STAMPS_TABLE` in the SAME
    /// transaction as the note rows. The stamp is cache bookkeeping riding
    /// on a completed disk write: an open/insert/delete failure on the
    /// stamps table is logged and skipped, never propagated, so it cannot
    /// fail the save or batch it rides on. Deletions remove the stamp row
    /// alongside the note rows; `replace_stamps` remains the boot-seeding
    /// whole-table path.
    pub fn apply_batch_changes_with_ctimes_and_stamps(
        &self,
        upserts: &[StampedUpsert<'_>],
        deletions: &[&str],
        pool: Option<&FrontmatterPool>,
    ) -> Result<(), VaultDbError> {
        self.apply_batch_changes_with_ctimes_and_stamps_guarded(upserts, deletions, pool, None)
    }

    /// Guarded batch form: when `stamp_baseline` is given (a boot walk's
    /// pre-walk sequence snapshot), deletions naming a path whose stamp
    /// sequence has moved since the baseline are skipped entirely \u2014 the
    /// row was rewritten after the walk began and the walk's stale view
    /// must not prune it. Decided inside this transaction against the live
    /// sequence table, so it is atomic with the writes it guards.
    pub fn apply_batch_changes_with_ctimes_and_stamps_guarded(
        &self,
        upserts: &[StampedUpsert<'_>],
        deletions: &[&str],
        pool: Option<&FrontmatterPool>,
        stamp_baseline: Option<&HashMap<String, u64>>,
    ) -> Result<(), VaultDbError> {
        if upserts.is_empty() && deletions.is_empty() && pool.is_none() {
            return Ok(());
        }

        let mut write_txn = self.db.begin_write()?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut mtimes_table = write_txn.open_table(MTIMES_TABLE)?;
            let mut ctimes_table = write_txn.open_table(CTIMES_TABLE)?;
            if let Some(pool) = pool {
                let mut pool_table = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
                let db_len = pool_table.len()? as u32;
                for id in db_len..pool.len() as u32 {
                    pool_table.insert(id, pool.get_str(id).expect("pool index is valid"))?;
                }
            }
            let mut meta_table = write_txn.open_table(NOTES_METADATA_TABLE)?;

            // Opened lazily: batches without stamps or deletions never touch
            // the table, and a failure here degrades to "no stamp rows this
            // transaction" instead of failing the note writes.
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

            // Stamp-write sequence table: opened when this transaction
            // touches stamp rows or must guard deletions against a boot
            // baseline. Successful stamp inserts/deletes below bump it.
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
                    // Copy the counter value out first: holding the access
                    // guard across the insert would conflict with the
                    // mutable borrow.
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

            let mut meta_buf: Vec<u8> = Vec::with_capacity(256);
            for &(path, mtime, ctime, stamp, meta) in upserts {
                // Same boot-seeding guard as deletions: a path whose stamp
                // sequence moved since the walk's baseline was rewritten
                // after the walk began, so the walk's stale view skips every
                // table. Writing it would pair old metadata with a fresh
                // stamp and hide the staleness from the next boot.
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
                mtimes_table.insert(path, mtime)?;
                if let Some(c) = ctime {
                    ctimes_table.insert(path, c)?;
                }
                meta_buf.clear();
                bincode::serialize_into(&mut meta_buf, meta)?;
                meta_table.insert(path, meta_buf.as_slice())?;
                if let Some(stamp) = stamp {
                    if let Some(table) = &mut stamps_table {
                        if let Err(e) = table.insert(path, (stamp.mtime_ns, stamp.size)) {
                            eprintln!("[vault-db] stamp write failed for {path}: {e}");
                        } else if let (Some(seq), Some(counter)) = (&mut seq_table, stamp_counter) {
                            if let Err(e) = seq.insert(path, counter) {
                                eprintln!("[vault-db] stamp seq write failed for {path}: {e}");
                            }
                        }
                    }
                }
            }

            for &path in deletions {
                // Boot-seeding guard: a path whose stamp sequence moved
                // since the walk's baseline was rewritten after the walk
                // began \u2014 skip the deletion entirely (all tables), decided
                // here inside the transaction against the live sequence.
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
                mtimes_table.remove(path)?;
                ctimes_table.remove(path)?;
                meta_table.remove(path)?;
                if let Some(table) = &mut stamps_table {
                    if let Err(e) = table.remove(path) {
                        eprintln!("[vault-db] stamp delete failed for {path}: {e}");
                    }
                }
                // Tombstone sequence: records "deleted in this transaction"
                // so a boot merge never resurrects the row from its walk
                // snapshot.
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

    /// Atomically insert, update, and delete notes in a single ACID transaction (exactly 1 fsync).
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

    /// Guarded form of [`Self::apply_batch_changes`]: deletions of paths
    /// whose stamp sequence moved since `stamp_baseline` are skipped
    /// inside the transaction (see
    /// [`Self::apply_batch_changes_with_ctimes_and_stamps_guarded`]).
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
        let replaced: HashMap<String, crate::indexer::FileStamp> =
            [("a.md".to_string(), a_old), ("d.md".to_string(), stamp(500, 5))]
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
        let blob = meta
            .frontmatter
            .as_ref()
            .expect("hydrated frontmatter blob");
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
        assert!(restored.metadata("bad.md").unwrap().frontmatter.is_none());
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
        let write_txn = db.db.begin_write().unwrap();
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
}
