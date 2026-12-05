//! Capture, listing, pending marks, and retention over the recovery tables.

use redb::ReadableTable;

use super::super::{WorkspaceDb, WorkspaceDbError};
use super::codec::*;
use super::*;

impl WorkspaceDb {
    /// Record one version, throttled and deduplicated, in a single
    /// transaction: the index read, the identical-content check, and the row
    /// write all see the same snapshot, so two racing saves cannot drift.
    /// Returns the timestamp the version was stored under, or `None` when the
    /// capture was skipped (identical content or inside the window unless
    /// `force`).
    pub fn capture_version(
        &self,
        path: &str,
        content: &str,
        reason: &str,
        now: u64,
        force: bool,
    ) -> Result<Option<u64>, WorkspaceDbError> {
        if !is_recovery_text_leaf(path) {
            return Ok(None);
        }
        enum Outcome {
            Skip,
            Record(u64),
        }
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        // Autosave pays this commit; fsync per save would double the note's
        // own sync_data. Eventual still reaches disk before a process restart.
        txn.set_durability(redb::Durability::Eventual);
        let outcome = {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let mut pending = txn
                .open_table(FILE_RECOVERY_PENDING)
                .map_err(storage_error)?;

            let index_value = read_index(&index, path)?;
            let (latest_ts, latest_size) = (index_value.latest_ts, index_value.latest_size);

            let mut prev_body: Option<String> = None;
            let identical = latest_ts != 0 && content.len() as u32 == latest_size && {
                let body = read_body(&rows, path, latest_ts)?;
                prev_body = Some(body.clone());
                body == content
            };
            if identical {
                pending.remove(path).map_err(storage_error)?;
                Outcome::Skip
            } else if !force
                && latest_ts != 0
                && now.saturating_sub(latest_ts) < RECOVERY_INTERVAL_MS
            {
                pending.insert(path, now).map_err(storage_error)?;
                Outcome::Skip
            } else {
                let mut timestamp = now;
                while rows
                    .get(version_key(path, timestamp).as_str())
                    .map_err(storage_error)?
                    .is_some()
                {
                    timestamp += 1;
                }
                let stats = if latest_ts == 0 {
                    (0, 0, false)
                } else {
                    let prev = match prev_body {
                        Some(body) => body,
                        None => read_body(&rows, path, latest_ts)?,
                    };
                    if prev.len() <= RECOVERY_DIFF_LIMIT && content.len() <= RECOVERY_DIFF_LIMIT {
                        let (added, removed) = line_counts(&prev, content);
                        (added, removed, true)
                    } else {
                        (0, 0, false)
                    }
                };
                write_version(
                    &mut rows,
                    &mut index,
                    &mut by_ts,
                    &mut pending,
                    path,
                    timestamp,
                    latest_ts,
                    content,
                    reason_code(reason),
                    stats,
                )?;
                Outcome::Record(timestamp)
            }
        };
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(match outcome {
            Outcome::Record(timestamp) => Some(timestamp),
            Outcome::Skip => None,
        })
    }

