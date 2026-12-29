use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use basalt_types::{TabsWorkspaceSnapshot, WorkspaceSnapshot};
use redb::{Database, ReadableTable, TableDefinition, TableHandle};
use serde_json::Value;
use thiserror::Error;

const WORKSPACE_DB_VERSION: u64 = 7;
const META_TABLE: TableDefinition<&str, u64> = TableDefinition::new("meta");
const VALUES_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_values");
const RECOVERY_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_recovery");
const SNAPSHOT_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("workspace_snapshot");
const SNAPSHOT_RECOVERY_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("workspace_snapshot_recovery");
const VAULT_SETTINGS_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("vault_settings");
const ONBOARDING_STATE_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("onboarding_state");
pub const THEME_BUNDLE_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("theme_bundle");
/// Per-tag user data (color, display, description, pin). One row per tag
/// (ADR-056 §2.7: no sidecar, no whole-map rewrite).
pub const TAG_RECORDS_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("tag_records");
/// Per-folder native folder-view customization (`layout`, `sort`, `folders_first`, `manual_order`).
pub const FOLDER_VIEW_STATE_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("folder_view_state");
mod bookmarks;
mod folder_view;
mod named;
mod onboarding_state;
mod paths;
mod persistence;
mod recovery;
mod tag_records;
mod theme;
mod vault_settings;
mod view_state;

pub use bookmarks::{
    import_legacy_bookmarks, normalize_bookmarks_document, BookmarkPathError, LegacyBookmarkImport,
    BOOKMARKS_TABLE,
};
pub use folder_view::FolderViewStatePatch;
pub use named::NAMED_WORKSPACES_TABLE;
pub use onboarding_state::OnboardingStateError;
pub use paths::{normalize_workspace_path, normalize_workspace_paths};
pub use persistence::{load_workspace, open_workspace_db, save_workspace};
pub use recovery::{
    is_recovery_text_leaf, RecoveryVersion, FILE_RECOVERY_BY_TS, FILE_RECOVERY_INDEX,
    FILE_RECOVERY_PENDING, FILE_RECOVERY_TABLE, REASON_DELETED, REASON_EDITED, REASON_RESTORED,
    RECOVERY_DIFF_LIMIT, RECOVERY_INTERVAL_MS,
};
pub use tag_records::{TagRecord, TagRecordPatch};
pub use theme::{SnippetMeta, ThemeBundle};
pub use vault_settings::VaultSettingsError;
pub use view_state::FILE_VIEW_STATE_TABLE;

#[derive(Debug, Error)]
pub enum WorkspaceDbError {
    #[error("workspace database I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("workspace database error: {0}")]
    Storage(String),
    #[error("unsupported workspace database version {0}")]
    UnsupportedVersion(u64),
    #[error("workspace snapshot serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
}

/// Move legacy v3/v4 outer `recentFiles` into the validated v5 snapshot root
/// (`tabs.root.recentFiles`) without dropping persisted recent-note paths.
/// The outer field is cleared as a legacy duplicate once migrated.
pub fn migrate_v5_legacy_recent_files(snapshot: &mut WorkspaceSnapshot) {
    let Some(tabs) = snapshot.tabs.as_mut() else {
        return;
    };
    if tabs.version < 5 {
        return;
    }
    let Some(root) = tabs.root.as_mut().and_then(Value::as_object_mut) else {
        return;
    };
    let root_has_recents = match root.get("recentFiles") {
        Some(Value::Array(items)) => !items.is_empty(),
        _ => false,
    };
    if !root_has_recents && !snapshot.recent_files.is_empty() {
        root.insert(
            "recentFiles".to_string(),
            Value::Array(
                snapshot
                    .recent_files
                    .iter()
                    .cloned()
                    .map(Value::String)
                    .collect(),
            ),
        );
    }
    snapshot.recent_files.clear();
}

const WORKSPACE_DB_CACHE_BYTES: usize = 4 * 1024 * 1024;

/// redb's builder defaults to a 1 GiB page cache; the workspace database is
/// tiny relative to that, so 4 MiB bounds memory without hurting decode.
fn workspace_db_builder() -> redb::Builder {
    let mut builder = redb::Builder::new();
    builder.set_cache_size(WORKSPACE_DB_CACHE_BYTES);
    builder
}

/// Serialized handle to the redb database. Transactions are owned values;
/// the mutex only serializes the `&mut Database` operations (open/create
/// begin and compaction) and keeps the field shape compatible with callers
/// that open transactions directly.
#[derive(Clone)]
struct WorkspaceDatabase {
    inner: Arc<parking_lot::Mutex<Database>>,
    #[cfg(test)]
    read_txns: Arc<std::sync::atomic::AtomicU64>,
    #[cfg(test)]
    write_txns: Arc<std::sync::atomic::AtomicU64>,
}

