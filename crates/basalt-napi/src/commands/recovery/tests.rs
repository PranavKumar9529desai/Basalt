use super::*;
use crate::commands::common::tests::temp_vault;
use crate::core::workspace::{RECOVERY_DIFF_LIMIT, RECOVERY_INTERVAL_MS};

fn state_with_db() -> (std::path::PathBuf, AppState) {
    let (root, state) = temp_vault();
    state
        .install_workspace_db(&root.to_string_lossy())
        .expect("install workspace db");
    (root, state)
}

#[test]
fn flush_writes_a_version_after_the_window_elapsed() {
    let (root, state) = state_with_db();
    let db = state.current_workspace_db().unwrap();
    let old = now_ms().saturating_sub(RECOVERY_INTERVAL_MS + 1_000);
    db.capture_version("a.md", "old", REASON_EDITED, old, false)
        .unwrap()
        .expect("first version");
    // A save inside the window queues the note instead of recording.
    db.capture_version("a.md", "queued draft", REASON_EDITED, old + 60_000, false)
        .unwrap();
    std::fs::write(root.join("a.md"), "fresh content\n").unwrap();
    // The flush runs after the window elapsed relative to the last
    // recorded version, so what is on disk now becomes a version.
    assert_eq!(flush_recovery_snapshots(&state).unwrap(), 1);
    let versions = db.list_recovery_versions("a.md").unwrap();
    assert_eq!(versions.len(), 2);
    assert_eq!(
        db.get_recovery_version("a.md", versions[0].timestamp)
            .unwrap()
            .unwrap(),
        "fresh content\n"
    );
}

#[test]
fn restore_overwrites_the_note_and_appends_a_restored_version() {
    let (root, state) = state_with_db();
    let db = state.current_workspace_db().unwrap();
    let version = db
        .capture_version(
            "a.md",
            "restored from history\n",
            REASON_EDITED,
            now_ms(),
            false,
        )
        .unwrap()
        .unwrap();
    db.capture_version("a.md", "current draft\n", REASON_EDITED, now_ms(), true)
        .unwrap()
        .expect("intermediate save");

    restore_recovery_version("a.md".to_string(), version, &state).unwrap();

    assert_eq!(
        std::fs::read_to_string(root.join("a.md")).unwrap(),
        "restored from history\n"
    );
    let versions = db.list_recovery_versions("a.md").unwrap();
    assert_eq!(versions[0].reason, REASON_RESTORED);
    assert_eq!(versions[0].size_bytes, "restored from history\n".len());
    // The restore is appended even though its content matches an older
    // version: it differs from the note's current latest. The fixture's
    // on-disk note is captured first, so the overwritten content survives.
    assert_eq!(versions.len(), 4);
}

#[test]
fn restore_keeps_an_edit_that_was_still_inside_the_window() {
    let (root, state) = state_with_db();
    let db = state.current_workspace_db().unwrap();
    let old = now_ms().saturating_sub(RECOVERY_INTERVAL_MS + 1_000);
    let version = db
        .capture_version("a.md", "first\n", REASON_EDITED, old, false)
        .unwrap()
        .unwrap();
    // The user's latest save only queued a pending mark; no row exists.
    std::fs::write(root.join("a.md"), "unversioned draft\n").unwrap();

    restore_recovery_version("a.md".to_string(), version, &state).unwrap();

    assert_eq!(
        std::fs::read_to_string(root.join("a.md")).unwrap(),
        "first\n"
    );
    let versions = db.list_recovery_versions("a.md").unwrap();
    assert!(versions.iter().any(|entry| db
        .get_recovery_version("a.md", entry.timestamp)
        .unwrap()
        .as_deref()
        == Some("unversioned draft\n")));
}

#[test]
fn restore_recreates_a_missing_parent_folder() {
    let (root, state) = state_with_db();
    let db = state.current_workspace_db().unwrap();
    let version = db
        .capture_version(
            "nested/deep/note.md",
            "body\n",
            REASON_EDITED,
            now_ms(),
            false,
        )
        .unwrap()
        .unwrap();

    restore_recovery_version("nested/deep/note.md".to_string(), version, &state).unwrap();

    assert_eq!(
        std::fs::read_to_string(root.join("nested/deep/note.md")).unwrap(),
        "body\n"
    );
}