    /// Capture the content of text leaves removed by a delete, in one transaction:
    /// a folder delete must not pay a durable commit per file.
    pub fn record_deleted_files(&self, files: &[(String, String)]) -> Result<(), WorkspaceDbError> {
        let leaf_files: Vec<&(String, String)> = files
            .iter()
            .filter(|(path, _)| is_recovery_text_leaf(path))
            .collect();
        if leaf_files.is_empty() {
            return Ok(());
        }
        let now = crate::commands::recovery::now_ms();
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        txn.set_durability(redb::Durability::Eventual);
        {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let mut pending = txn
                .open_table(FILE_RECOVERY_PENDING)
                .map_err(storage_error)?;
            for (path, content) in leaf_files {
                let value = read_index(&index, path)?;
                let stats = if value.latest_ts == 0 {
                    (0, 0, false)
                } else {
                    let prev = read_body(&rows, path, value.latest_ts)?;
                    if prev.len() <= RECOVERY_DIFF_LIMIT && content.len() <= RECOVERY_DIFF_LIMIT {
                        let (added, removed) = line_counts(&prev, content);
                        (added, removed, true)
                    } else {
                        (0, 0, false)
                    }
                };
                let mut timestamp = now;
                while rows
                    .get(version_key(path, timestamp).as_str())
                    .map_err(storage_error)?
                    .is_some()
                {
                    timestamp += 1;
                }
                write_version(
                    &mut rows,
                    &mut index,
                    &mut by_ts,
                    &mut pending,
                    path,
                    timestamp,
                    value.latest_ts,
                    content,
                    CODE_DELETED,
                    stats,
                )?;
            }
        }
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))
    }

    /// Every timeline version for one note, newest first. Decodes 31-byte row
    /// headers; bodies stay on disk.
    pub fn list_recovery_versions(
        &self,
        path: &str,
    ) -> Result<Vec<RecoveryVersion>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let prefix = format!("{path}:");
        let mut list = Vec::new();
        for entry in table
            .range(prefix.as_str()..)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            let (key, value) =
                entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            if !key.value().starts_with(&prefix) {
                break;
            }
            let header = decode_row_header(value.value())?;
            list.push(version_from_key_and_header(key.value(), &header));
        }
        list.sort_by_key(|entry| std::cmp::Reverse(entry.timestamp));
        Ok(list)
    }

    pub fn get_recovery_version(
        &self,
        path: &str,
        timestamp: u64,
    ) -> Result<Option<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        match table
            .get(version_key(path, timestamp).as_str())
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            Some(value) => Ok(Some(decode_row_body(value.value())?)),
            None => Ok(None),
        }
    }

    /// Every note with at least one timeline version, from the per-note index
    /// keys: one key per note, so payload rows never get visited.
    pub fn list_recovery_files(&self) -> Result<Vec<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_INDEX)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut paths = Vec::new();
        for entry in table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            let (key, _) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            paths.push(key.value().to_string());
        }
        Ok(paths)
    }

    /// Notes waiting on the throttle window, queued oldest-first by key.
    /// Read-only: a mark disappears only when its capture commits, so a
    /// failed flush keeps the work for the next open.
    pub fn pending_paths(&self) -> Result<Vec<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let pending = read_txn
            .open_table(FILE_RECOVERY_PENDING)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut paths = Vec::new();
        for entry in pending
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        {
            let (key, _) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            paths.push(key.value().to_string());
        }
        Ok(paths)
    }

    /// Decode every stored recovery snapshot as `(vault_relative_path, utf8_content)`.
    ///
    /// Fails closed with a storage error if the recovery table cannot be opened
    /// or iterated, while skipping individual corrupt or non-UTF-8 rows.
    pub fn all_recovery_contents(&self) -> Result<Vec<(String, String)>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(FILE_RECOVERY_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut out = Vec::new();
        for entry in table.iter().map_err(storage_error)? {
            let (key, value) = entry.map_err(storage_error)?;
            let raw_key = key.value();
            let raw_val = value.value();
            let path = split_version_key(raw_key)
                .map(|(p, _)| p)
                .unwrap_or(raw_key);
            if let Err(error) = decode_row_header(raw_val) {
                tracing::warn!(key = %raw_key, %error, "skipping malformed recovery row");
                continue;
            }
            match decode_row_body(raw_val) {
                Ok(content) => out.push((path.to_string(), content)),
                Err(error) => {
                    tracing::warn!(key = %raw_key, %error, "skipping non-utf8 recovery row");
                }
            }
        }
        Ok(out)
    }

    /// Reclaim versions older than the cutoff via the age index.
    pub fn purge_expired_versions(&self, max_age_secs: u64) -> Result<usize, WorkspaceDbError> {
        let cutoff =
            crate::commands::recovery::now_ms().saturating_sub(max_age_secs.saturating_mul(1000));
        let upper = ts_index_key(cutoff.saturating_add(1), "");
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        txn.set_durability(redb::Durability::Eventual);
        let mut count = 0;
        {
            let mut rows = txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?;
            let mut index = txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?;
            let mut by_ts = txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?;
            let mut expired: Vec<(u64, String)> = Vec::new();
            for entry in by_ts.range(..upper.as_str()).map_err(storage_error)? {
                let (key, _) = entry.map_err(storage_error)?;
                let raw = key.value();
                let timestamp: u64 = raw[..19].parse().map_err(|error| {
                    WorkspaceDbError::Storage(format!("bad recovery age key: {error}"))
                })?;
                expired.push((timestamp, raw[19..].to_string()));
            }
            for (timestamp, path) in &expired {
                rows.remove(version_key(path, *timestamp).as_str())
                    .map_err(storage_error)?;
                by_ts
                    .remove(ts_index_key(*timestamp, path).as_str())
                    .map_err(storage_error)?;
                count += 1;
            }
            // Reset indexes for paths whose rows were reclaimed.
            let mut touched: Vec<String> = expired.iter().map(|(_, path)| path.clone()).collect();
            touched.sort();
            touched.dedup();
            for path in touched {
                let prefix = format!("{path}:");
                let mut latest_ts = 0u64;
                let mut latest_size = 0u32;
                let mut remaining = 0u32;
                for entry in rows.range(prefix.as_str()..).map_err(storage_error)? {
                    let (key, value) = entry.map_err(storage_error)?;
                    if !key.value().starts_with(&prefix) {
                        break;
                    }
                    let header = decode_row_header(value.value())?;
                    remaining += 1;
                    if header.timestamp > latest_ts {
                        latest_ts = header.timestamp;
                        latest_size = header.body_len;
                    }
                }
                if remaining == 0 {
                    index.remove(path.as_str()).map_err(storage_error)?;
                } else {
                    index
                        .insert(
                            path.as_str(),
                            encode_index(&RecoveryIndex {
                                latest_ts,
                                latest_size,
                            })
                            .as_slice(),
                        )
                        .map_err(storage_error)?;
                }
            }
        }
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(count)
    }
}
