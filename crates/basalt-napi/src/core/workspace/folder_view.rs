//! Per-folder native folder-view persistence in `WorkspaceDb`.
//!
//! One row per customized folder keyed by normalized canonical folder path
//! (empty string `""` for vault root), storing the full
//! [`FolderViewState`] — layout, sort, `folders_first`, and `manual_order`
//! as vault-path row keys. Mirrors `folder_base.rs`; the two tables are
//! independent (expanding folder view does not disturb folder bases).

use std::collections::{HashMap, HashSet};

use basalt_folder_view::{
    normalize_folder_path, FolderViewLayout, FolderViewSort, FolderViewState,
};
use redb::ReadableTable;
use serde::{Deserialize, Serialize};

use super::{WorkspaceDb, WorkspaceDbError, FOLDER_VIEW_STATE_TABLE};

/// Field-level patch for a folder-view state row. Missing fields stay
/// unchanged.
#[derive(Clone, Debug, Default, Serialize, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct FolderViewStatePatch {
    pub path: String,
    #[ts(optional)]
    #[serde(default)]
    pub layout: Option<FolderViewLayout>,
    #[ts(optional)]
    #[serde(default)]
    pub sort: Option<FolderViewSort>,
    #[ts(optional)]
    #[serde(default)]
    pub folders_first: Option<bool>,
    #[ts(optional)]
    #[serde(default)]
    pub manual_order: Option<Vec<String>>,
}

impl FolderViewStatePatch {
    fn apply(&self, state: &mut FolderViewState) {
        if let Some(layout) = &self.layout {
            state.layout = *layout;
        }
        if let Some(sort) = &self.sort {
            state.sort = *sort;
        }
        if let Some(folders_first) = self.folders_first {
            state.folders_first = folders_first;
        }
        if let Some(manual_order) = &self.manual_order {
            state.manual_order = dedup_row_keys(manual_order);
        }
    }
}

/// Normalize and deduplicate persisted manual-order row keys, preserving order.
fn dedup_row_keys(items: &[String]) -> Vec<String> {
    let mut seen = HashSet::with_capacity(items.len());
    let mut out = Vec::with_capacity(items.len());
    for raw in items {
        let key = raw.replace('\\', "/").trim_matches('/').trim().to_string();
        if !key.is_empty() && key != "." && key != ".." && seen.insert(key.clone()) {
            out.push(key);
        }
    }
    out
}

fn split_parent_child(rel_path: &str) -> (&str, &str) {
    match rel_path.rsplit_once('/') {
        Some((parent, child)) => (parent, child),
        None => ("", rel_path),
    }
}

fn read_state_from_table<T: ReadableTable<&'static str, &'static [u8]>>(
    table: &T,
    key: &str,
) -> Result<Option<FolderViewState>, WorkspaceDbError> {
    let Some(entry) = table
        .get(key)
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
    else {
        return Ok(None);
    };
    match serde_json::from_slice::<FolderViewState>(entry.value()) {
        Ok(state) => Ok(Some(state)),
        Err(error) => {
            tracing::warn!(key = %key, %error, "malformed folder_view state in WorkspaceDb; ignoring");
            Ok(None)
        }
    }
}

fn write_or_delete_state(
    table: &mut redb::Table<&'static str, &'static [u8]>,
    key: &str,
    state: &FolderViewState,
) -> Result<(), WorkspaceDbError> {
    if state.is_empty() {
        table
            .remove(key)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
    } else {
        let encoded = serde_json::to_vec(state)?;
        table
            .insert(key, encoded.as_slice())
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
    }
    Ok(())
}

fn update_parent_manual_order(
    table: &mut redb::Table<&'static str, &'static [u8]>,
    parent_key: &str,
    transform: impl FnOnce(&mut Vec<String>) -> bool,
) -> Result<(), WorkspaceDbError> {
    let Some(mut state) = read_state_from_table(table, parent_key)? else {
        return Ok(());
    };
    if transform(&mut state.manual_order) {
        write_or_delete_state(table, parent_key, &state)?;
    }
    Ok(())
}

fn replace_in_manual_order(order: &mut Vec<String>, old_key: &str, new_key: &str) -> bool {
    let mut changed = false;
    for entry in order.iter_mut() {
        if entry == old_key {
            *entry = new_key.to_string();
            changed = true;
        }
    }
    if changed {
        *order = dedup_row_keys(order);
    }
    changed
}

fn remove_from_manual_order(order: &mut Vec<String>, key: &str) -> bool {
    let prev_len = order.len();
    order.retain(|entry| entry != key);
    order.len() != prev_len
}

