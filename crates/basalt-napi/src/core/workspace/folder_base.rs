//! Per-folder `folder base` persistence in `WorkspaceDb` (ADR-0121).
//!
//! One row per customized folder keyed by normalized canonical folder path
//! (empty string `""` for vault root `folder://`), storing optional
//! `view_type`, `sort`, `folders_first`, and `manual_order` (immediate child
//! names).

use std::collections::{HashMap, HashSet};

use basalt_bases::{normalize_folder_path, FolderBaseSort, FolderBaseState};
use redb::ReadableTable;
use serde::{Deserialize, Deserializer};

use super::{WorkspaceDb, WorkspaceDbError, FOLDER_BASE_STATE_TABLE};

fn deserialize_some<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

/// Field-level patch for a `folder base` state row.
///
/// Missing fields stay unchanged; explicit `null` clears that field.
#[derive(Clone, Debug, Default, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct FolderBaseStatePatch {
    pub path: String,
    #[ts(optional)]
    #[serde(default, deserialize_with = "deserialize_some")]
    pub view_type: Option<Option<String>>,
    #[ts(optional)]
    #[serde(default, deserialize_with = "deserialize_some")]
    pub sort: Option<Option<Vec<FolderBaseSort>>>,
    #[ts(optional)]
    #[serde(default, deserialize_with = "deserialize_some")]
    pub folders_first: Option<Option<bool>>,
    #[ts(optional)]
    #[serde(default, deserialize_with = "deserialize_some")]
    pub manual_order: Option<Option<Vec<String>>>,
}

impl FolderBaseStatePatch {
    fn apply(&self, state: &mut FolderBaseState) {
        if let Some(view_type) = &self.view_type {
            state.view_type = view_type.clone();
        }
        if let Some(sort) = &self.sort {
            state.sort = sort.clone();
        }
        if let Some(folders_first) = &self.folders_first {
            state.folders_first = *folders_first;
        }
        if let Some(manual_order) = &self.manual_order {
            state.manual_order = manual_order.as_ref().map(|items| dedup_child_names(items));
        }
    }
}

