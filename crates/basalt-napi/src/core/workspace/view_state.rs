use std::sync::Arc;

use basalt_types::WorkspaceSnapshot;
use redb::{ReadableTable, TableDefinition};

use super::{WorkspaceDb, WorkspaceDbError, SNAPSHOT_RECOVERY_TABLE, SNAPSHOT_TABLE};

pub const FILE_VIEW_STATE_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("file_view_state");
pub(super) const LEGACY_FILE_MEMENTO_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("file_memento");

pub(super) fn new_view_state_cache() -> moka::sync::Cache<String, Option<Arc<[u8]>>> {
    moka::sync::Cache::builder()
        .max_capacity(2 * 1024 * 1024)
        .weigher(|k: &String, v: &Option<Arc<[u8]>>| {
            let val_len = v.as_ref().map_or(0, |b| b.len());
            (k.len() + val_len + 64).min(u32::MAX as usize) as u32
        })
        .build()
}

pub(super) fn migrate_legacy_file_memento(
    write_txn: &redb::WriteTransaction,
) -> Result<(), WorkspaceDbError> {
    let mut dst = write_txn
        .open_table(FILE_VIEW_STATE_TABLE)
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;

    let copied = match write_txn.open_table(LEGACY_FILE_MEMENTO_TABLE) {
        Ok(src) => {
            let mut rows = Vec::new();
            for entry in src
                .iter()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                let (k, v) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                rows.push((k.value().to_owned(), v.value().to_vec()));
            }
            rows
        }
        Err(redb::TableError::TableDoesNotExist(_)) => return Ok(()),
        Err(error) => return Err(WorkspaceDbError::Storage(error.to_string())),
    };

    for (key, value) in copied {
        if dst
            .get(key.as_str())
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            .is_none()
        {
            dst.insert(key.as_str(), value.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
    }
    drop(dst);

    let _ = write_txn.delete_table(LEGACY_FILE_MEMENTO_TABLE);
    Ok(())
}

impl WorkspaceDb {
    pub fn get_file_view_state(&self, path: &str) -> Result<Option<Arc<[u8]>>, WorkspaceDbError> {
        if let Some(hit) = self.view_state_cache.get(path) {
            return Ok(hit);
        }
        let _guard = self.view_state_write_lock.lock();
        if let Some(hit) = self.view_state_cache.get(path) {
            return Ok(hit);
        }
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_VIEW_STATE_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let loaded = table
            .get(path)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            .map(|entry| Arc::from(entry.value()));
        self.view_state_cache.insert(path.to_string(), loaded.clone());
        Ok(loaded)
    }

    pub fn save_file_view_state(&self, path: &str, bytes: &[u8]) -> Result<(), WorkspaceDbError> {
        let _guard = self.view_state_write_lock.lock();
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut table = write_txn
                .open_table(FILE_VIEW_STATE_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(path, bytes)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        self.view_state_cache
            .insert(path.to_string(), Some(Arc::from(bytes)));
        Ok(())
    }

    pub fn save_workspace_state(
        &self,
        snapshot: &WorkspaceSnapshot,
        file_view_states: &[(String, Vec<u8>)],
        immediate: bool,
    ) -> Result<(), WorkspaceDbError> {
        let encoded = serde_json::to_vec(snapshot)?;
        let _guard = self.view_state_write_lock.lock();
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn.set_durability(if immediate {
            redb::Durability::Immediate
        } else {
            redb::Durability::Eventual
        });

        {
            let mut table = write_txn
                .open_table(SNAPSHOT_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;

            // Only promote `prev` to recovery when it parses as a valid WorkspaceSnapshot
            // so corrupt bytes never overwrite `last_known_good`.
            if let Some(prev) = table
                .get("live")
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                let prev_bytes = prev.value();
                if serde_json::from_slice::<WorkspaceSnapshot>(prev_bytes).is_ok() {
                    let mut recovery = write_txn
                        .open_table(SNAPSHOT_RECOVERY_TABLE)
                        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                    recovery
                        .insert("last_known_good", prev_bytes)
                        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                }
            }

            table
                .insert("live", encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }

        if !file_view_states.is_empty() {
            let mut view_table = write_txn
                .open_table(FILE_VIEW_STATE_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            for (path, bytes) in file_view_states {
                view_table
                    .insert(path.as_str(), bytes.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
        }

        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;

        for (path, bytes) in file_view_states {
            self.view_state_cache
                .insert(path.clone(), Some(Arc::from(bytes.as_slice())));
        }
        Ok(())
    }

    pub fn rekey_file_view_state(
        &self,
        old_path: &str,
        new_path: &str,
    ) -> Result<(), WorkspaceDbError> {
        if old_path == new_path {
            return Ok(());
        }
        let _guard = self.view_state_write_lock.lock();
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn.set_durability(redb::Durability::Eventual);
        let moved = {
            let mut table = write_txn
                .open_table(FILE_VIEW_STATE_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let existing = table
                .remove(old_path)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .map(|v| v.value().to_vec());
            if let Some(bytes) = &existing {
                table
                    .insert(new_path, bytes.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            existing
        };
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        self.view_state_cache.invalidate(old_path);
        if let Some(bytes) = moved {
            self.view_state_cache
                .insert(new_path.to_string(), Some(Arc::from(bytes.as_slice())));
        }
        Ok(())
    }

    pub fn rekey_file_view_state_prefix(
        &self,
        old_prefix: &str,
        new_prefix: &str,
    ) -> Result<(), WorkspaceDbError> {
        let old_trimmed = old_prefix.trim_end_matches('/');
        let new_trimmed = new_prefix.trim_end_matches('/');
        if old_trimmed.is_empty() || old_trimmed == new_trimmed {
            return Ok(());
        }
        let prefix_slash = format!("{old_trimmed}/");
        let _guard = self.view_state_write_lock.lock();
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn.set_durability(redb::Durability::Eventual);
        let moved: Vec<(String, String, Vec<u8>)> = {
            let mut table = write_txn
                .open_table(FILE_VIEW_STATE_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let mut matches = Vec::new();
            for entry in table
                .range(prefix_slash.as_str()..)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                let (k, v) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                let key_str = k.value();
                if !key_str.starts_with(&prefix_slash) {
                    break;
                }
                let rest = &key_str[prefix_slash.len()..];
                let new_key = if new_trimmed.is_empty() {
                    rest.to_string()
                } else {
                    format!("{new_trimmed}/{rest}")
                };
                matches.push((key_str.to_string(), new_key, v.value().to_vec()));
            }
            for (old_key, new_key, bytes) in &matches {
                table
                    .remove(old_key.as_str())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                table
                    .insert(new_key.as_str(), bytes.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            matches
        };
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for (old_key, new_key, bytes) in moved {
            self.view_state_cache.invalidate(&old_key);
            self.view_state_cache
                .insert(new_key, Some(Arc::from(bytes.as_slice())));
        }
        Ok(())
    }

    pub fn delete_file_view_states(&self, paths: &[String]) -> Result<(), WorkspaceDbError> {
        if paths.is_empty() {
            return Ok(());
        }
        let _guard = self.view_state_write_lock.lock();
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn.set_durability(redb::Durability::Eventual);
        {
            let mut table = write_txn
                .open_table(FILE_VIEW_STATE_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            for path in paths {
                table
                    .remove(path.as_str())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for path in paths {
            self.view_state_cache.invalidate(path);
        }
        Ok(())
    }

    pub fn delete_file_view_state_prefix(&self, prefix: &str) -> Result<(), WorkspaceDbError> {
        let trimmed = prefix.trim_end_matches('/');
        if trimmed.is_empty() {
            return Ok(());
        }
        let prefix_slash = format!("{trimmed}/");
        let _guard = self.view_state_write_lock.lock();
        let mut write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        write_txn.set_durability(redb::Durability::Eventual);
        let removed: Vec<String> = {
            let mut table = write_txn
                .open_table(FILE_VIEW_STATE_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let mut keys = Vec::new();
            for entry in table
                .range(prefix_slash.as_str()..)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            {
                let (k, _) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
                let key_str = k.value();
                if !key_str.starts_with(&prefix_slash) {
                    break;
                }
                keys.push(key_str.to_string());
            }
            for key in &keys {
                table
                    .remove(key.as_str())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            keys
        };
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for key in removed {
            self.view_state_cache.invalidate(&key);
        }
        Ok(())
    }
}