fn append_to_manual_order(order: &mut Vec<String>, key: &str) -> bool {
    if order.iter().any(|entry| entry == key) {
        return false;
    }
    order.push(key.to_string());
    true
}

/// Rewrite `manual_order` row keys under `old_prefix` (`"<old>/"`) to the new
/// folder path inside a serialized [`FolderViewState`]. Returns `None` when
/// the bytes are not a decodable state or nothing changed.
fn rewrite_manual_order_prefix(bytes: &[u8], old_prefix: &str, new_key: &str) -> Option<Vec<u8>> {
    let mut state: FolderViewState = serde_json::from_slice(bytes).ok()?;
    let mut changed = false;
    for entry in state.manual_order.iter_mut() {
        if let Some(rest) = entry.strip_prefix(old_prefix) {
            *entry = format!("{new_key}/{rest}");
            changed = true;
        }
    }
    if changed {
        serde_json::to_vec(&state).ok()
    } else {
        None
    }
}

fn storage_err<E: std::fmt::Display>(error: E) -> WorkspaceDbError {
    WorkspaceDbError::Storage(error.to_string())
}

impl WorkspaceDb {
    /// Load saved folder-view state for `folder_path` (`""` for vault root).
    pub fn get_folder_view_state(
        &self,
        folder_path: &str,
    ) -> Result<Option<FolderViewState>, WorkspaceDbError> {
        let key = normalize_folder_path(folder_path);
        let read_txn = self.db.begin_read().map_err(storage_err)?;
        let table = read_txn
            .open_table(FOLDER_VIEW_STATE_TABLE)
            .map_err(storage_err)?;
        read_state_from_table(&table, &key)
    }

    /// Load saved folder-view states for all immediate subfolders of `parent_folder`.
    pub fn load_subfolder_view_states(
        &self,
        parent_folder: &str,
    ) -> Result<HashMap<String, FolderViewState>, WorkspaceDbError> {
        let parent = normalize_folder_path(parent_folder);
        let prefix = if parent.is_empty() {
            String::new()
        } else {
            format!("{parent}/")
        };
        let read_txn = self.db.begin_read().map_err(storage_err)?;
        let table = read_txn
            .open_table(FOLDER_VIEW_STATE_TABLE)
            .map_err(storage_err)?;
        let mut out = HashMap::new();
        for entry in table.iter().map_err(storage_err)? {
            let (key, value) = entry.map_err(storage_err)?;
            let key_str = key.value();
            let rest = if prefix.is_empty() {
                if key_str.is_empty() {
                    continue;
                }
                key_str
            } else {
                let Some(tail) = key_str.strip_prefix(&prefix) else {
                    continue;
                };
                tail
            };
            if rest.is_empty() || rest.contains('/') {
                continue;
            }
            match serde_json::from_slice::<FolderViewState>(value.value()) {
                Ok(state) => {
                    out.insert(key_str.to_string(), state);
                }
                Err(error) => {
                    tracing::warn!(
                        key = %key_str,
                        %error,
                        "malformed subfolder folder_view state in WorkspaceDb; ignoring"
                    );
                }
            }
        }
        Ok(out)
    }

    /// Merge a field patch into a folder's `WorkspaceDb` row and return the resulting state.
    pub fn patch_folder_view_state(
        &self,
        patch: &FolderViewStatePatch,
    ) -> Result<FolderViewState, WorkspaceDbError> {
        let key = normalize_folder_path(&patch.path);
        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        let state = {
            let mut table = write_txn
                .open_table(FOLDER_VIEW_STATE_TABLE)
                .map_err(storage_err)?;
            let mut state = read_state_from_table(&table, &key)?.unwrap_or_default();
            patch.apply(&mut state);
            write_or_delete_state(&mut table, &key, &state)?;
            state
        };
        write_txn.commit().map_err(storage_err)?;
        Ok(state)
    }

    /// Remove any persisted customization for `folder_path`, returning `true` if an entry existed.
    pub fn reset_folder_view_state(&self, folder_path: &str) -> Result<bool, WorkspaceDbError> {
        let key = normalize_folder_path(folder_path);
        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        let existed = {
            let mut table = write_txn
                .open_table(FOLDER_VIEW_STATE_TABLE)
                .map_err(storage_err)?;
            let existed = table.remove(key.as_str()).map_err(storage_err)?.is_some();
            existed
        };
        write_txn.commit().map_err(storage_err)?;
        Ok(existed)
    }

