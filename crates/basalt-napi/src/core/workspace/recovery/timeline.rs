//! Capture, listing, pending marks, and retention over the recovery tables.

use redb::ReadableTable;

use super::super::{WorkspaceDb, WorkspaceDbError};
use super::codec::*;
use super::*;

/// The four recovery tables opened together for a capture write transaction.
struct RecoveryTables<'txn> {
    rows: redb::Table<'txn, &'static str, &'static [u8]>,
    index: redb::Table<'txn, &'static str, &'static [u8]>,
    by_ts: redb::Table<'txn, &'static str, &'static [u8]>,
    pending: redb::Table<'txn, &'static str, u64>,
}

impl<'txn> RecoveryTables<'txn> {
    fn open(txn: &'txn redb::WriteTransaction) -> Result<Self, WorkspaceDbError> {
        Ok(Self {
            rows: txn.open_table(FILE_RECOVERY_TABLE).map_err(storage_error)?,
            index: txn.open_table(FILE_RECOVERY_INDEX).map_err(storage_error)?,
            by_ts: txn.open_table(FILE_RECOVERY_BY_TS).map_err(storage_error)?,
            pending: txn
                .open_table(FILE_RECOVERY_PENDING)
                .map_err(storage_error)?,
        })
    }

    /// Deduplicate and throttle one capture against the transaction snapshot,
    /// recording it only when the window allows. Returns the stored timestamp.
    fn capture(
        &mut self,
        path: &str,
        content: &str,
        reason: &str,
        now: u64,
        force: bool,
        precomputed: Option<&CapturePrecompute>,
    ) -> Result<Option<u64>, WorkspaceDbError> {
        let value = read_index(&self.index, path)?;
        let latest_ts = value.latest_ts;
        if let Some(pre) = precomputed.filter(|pre| pre.latest_ts == latest_ts) {
            if pre.identical {
                self.pending.remove(path).map_err(storage_error)?;
                return Ok(None);
            }
            if !force && latest_ts != 0 && now.saturating_sub(latest_ts) < RECOVERY_INTERVAL_MS {
                self.pending.insert(path, now).map_err(storage_error)?;
                return Ok(None);
            }
            let timestamp = self.append_known(
                path,
                content,
                reason_code(reason),
                now,
                latest_ts,
                None,
                pre.stats,
            )?;
            return Ok(Some(timestamp));
        }
        let previous = if latest_ts != 0 && content.len() as u32 == value.latest_size {
            Some(read_body(&self.rows, path, latest_ts)?)
        } else {
            None
        };
        if previous.as_deref() == Some(content) {
            self.pending.remove(path).map_err(storage_error)?;
            return Ok(None);
        }
        if !force && latest_ts != 0 && now.saturating_sub(latest_ts) < RECOVERY_INTERVAL_MS {
            self.pending.insert(path, now).map_err(storage_error)?;
            return Ok(None);
        }
        let timestamp = self.append_known(
            path,
            content,
            reason_code(reason),
            now,
            latest_ts,
            previous.as_deref(),
            None,
        )?;
        Ok(Some(timestamp))
    }

    /// Append a version unconditionally (deleted captures bypass throttle/dedup).
    fn append(
        &mut self,
        path: &str,
        content: &str,
        reason: u8,
        now: u64,
        precomputed: Option<&CapturePrecompute>,
    ) -> Result<u64, WorkspaceDbError> {
        let latest_ts = read_index(&self.index, path)?.latest_ts;
        let stats = precomputed
            .filter(|pre| pre.latest_ts == latest_ts)
            .and_then(|pre| pre.stats);
        self.append_known(path, content, reason, now, latest_ts, None, stats)
    }

