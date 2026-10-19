//! Persistent, incremental ACID storage for vault metadata and links using `redb`.
//!
//! Provides sub-millisecond incremental updates for single-note edits and avoids
//! serializing monolithic 29MB cache files across 25k notes.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use basalt_types::{FileMetadata, FrontmatterPool, VaultPath};
use redb::{
    Database, DatabaseError, MultimapTable, MultimapTableDefinition, ReadableMultimapTable,
    ReadableTable, ReadableTableMetadata, Table, TableDefinition,
};
use thiserror::Error;

/// On-disk schema version for the vault cache.
///
/// Bump whenever the *serialised shape* of a stored type changes. bincode is
/// positional and (in 1.3) tolerant of trailing bytes, so a stale cache read
/// with a changed struct can decode into wrong values instead of erroring —
/// the version gate is what forces a clean rebuild.
///
/// 4: `FileMetadata` dropped five span fields and re-ordered the list fields
///    (ADR-079).
/// 5: `FileMetadata` stores encoded frontmatter blobs; the shared string pool
///    is persisted in `frontmatter_pool` (ADR-080).
/// 6: frontmatter tags are stored without a leading `#`; embeds and aliases
///    are sorted and deduped like links and tags.
pub const DB_VERSION: u32 = 6;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LocalGraph {
    pub nodes: std::collections::HashSet<String>,
    pub edges: Vec<(String, String)>,
}

// Table Definitions
const META_VERSION_TABLE: TableDefinition<&str, u32> = TableDefinition::new("meta_version");
const MTIMES_TABLE: TableDefinition<&str, u64> = TableDefinition::new("mtimes");
const FRONTMATTER_POOL_TABLE: TableDefinition<u32, &str> = TableDefinition::new("frontmatter_pool");
const NOTES_METADATA_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("notes_metadata");
// Edges: src_path -> dst_path (multimap)
const EDGES_FORWARD_TABLE: MultimapTableDefinition<&str, &str> =
    MultimapTableDefinition::new("edges_forward");
// Backlinks: dst_path -> src_path (multimap)
const EDGES_BACK_TABLE: MultimapTableDefinition<&str, &str> =
    MultimapTableDefinition::new("edges_back");
// Tag index: tag -> doc_path (multimap)
const TAGS_DOCS_TABLE: MultimapTableDefinition<&str, &str> =
    MultimapTableDefinition::new("tags_docs");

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

/// Thread-safe handle to the persistent vault database.
#[derive(Clone)]
pub struct VaultDb {
    db: Arc<Database>,
}

impl VaultDb {
    /// Fast (<0.05ms) check if a valid database exists at `path`.
    pub fn is_valid_database(path: &Path) -> bool {
        if !path.exists() {
            return false;
        }
        Self::open_existing(path).is_ok()
    }

    /// Boot-path cache probe: the cached note count, or `None` when the cache is
    /// missing, corrupt, or unreadable (→ cold boot). Costs one open (the same
    /// one `is_valid_database` does) plus a table `len()`, which reads the
    /// B+tree's page structure without deserializing any note — cheap enough
    /// to sit on the boot path, unlike `populate_vault`.
    pub fn cached_note_count(path: &Path) -> Option<u64> {
        if !path.exists() {
            return None;
        }
        let db = Self::open_existing(path).ok()?;
        let read_txn = db.db.begin_read().ok()?;
        let table = read_txn.open_table(NOTES_METADATA_TABLE).ok()?;
        table.len().ok()
    }

    /// Open or create a `VaultDb` at the specified file path.
    /// If the database version is incompatible or corrupted, it cleanly recreates the file.
    pub fn open_or_create(path: &Path) -> Result<Self, VaultDbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        if !path.exists() {
            return Self::create_fresh(path);
        }