    /// Migrate `WorkspaceDb` folder keys and parent `manual_order` entries after an in-app rename/move.
    pub fn migrate_folder_view_move(
        &self,
        old_rel: &str,
        new_rel: &str,
        is_folder: bool,
    ) -> Result<(), WorkspaceDbError> {
        let old_key = normalize_folder_path(old_rel);
        let new_key = normalize_folder_path(new_rel);
        if old_key.is_empty() || new_key.is_empty() || old_key == new_key {
            return Ok(());
        }

        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        {
            let mut table = write_txn
                .open_table(FOLDER_VIEW_STATE_TABLE)
                .map_err(storage_err)?;

            if is_folder {
                let prefix = format!("{old_key}/");
                let mut to_move: Vec<(String, Vec<u8>)> = Vec::new();
                for entry in table.iter().map_err(storage_err)? {
                    let (k, v) = entry.map_err(storage_err)?;
                    let ks = k.value();
                    if ks == old_key || ks.starts_with(&prefix) {
                        to_move.push((ks.to_string(), v.value().to_vec()));
                    }
                }
                for (ks, bytes) in to_move {
                    table.remove(ks.as_str()).map_err(storage_err)?;
                    let target = if ks == old_key {
                        new_key.clone()
                    } else {
                        format!("{new_key}/{}", &ks[prefix.len()..])
                    };
                    let bytes =
                        rewrite_manual_order_prefix(&bytes, &prefix, &new_key).unwrap_or(bytes);
                    table
                        .insert(target.as_str(), bytes.as_slice())
                        .map_err(storage_err)?;
                }
            }

            let (old_parent, _) = split_parent_child(&old_key);
            let (new_parent, _) = split_parent_child(&new_key);
            if old_parent == new_parent {
                update_parent_manual_order(&mut table, old_parent, |order| {
                    replace_in_manual_order(order, &old_key, &new_key)
                })?;
            } else {
                update_parent_manual_order(&mut table, old_parent, |order| {
                    remove_from_manual_order(order, &old_key)
                })?;
                update_parent_manual_order(&mut table, new_parent, |order| {
                    append_to_manual_order(order, &new_key)
                })?;
            }
        }
        write_txn.commit().map_err(storage_err)?;
        Ok(())
    }

    /// Remove deleted folder keys and prune the deleted item from its parent's `manual_order`.
    pub fn prune_deleted_folder_view_entry(
        &self,
        rel_path: &str,
        is_folder: bool,
    ) -> Result<(), WorkspaceDbError> {
        let key = normalize_folder_path(rel_path);
        if key.is_empty() {
            return Ok(());
        }
        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        {
            let mut table = write_txn
                .open_table(FOLDER_VIEW_STATE_TABLE)
                .map_err(storage_err)?;
            if is_folder {
                let prefix = format!("{key}/");
                let mut to_remove = Vec::new();
                for entry in table.iter().map_err(storage_err)? {
                    let (k, _) = entry.map_err(storage_err)?;
                    let ks = k.value();
                    if ks == key || ks.starts_with(&prefix) {
                        to_remove.push(ks.to_string());
                    }
                }
                for ks in to_remove {
                    table.remove(ks.as_str()).map_err(storage_err)?;
                }
            }
            let (parent, _) = split_parent_child(&key);
            update_parent_manual_order(&mut table, parent, |order| {
                remove_from_manual_order(order, &key)
            })?;
        }
        write_txn.commit().map_err(storage_err)?;
        Ok(())
    }

    /// Insert a duplicated sibling immediately after `src_rel` when the parent folder tracks `manual_order`.
    pub fn insert_duplicate_in_folder_view(
        &self,
        src_rel: &str,
        dst_rel: &str,
    ) -> Result<(), WorkspaceDbError> {
        let src_key = normalize_folder_path(src_rel);
        let dst_key = normalize_folder_path(dst_rel);
        let (src_parent, _) = split_parent_child(&src_key);
        let (dst_parent, _) = split_parent_child(&dst_key);
        if src_parent != dst_parent || dst_key.is_empty() {
            return Ok(());
        }
        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        {
            let mut table = write_txn
                .open_table(FOLDER_VIEW_STATE_TABLE)
                .map_err(storage_err)?;
            update_parent_manual_order(&mut table, dst_parent, |order| {
                if order.iter().any(|entry| entry == &dst_key) {
                    return false;
                }
                if let Some(pos) = order.iter().position(|entry| entry == &src_key) {
                    order.insert(pos + 1, dst_key.clone());
                } else {
                    order.push(dst_key.clone());
                }
                true
            })?;
        }
        write_txn.commit().map_err(storage_err)?;
        Ok(())
    }
}

#[cfg(test)]
#[path = "folder_view_tests.rs"]
mod tests;