    #[allow(clippy::too_many_arguments)]
    fn append_known(
        &mut self,
        path: &str,
        content: &str,
        reason: u8,
        now: u64,
        latest_ts: u64,
        previous: Option<&str>,
        precomputed_stats: Option<(u32, u32, bool)>,
    ) -> Result<u64, WorkspaceDbError> {
        let stats = if latest_ts == 0 {
            (0, 0, false)
        } else if let Some(stats) = precomputed_stats {
            stats
        } else {
            let prev_owned;
            let prev = match previous {
                Some(body) => body,
                None => {
                    prev_owned = read_body(&self.rows, path, latest_ts)?;
                    prev_owned.as_str()
                }
            };
            if prev.len() <= RECOVERY_DIFF_LIMIT && content.len() <= RECOVERY_DIFF_LIMIT {
                let (added, removed) = line_counts(prev, content);
                (added, removed, true)
            } else {
                (0, 0, false)
            }
        };
        let mut timestamp = now;
        while self
            .rows
            .get(version_key(path, timestamp).as_str())
            .map_err(storage_error)?
            .is_some()
        {
            timestamp += 1;
        }
        write_version(
            &mut self.rows,
            &mut self.index,
            &mut self.by_ts,
            &mut self.pending,
            path,
            timestamp,
            latest_ts,
            content,
            reason,
            stats,
        )?;
        Ok(timestamp)
    }
}

/// Read-only precomputation for one capture item. Diff stats are computed in
/// a read transaction (and after releasing it) so the write transaction only
/// performs row inserts, never `similar::TextDiff` CPU work.
struct CapturePrecompute {
    latest_ts: u64,
    identical: bool,
    stats: Option<(u32, u32, bool)>,
}