        match Self::open_existing(path) {
            Ok(db) => Ok(db),
            Err(e) => {
                // Version mismatch or corruption: remove and recreate cleanly
                eprintln!(
                    "[vault-db] recreating corrupted or outdated database at {}: {e}",
                    path.display()
                );
                let _ = std::fs::remove_file(path);
                Self::create_fresh(path)
            }
        }
    }

    fn open_existing(path: &Path) -> Result<Self, VaultDbError> {
        let db = Database::open(path)?;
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
        let db = Database::create(path)?;
        let write_txn = db.begin_write()?;
        {
            let mut version_table = write_txn.open_table(META_VERSION_TABLE)?;
            version_table.insert("version", DB_VERSION)?;

            let _ = write_txn.open_table(MTIMES_TABLE)?;
            let _ = write_txn.open_table(NOTES_METADATA_TABLE)?;
            let _ = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
            let _ = write_txn.open_multimap_table(EDGES_FORWARD_TABLE)?;
            let _ = write_txn.open_multimap_table(EDGES_BACK_TABLE)?;
            let _ = write_txn.open_multimap_table(TAGS_DOCS_TABLE)?;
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
        drop(table);
        drop(read_txn);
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
        let existing = self.get_all_mtimes()?;
        let mut active_set = std::collections::HashSet::new();
        let mut batch = Vec::new();

        for (_id, path, meta) in vault.notes() {
            active_set.insert(path);
            let fs_path = match VaultPath::new(path) {
                Ok(vp) => vp.to_fs_path(vault_root),
                Err(_) => vault_root.join(path),
            };
            let mtime = basalt_types::mtime_secs(&fs_path).unwrap_or(0);
            batch.push((path, mtime, meta));
        }
        let mut stale_paths = Vec::new();
        for existing_path in existing.keys() {
            if !active_set.contains(existing_path.as_str()) {
                stale_paths.push(existing_path.as_str());
            }
        }

        self.apply_batch_changes(&batch, &stale_paths, Some(&vault.frontmatter_pool))?;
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

    /// Atomically insert or update multiple notes in a single ACID transaction.
    pub fn batch_upsert_notes(
        &self,
        notes: &[(&str, u64, &FileMetadata)],
    ) -> Result<(), VaultDbError> {
        self.apply_batch_changes(notes, &[], None)
    }

    /// Atomically delete notes and clean up edges and tags.
    pub fn delete_notes(&self, paths: &[&str]) -> Result<(), VaultDbError> {
        self.apply_batch_changes(&[], paths, None)
    }

    /// Atomically insert, update, and delete notes in a single ACID transaction (exactly 1 fsync).
    pub fn apply_batch_changes(
        &self,
        upserts: &[(&str, u64, &FileMetadata)],
        deletions: &[&str],
        pool: Option<&FrontmatterPool>,
    ) -> Result<(), VaultDbError> {
        if upserts.is_empty() && deletions.is_empty() && pool.is_none() {
            return Ok(());
        }

        let write_txn = self.db.begin_write()?;
        {
            let mut mtimes_table = write_txn.open_table(MTIMES_TABLE)?;
            if let Some(pool) = pool {
                let mut pool_table = write_txn.open_table(FRONTMATTER_POOL_TABLE)?;
                let db_len = pool_table.len()? as u32;
                for id in db_len..pool.len() as u32 {
                    pool_table.insert(id, pool.get_str(id).expect("pool index is valid"))?;
                }
            }
            let mut meta_table = write_txn.open_table(NOTES_METADATA_TABLE)?;
            let mut fwd_table = write_txn.open_multimap_table(EDGES_FORWARD_TABLE)?;
            let mut back_table = write_txn.open_multimap_table(EDGES_BACK_TABLE)?;
            let mut tags_table = write_txn.open_multimap_table(TAGS_DOCS_TABLE)?;

            for &(path, mtime, meta) in upserts {
                mtimes_table.insert(path, mtime)?;
                clear_note_tags(&meta_table, &mut tags_table, path)?;
                let meta_bytes = bincode::serialize(meta)?;
                meta_table.insert(path, meta_bytes.as_slice())?;
                clear_multimap_pair(&mut fwd_table, &mut back_table, path)?;
                for link in &meta.links {
                    fwd_table.insert(path, link.as_str())?;
                    back_table.insert(link.as_str(), path)?;
                }
                for embed in &meta.embeds {
                    fwd_table.insert(path, embed.as_str())?;
                    back_table.insert(embed.as_str(), path)?;
                }
                for tag in &meta.tags {
                    tags_table.insert(tag.as_str(), path)?;
                }
            }

            for &path in deletions {
                mtimes_table.remove(path)?;
                clear_note_tags(&meta_table, &mut tags_table, path)?;
                meta_table.remove(path)?;
                clear_multimap_pair(&mut fwd_table, &mut back_table, path)?;
                clear_multimap_pair(&mut back_table, &mut fwd_table, path)?;
            }
        }
        write_txn.commit()?;

        Ok(())
    }

    fn get_multimap_values(
        &self,
        table_def: MultimapTableDefinition<&str, &str>,
        key: &str,
    ) -> Result<Vec<String>, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_multimap_table(table_def)?;
        let mut results = Vec::new();
        for item in table.get(key)? {
            results.push(item?.value().to_string());
        }
        Ok(results)
    }

    /// Retrieve all forward links for a note.
    pub fn get_forward_links(&self, path: &str) -> Result<Vec<String>, VaultDbError> {
        self.get_multimap_values(EDGES_FORWARD_TABLE, path)
    }

    /// Retrieve all backlinks pointing to a note.
    pub fn get_backlinks(&self, path: &str) -> Result<Vec<String>, VaultDbError> {
        self.get_multimap_values(EDGES_BACK_TABLE, path)
    }

    /// Retrieve all documents tagged with a specific tag.
    pub fn get_notes_with_tag(&self, tag: &str) -> Result<Vec<String>, VaultDbError> {
        self.get_multimap_values(TAGS_DOCS_TABLE, tag)
    }

    /// Retrieve all edges as (source, destination) pairs directly from the database.
    /// Fast sequential iteration over the B-Tree without in-memory graph overhead.
    pub fn get_all_edges(&self) -> Result<Vec<(String, String)>, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let table = read_txn.open_multimap_table(EDGES_FORWARD_TABLE)?;
        let mut edges = Vec::new();
        for item in table.iter()? {
            let (src, dst_iter) = item?;
            let src_str = src.value().to_string();
            for dst in dst_iter {
                edges.push((src_str.clone(), dst?.value().to_string()));
            }
        }
        Ok(edges)
    }

    /// Retrieve a local neighborhood graph centered on `root_path` up to `depth` hops.
    /// Executes via index lookup in <0.05ms without traversing unrelated nodes.
    pub fn get_local_graph(&self, root_path: &str, depth: u8) -> Result<LocalGraph, VaultDbError> {
        let read_txn = self.db.begin_read()?;
        let fwd_table = read_txn.open_multimap_table(EDGES_FORWARD_TABLE)?;
        let back_table = read_txn.open_multimap_table(EDGES_BACK_TABLE)?;

        let mut visited_nodes = std::collections::HashSet::new();
        let mut collected_edges = std::collections::HashSet::new();
        let mut current_frontier = std::collections::HashSet::new();

        visited_nodes.insert(root_path.to_string());
        current_frontier.insert(root_path.to_string());

        for _ in 0..depth {
            if current_frontier.is_empty() {
                break;
            }
            let mut next_frontier = std::collections::HashSet::new();

            for node in &current_frontier {
                // Forward links
                if let Ok(iter) = fwd_table.get(node.as_str()) {
                    for item in iter {
                        let dst = item?.value().to_string();
                        collected_edges.insert((node.clone(), dst.clone()));
                        if visited_nodes.insert(dst.clone()) {
                            next_frontier.insert(dst);
                        }
                    }
                }

                // Back links
                if let Ok(iter) = back_table.get(node.as_str()) {
                    for item in iter {
                        let src = item?.value().to_string();
                        collected_edges.insert((src.clone(), node.clone()));
                        if visited_nodes.insert(src.clone()) {
                            next_frontier.insert(src);
                        }
                    }
                }
            }

            current_frontier = next_frontier;
        }

        Ok(LocalGraph {
            nodes: visited_nodes,
            edges: collected_edges.into_iter().collect(),
        })
    }
}

