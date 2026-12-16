use super::*;
use crate::commands::common::tests::temp_vault;
use crate::core::write_choke::resolve_or_open_vault_db;

fn stamps_for(state: &crate::app_state::AppState, root: &Path) -> std::collections::HashMap<String, basalt_vault::indexer::FileStamp> {
    let session = state.session().unwrap();
    resolve_or_open_vault_db(&session.vault_db, root)
        .expect("vault db opens")
        .get_all_stamps()
        .unwrap()
}

/// Direct lane contract: a note-shaped commit lands bytes, stamp row,
/// vault metadata and a body-revision bump; a stale-rev commit is a
/// conflict that leaves bytes, stamp row and body revision untouched
/// and registers no self-write.
#[test]
fn lane_commit_writes_stamp_and_bump_and_conflict_mutates_nothing() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let abs = root.join("lane.md");
    let lock = session.note_write_lock(&abs);
    let rev_before = session.body_revision();

    let outcome = st
        .commit(
            &lock,
            CommitRequest::new(abs.clone(), ExpectedRev::Absent, false, IndexPolicy::Note),
            |existing| {
                assert!(existing.is_none(), "absent create reads no bytes");
                Ok("# Lane\n".to_string())
            },
        )
        .expect("lane commit lands");
    assert_eq!(outcome.rev, compute_md5(b"# Lane\n"));
    assert_eq!(outcome.relative_path, "lane.md");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), "# Lane\n");
    assert_eq!(session.body_revision(), rev_before + 1);
    let stamps = stamps_for(&state, &root);
    assert_eq!(
        stamps.get("lane.md"),
        basalt_vault::indexer::file_stamp(&abs).as_ref(),
        "the stamp row matches the written file"
    );

    let err = st
        .commit(
            &lock,
            CommitRequest::new(
                abs.clone(),
                ExpectedRev::Rev("deadbeef".to_string()),
                false,
                IndexPolicy::Note,
            ),
            |_| Ok("overwrite\n".to_string()),
        )
        .expect_err("stale rev must conflict");
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), "# Lane\n");
    assert_eq!(session.body_revision(), rev_before + 1, "conflict bumps nothing");
    assert_eq!(
        stamps_for(&state, &root).get("lane.md"),
        stamps.get("lane.md"),
        "conflict leaves the stamp row untouched"
    );
}

/// Asset-shaped lane leg (.base): no note row, but the stamp row lands
/// alongside the asset index entry.
#[test]
fn lane_commit_asset_only_writes_stamp_without_note_row() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let abs = root.join("lane.base");
    let lock = session.note_write_lock(&abs);

    let outcome = st
        .commit(
            &lock,
            CommitRequest::new(abs.clone(), ExpectedRev::Absent, false, IndexPolicy::AssetOnly),
            |_| Ok("views: []\n".to_string()),
        )
        .expect("asset lane commit lands");
    assert_eq!(outcome.relative_path, "lane.base");
    assert_eq!(
        stamps_for(&state, &root).get("lane.base"),
        basalt_vault::indexer::file_stamp(&abs).as_ref()
    );
    let db = resolve_or_open_vault_db(&session.vault_db, &root).expect("db opens");
    assert!(
        db.get_note_metadata("lane.base").unwrap().is_none(),
        "asset-only writes no note row"
    );
}

/// A failed atomic write rolls back the markers of the parent folders it
/// was about to create, not only the file marker.
#[cfg(unix)]
#[test]
fn lane_commit_rolls_back_parent_dir_markers_when_write_fails() {
    use std::os::unix::fs::PermissionsExt;
    let (root, state) = temp_vault();
    let dir = root.join("ro");
    std::fs::create_dir_all(&dir).unwrap();
    let abs = dir.join("newdir").join("note.md");
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let lock = session.note_write_lock(&abs);
    st.self_writes.lock().clear();

    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = st.commit(
        &lock,
        CommitRequest::new(abs.clone(), ExpectedRev::Absent, false, IndexPolicy::Note),
        |_existing| Ok("content".to_string()),
    );
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();

    assert!(result.is_err(), "read-only dir must fail the atomic write");
    assert!(
        st.self_writes.lock().is_empty(),
        "parent-dir self-write markers are rolled back"
    );
}

/// Atomicity behavior: when the atomic write cannot create its temp
/// file (read-only directory), the lane commit fails and the original
/// bytes survive untouched — `std::fs::write` would have truncated
/// the target in place first. (Canvas saves ride this same lane leg.)
#[cfg(unix)]
#[test]
fn lane_commit_is_atomic_when_temp_creation_fails() {
    use std::os::unix::fs::PermissionsExt;
    let (root, state) = temp_vault();
    let dir = root.join("ro");
    std::fs::create_dir_all(&dir).unwrap();
    let abs = dir.join("board.canvas");
    std::fs::write(&abs, "original").unwrap();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let lock = session.note_write_lock(&abs);

    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = st.commit(
        &lock,
        CommitRequest::new(abs.clone(), ExpectedRev::Blind, false, IndexPolicy::Note),
        |_existing| Ok("replacement".to_string()),
    );
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(result.is_err(), "read-only dir must fail the atomic write");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), "original");
}