impl WorkspaceDatabase {
    fn new(database: Database) -> Self {
        Self {
            inner: Arc::new(parking_lot::Mutex::new(database)),
            #[cfg(test)]
            read_txns: Arc::new(std::sync::atomic::AtomicU64::new(0)),
            #[cfg(test)]
            write_txns: Arc::new(std::sync::atomic::AtomicU64::new(0)),
        }
    }

    fn begin_read(&self) -> Result<redb::ReadTransaction, Box<redb::TransactionError>> {
        #[cfg(test)]
        self.read_txns
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        self.inner.lock().begin_read().map_err(Box::new)
    }

    fn begin_write(&self) -> Result<redb::WriteTransaction, Box<redb::TransactionError>> {
        #[cfg(test)]
        self.write_txns
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        self.inner.lock().begin_write().map_err(Box::new)
    }

    fn compact(&self) -> Result<bool, redb::CompactionError> {
        #[cfg(test)]
        self.write_txns
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        self.inner.lock().compact()
    }

    #[cfg(test)]
    fn write_ops(&self) -> u64 {
        self.write_txns.load(std::sync::atomic::Ordering::Relaxed)
    }

    #[cfg(test)]
    fn read_ops(&self) -> u64 {
        self.read_txns.load(std::sync::atomic::Ordering::Relaxed)
    }
}

/// All state read exactly once on the boot path from one read transaction.
#[derive(Debug, Clone, Default)]
pub struct BootState {
    pub vault_settings: HashMap<String, Value>,
    pub theme_bundle: Option<ThemeBundle>,
    pub workspace: WorkspaceSnapshot,
    pub workspace_recovery: Option<WorkspaceSnapshot>,
}

fn decode_snapshot_in(
    read_txn: &redb::ReadTransaction,
    table_def: TableDefinition<&str, &[u8]>,
    key: &str,
) -> Result<Option<WorkspaceSnapshot>, WorkspaceDbError> {
    let table = read_txn
        .open_table(table_def)
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
    let Some(entry) = table
        .get(key)
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
    else {
        return Ok(None);
    };
    let mut decoded: WorkspaceSnapshot = serde_json::from_slice(entry.value())?;
    migrate_v5_legacy_recent_files(&mut decoded);
    Ok(Some(decoded))
}

#[derive(Clone)]
pub struct WorkspaceDb {
    db: WorkspaceDatabase,
    view_state_cache: moka::sync::Cache<String, Option<Arc<[u8]>>>,
    view_state_write_lock: Arc<parking_lot::Mutex<()>>,
}

