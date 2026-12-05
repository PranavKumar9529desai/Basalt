use super::super::WorkspaceDb;
use super::codec::*;
use super::*;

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

#[test]
fn versions_roundtrip_in_newest_first_order() {
    let (_dir, db) = open();
    assert_eq!(capture(&db, "notes/hello.md", "first", T0), Some(T0));
    assert_eq!(
        capture(&db, "notes/hello.md", "second", T0 + RECOVERY_INTERVAL_MS),
        Some(T0 + RECOVERY_INTERVAL_MS)
    );

    let list = db.list_recovery_versions("notes/hello.md").unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0].timestamp, T0 + RECOVERY_INTERVAL_MS);
    assert_eq!(list[0].reason, REASON_EDITED);
    assert_eq!(list[0].size_bytes, "second".len());

    let content = db
        .get_recovery_version("notes/hello.md", T0)
        .unwrap()
        .expect("content");
    assert_eq!(content, "first");
    assert_eq!(
        db.get_recovery_version("notes/hello.md", 999).unwrap(),
        None
    );
    assert_eq!(
        db.list_recovery_files().unwrap(),
        vec!["notes/hello.md".to_string()]
    );
}

#[test]
fn capture_skips_identical_content_and_queues_inside_the_window() {
    let (_dir, db) = open();
    assert_eq!(capture(&db, "a.md", "one", T0), Some(T0));
    assert_eq!(capture(&db, "a.md", "one", T0 + 1_000), None);
    assert_eq!(capture(&db, "a.md", "two", T0 + 1_000), None);

    let read_txn = db.db.begin_read().unwrap();
    let pending = read_txn.open_table(FILE_RECOVERY_PENDING).unwrap();
    assert!(pending.get("a.md").unwrap().is_some());

    assert_eq!(
        capture(&db, "a.md", "two", T0 + RECOVERY_INTERVAL_MS),
        Some(T0 + RECOVERY_INTERVAL_MS)
    );
    assert_eq!(db.list_recovery_versions("a.md").unwrap().len(), 2);
}

#[test]
fn opens_a_database_written_with_u64_pending_values() {
    let dir = tempfile::tempdir().expect("tempdir");
    let path = dir.path().join("obsidian/.basalt/workspace.redb");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    {
        // A vault written before the module split: the pending table holds u64
        // values. Opening it must not fail the type check redb runs per table.
        let raw = redb::Database::create(&path).unwrap();
        let txn = raw.begin_write().unwrap();
        {
            let mut pending = txn.open_table(FILE_RECOVERY_PENDING).unwrap();
            pending.insert("a.md", 1_700_000_000_000u64).unwrap();
        }
        txn.commit().unwrap();
    }
    let db = WorkspaceDb::open_or_create(&path).unwrap();
    assert_eq!(db.pending_paths().unwrap(), vec!["a.md"]);
    assert!(db
        .capture_version("a.md", "hello", "edited", T0 + 1, false)
        .is_ok());
}

#[test]
fn pending_marks_survive_a_database_reopen() {
    let dir = tempfile::tempdir().expect("tempdir");
    let path = dir.path().join("workspace.redb");
    {
        let db = WorkspaceDb::open_or_create(&path).expect("open");
        capture(&db, "a.md", "one", T0).unwrap();
        assert_eq!(capture(&db, "a.md", "two", T0 + 1_000), None);
    }

    let reopened = WorkspaceDb::open_or_create(&path).expect("reopen");
    assert_eq!(reopened.pending_paths().unwrap(), vec!["a.md"]);
    // Peeking never consumes the mark; the capture that commits does.
    assert_eq!(reopened.pending_paths().unwrap(), vec!["a.md"]);
    assert_eq!(
        reopened
            .capture_version(
                "a.md",
                "two",
                REASON_EDITED,
                T0 + RECOVERY_INTERVAL_MS,
                false,
            )
            .unwrap(),
        Some(T0 + RECOVERY_INTERVAL_MS)
    );
    assert!(reopened.pending_paths().unwrap().is_empty());
}

#[test]
fn index_stays_consistent_with_rows() {
    let (_dir, db) = open();
    capture(&db, "a.md", "one", T0).unwrap();
    capture(&db, "a.md", "two", T0 + RECOVERY_INTERVAL_MS).unwrap();
    capture(&db, "b.md", "other", T0 + RECOVERY_INTERVAL_MS).unwrap();

    let read_txn = db.db.begin_read().unwrap();
    let index = read_txn.open_table(FILE_RECOVERY_INDEX).unwrap();
    let a = decode_index(index.get("a.md").unwrap().unwrap().value()).unwrap();
    assert_eq!(a.latest_ts, T0 + RECOVERY_INTERVAL_MS);
    assert_eq!(a.latest_size, 3);
}