fn dedup_child_names(items: &[String]) -> Vec<String> {
    let mut seen = HashSet::with_capacity(items.len());
    let mut out = Vec::with_capacity(items.len());
    for raw in items {
        let name = raw
            .replace('\\', "/")
            .rsplit('/')
            .next()
            .unwrap_or("")
            .trim()
            .to_string();
        if !name.is_empty() && name != "." && name != ".." && seen.insert(name.clone()) {
            out.push(name);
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
) -> Result<Option<FolderBaseState>, WorkspaceDbError> {
    let Some(entry) = table
        .get(key)
        .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
    else {
        return Ok(None);
    };
    match serde_json::from_slice::<FolderBaseState>(entry.value()) {
        Ok(state) => Ok(Some(state)),
        Err(error) => {
            tracing::warn!(key = %key, %error, "malformed folder_base state in WorkspaceDb; ignoring");
            Ok(None)
        }
    }
}

fn write_or_delete_state(
    table: &mut redb::Table<&'static str, &'static [u8]>,
    key: &str,
    state: &FolderBaseState,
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
    let Some(order) = state.manual_order.as_mut() else {
        return Ok(());
    };
    if transform(order) {
        write_or_delete_state(table, parent_key, &state)?;
    }
    Ok(())
}

fn replace_in_manual_order(order: &mut Vec<String>, old_name: &str, new_name: &str) -> bool {
    let mut changed = false;
    for entry in order.iter_mut() {
        if entry == old_name {
            *entry = new_name.to_string();
            changed = true;
        }
    }
    if changed {
        let deduped = dedup_child_names(order);
        *order = deduped;
    }
    changed
}

fn remove_from_manual_order(order: &mut Vec<String>, name: &str) -> bool {
    let prev_len = order.len();
    order.retain(|entry| entry != name);
    order.len() != prev_len
}

fn append_to_manual_order(order: &mut Vec<String>, name: &str) -> bool {
    if order.iter().any(|entry| entry == name) {
        return false;
    }
    order.push(name.to_string());
    true
}

fn storage_err<E: std::fmt::Display>(error: E) -> WorkspaceDbError {
    WorkspaceDbError::Storage(error.to_string())
}

impl WorkspaceDb {
    /// Load saved `folder base` state for `folder_path` (`""` for vault root).
    pub fn get_folder_base_state(
        &self,
        folder_path: &str,
    ) -> Result<Option<FolderBaseState>, WorkspaceDbError> {
        let key = normalize_folder_path(folder_path);
        let read_txn = self.db.begin_read().map_err(storage_err)?;
        let table = read_txn
            .open_table(FOLDER_BASE_STATE_TABLE)
            .map_err(storage_err)?;
        read_state_from_table(&table, &key)
    }

    /// Load saved `folder base` states for all immediate subfolders of `parent_folder`.
    pub fn load_subfolder_base_states(
        &self,
        parent_folder: &str,
    ) -> Result<HashMap<String, FolderBaseState>, WorkspaceDbError> {
        let parent = normalize_folder_path(parent_folder);
        let prefix = if parent.is_empty() {
            String::new()
        } else {
            format!("{parent}/")
        };
        let read_txn = self.db.begin_read().map_err(storage_err)?;
        let table = read_txn
            .open_table(FOLDER_BASE_STATE_TABLE)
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
            match serde_json::from_slice::<FolderBaseState>(value.value()) {
                Ok(state) => {
                    out.insert(key_str.to_string(), state);
                }
                Err(error) => {
                    tracing::warn!(
                        key = %key_str,
                        %error,
                        "malformed subfolder folder_base state in WorkspaceDb; ignoring"
                    );
                }
            }
        }
        Ok(out)
    }

    /// Merge a field patch into a folder's `WorkspaceDb` row and return the resulting state.
    pub fn patch_folder_base_state(
        &self,
        patch: &FolderBaseStatePatch,
    ) -> Result<FolderBaseState, WorkspaceDbError> {
        let key = normalize_folder_path(&patch.path);
        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        let state = {
            let mut table = write_txn
                .open_table(FOLDER_BASE_STATE_TABLE)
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
    pub fn reset_folder_base_state(&self, folder_path: &str) -> Result<bool, WorkspaceDbError> {
        let key = normalize_folder_path(folder_path);
        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        let existed = {
            let mut table = write_txn
                .open_table(FOLDER_BASE_STATE_TABLE)
                .map_err(storage_err)?;
            let existed = table.remove(key.as_str()).map_err(storage_err)?.is_some();
            existed
        };
        write_txn.commit().map_err(storage_err)?;
        Ok(existed)
    }

    /// Migrate `WorkspaceDb` folder keys and parent `manual_order` entries after an in-app rename/move.
    pub fn migrate_folder_base_move(
        &self,
        old_rel: &str,
        new_rel: &str,
        is_dir: bool,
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
                .open_table(FOLDER_BASE_STATE_TABLE)
                .map_err(storage_err)?;

            if is_dir {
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
                    table
                        .insert(target.as_str(), bytes.as_slice())
                        .map_err(storage_err)?;
                }
            }

            let (old_parent, old_name) = split_parent_child(&old_key);
            let (new_parent, new_name) = split_parent_child(&new_key);
            if old_parent == new_parent {
                update_parent_manual_order(&mut table, old_parent, |order| {
                    replace_in_manual_order(order, old_name, new_name)
                })?;
            } else {
                update_parent_manual_order(&mut table, old_parent, |order| {
                    remove_from_manual_order(order, old_name)
                })?;
                update_parent_manual_order(&mut table, new_parent, |order| {
                    append_to_manual_order(order, new_name)
                })?;
            }
        }
        write_txn.commit().map_err(storage_err)?;
        Ok(())
    }

    /// Remove deleted folder keys and prune the deleted item from its parent's `manual_order`.
    pub fn prune_deleted_folder_base_entry(
        &self,
        rel_path: &str,
        is_dir: bool,
    ) -> Result<(), WorkspaceDbError> {
        let key = normalize_folder_path(rel_path);
        if key.is_empty() {
            return Ok(());
        }
        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        {
            let mut table = write_txn
                .open_table(FOLDER_BASE_STATE_TABLE)
                .map_err(storage_err)?;
            if is_dir {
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
            let (parent, child_name) = split_parent_child(&key);
            update_parent_manual_order(&mut table, parent, |order| {
                remove_from_manual_order(order, child_name)
            })?;
        }
        write_txn.commit().map_err(storage_err)?;
        Ok(())
    }

    /// Insert a duplicated sibling immediately after `src_rel` when the parent folder tracks `manual_order`.
    pub fn insert_duplicate_in_folder_base(
        &self,
        src_rel: &str,
        dst_rel: &str,
    ) -> Result<(), WorkspaceDbError> {
        let src_key = normalize_folder_path(src_rel);
        let dst_key = normalize_folder_path(dst_rel);
        let (src_parent, src_name) = split_parent_child(&src_key);
        let (dst_parent, dst_name) = split_parent_child(&dst_key);
        if src_parent != dst_parent || dst_name.is_empty() {
            return Ok(());
        }
        let mut write_txn = self.db.begin_write().map_err(storage_err)?;
        write_txn.set_durability(redb::Durability::Immediate);
        {
            let mut table = write_txn
                .open_table(FOLDER_BASE_STATE_TABLE)
                .map_err(storage_err)?;
            update_parent_manual_order(&mut table, dst_parent, |order| {
                if order.iter().any(|entry| entry == dst_name) {
                    return false;
                }
                if let Some(pos) = order.iter().position(|entry| entry == src_name) {
                    order.insert(pos + 1, dst_name.to_string());
                } else {
                    order.push(dst_name.to_string());
                }
                true
            })?;
        }
        write_txn.commit().map_err(storage_err)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_bases::FolderSortDirection;
    use std::path::Path;

    fn open(dir: &Path) -> WorkspaceDb {
        WorkspaceDb::open_or_create(&dir.join("workspace.redb")).expect("open workspace db")
    }

    #[test]
    fn patch_roundtrip_normalizes_root_and_clears_null_fields() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = open(dir.path());

        let patch: FolderBaseStatePatch = serde_json::from_value(serde_json::json!({
            "path": "folder://",
            "view_type": "list",
            "sort": [{ "property": "manual", "direction": "asc" }],
            "folders_first": false,
            "manual_order": ["Sub", "alpha.md", "Sub"],
        }))
        .expect("patch");
        let saved = db.patch_folder_base_state(&patch).expect("save root");
        assert_eq!(saved.view_type.as_deref(), Some("list"));
        assert_eq!(saved.folders_first, Some(false));
        assert_eq!(
            saved.manual_order.as_deref(),
            Some(&["Sub".to_string(), "alpha.md".to_string()][..])
        );
        assert_eq!(
            saved.sort.as_deref(),
            Some(&[FolderBaseSort {
                property: "manual".to_string(),
                direction: FolderSortDirection::Asc,
            }][..])
        );

        let loaded = db
            .get_folder_base_state("")
            .expect("get root")
            .expect("present");
        assert_eq!(loaded, saved);

        // Partial patch keeps untouched fields and clears explicit null.
        let partial: FolderBaseStatePatch = serde_json::from_value(serde_json::json!({
            "path": "/",
            "folders_first": null,
        }))
        .expect("partial");
        let updated = db.patch_folder_base_state(&partial).expect("patch");
        assert_eq!(updated.folders_first, None);
        assert_eq!(updated.view_type.as_deref(), Some("list"));

        assert!(db.reset_folder_base_state("folder://").expect("reset"));
        assert_eq!(db.get_folder_base_state("").expect("after reset"), None);
    }

    #[test]
    fn migrate_move_updates_folder_keys_descendants_and_parent_manual_order() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = open(dir.path());

        db.patch_folder_base_state(&FolderBaseStatePatch {
            path: "".to_string(),
            manual_order: Some(Some(vec!["Projects".to_string(), "readme.md".to_string()])),
            ..Default::default()
        })
        .unwrap();
        db.patch_folder_base_state(&FolderBaseStatePatch {
            path: "Projects".to_string(),
            view_type: Some(Some("list".to_string())),
            manual_order: Some(Some(vec!["Sub".to_string(), "note.md".to_string()])),
            ..Default::default()
        })
        .unwrap();
        db.patch_folder_base_state(&FolderBaseStatePatch {
            path: "Projects/Sub".to_string(),
            manual_order: Some(Some(vec!["deep.md".to_string()])),
            ..Default::default()
        })
        .unwrap();

        // In-place rename of folder `Projects` -> `Work`
        db.migrate_folder_base_move("Projects", "Work", true)
            .expect("rename folder");

        assert_eq!(db.get_folder_base_state("Projects").unwrap(), None);
        assert_eq!(db.get_folder_base_state("Projects/Sub").unwrap(), None);
        assert_eq!(
            db.get_folder_base_state("Work")
                .unwrap()
                .unwrap()
                .view_type
                .as_deref(),
            Some("list")
        );
        assert_eq!(
            db.get_folder_base_state("Work/Sub")
                .unwrap()
                .unwrap()
                .manual_order
                .as_deref(),
            Some(&["deep.md".to_string()][..])
        );
        assert_eq!(
            db.get_folder_base_state("")
                .unwrap()
                .unwrap()
                .manual_order
                .as_deref(),
            Some(&["Work".to_string(), "readme.md".to_string()][..])
        );

        // In-place rename of child note `Work/note.md` -> `Work/renamed.md`
        db.migrate_folder_base_move("Work/note.md", "Work/renamed.md", false)
            .expect("rename note");
        assert_eq!(
            db.get_folder_base_state("Work")
                .unwrap()
                .unwrap()
                .manual_order
                .as_deref(),
            Some(&["Sub".to_string(), "renamed.md".to_string()][..])
        );

        // Cross-folder move `Work/renamed.md` -> `Work/Sub/renamed.md`
        db.migrate_folder_base_move("Work/renamed.md", "Work/Sub/renamed.md", false)
            .expect("move note");
        assert_eq!(
            db.get_folder_base_state("Work")
                .unwrap()
                .unwrap()
                .manual_order
                .as_deref(),
            Some(&["Sub".to_string()][..])
        );
        assert_eq!(
            db.get_folder_base_state("Work/Sub")
                .unwrap()
                .unwrap()
                .manual_order
                .as_deref(),
            Some(&["deep.md".to_string(), "renamed.md".to_string()][..])
        );
    }

    #[test]
    fn load_subfolder_base_states_returns_only_immediate_subfolders() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = open(dir.path());

        for path in ["", "a", "a/b", "a/c", "a/b/deep", "other"] {
            db.patch_folder_base_state(&FolderBaseStatePatch {
                path: path.to_string(),
                view_type: Some(Some("cards".to_string())),
                ..Default::default()
            })
            .unwrap();
        }

        let root_subs = db.load_subfolder_base_states("").unwrap();
        let mut root_keys: Vec<_> = root_subs.keys().cloned().collect();
        root_keys.sort();
        assert_eq!(root_keys, vec!["a", "other"]);

        let a_subs = db.load_subfolder_base_states("a").unwrap();
        let mut a_keys: Vec<_> = a_subs.keys().cloned().collect();
        a_keys.sort();
        assert_eq!(a_keys, vec!["a/b", "a/c"]);
    }
}