// ---------------------------------------------------------------------------
// Internal Transaction Mutation Helpers
// ---------------------------------------------------------------------------

fn clear_note_tags(
    meta_table: &Table<&str, &[u8]>,
    tags_table: &mut MultimapTable<&str, &str>,
    path: &str,
) -> Result<(), VaultDbError> {
    if let Some(val) = meta_table.get(path)? {
        if let Ok(meta) = bincode::deserialize::<FileMetadata>(val.value()) {
            for tag in &meta.tags {
                tags_table.remove(tag.as_str(), path)?;
            }
        }
    }
    Ok(())
}

fn clear_multimap_pair(
    from_table: &mut MultimapTable<&str, &str>,
    to_table: &mut MultimapTable<&str, &str>,
    key: &str,
) -> Result<(), VaultDbError> {
    let mut targets = Vec::new();
    let iter = from_table.get(key)?;
    for item in iter {
        targets.push(item?.value().to_string());
    }
    for target in targets {
        to_table.remove(target.as_str(), key)?;
    }
    from_table.remove_all(key)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::LeafKind;
    use tempfile::NamedTempFile;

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
        assert!(rebuilt.get_backlinks("Target.md").unwrap().is_empty());
    }

    #[test]
    fn test_vault_db_basic_crud() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");

        let mut meta = FileMetadata::new();
        meta.leaf_kind = Some(LeafKind::Markdown);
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
        assert_eq!(retrieved.leaf_kind, Some(LeafKind::Markdown));
        assert_eq!(retrieved.tags, vec!["rust", "code"]);

        // Query links
        let fwd = db.get_forward_links("Source.md").unwrap();
        assert_eq!(fwd, vec!["TargetNote.md"]);

        let back = db.get_backlinks("TargetNote.md").unwrap();
        assert_eq!(back, vec!["Source.md"]);

        // Query tags
        let tag_notes = db.get_notes_with_tag("rust").unwrap();
        assert_eq!(tag_notes, vec!["Source.md"]);

        // Delete
        db.delete_notes(&["Source.md"]).expect("delete note");
        assert_eq!(db.get_mtime("Source.md").unwrap(), None);
        assert_eq!(db.get_note_metadata("Source.md").unwrap(), None);
        assert_eq!(
            db.get_forward_links("Source.md").unwrap(),
            Vec::<String>::new()
        );
        assert_eq!(
            db.get_backlinks("TargetNote.md").unwrap(),
            Vec::<String>::new()
        );
    }

    #[test]
    fn test_vault_db_batch_upsert() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");

        let mut meta1 = FileMetadata::new();
        meta1.leaf_kind = Some(LeafKind::Markdown);
        let mut meta2 = FileMetadata::new();
        meta2.leaf_kind = Some(LeafKind::Canvas);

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
        assert_eq!(db.get_mtime("B.md").unwrap(), Some(20));
        assert_eq!(db.get_notes_with_tag("tag1").unwrap(), Vec::<String>::new());
        assert_eq!(
            db.get_notes_with_tag("tag2").unwrap(),
            vec!["B.md".to_string()]
        );
    }

    #[test]
    fn test_vault_db_edges_and_local_graph() {
        let tmp = NamedTempFile::new().unwrap();
        let db = VaultDb::open_or_create(tmp.path()).expect("open fresh db");

        let mut a = FileMetadata::new();
        a.links = vec!["B.md".into()].into();
        let mut b = FileMetadata::new();
        b.links = vec!["C.md".into()].into();
        let c = FileMetadata::new();

        let batch = vec![("A.md", 1u64, &a), ("B.md", 2u64, &b), ("C.md", 3u64, &c)];
        db.batch_upsert_notes(&batch).expect("batch upsert");

        let all_edges = db.get_all_edges().expect("get all edges");
        assert_eq!(all_edges.len(), 2);

        // Local graph from A with depth 1
        let graph_1 = db.get_local_graph("A.md", 1).expect("depth 1");
        assert!(graph_1.nodes.contains("A.md"));
        assert!(graph_1.nodes.contains("B.md"));
        assert_eq!(graph_1.nodes.len(), 2);
        assert_eq!(graph_1.edges.len(), 1);

        // Local graph from A with depth 2
        let graph_2 = db.get_local_graph("A.md", 2).expect("depth 2");
        assert!(graph_2.nodes.contains("A.md"));
        assert!(graph_2.nodes.contains("B.md"));
        assert!(graph_2.nodes.contains("C.md"));
        assert_eq!(graph_2.nodes.len(), 3);
        assert_eq!(graph_2.edges.len(), 2);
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
        assert_eq!(db.get_forward_links("note1.md").unwrap(), vec!["note2.md"]);
        assert_eq!(db.get_backlinks("note2.md").unwrap(), vec!["note1.md"]);
        // Remove note1 from in-memory vault and re-persist: note1 must be pruned from db
        // and its links to note2 must be removed.
        vault.remove_note("note1.md");
        db.persist_vault(&vault, dir.path())
            .expect("persist updated vault");
        assert_eq!(db.note_count().unwrap(), 1);
        assert_eq!(db.get_note_metadata("note1.md").unwrap(), None);
        assert_eq!(
            db.get_forward_links("note1.md").unwrap(),
            Vec::<String>::new()
        );
        assert_eq!(db.get_backlinks("note2.md").unwrap(), Vec::<String>::new());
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
