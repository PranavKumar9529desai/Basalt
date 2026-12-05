//! Atomic key migration across all four file recovery tables on rename/move.

use std::collections::{BTreeMap, BTreeSet};

use redb::ReadableTable;

use super::super::{WorkspaceDb, WorkspaceDbError};
use super::codec::*;
use super::*;

fn normalize_rel(path: &str) -> String {
    path.replace('\\', "/").trim_matches('/').to_string()
}

fn normalize_rules(renames: &[(String, String)]) -> Vec<(String, String)> {
    let mut dedup: BTreeMap<String, String> = BTreeMap::new();
    for (old_raw, new_raw) in renames {
        let old = normalize_rel(old_raw);
        let new = normalize_rel(new_raw);
        if !old.is_empty() && !new.is_empty() && old != new {
            dedup.insert(old, new);
        }
    }
    let mut rules: Vec<(String, String)> = dedup.into_iter().collect();
    // Longer (more specific) source prefixes win over ancestor folder prefixes.
    rules.sort_by(|a, b| b.0.len().cmp(&a.0.len()).then_with(|| a.0.cmp(&b.0)));
    rules
}

fn map_path(path: &str, rules: &[(String, String)]) -> Option<String> {
    for (old, new) in rules {
        if path == old {
            return Some(new.clone());
        }
        if let Some(rest) = path
            .strip_prefix(old.as_str())
            .and_then(|s| s.strip_prefix('/'))
        {
            return Some(format!("{new}/{rest}"));
        }
    }
    None
}

fn collect_rows_for_rule(
    rows: &redb::Table<'_, &str, &[u8]>,
    old: &str,
    rules: &[(String, String)],
    moved: &mut BTreeMap<(String, u64), (String, Vec<u8>)>,
) -> Result<(), WorkspaceDbError> {
    let exact_prefix = format!("{old}:");
    for entry in rows.range(exact_prefix.as_str()..).map_err(storage_error)? {
        let (key, value) = entry.map_err(storage_error)?;
        let key_str = key.value();
        if !key_str.starts_with(&exact_prefix) {
            break;
        }
        if let Some((key_path, key_ts)) = split_version_key(key_str) {
            if key_path == old {
                if let Some(new_path) = map_path(key_path, rules) {
                    moved.insert(
                        (key_path.to_string(), key_ts),
                        (new_path, value.value().to_vec()),
                    );
                }
            }
        }
    }

    let dir_prefix = format!("{old}/");
    for entry in rows.range(dir_prefix.as_str()..).map_err(storage_error)? {
        let (key, value) = entry.map_err(storage_error)?;
        let key_str = key.value();
        if !key_str.starts_with(&dir_prefix) {
            break;
        }
        if let Some((key_path, key_ts)) = split_version_key(key_str) {
            if key_path.starts_with(&dir_prefix) {
                if let Some(new_path) = map_path(key_path, rules) {
                    moved.insert(
                        (key_path.to_string(), key_ts),
                        (new_path, value.value().to_vec()),
                    );
                }
            }
        }
    }
    Ok(())
}

fn collect_index_keys_for_rule(
    index: &redb::Table<'_, &str, &[u8]>,
    old: &str,
    removed: &mut BTreeSet<String>,
) -> Result<(), WorkspaceDbError> {
    if index.get(old).map_err(storage_error)?.is_some() {
        removed.insert(old.to_string());
    }
    let dir_prefix = format!("{old}/");
    for entry in index.range(dir_prefix.as_str()..).map_err(storage_error)? {
        let (key, _) = entry.map_err(storage_error)?;
        let key_str = key.value();
        if !key_str.starts_with(&dir_prefix) {
            break;
        }
        removed.insert(key_str.to_string());
    }
    Ok(())
}

fn collect_pending_for_rule(
    pending: &redb::Table<'_, &str, u64>,
    old: &str,
    rules: &[(String, String)],
    moved: &mut BTreeMap<String, (String, u64)>,
) -> Result<(), WorkspaceDbError> {
    if let Some(value) = pending.get(old).map_err(storage_error)? {
        if let Some(new_path) = map_path(old, rules) {
            moved.insert(old.to_string(), (new_path, value.value()));
        }
    }
    let dir_prefix = format!("{old}/");
    for entry in pending
        .range(dir_prefix.as_str()..)
        .map_err(storage_error)?
    {
        let (key, value) = entry.map_err(storage_error)?;
        let key_str = key.value();
        if !key_str.starts_with(&dir_prefix) {
            break;
        }
        if let Some(new_path) = map_path(key_str, rules) {
            moved.insert(key_str.to_string(), (new_path, value.value()));
        }
    }
    Ok(())
}