#[test]
fn index_written_with_the_old_count_field_still_decodes() {
    let mut legacy = Vec::from((3u64).to_be_bytes());
    legacy.extend_from_slice(&(7u32).to_be_bytes());
    legacy.extend_from_slice(&(42u32).to_be_bytes());
    assert_eq!(decode_index(&legacy).unwrap().latest_ts, 3);
    assert_eq!(decode_index(&legacy).unwrap().latest_size, 7);
}

#[test]
fn captured_stats_count_lines_against_the_previous_version() {
    let (_dir, db) = open();
    capture(&db, "a.md", "one\ntwo\n", T0).unwrap();
    capture(&db, "a.md", "one\nthree\nfour\n", T0 + RECOVERY_INTERVAL_MS).unwrap();

    let list = db.list_recovery_versions("a.md").unwrap();
    assert!(list[0].stats_valid);
    assert_eq!(list[0].added_lines, 2);
    assert_eq!(list[0].removed_lines, 1);
}

#[test]
fn deletion_records_carry_the_key_timestamp_and_stats() {
    let (_dir, db) = open();
    capture(&db, "a.md", "one\ntwo\n", T0).unwrap();
    db.record_deleted_files(&[("a.md".to_string(), "one\nchanged\n".to_string())])
        .unwrap();

    let list = db.list_recovery_versions("a.md").unwrap();
    assert_eq!(list[0].reason, REASON_DELETED);
    assert!(list[0].timestamp > 1_700_000_000_000);
    assert!(list[0].stats_valid);
    assert_eq!(list[0].removed_lines, 1);
    assert_eq!(list[0].added_lines, 1);

    let content = db.get_recovery_version("a.md", list[0].timestamp).unwrap();
    assert_eq!(content.as_deref(), Some("one\nchanged\n"));
}

#[test]
fn versions_expire_at_the_retention_cutoff() {
    let (_dir, db) = open();
    capture(&db, "notes/old.md", "old", T0).unwrap();
    assert_eq!(db.purge_expired_versions(0).unwrap(), 1);
    assert!(db.list_recovery_files().unwrap().is_empty());
    let read_txn = db.db.begin_read().unwrap();
    assert!(read_txn
        .open_table(FILE_RECOVERY_INDEX)
        .unwrap()
        .get("notes/old.md")
        .unwrap()
        .is_none());
}

#[test]
fn purge_keeps_partial_history_and_rebuilds_the_index() {
    let (_dir, db) = open();
    let now = crate::commands::recovery::now_ms();
    let old = now - 10 * 60 * 1000;
    let mid = now - 5 * 60 * 1000;
    db.capture_version("a.md", "old body", REASON_EDITED, old, true)
        .unwrap();
    db.capture_version("a.md", "mid body!!", REASON_EDITED, mid, true)
        .unwrap();
    db.capture_version("a.md", "latest body~~~", REASON_EDITED, now, true)
        .unwrap();

    // Cutoff at now - 7 min: only the oldest row expires.
    assert_eq!(db.purge_expired_versions(7 * 60).unwrap(), 1);

    let versions = db.list_recovery_versions("a.md").unwrap();
    assert_eq!(versions.len(), 2);
    assert_eq!(versions[0].timestamp, now);
    // The rebuilt index still anchors the throttle: an in-window save queues.
    assert_eq!(
        db.capture_version("a.md", "draft", REASON_EDITED, now + 1_000, false)
            .unwrap(),
        None
    );
    // ...and still carries the latest size, so identical content is deduped
    // once the window has passed instead of recording a duplicate row.
    let later = now + RECOVERY_INTERVAL_MS + 1_000;
    assert_eq!(
        db.capture_version("a.md", "latest body~~~", REASON_EDITED, later, false)
            .unwrap(),
        None
    );
    assert_eq!(db.list_recovery_versions("a.md").unwrap().len(), 2);
    assert!(db
        .capture_version("a.md", "brand new", REASON_EDITED, later, false)
        .unwrap()
        .is_some());
}

#[test]
fn purge_only_removes_expired_rows() {
    let (_dir, db) = open();
    capture(&db, "a.md", "old", T0).unwrap();
    capture(&db, "a.md", "new", T0 + RECOVERY_INTERVAL_MS).unwrap();
    assert_eq!(db.purge_expired_versions(0).unwrap(), 2);
    assert!(db.list_recovery_versions("a.md").unwrap().is_empty());
}