impl WorkspaceDb {
    fn precompute_captures(
        &self,
        items: &[(&str, &str)],
    ) -> Result<Vec<CapturePrecompute>, WorkspaceDbError> {
        let mut latest = Vec::with_capacity(items.len());
        let mut previous: Vec<Option<String>> = Vec::with_capacity(items.len());
        {
            let read_txn = self
                .db
                .begin_read()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let index = read_txn
                .open_table(FILE_RECOVERY_INDEX)
                .map_err(storage_error)?;
            let rows = read_txn
                .open_table(FILE_RECOVERY_TABLE)
                .map_err(storage_error)?;
            for (path, content) in items {
                let value = match index.get(*path).map_err(storage_error)? {
                    Some(value) => decode_index(value.value())?,
                    None => RecoveryIndex {
                        latest_ts: 0,
                        latest_size: 0,
                    },
                };
                latest.push(value.latest_ts);
                let body = if value.latest_ts != 0
                    && (value.latest_size as usize == content.len()
                        || (value.latest_size as usize <= RECOVERY_DIFF_LIMIT
                            && content.len() <= RECOVERY_DIFF_LIMIT))
                {
                    let key = version_key(path, value.latest_ts);
                    let value = rows
                        .get(key.as_str())
                        .map_err(storage_error)?
                        .ok_or_else(|| {
                            WorkspaceDbError::Storage(
                                "recovery row vanished mid-read".to_string(),
                            )
                        })?;
                    Some(decode_row_body(value.value())?)
                } else {
                    None
                };
                previous.push(body);
            }
        }
        // TextDiff runs here, outside any redb transaction.
        let mut plans = Vec::with_capacity(items.len());
        for ((_, content), (latest_ts, previous)) in items.iter().zip(latest.into_iter().zip(previous)) {
            let identical = latest_ts != 0 && previous.as_deref() == Some(*content);
            let stats = if latest_ts != 0 && !identical {
                match previous.as_deref() {
                    Some(prev) if prev.len() <= RECOVERY_DIFF_LIMIT && content.len() <= RECOVERY_DIFF_LIMIT => {
                        let (added, removed) = line_counts(prev, content);
                        Some((added, removed, true))
                    }
                    _ => Some((0, 0, false)),
                }
            } else {
                None
            };
            plans.push(CapturePrecompute {
                latest_ts,
                identical,
                stats,
            });
        }
        Ok(plans)
    }
}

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
        let item = [(path, content)];
        let precomputed = self.precompute_captures(&item)?;
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        // Autosave pays this commit; fsync per save would double the note's
        // own sync_data. Eventual still reaches disk before a process restart.
        txn.set_durability(redb::Durability::Eventual);
        let outcome = RecoveryTables::open(&txn)?.capture(
            path,
            content,
            reason,
            now,
            force,
            precomputed.first(),
        )?;
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(outcome)
    }

    /// Capture recovery versions for a slice of `(path, content)` items in one
    /// write transaction. Non-leaf paths are skipped; an empty or leaf-free
    /// slice never opens the transaction. The returned vector aligns with
    /// `items` and carries each stored timestamp, or `None` when skipped.
    pub fn capture_versions_batch(
        &self,
        items: &[(&str, &str)],
        reason: &str,
        now: u64,
        force: bool,
    ) -> Result<Vec<Option<u64>>, WorkspaceDbError> {
        let mut outcomes = vec![None; items.len()];
        if !items.iter().any(|(path, _)| is_recovery_text_leaf(path)) {
            return Ok(outcomes);
        }
        let precomputed = self.precompute_captures(items)?;
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        txn.set_durability(redb::Durability::Eventual);
        {
            let mut tables = RecoveryTables::open(&txn)?;
            for ((outcome, (path, content)), pre) in
                outcomes.iter_mut().zip(items).zip(precomputed.iter())
            {
                if is_recovery_text_leaf(path) {
                    *outcome = tables.capture(path, content, reason, now, force, Some(pre))?;
                }
            }
        }
        txn.commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(outcomes)
    }

    /// Capture the content of text leaves removed by a delete, in one transaction:
    /// a folder delete must not pay a durable commit per file.
    pub fn record_deleted_files(&self, files: &[(String, String)]) -> Result<(), WorkspaceDbError> {
        if !files.iter().any(|(path, _)| is_recovery_text_leaf(path)) {
            return Ok(());
        }
        let now = crate::commands::recovery::now_ms();
        let items: Vec<(&str, &str)> = files
            .iter()
            .filter(|(path, _)| is_recovery_text_leaf(path))
            .map(|(path, content)| (path.as_str(), content.as_str()))
            .collect();
        let precomputed = self.precompute_captures(&items)?;
        let mut txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        txn.set_durability(redb::Durability::Eventual);
        {
            let mut tables = RecoveryTables::open(&txn)?;
            for ((path, content), pre) in items.iter().zip(precomputed.iter()) {
                tables.append(path, content, CODE_DELETED, now, Some(pre))?;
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
        // Probe the age index in a read transaction first: an empty/non-expired
        // store must not open a write transaction (and fsync) on every boot.
        {
            let read_txn = self
                .db
                .begin_read()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let by_ts = read_txn
                .open_table(FILE_RECOVERY_BY_TS)
                .map_err(storage_error)?;
            let has_expired = by_ts
                .range(..upper.as_str())
                .map_err(storage_error)?
                .next()
                .is_some();
            if !has_expired {
                return Ok(0);
            }
        }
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

#[cfg(test)]
mod capture_batch_tests {
    use super::*;

    const T0: u64 = 1_700_000_000_000;

    fn open() -> (tempfile::TempDir, WorkspaceDb) {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
        (dir, db)
    }

    fn batch(db: &WorkspaceDb, items: &[(&str, &str)], now: u64) -> Vec<Option<u64>> {
        db.capture_versions_batch(items, REASON_EDITED, now, false)
            .unwrap()
    }

    fn body(db: &WorkspaceDb, path: &str, timestamp: u64) -> Option<String> {
        db.get_recovery_version(path, timestamp).unwrap()
    }

    #[test]
    fn batch_capture_records_every_text_leaf_atomically() {
        let (_dir, db) = open();
        let outcomes = batch(
            &db,
            &[
                ("notes/a.md", "alpha"),
                ("notes/b.canvas", "{\"x\":1}"),
                ("img.png", "raw"),
            ],
            T0,
        );
        assert_eq!(outcomes, vec![Some(T0), Some(T0), None]);
        assert_eq!(body(&db, "notes/a.md", T0).as_deref(), Some("alpha"));
        assert_eq!(
            body(&db, "notes/b.canvas", T0).as_deref(),
            Some("{\"x\":1}")
        );
        assert_eq!(
            db.list_recovery_files().unwrap(),
            vec!["notes/a.md", "notes/b.canvas"]
        );
    }

    #[test]
    fn batch_capture_rolls_back_when_any_item_fails() {
        let (_dir, db) = open();
        {
            let txn = db.db.begin_write().unwrap();
            {
                let mut index = txn.open_table(FILE_RECOVERY_INDEX).unwrap();
                index.insert("broken.md", b"bad".as_slice()).unwrap();
            }
            txn.commit().unwrap();
        }
        let result = db.capture_versions_batch(
            &[("ok.md", "ok"), ("broken.md", "boom")],
            REASON_EDITED,
            T0,
            false,
        );
        assert!(result.is_err());
        assert!(db.list_recovery_versions("ok.md").unwrap().is_empty());
        assert_eq!(body(&db, "ok.md", T0), None);
        assert_eq!(db.list_recovery_files().unwrap(), vec!["broken.md"]);
    }

    #[test]
    fn batch_capture_keeps_dedup_and_throttle_semantics() {
        let (_dir, db) = open();
        assert_eq!(
            batch(&db, &[("a.md", "one"), ("b.md", "base")], T0),
            vec![Some(T0), Some(T0)]
        );
        assert_eq!(
            batch(
                &db,
                &[("a.md", "one"), ("b.md", "changed-in-window")],
                T0 + 1_000
            ),
            vec![None, None]
        );
        assert_eq!(db.list_recovery_versions("a.md").unwrap().len(), 1);
        assert_eq!(db.pending_paths().unwrap(), vec!["b.md"]);
        let later = T0 + RECOVERY_INTERVAL_MS;
        assert_eq!(
            batch(&db, &[("b.md", "changed-in-window")], later),
            vec![Some(later)]
        );
        assert!(db.pending_paths().unwrap().is_empty());
        assert_eq!(db.list_recovery_versions("a.md").unwrap().len(), 1);
        assert_eq!(db.list_recovery_versions("b.md").unwrap().len(), 2);
    }

    #[test]
    fn batch_capture_empty_or_non_leaf_is_a_no_op() {
        let (_dir, db) = open();
        assert!(batch(&db, &[], T0).is_empty());
        assert_eq!(
            batch(&db, &[("photo.png", "bytes"), ("folder", "x")], T0),
            vec![None, None]
        );
        assert!(db.list_recovery_files().unwrap().is_empty());
        assert!(db.pending_paths().unwrap().is_empty());
    }

    #[test]
    fn batch_capture_retention_prunes_expired_versions_and_rebuilds_indexes() {
        let (_dir, db) = open();
        let now = crate::commands::recovery::now_ms();
        let old = now.saturating_sub(10 * 60 * 1000);
        batch(&db, &[("a.md", "a-old"), ("b.md", "b-old")], old);
        batch(&db, &[("a.md", "a-new"), ("b.md", "b-new")], now);
        assert_eq!(db.purge_expired_versions(7 * 60).unwrap(), 2);
        for (path, expected) in [("a.md", "a-new"), ("b.md", "b-new")] {
            let versions = db.list_recovery_versions(path).unwrap();
            assert_eq!(versions.len(), 1);
            assert_eq!(versions[0].timestamp, now);
            assert_eq!(body(&db, path, now).as_deref(), Some(expected));
            assert_eq!(body(&db, path, old), None);
        }
        assert_eq!(batch(&db, &[("a.md", "a-new")], now + 1_000), vec![None]);
    }
}