fn recompute_index_for_path(
    rows: &redb::Table<'_, &str, &[u8]>,
    index: &mut redb::Table<'_, &str, &[u8]>,
    path: &str,
) -> Result<(), WorkspaceDbError> {
    let prefix = format!("{path}:");
    let mut latest_ts = 0u64;
    let mut latest_size = 0u32;
    let mut remaining = 0usize;
    for entry in rows.range(prefix.as_str()..).map_err(storage_error)? {
        let (key, value) = entry.map_err(storage_error)?;
        let key_str = key.value();
        if !key_str.starts_with(&prefix) {
            break;
        }
        if split_version_key(key_str).is_none_or(|(key_path, _)| key_path != path) {
            continue;
        }
        let header = decode_row_header(value.value())?;
        remaining += 1;
        let row_ts = split_version_key(key_str)
            .map(|(_, ts)| ts)
            .unwrap_or(header.timestamp);
        if row_ts >= latest_ts {
            latest_ts = row_ts;
            latest_size = header.body_len;
        }
    }
    if remaining == 0 {
        index.remove(path).map_err(storage_error)?;
    } else {
        index
            .insert(
                path,
                encode_index(&RecoveryIndex {
                    latest_ts,
                    latest_size,
                })
                .as_slice(),
            )
            .map_err(storage_error)?;
    }
    Ok(())
}

impl WorkspaceDb {
    /// Atomically migrate recovery snapshots, per-note index, age index, and
    /// pending marks for renamed files or moved/renamed folder prefixes inside
    /// a single `redb` write transaction.
    ///
    /// Destination key collisions merge timelines cleanly, bumping identical
    /// timestamps by `+1ms` while updating the embedded binary row header and
    /// recomputing `{ latest_ts, latest_size }`. Returns the number of migrated
    /// snapshot rows.
    pub fn migrate_recovery_paths(
        &self,
        renames: &[(String, String)],
    ) -> Result<usize, WorkspaceDbError> {
        let rules = normalize_rules(renames);
        if rules.is_empty() {
            return Ok(0);
        }

        let mut txn = self.db.begin_write().map_err(storage_error)?;
        txn.set_durability(redb::Durability::Immediate);
        let migrated_rows = {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let mut pending = txn
                .open_table(FILE_RECOVERY_PENDING)
                .map_err(storage_error)?;

            let mut moved_rows: BTreeMap<(String, u64), (String, Vec<u8>)> = BTreeMap::new();
            let mut removed_index_paths: BTreeSet<String> = BTreeSet::new();
            let mut moved_pending: BTreeMap<String, (String, u64)> = BTreeMap::new();

            for (old, _) in &rules {
                collect_rows_for_rule(&rows, old, &rules, &mut moved_rows)?;
                collect_index_keys_for_rule(&index, old, &mut removed_index_paths)?;
                collect_pending_for_rule(&pending, old, &rules, &mut moved_pending)?;
            }

            if moved_rows.is_empty() && removed_index_paths.is_empty() && moved_pending.is_empty() {
                return Ok(0);
            }

            for ((old_path, key_ts), (_, raw_bytes)) in &moved_rows {
                rows.remove(version_key(old_path, *key_ts).as_str())
                    .map_err(storage_error)?;
                by_ts
                    .remove(ts_index_key(*key_ts, old_path).as_str())
                    .map_err(storage_error)?;
                if let Ok(header) = decode_row_header(raw_bytes) {
                    if header.timestamp != *key_ts {
                        by_ts
                            .remove(ts_index_key(header.timestamp, old_path).as_str())
                            .map_err(storage_error)?;
                    }
                }
            }
            for old_path in &removed_index_paths {
                index.remove(old_path.as_str()).map_err(storage_error)?;
            }
            for old_path in moved_pending.keys() {
                pending.remove(old_path.as_str()).map_err(storage_error)?;
            }

            let mut to_insert: Vec<(String, u64, Vec<u8>)> = moved_rows
                .into_iter()
                .map(|((_, old_ts), (new_path, raw_bytes))| (new_path, old_ts, raw_bytes))
                .collect();
            to_insert.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));

            let mut touched_destinations: BTreeSet<String> = BTreeSet::new();
            let mut count = 0usize;
            for (new_path, old_ts, mut raw_bytes) in to_insert {
                let mut new_ts = old_ts;
                while rows
                    .get(version_key(&new_path, new_ts).as_str())
                    .map_err(storage_error)?
                    .is_some()
                {
                    new_ts = new_ts.checked_add(1).ok_or_else(|| {
                        WorkspaceDbError::Storage("recovery timestamp overflow".to_string())
                    })?;
                }
                rewrite_row_timestamp(&mut raw_bytes, new_ts);
                rows.insert(
                    version_key(&new_path, new_ts).as_str(),
                    raw_bytes.as_slice(),
                )
                .map_err(storage_error)?;
                by_ts
                    .insert(ts_index_key(new_ts, &new_path).as_str(), &[][..])
                    .map_err(storage_error)?;
                touched_destinations.insert(new_path);
                count += 1;
            }

            for dest in &touched_destinations {
                recompute_index_for_path(&rows, &mut index, dest)?;
            }

            for (_, (new_path, mark_ts)) in moved_pending {
                let existing = pending
                    .get(new_path.as_str())
                    .map_err(storage_error)?
                    .map(|v| v.value());
                let merged = existing.map_or(mark_ts, |prev| prev.max(mark_ts));
                pending
                    .insert(new_path.as_str(), merged)
                    .map_err(storage_error)?;
            }

            count
        };
        txn.commit().map_err(storage_error)?;
        Ok(migrated_rows)
    }
}

#[cfg(test)]
#[path = "migrate_tests.rs"]
mod tests;
