use redb::ReadableTable;

use crate::workspace::{WorkspaceDb, WorkspaceDbError};

use super::super::codec::*;
use super::super::*;

const T0: u64 = 1_700_000_000_000;

fn open() -> (tempfile::TempDir, WorkspaceDb) {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
    (dir, db)
}

fn capture(db: &WorkspaceDb, path: &str, content: &str, now: u64) -> Option<u64> {
    db.capture_version(path, content, REASON_EDITED, now, false)
        .unwrap()
}

fn table_keys(db: &WorkspaceDb) -> (Vec<String>, Vec<String>, Vec<String>, Vec<String>) {
    let txn = db.db.begin_read().unwrap();
    let collect = |keys: Result<Vec<String>, WorkspaceDbError>| keys.unwrap();
    let rows = collect(
        txn.open_table(FILE_RECOVERY_TABLE)
            .unwrap()
            .iter()
            .unwrap()
            .map(|e| e.map(|(k, _)| k.value().to_string()).map_err(storage_error))
            .collect(),
    );
    let idx = collect(
        txn.open_table(FILE_RECOVERY_INDEX)
            .unwrap()
            .iter()
            .unwrap()
            .map(|e| e.map(|(k, _)| k.value().to_string()).map_err(storage_error))
            .collect(),
    );
    let by_ts = collect(
        txn.open_table(FILE_RECOVERY_BY_TS)
            .unwrap()
            .iter()
            .unwrap()
            .map(|e| e.map(|(k, _)| k.value().to_string()).map_err(storage_error))
            .collect(),
    );
    let pending = collect(
        txn.open_table(FILE_RECOVERY_PENDING)
            .unwrap()
            .iter()
            .unwrap()
            .map(|e| e.map(|(k, _)| k.value().to_string()).map_err(storage_error))
            .collect(),
    );
    (rows, idx, by_ts, pending)
}

#[test]
fn migrate_recovery_paths_moves_all_four_tables_for_folder_and_leaves_siblings() {
    let (_dir, db) = open();
    capture(&db, "Project/a.md", "v1", T0).unwrap();
    capture(&db, "Project/board.canvas", "c1", T0).unwrap();
    assert_eq!(capture(&db, "Project/board.canvas", "c2", T0 + 1_000), None);
    capture(&db, "Project/sub/diag.excalidraw.md", "d1", T0).unwrap();
    capture(&db, "Project/data.base", "b1", T0).unwrap();
    capture(&db, "Project2/keep.md", "keep", T0).unwrap();

    let moved = db
        .migrate_recovery_paths(&[("Project".to_string(), "Archive/Docs".to_string())])
        .unwrap();
    assert_eq!(moved, 4);

    let (rows, idx, by_ts, pending) = table_keys(&db);
    assert!(rows.iter().all(|k| !k.starts_with("Project/")));
    assert!(idx.iter().all(|k| !k.starts_with("Project/")));
    assert!(by_ts.iter().all(|k| !k.contains("Project/")));
    assert_eq!(pending, vec!["Archive/Docs/board.canvas"]);
    assert!(idx.contains(&"Project2/keep.md".to_string()));
    assert_eq!(
        db.get_recovery_version("Archive/Docs/data.base", T0)
            .unwrap()
            .as_deref(),
        Some("b1")
    );
    assert_eq!(
        db.get_recovery_version("Project2/keep.md", T0)
            .unwrap()
            .as_deref(),
        Some("keep")
    );
}

#[test]
fn migrate_recovery_paths_merges_collisions_and_syncs_headers_and_pending() {
    let (_dir, db) = open();
    capture(&db, "dest.canvas", "dest-t0", T0).unwrap();
    capture(&db, "dest.canvas", "dest-t1", T0 + RECOVERY_INTERVAL_MS).unwrap();
    assert_eq!(
        capture(
            &db,
            "dest.canvas",
            "dest-pend",
            T0 + RECOVERY_INTERVAL_MS + 100
        ),
        None
    );

    capture(&db, "src.canvas", "src-t0", T0).unwrap();
    capture(
        &db,
        "src.canvas",
        "src-newest-body",
        T0 + 2 * RECOVERY_INTERVAL_MS,
    )
    .unwrap();
    assert_eq!(
        capture(
            &db,
            "src.canvas",
            "src-pend",
            T0 + 2 * RECOVERY_INTERVAL_MS + 500
        ),
        None
    );

    let moved = db
        .migrate_recovery_paths(&[("src.canvas".to_string(), "dest.canvas".to_string())])
        .unwrap();
    assert_eq!(moved, 2);

    let versions = db.list_recovery_versions("dest.canvas").unwrap();
    assert_eq!(versions.len(), 4);
    assert_eq!(versions[0].timestamp, T0 + 2 * RECOVERY_INTERVAL_MS);
    assert_eq!(versions[0].size_bytes, "src-newest-body".len());
    // Both colliding T0 snapshots survive (+1ms bump) with matching headers.
    let bumped = db.get_recovery_version("dest.canvas", T0 + 1).unwrap();
    assert!(bumped.is_some());
    assert!(db.list_recovery_versions("src.canvas").unwrap().is_empty());

    let txn = db.db.begin_read().unwrap();
    let idx = txn.open_table(FILE_RECOVERY_INDEX).unwrap();
    assert!(idx.get("src.canvas").unwrap().is_none());
    let dest_idx = decode_index(idx.get("dest.canvas").unwrap().unwrap().value()).unwrap();
    assert_eq!(dest_idx.latest_ts, T0 + 2 * RECOVERY_INTERVAL_MS);
    assert_eq!(dest_idx.latest_size, "src-newest-body".len() as u32);
    let pending = txn.open_table(FILE_RECOVERY_PENDING).unwrap();
    assert!(pending.get("src.canvas").unwrap().is_none());
    assert_eq!(
        pending.get("dest.canvas").unwrap().unwrap().value(),
        T0 + 2 * RECOVERY_INTERVAL_MS + 500
    );
    let by_ts = txn.open_table(FILE_RECOVERY_BY_TS).unwrap();
    assert!(by_ts
        .get(ts_index_key(T0 + 1, "dest.canvas").as_str())
        .unwrap()
        .is_some());
    assert!(by_ts
        .get(ts_index_key(T0, "src.canvas").as_str())
        .unwrap()
        .is_none());
    let rows = txn.open_table(FILE_RECOVERY_TABLE).unwrap();
    let bumped_row = rows
        .get(version_key("dest.canvas", T0 + 1).as_str())
        .unwrap()
        .unwrap();
    assert_eq!(
        decode_row_header(bumped_row.value()).unwrap().timestamp,
        T0 + 1
    );
    drop(txn);

    // Swap rules run atomically in one transaction.
    capture(&db, "swap_a.md", "alpha", T0).unwrap();
    capture(&db, "swap_b.md", "beta", T0).unwrap();
    db.migrate_recovery_paths(&[
        ("swap_a.md".to_string(), "swap_b.md".to_string()),
        ("swap_b.md".to_string(), "swap_a.md".to_string()),
    ])
    .unwrap();
    assert_eq!(
        db.get_recovery_version("swap_a.md", T0).unwrap().as_deref(),
        Some("beta")
    );
    assert_eq!(
        db.get_recovery_version("swap_b.md", T0).unwrap().as_deref(),
        Some("alpha")
    );
}