#[test]
fn diff_reads_both_versions_from_the_store() {
    let (_root, state) = state_with_db();
    let db = state.current_workspace_db().unwrap();
    let older = db
        .capture_version("a.md", "one\ntwo\n", REASON_EDITED, 1_000, false)
        .unwrap()
        .unwrap();
    let newer = db
        .capture_version(
            "a.md",
            "one\nthree\n",
            REASON_EDITED,
            1_000 + RECOVERY_INTERVAL_MS,
            false,
        )
        .unwrap()
        .unwrap();

    let diff = diff_recovery_versions(
        &state,
        crate::commands::args::DiffRecoveryArgs {
            path: "a.md".to_string(),
            older_timestamp: Some(crate::commands::args::WireU64(older)),
            newer_timestamp: crate::commands::args::WireU64(newer),
        },
    )
    .unwrap();
    assert_eq!(
        diff.lines.iter().map(|line| line.kind).collect::<Vec<_>>(),
        vec!["equal", "delete", "insert"]
    );

    // No older version: the oldest snapshot diffs against an empty file.
    let from_empty = diff_recovery_versions(
        &state,
        crate::commands::args::DiffRecoveryArgs {
            path: "a.md".to_string(),
            older_timestamp: None,
            newer_timestamp: crate::commands::args::WireU64(newer),
        },
    )
    .unwrap();
    assert_eq!(
        from_empty
            .lines
            .iter()
            .map(|line| line.kind)
            .collect::<Vec<_>>(),
        vec!["insert", "insert"]
    );
}

#[test]
fn diff_marks_inserted_deleted_and_changed_lines() {
    let diff = build_diff(
        "# Title\nold line\nshared\n",
        "# Title\nnew line\nshared\nextra\n",
    );
    let kinds: Vec<&str> = diff.lines.iter().map(|line| line.kind).collect();
    assert_eq!(kinds, vec!["equal", "delete", "insert", "equal", "insert"]);
    let changed = diff
        .lines
        .iter()
        .find(|line| line.kind == "delete" && line.text == "old line")
        .expect("deleted line");
    assert!(changed.segments.is_some());
    assert_eq!(diff.lines.last().expect("last").text, "extra");
    assert!(!diff.truncated);
}

#[test]
fn diff_keeps_crlf_lines_and_a_missing_final_newline() {
    let diff = build_diff("one\r\ntwo", "one\r\nthree");
    let texts: Vec<&str> = diff.lines.iter().map(|line| line.text.as_str()).collect();
    assert_eq!(texts, ["one", "two", "three"]);
    assert!(diff.lines.iter().all(|line| !line.text.contains('\r')));
    assert!(!diff.truncated);
}

#[test]
fn restoring_the_current_content_leaves_the_file_untouched() {
    let (root, state) = state_with_db();
    let db = state.current_workspace_db().unwrap();
    let version = db
        .capture_version("a.md", "same\n", REASON_EDITED, now_ms(), false)
        .unwrap()
        .unwrap();
    std::fs::write(root.join("a.md"), "same\n").unwrap();
    let before = std::fs::metadata(root.join("a.md"))
        .unwrap()
        .modified()
        .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));

    restore_recovery_version("a.md".to_string(), version, &state).unwrap();

    let after = std::fs::metadata(root.join("a.md"))
        .unwrap()
        .modified()
        .unwrap();
    assert_eq!(before, after);
}

#[test]
fn flush_keeps_the_mark_when_the_note_cannot_be_read() {
    let (root, state) = state_with_db();
    let db = state.current_workspace_db().unwrap();
    let old = now_ms().saturating_sub(RECOVERY_INTERVAL_MS + 1_000);
    db.capture_version("gone.md", "old", REASON_EDITED, old, false)
        .unwrap()
        .unwrap();
    db.capture_version("gone.md", "draft", REASON_EDITED, old + 60_000, false)
        .unwrap();

    assert_eq!(flush_recovery_snapshots(&state).unwrap(), 0);
    assert_eq!(db.pending_paths().unwrap(), vec!["gone.md".to_string()]);

    std::fs::write(root.join("gone.md"), "fresh\n").unwrap();
    assert_eq!(flush_recovery_snapshots(&state).unwrap(), 1);
    assert!(db.pending_paths().unwrap().is_empty());
}

#[test]
fn diff_returns_no_segments_for_unpaired_changes() {
    let diff = build_diff("a\nb\n", "a\n");
    let deleted = diff
        .lines
        .iter()
        .find(|line| line.kind == "delete")
        .expect("deletion");
    assert_eq!(deleted.text, "b");
    assert_eq!(deleted.segments, None);
}

#[test]
fn diff_refuses_oversized_inputs_instead_of_freezing() {
    let huge = "x\n".repeat(RECOVERY_DIFF_LIMIT);
    let diff = build_diff(&huge, &huge);
    assert!(diff.truncated);
    assert!(diff.lines.is_empty());
}