#[test]
fn legacy_rows_convert_to_binary_and_build_indexes() {
    let dir = tempfile::tempdir().expect("tempdir");
    let path = dir.path().join("workspace.redb");
    let db = WorkspaceDb::open_or_create(&path).expect("open");
    let legacy_edited = serde_json::to_vec(&serde_json::json!({
        "path": "a.md", "timestamp": 1_000, "content": "kept", "reason": "edited"
    }))
    .unwrap();
    let legacy_autosave = serde_json::to_vec(&serde_json::json!({
        "path": "b.md", "timestamp": 2_000, "content": "autosave", "reason": "autosave"
    }))
    .unwrap();
    let write_txn = db.db.begin_write().unwrap();
    {
        let mut rows = write_txn.open_table(FILE_RECOVERY_TABLE).unwrap();
        rows.insert("a.md:1000", legacy_edited.as_slice()).unwrap();
        rows.insert("b.md:2000", legacy_autosave.as_slice())
            .unwrap();
    }
    write_txn.commit().unwrap();

    assert_eq!(db.backfill_legacy_recovery_rows().unwrap(), 1);
    let list = db.list_recovery_versions("a.md").unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].timestamp, 1_000);
    assert_eq!(list[0].size_bytes, 4);
    assert_eq!(db.list_recovery_files().unwrap().len(), 1);
    assert_eq!(db.backfill_legacy_recovery_rows().unwrap(), 0);
}

#[test]
fn timestamp_crosses_ipc_as_a_decimal_string() {
    let meta = RecoveryVersion {
        timestamp: 1_763_489_946_123,
        size_bytes: 42,
        reason: REASON_EDITED.to_string(),
        added_lines: 3,
        removed_lines: 1,
        stats_valid: true,
    };
    let encoded = serde_json::to_value(&meta).unwrap();
    assert_eq!(encoded["timestamp"], "1763489946123");
    let decoded: RecoveryVersion = serde_json::from_value(encoded).unwrap();
    assert_eq!(decoded.timestamp, 1_763_489_946_123);
}

#[test]
fn is_recovery_text_leaf_accepts_text_leaves_and_rejects_binaries() {
    for path in [
        "note.md",
        "NOTES/DAILY.MD",
        "board.canvas",
        "Sub/FLOW.CANVAS",
        "sketch.excalidraw",
        "diag.excalidraw.md",
        "Sub/ARCH.EXCALIDRAW.MD",
        "views/tasks.base",
        r"win\folder\item.BASE",
    ] {
        assert!(is_recovery_text_leaf(path), "expected text leaf: {path}");
    }
    for path in [
        "",
        "folder",
        ".md",
        ".base",
        "folder/.canvas",
        "img.png",
        "doc.pdf",
        "notes/readme.txt",
        "data.json",
    ] {
        assert!(!is_recovery_text_leaf(path), "unexpected text leaf: {path}");
    }
}

#[test]
fn capture_delete_and_all_contents_cover_all_four_text_leaves_only() {
    let (_dir, db) = open();
    assert_eq!(capture(&db, "note.md", "md body", T0), Some(T0));
    assert_eq!(capture(&db, "board.canvas", "{}", T0), Some(T0));
    assert_eq!(
        capture(&db, "sketch.excalidraw", "{\"elements\":[]}", T0),
        Some(T0)
    );
    assert_eq!(
        capture(&db, "diag.excalidraw.md", "# Excalidraw", T0),
        Some(T0)
    );
    assert_eq!(capture(&db, "tasks.base", "views: []", T0), Some(T0));
    assert_eq!(capture(&db, "photo.png", "binary", T0), None);
    assert_eq!(capture(&db, "manual.pdf", "%PDF", T0), None);

    db.record_deleted_files(&[
        (
            "deleted.base".to_string(),
            "views:\n  - name: G\n".to_string(),
        ),
        ("ignored.png".to_string(), "pngbytes".to_string()),
    ])
    .unwrap();

    let files = db.list_recovery_files().unwrap();
    assert_eq!(
        files,
        vec![
            "board.canvas",
            "deleted.base",
            "diag.excalidraw.md",
            "note.md",
            "sketch.excalidraw",
            "tasks.base",
        ]
    );

    let contents = db.all_recovery_contents().unwrap();
    assert_eq!(contents.len(), 6);
    assert!(contents.contains(&("board.canvas".to_string(), "{}".to_string())));
    assert!(contents.contains(&("tasks.base".to_string(), "views: []".to_string())));
    assert!(contents.contains(&(
        "sketch.excalidraw".to_string(),
        "{\"elements\":[]}".to_string()
    )));
}

#[test]
fn all_recovery_contents_skips_malformed_and_non_utf8_rows() {
    let (_dir, db) = open();
    capture(&db, "ok.canvas", "{\"nodes\":[]}", T0).unwrap();
    let write_txn = db.db.begin_write().unwrap();
    {
        let mut rows = write_txn.open_table(FILE_RECOVERY_TABLE).unwrap();
        rows.insert("bad.md:100", b"short".as_slice()).unwrap();
        let mut bad_utf8 = encode_row(CODE_EDITED, 200, 0, "abc", (0, 0, false));
        let len = bad_utf8.len();
        bad_utf8[len - 1] = 0xFF;
        rows.insert("utf8.base:200", bad_utf8.as_slice()).unwrap();
    }
    write_txn.commit().unwrap();

    let contents = db.all_recovery_contents().unwrap();
    assert_eq!(
        contents,
        vec![("ok.canvas".to_string(), "{\"nodes\":[]}".to_string())]
    );
}