impl WorkspaceDb {
    pub fn open_or_create(path: &Path) -> Result<Self, WorkspaceDbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let db = if path.exists() {
            match workspace_db_builder().open(path) {
                Ok(db) => db,
                Err(err) => {
                    let err_str = err.to_string();
                    let is_corrupted = err_str.to_lowercase().contains("corrupt")
                        || matches!(
                            &err,
                            redb::DatabaseError::Storage(redb::StorageError::Corrupted(_))
                        );
                    if is_corrupted {
                        eprintln!(
                            "[WorkspaceDb] Database corrupted at {}: {err}. Quarantining...",
                            path.display()
                        );
                        let timestamp = std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_secs();
                        let file_name = path
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("workspace.redb");
                        let quarantine_path =
                            path.with_file_name(format!("{file_name}.corrupt.{timestamp}"));
                        if let Err(rename_err) = std::fs::rename(path, &quarantine_path) {
                            eprintln!(
                                "[WorkspaceDb] Failed to rename corrupted database to {}: {rename_err}",
                                quarantine_path.display()
                            );
                        }
                        workspace_db_builder()
                            .create(path)
                            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?
                    } else {
                        return Err(WorkspaceDbError::Storage(err.to_string()));
                    }
                }
            }
        } else {
            workspace_db_builder()
                .create(path)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        };
        let db = Self {
            db: WorkspaceDatabase::new(db),
            view_state_cache: view_state::new_view_state_cache(),
            view_state_write_lock: Arc::new(parking_lot::Mutex::new(())),
        };
        if !db.schema_is_current()? {
            db.initialize_schema()?;
        }
        db.backfill_legacy_recovery_rows()?;
        Ok(db)
    }

    /// Verify the schema version and every required table in a read
    /// transaction, so a steady-state open never opens a write transaction
    /// (and never fsyncs) just to rewrite the same version marker.
    fn schema_is_current(&self) -> Result<bool, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let tables: std::collections::HashSet<String> = read_txn
            .list_tables()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            .map(|handle| handle.name().to_string())
            .collect();
        if tables.contains("meta") {
            let meta = read_txn
                .open_table(META_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let version = meta
                .get("version")
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .map(|value| value.value());
            if let Some(version) = version {
                if version > WORKSPACE_DB_VERSION {
                    return Err(WorkspaceDbError::UnsupportedVersion(version));
                }
                if version != WORKSPACE_DB_VERSION {
                    return Ok(false);
                }
            } else {
                return Ok(false);
            }
        } else {
            return Ok(false);
        }
        if tables.contains(view_state::LEGACY_FILE_MEMENTO_TABLE.name()) {
            return Ok(false);
        }
        let required = [
            VALUES_TABLE.name(),
            RECOVERY_TABLE.name(),
            SNAPSHOT_TABLE.name(),
            SNAPSHOT_RECOVERY_TABLE.name(),
            VAULT_SETTINGS_TABLE.name(),
            ONBOARDING_STATE_TABLE.name(),
            THEME_BUNDLE_TABLE.name(),
            TAG_RECORDS_TABLE.name(),
            FOLDER_VIEW_STATE_TABLE.name(),
            FILE_RECOVERY_TABLE.name(),
            FILE_RECOVERY_INDEX.name(),
            FILE_RECOVERY_BY_TS.name(),
            FILE_RECOVERY_PENDING.name(),
            NAMED_WORKSPACES_TABLE.name(),
            view_state::FILE_VIEW_STATE_TABLE.name(),
            BOOKMARKS_TABLE.name(),
        ];
        Ok(required.iter().all(|name| tables.contains(*name)))
    }

    fn initialize_schema(&self) -> Result<(), WorkspaceDbError> {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut meta = write_txn
                .open_table(META_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let version = meta
                .get("version")
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .map(|value| value.value())
                .unwrap_or(WORKSPACE_DB_VERSION);
            if version > WORKSPACE_DB_VERSION {
                return Err(WorkspaceDbError::UnsupportedVersion(version));
            }
            // v1 → v2 (ADR-083): create `vault_settings` in this same transaction.
            // Older databases upgrade in place; nothing is rejected or recreated.
            meta.insert("version", WORKSPACE_DB_VERSION)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .open_table(VALUES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(FILE_RECOVERY_INDEX)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(FILE_RECOVERY_BY_TS)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(FILE_RECOVERY_PENDING)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(SNAPSHOT_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(SNAPSHOT_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(VAULT_SETTINGS_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(ONBOARDING_STATE_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .open_table(THEME_BUNDLE_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        // v5 → v6 (ADR-0126): rename file_memento → file_view_state in place.
        view_state::migrate_legacy_file_memento(&write_txn)?;
        // v3 → v4 (ADR-108): per-tag records; older databases upgrade in place.
        write_txn
            .open_table(TAG_RECORDS_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        // Per-folder native folder-view state; older databases upgrade in place.
        write_txn
            .open_table(FOLDER_VIEW_STATE_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        // v6 → v7 (ADR-0152): vault-scoped bookmarks table; older databases
        // upgrade in place without touching existing tables.
        write_txn
            .open_table(BOOKMARKS_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn load(&self) -> Result<HashMap<String, Value>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(VALUES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut workspace = HashMap::new();
        let entries = table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for entry in entries {
            let (key, value) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let decoded = serde_json::from_slice(value.value())?;
            workspace.insert(key.value().to_owned(), decoded);
        }
        Ok(workspace)
    }

    pub fn load_recovery(&self) -> Result<Option<HashMap<String, Value>>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let Some(entry) = table
            .get("last_known_good")
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let decoded = serde_json::from_slice(entry.value())?;
        Ok(Some(decoded))
    }

    pub fn load_or_recover(&self) -> Result<HashMap<String, Value>, WorkspaceDbError> {
        match self.load() {
            Ok(workspace) if !workspace.is_empty() => Ok(workspace),
            Ok(workspace) => {
                if let Ok(Some(recovered)) = self.load_recovery() {
                    if !recovered.is_empty() {
                        return Ok(recovered);
                    }
                }
                Ok(workspace)
            }
            Err(load_err) => {
                eprintln!("[workspace] values table error, attempting recovery: {load_err}");
                if let Ok(Some(recovered)) = self.load_recovery() {
                    return Ok(recovered);
                }
                Err(load_err)
            }
        }
    }
    /// Read every boot dependency — vault settings, cached/reconciled theme
    /// bundle, live workspace snapshot and recovery snapshot — from one redb
    /// read transaction. Steady-state warm boots issue exactly one read and
    /// zero writes.
    pub fn load_boot_state(&self, vault_path: &Path) -> Result<BootState, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;

        let mut vault_settings: HashMap<String, Value> = HashMap::new();
        {
            let table = read_txn
                .open_table(VAULT_SETTINGS_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            for entry in table
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                let (key, value) =
                    entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                match serde_json::from_slice(value.value()) {
                    Ok(decoded) => {
                        vault_settings.insert(key.value().to_owned(), decoded);
                    }
                    Err(error) => {
                        eprintln!(
                            "[vault_settings] key {:?} is malformed and ignored: {error}",
                            key.value()
                        );
                    }
                }
            }
        }

        let cached_theme: Option<ThemeBundle> = {
            let table = read_txn
                .open_table(THEME_BUNDLE_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            match table
                .get("active")
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                Some(bytes) => match serde_json::from_slice(bytes.value()) {
                    Ok(bundle) => Some(bundle),
                    Err(error) => {
                        eprintln!("[theme] cached bundle is malformed and ignored: {error}");
                        None
                    }
                },
                None => None,
            }
        };

        let live_snapshot =
            decode_snapshot_in(&read_txn, SNAPSHOT_TABLE, "live").unwrap_or_else(|error| {
                eprintln!("[workspace] snapshot table error, attempting recovery: {error}");
                None
            });
        let workspace_recovery =
            decode_snapshot_in(&read_txn, SNAPSHOT_RECOVERY_TABLE, "last_known_good")
                .ok()
                .flatten();

        let mut migrated_legacy = false;
        let mut workspace = if let Some(snapshot) = live_snapshot {
            snapshot
        } else if let Some(recovery) = &workspace_recovery {
            recovery.clone()
        } else {
            let legacy_map = {
                let table = read_txn
                    .open_table(VALUES_TABLE)
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                let mut workspace = HashMap::new();
                for entry in table
                    .iter()
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                {
                    let (key, value) =
                        entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                    if let Ok(decoded) = serde_json::from_slice(value.value()) {
                        workspace.insert(key.value().to_owned(), decoded);
                    }
                }
                workspace
            };
            if !legacy_map.is_empty() {
                migrated_legacy = true;
                self.migrate_legacy_values(&legacy_map)
            } else {
                WorkspaceSnapshot::default()
            }
        };
        migrate_v5_legacy_recent_files(&mut workspace);
        drop(read_txn);

        if migrated_legacy {
            let _ = self.save_snapshot(&workspace);
        }

        let theme_bundle = {
            let settings = &vault_settings;
            let enabled: std::collections::HashSet<String> = settings
                .get("enabled_snippets")
                .and_then(|value| serde_json::from_value::<Vec<String>>(value.clone()).ok())
                .unwrap_or_default()
                .into_iter()
                .collect();
            let custom_theme = settings
                .get("custom_theme")
                .and_then(Value::as_str)
                .map(str::to_owned);
            match cached_theme {
                Some(bundle) if theme::theme_mtimes_match(&bundle, vault_path) => Some(bundle),
                Some(_) => {
                    let bundle = theme::compute_theme_bundle(vault_path, enabled, custom_theme);
                    let _ = self.persist_theme_bundle(&bundle);
                    Some(bundle)
                }
                None => {
                    let bundle = theme::compute_theme_bundle(vault_path, enabled, custom_theme);
                    if !bundle.compiled_css.is_empty()
                        || !bundle.enabled_snippets.is_empty()
                        || bundle.custom_theme.is_some()
                    {
                        let _ = self.persist_theme_bundle(&bundle);
                    }
                    Some(bundle)
                }
            }
        };

        Ok(BootState {
            vault_settings,
            theme_bundle,
            workspace,
            workspace_recovery,
        })
    }

    fn read_snapshot_entry(
        &self,
        table_def: TableDefinition<&str, &[u8]>,
        key: &str,
    ) -> Result<Option<WorkspaceSnapshot>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(table_def)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let Some(entry) = table
            .get(key)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let mut decoded: WorkspaceSnapshot = serde_json::from_slice(entry.value())?;
        migrate_v5_legacy_recent_files(&mut decoded);
        Ok(Some(decoded))
    }

    pub fn load_snapshot(&self) -> Result<Option<WorkspaceSnapshot>, WorkspaceDbError> {
        self.read_snapshot_entry(SNAPSHOT_TABLE, "live")
    }

    pub fn load_snapshot_recovery(&self) -> Result<Option<WorkspaceSnapshot>, WorkspaceDbError> {
        self.read_snapshot_entry(SNAPSHOT_RECOVERY_TABLE, "last_known_good")
    }

    pub fn save_snapshot(&self, snapshot: &WorkspaceSnapshot) -> Result<(), WorkspaceDbError> {
        self.save_snapshot_with_durability(snapshot, false)
    }

    pub fn save_snapshot_with_durability(
        &self,
        snapshot: &WorkspaceSnapshot,
        immediate: bool,
    ) -> Result<(), WorkspaceDbError> {
        self.save_workspace_state(snapshot, &[], immediate)
    }

    pub fn migrate_legacy_values(&self, map: &HashMap<String, Value>) -> WorkspaceSnapshot {
        let mut snapshot = WorkspaceSnapshot::default();
        if let Some(tabs) = map.get("tabsWorkspace") {
            snapshot.tabs = serde_json::from_value::<TabsWorkspaceSnapshot>(tabs.clone()).ok();
        }
        if let Some(Value::Array(arr)) = map.get("pinnedCommands") {
            snapshot.pinned_commands = arr
                .iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect();
        }
        if let Some(Value::Array(arr)) = map.get("treeExpandedFolders") {
            snapshot.tree_expanded_folders = arr
                .iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect();
        }
        if let Some(Value::Array(arr)) = map.get("recentFiles") {
            snapshot.recent_files = arr
                .iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect();
        }
        if let Some(Value::Array(arr)) = map.get("recentTemplates") {
            snapshot.recent_templates = arr
                .iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect();
        }
        if let Some(Value::Array(arr)) = map.get("commandRecents") {
            snapshot.command_recents = arr
                .iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect();
        }
        migrate_v5_legacy_recent_files(&mut snapshot);
        snapshot
    }

    pub fn load_snapshot_or_recover(&self) -> Result<WorkspaceSnapshot, WorkspaceDbError> {
        match self.load_snapshot() {
            Ok(Some(snapshot)) => Ok(snapshot),
            Ok(None) => {
                if let Ok(Some(recovered)) = self.load_snapshot_recovery() {
                    return Ok(recovered);
                }
                if let Ok(legacy_map) = self.load() {
                    if !legacy_map.is_empty() {
                        let migrated = self.migrate_legacy_values(&legacy_map);
                        let _ = self.save_snapshot(&migrated);
                        return Ok(migrated);
                    }
                }
                Ok(WorkspaceSnapshot::default())
            }
            Err(load_err) => {
                eprintln!("[workspace] snapshot table error, attempting recovery: {load_err}");
                if let Ok(Some(recovered)) = self.load_snapshot_recovery() {
                    return Ok(recovered);
                }
                if let Ok(legacy_map) = self.load() {
                    if !legacy_map.is_empty() {
                        return Ok(self.migrate_legacy_values(&legacy_map));
                    }
                }
                Err(load_err)
            }
        }
    }

    pub fn set(&self, key: &str, value: &Value) -> Result<(), WorkspaceDbError> {
        let encoded = serde_json::to_vec(value)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(VALUES_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(key, encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;

            let mut current = HashMap::new();
            let entries = table
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            for entry in entries {
                let (k, v) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                if let Ok(decoded) = serde_json::from_slice::<Value>(v.value()) {
                    current.insert(k.value().to_owned(), decoded);
                }
            }
            if let Ok(backup) = serde_json::to_vec(&current) {
                let mut recovery = write_txn
                    .open_table(RECOVERY_TABLE)
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                recovery
                    .insert("last_known_good", backup.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn replace(&self, workspace: &HashMap<String, Value>) -> Result<(), WorkspaceDbError> {
        let encoded: Vec<(String, Vec<u8>)> = workspace
            .iter()
            .map(|(key, value)| Ok((key.clone(), serde_json::to_vec(value)?)))
            .collect::<Result<_, serde_json::Error>>()?;
        let backup = serde_json::to_vec(workspace)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(VALUES_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let keys: Vec<String> = table
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .map(|entry| {
                    entry
                        .map(|(key, _)| key.value().to_owned())
                        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
                })
                .collect::<Result<_, _>>()?;
            for key in keys {
                table
                    .remove(key.as_str())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            for (key, value) in encoded {
                table
                    .insert(key.as_str(), value.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            let mut recovery = write_txn
                .open_table(RECOVERY_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            recovery
                .insert("last_known_good", backup.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    /// Reclaim freed pages after recovery pruning. Returns true when redb
    /// compacted the file.
    pub fn compact(&self) -> Result<bool, WorkspaceDbError> {
        self.db
            .compact()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_values_survive_reopen() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        db.set("tabsWorkspace", &serde_json::json!({"activePaneId": "p1"}))
            .expect("set");
        drop(db);

        let reopened = WorkspaceDb::open_or_create(&path).expect("reopen");
        assert_eq!(
            reopened.load().expect("load")["tabsWorkspace"],
            serde_json::json!({"activePaneId": "p1"})
        );
    }

    #[test]
    fn uncommitted_transaction_does_not_expose_partial_snapshot() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        db.set("tabsWorkspace", &serde_json::json!({"activePaneId": "p1"}))
            .expect("set initial");

        // Start an aborted write transaction
        let write_txn = db.db.begin_write().expect("begin write");
        {
            let mut table = write_txn.open_table(VALUES_TABLE).expect("open table");
            table
                .insert(
                    "tabsWorkspace",
                    b"{\"activePaneId\":\"corrupted\"}".as_slice(),
                )
                .expect("insert");
        }
        drop(write_txn); // Abort/rollback without commit

        let loaded = db.load().expect("load");
        assert_eq!(
            loaded["tabsWorkspace"],
            serde_json::json!({"activePaneId": "p1"})
        );
    }

    #[test]
    fn corrupt_values_table_recovers_from_recovery_table() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        db.set(
            "tabsWorkspace",
            &serde_json::json!({"activePaneId": "good_state"}),
        )
        .expect("set");

        // Corrupt VALUES_TABLE with non-JSON bytes
        let write_txn = db.db.begin_write().expect("begin write");
        {
            let mut table = write_txn.open_table(VALUES_TABLE).expect("open table");
            table
                .insert("tabsWorkspace", b"this is not valid json".as_slice())
                .expect("corrupt insert");
        }
        write_txn.commit().expect("commit corruption");

        // Direct load() should fail due to invalid JSON
        assert!(db.load().is_err());

        // load_or_recover() recovers the last known good snapshot from RECOVERY_TABLE
        let recovered = db.load_or_recover().expect("load or recover");
        assert_eq!(
            recovered["tabsWorkspace"],
            serde_json::json!({"activePaneId": "good_state"})
        );
    }

    #[test]
    fn concurrent_saves_produce_valid_snapshots() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let mut handles = Vec::new();
        for i in 0..10 {
            let db_clone = db.clone();
            handles.push(std::thread::spawn(move || {
                let mut map = HashMap::new();
                map.insert(
                    "tabsWorkspace".to_string(),
                    serde_json::json!({"thread": i}),
                );
                db_clone.replace(&map)
            }));
        }

        for handle in handles {
            handle.join().unwrap().expect("thread save");
        }

        let loaded = db.load().expect("load");
        assert!(loaded.contains_key("tabsWorkspace"));
        let val = &loaded["tabsWorkspace"]["thread"];
        assert!(val.is_number());
    }

    #[test]
    fn snapshot_atomic_save_load_roundtrip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let snapshot = WorkspaceSnapshot {
            version: 1,
            tabs: Some(
                serde_json::from_value(
                    serde_json::json!({"version": 2, "tabs": [], "activePaneId": "p2"}),
                )
                .expect("tabs"),
            ),
            pinned_commands: vec!["pin-1".to_string()],
            tree_expanded_folders: vec!["folderA".to_string()],
            command_recents: vec![
                "workspace:quick-switcher".to_string(),
                "unknown:command".to_string(),
            ],
            ..Default::default()
        };

        db.save_snapshot(&snapshot).expect("save snapshot");

        let loaded = db.load_snapshot_or_recover().expect("load snapshot");
        assert_eq!(loaded, snapshot);
        assert_eq!(
            loaded.command_recents,
            vec![
                "workspace:quick-switcher".to_string(),
                "unknown:command".to_string()
            ]
        );

        assert!(db.load().expect("legacy values").is_empty());
    }

    #[test]
    fn snapshot_missing_command_recents_decodes_empty_history() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        let write_txn = db.db.begin_write().expect("begin write");
        {
            let mut table = write_txn.open_table(SNAPSHOT_TABLE).expect("open table");
            table
                .insert(
                    "live",
                    br#"{"version":1,"pinnedCommands":["editor:save"]}"#.as_slice(),
                )
                .expect("insert legacy snapshot");
        }
        write_txn.commit().expect("commit");

        let loaded = db
            .load_snapshot_or_recover()
            .expect("decode legacy snapshot");
        assert_eq!(loaded.pinned_commands, vec!["editor:save".to_string()]);
        assert!(loaded.command_recents.is_empty());
    }

    #[test]
    fn migration_from_legacy_values_table() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        // Write old-style keys directly to VALUES_TABLE
        db.set(
            "tabsWorkspace",
            &serde_json::json!({"version": 2, "tabs": [], "activePaneId": "old"}),
        )
        .expect("set tabs");
        db.set("pinnedCommands", &serde_json::json!(["cmd1", "cmd2"]))
            .expect("set pins");
        db.set("treeExpandedFolders", &serde_json::json!(["dir1"]))
            .expect("set folders");

        // load_snapshot() should be None initially because SNAPSHOT_TABLE hasn't been written
        assert_eq!(db.load_snapshot().expect("direct"), None);

        // load_snapshot_or_recover() automatically migrates legacy values into a typed snapshot
        let migrated = db.load_snapshot_or_recover().expect("migrate");
        assert_eq!(
            migrated.tabs.as_ref().unwrap().active_pane_id.as_deref(),
            Some("old")
        );
        assert_eq!(migrated.pinned_commands, vec!["cmd1", "cmd2"]);
        assert_eq!(migrated.tree_expanded_folders, vec!["dir1"]);

        // After migration, SNAPSHOT_TABLE is now populated
        assert!(db.load_snapshot().expect("direct").is_some());
    }

    #[test]
    fn snapshot_corrupt_live_recovers_from_prior_last_known_good() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let first = WorkspaceSnapshot {
            version: 1,
            tabs: None,
            pinned_commands: vec!["pin-first".to_string()],
            tree_expanded_folders: vec!["folder1".to_string()],
            ..Default::default()
        };
        db.save_snapshot(&first).expect("save first");

        let second = WorkspaceSnapshot {
            version: 1,
            tabs: None,
            pinned_commands: vec!["pin-second".to_string()],
            tree_expanded_folders: vec!["folder2".to_string()],
            ..Default::default()
        };
        db.save_snapshot(&second).expect("save second");

        // Recovery table now holds `first` (the prior working snapshot)
        let recovery_loaded = db.load_snapshot_recovery().expect("load recovery");
        assert_eq!(recovery_loaded, Some(first.clone()));

        // Corrupt SNAPSHOT_TABLE with non-JSON bytes
        let write_txn = db.db.begin_write().expect("begin write");
        {
            let mut table = write_txn.open_table(SNAPSHOT_TABLE).expect("open table");
            table
                .insert("live", b"not valid json".as_slice())
                .expect("corrupt");
        }
        write_txn.commit().expect("commit corruption");

        // Direct load_snapshot() fails
        assert!(db.load_snapshot().is_err());

        // load_snapshot_or_recover() recovers `first`
        let recovered = db.load_snapshot_or_recover().expect("recover");
        assert_eq!(recovered, first);
    }

    #[test]
    fn v5_snapshot_save_drops_legacy_outer_duplicates_via_command_impl() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault_path = dir.path().to_str().expect("utf8");
        let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
        let snapshot = WorkspaceSnapshot {
            version: 1,
            tabs: Some(
                serde_json::from_value(serde_json::json!({
                    "version": 5,
                    "tabs": [],
                    "root": {
                        "version": 5,
                        "main": { "id": "pane-root", "type": "tabs", "currentTab": 0, "children": [] },
                        "left": { "id": "sidedock-left", "type": "split", "direction": "vertical", "collapsed": false, "width": 300, "children": [] },
                        "right": { "id": "sidedock-right", "type": "split", "direction": "vertical", "collapsed": true, "width": 300, "children": [] },
                        "active": null,
                        "openFolders": ["notes", format!("{vault_path}/projects")]
                    }
                }))
                .expect("v5 tabs"),
            ),
            tree_expanded_folders: vec!["legacy-dup".to_string()],
            recent_files: vec!["legacy.md".to_string()],
            pinned_commands: vec!["pin-1".to_string()],
            ..Default::default()
        };

        crate::commands::workspace::save_workspace_state_impl(
            vault_path,
            &db,
            snapshot,
            Vec::new(),
            true,
        )
        .expect("save v5");

        let loaded = db.load_snapshot_or_recover().expect("load");
        assert!(loaded.tree_expanded_folders.is_empty());
        assert!(loaded.recent_files.is_empty());
        assert_eq!(loaded.pinned_commands, vec!["pin-1".to_string()]);
        let root = loaded.tabs.as_ref().unwrap().root.as_ref().unwrap();
        assert_eq!(
            root.get("openFolders"),
            Some(&serde_json::json!(["notes", "projects"]))
        );
        assert_eq!(
            root.get("recentFiles"),
            Some(&serde_json::json!(["legacy.md"]))
        );
    }

    #[test]
    fn file_view_state_roundtrip_rekey_and_delete() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        let state_json =
            br#"{"type":"markdown","scroll":{"top":142},"selection":{"anchor":250,"head":250}}"#;
        assert_eq!(
            db.get_file_view_state("non_existent.md").expect("get"),
            None
        );

        db.save_file_view_state("Notes/Daily.md", state_json)
            .expect("save_file_view_state");
        assert_eq!(
            db.get_file_view_state("Notes/Daily.md")
                .expect("get_file_view_state")
                .as_deref(),
            Some(state_json.as_slice())
        );

        // Single-file rekey
        db.rekey_file_view_state("Notes/Daily.md", "Notes/Journal.md")
            .expect("rekey");
        assert_eq!(
            db.get_file_view_state("Notes/Daily.md").expect("old gone"),
            None
        );
        assert_eq!(
            db.get_file_view_state("Notes/Journal.md")
                .expect("new present")
                .as_deref(),
            Some(state_json.as_slice())
        );

        // Folder-prefix rekey
        db.rekey_file_view_state_prefix("Notes", "Archive/Notes")
            .expect("rekey prefix");
        assert_eq!(
            db.get_file_view_state("Notes/Journal.md")
                .expect("old prefix gone"),
            None
        );
        assert_eq!(
            db.get_file_view_state("Archive/Notes/Journal.md")
                .expect("new prefix present")
                .as_deref(),
            Some(state_json.as_slice())
        );

        // Delete
        db.delete_file_view_state_prefix("Archive")
            .expect("delete prefix");
        assert_eq!(
            db.get_file_view_state("Archive/Notes/Journal.md")
                .expect("deleted"),
            None
        );
    }

    #[test]
    fn schema_v6_upgrades_to_bookmarks_table_idempotently() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("legacy-v6.redb");
        {
            let raw = Database::create(&path).expect("create");
            let write_txn = raw.begin_write().expect("begin");
            {
                let mut meta = write_txn.open_table(META_TABLE).expect("meta");
                meta.insert("version", 6).expect("v6");
            }
            write_txn.commit().expect("commit");
        }

        let db = WorkspaceDb::open_or_create(&path).expect("upgrade");
        let document = serde_json::json!({"items": [{"type": "file", "path": "a.md"}]});
        db.save_bookmarks(&document).expect("save bookmarks");
        drop(db);

        let reopened = WorkspaceDb::open_or_create(&path).expect("reopen idempotently");
        assert_eq!(reopened.load_bookmarks().expect("load"), Some(document));

        let read_txn = reopened.db.begin_read().expect("read");
        let meta = read_txn.open_table(META_TABLE).expect("meta");
        assert_eq!(
            meta.get("version").expect("version").map(|v| v.value()),
            Some(7)
        );
    }

    #[test]
    fn migrates_legacy_file_memento_table_to_file_view_state() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("legacy.redb");
        {
            let raw = Database::create(&path).expect("create");
            let write_txn = raw.begin_write().expect("begin");
            {
                let mut meta = write_txn.open_table(META_TABLE).expect("meta");
                meta.insert("version", 5).expect("v5");
                let mut old = write_txn
                    .open_table(view_state::LEGACY_FILE_MEMENTO_TABLE)
                    .expect("legacy");
                old.insert("legacy.md", br#"{"type":"markdown"}"#.as_slice())
                    .expect("insert");
            }
            write_txn.commit().expect("commit");
        }

        let db = WorkspaceDb::open_or_create(&path).expect("migrate");
        assert_eq!(
            db.get_file_view_state("legacy.md")
                .expect("migrated")
                .as_deref(),
            Some(br#"{"type":"markdown"}"#.as_slice())
        );
    }

    #[test]
    fn steady_state_reopen_and_boot_state_perform_zero_writes() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let snapshot = WorkspaceSnapshot {
            version: 1,
            pinned_commands: vec!["pin-steady".to_string()],
            ..Default::default()
        };
        {
            let db = WorkspaceDb::open_or_create(&path).expect("create");
            db.set_vault_setting("attachmentFolder", &serde_json::json!("assets"))
                .expect("set setting");
            db.save_snapshot(&snapshot).expect("save snapshot");
        }

        let reopened = WorkspaceDb::open_or_create(&path).expect("reopen");
        assert_eq!(
            reopened.db.write_ops(),
            0,
            "schema verification and recovery backfill must not write on a steady-state open"
        );
        let boot_state = reopened
            .load_boot_state(dir.path())
            .expect("load boot state");
        assert_eq!(reopened.db.write_ops(), 0, "boot read is read-only");
        assert_eq!(
            boot_state.vault_settings.get("attachmentFolder"),
            Some(&serde_json::json!("assets"))
        );
        assert_eq!(boot_state.workspace, snapshot);
        let _ = reopened
            .purge_expired_versions(crate::commands::recovery::RECOVERY_KEEP_SECS)
            .expect("purge");
        assert_eq!(
            reopened.db.write_ops(),
            0,
            "an empty recovery purge must not open a write transaction"
        );
    }

    #[test]
    fn load_boot_state_consolidates_all_reads_into_one_transaction() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        db.set_vault_setting("attachmentFolder", &serde_json::json!("assets"))
            .expect("set setting");
        let first = WorkspaceSnapshot {
            version: 1,
            pinned_commands: vec!["first".to_string()],
            ..Default::default()
        };
        let second = WorkspaceSnapshot {
            version: 1,
            pinned_commands: vec!["second".to_string()],
            ..Default::default()
        };
        db.save_snapshot(&first).expect("save first");
        db.save_snapshot(&second).expect("save second");
        db.reconcile_theme_bundle(dir.path())
            .expect("compile cached theme");

        let expected_settings = db.load_vault_settings_raw().expect("settings");
        let expected_theme = db.get_theme_bundle().expect("theme");
        let expected_snapshot = db.load_snapshot().expect("snapshot");
        let expected_recovery = db.load_snapshot_recovery().expect("recovery");

        let reads_before = db.db.read_ops();
        let state = db.load_boot_state(dir.path()).expect("boot state");
        assert_eq!(
            db.db.read_ops() - reads_before,
            1,
            "all boot state must come from a single read transaction"
        );
        assert_eq!(state.vault_settings, expected_settings);
        assert_eq!(state.theme_bundle, expected_theme);
        assert_eq!(Some(state.workspace), expected_snapshot);
        assert_eq!(state.workspace_recovery, expected_recovery);
    }

    #[test]
    fn compact_after_purge_succeeds() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
        let _ = db.compact().expect("compact");
    }
}