#[test]
fn canvas_excalidraw_and_base_capture_flush_diff_and_restore_consistently() {
    let (root, state) = state_with_db();
    let db = state.current_workspace_db().unwrap();

    // 1. Canvas capture + second forced version + diff + restore to missing parent dir.
    std::fs::create_dir_all(root.join("boards")).unwrap();
    let c1 = r#"{"nodes":[{"id":"n1","type":"text","text":"one","x":0,"y":0,"width":10,"height":10}],"edges":[]}"#;
    let c2 = r#"{"nodes":[{"id":"n1","type":"text","text":"two","x":0,"y":0,"width":10,"height":10}],"edges":[]}"#;
    std::fs::write(root.join("boards/flow.canvas"), c1).unwrap();
    crate::commands::canvas::save_canvas(
        "boards/flow.canvas".to_string(),
        c1.to_string(),
        crate::commands::args::ExpectedRev::Blind,
        false,
        &state,
    )
    .unwrap();
    let old_canvas_ts = db.list_recovery_versions("boards/flow.canvas").unwrap()[0].timestamp;
    std::fs::write(root.join("boards/flow.canvas"), c2).unwrap();
    db.capture_version(
        "boards/flow.canvas",
        c2,
        REASON_EDITED,
        old_canvas_ts + RECOVERY_INTERVAL_MS,
        true,
    )
    .unwrap();
    let canvas_versions = db.list_recovery_versions("boards/flow.canvas").unwrap();
    assert_eq!(canvas_versions.len(), 2);
    let canvas_diff = diff_recovery_versions(
        &state,
        crate::commands::args::DiffRecoveryArgs {
            path: "boards/flow.canvas".to_string(),
            older_timestamp: Some(crate::commands::args::WireU64(canvas_versions[1].timestamp)),
            newer_timestamp: crate::commands::args::WireU64(canvas_versions[0].timestamp),
        },
    )
    .unwrap();
    assert!(!canvas_diff.truncated);
    assert!(canvas_diff
        .lines
        .iter()
        .any(|l| l.kind == "delete" || l.kind == "insert"));

    // Remove the folder and restore the older canvas snapshot.
    std::fs::remove_dir_all(root.join("boards")).unwrap();
    restore_recovery_version("boards/flow.canvas".to_string(), old_canvas_ts, &state).unwrap();
    assert_eq!(
        std::fs::read_to_string(root.join("boards/flow.canvas")).unwrap(),
        c1
    );
    assert!(state
        .session()
        .unwrap()
        .vault
        .read()
        .metadata("boards/flow.canvas")
        .is_some());

    // 2. Raw .excalidraw restore updates note graph, not asset-only.
    let d1 = r#"{"type":"excalidraw","version":2,"elements":[]}"#;
    let d2 = r#"{"type":"excalidraw","version":2,"elements":[{"id":"e1"}]}"#;
    let d1_ts = db
        .capture_version("draw/arch.excalidraw", d1, REASON_EDITED, 1_000, false)
        .unwrap()
        .unwrap();
    std::fs::create_dir_all(root.join("draw")).unwrap();
    std::fs::write(root.join("draw/arch.excalidraw"), d2).unwrap();
    restore_recovery_version("draw/arch.excalidraw".to_string(), d1_ts, &state).unwrap();
    assert_eq!(
        std::fs::read_to_string(root.join("draw/arch.excalidraw")).unwrap(),
        d1
    );
    assert!(state
        .session()
        .unwrap()
        .vault
        .read()
        .metadata("draw/arch.excalidraw")
        .is_some());

    // 3. .base flush + restore updates asset_index and stays out of note graph.
    let b1 = "views:\n  - name: Grid\n    type: table\n";
    let b2 = "views:\n  - name: Cards\n    type: cards\n";
    let old = now_ms().saturating_sub(RECOVERY_INTERVAL_MS + 1_000);
    let b1_ts = db
        .capture_version("views/tasks.base", b1, REASON_EDITED, old, false)
        .unwrap()
        .unwrap();
    assert_eq!(
        db.capture_version("views/tasks.base", b2, REASON_EDITED, old + 5_000, false)
            .unwrap(),
        None
    );
    std::fs::create_dir_all(root.join("views")).unwrap();
    std::fs::write(root.join("views/tasks.base"), b2).unwrap();
    assert_eq!(flush_recovery_snapshots(&state).unwrap(), 1);
    restore_recovery_version("views/tasks.base".to_string(), b1_ts, &state).unwrap();
    assert_eq!(
        std::fs::read_to_string(root.join("views/tasks.base")).unwrap(),
        b1
    );
    {
        let session = state.session().unwrap();
        let vault = session.vault.read();
        assert!(vault.asset_index.get("views/tasks.base").is_some());
        assert!(vault.metadata("views/tasks.base").is_none());
    }

    // 4. Non-text-leaf restore is rejected.
    let err = restore_recovery_version("img.png".to_string(), 1_000, &state).unwrap_err();
    assert!(matches!(err, AppError::Validation(_)));
}
