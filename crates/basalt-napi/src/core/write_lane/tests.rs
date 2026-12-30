//! Contract tests for the batch transaction and the shared commit tail.

use super::*;
use crate::commands::common::tests::temp_vault;
use crate::core::session::BODY_CACHE_MAX_NOTE_BYTES;

fn apply(_req: &BatchCommitRequest, _existing: Option<&[u8]>) -> AppResult<PrepareOutcome> {
    Ok(PrepareOutcome::Apply("rewritten\n".to_string()))
}

fn stamps_for(
    state: &crate::app_state::AppState,
    root: &Path,
) -> std::collections::HashMap<String, basalt_vault::indexer::FileStamp> {
    let session = state.session().unwrap();
    crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, root)
        .expect("vault db opens")
        .get_all_stamps()
        .unwrap()
}

/// Locks/reads follow one global canonical order regardless of request
/// order, and one file may appear only once per batch.
#[test]
fn batch_targets_are_sorted_and_duplicates_rejected() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let order = Arc::clone(&seen);

    st.commit_batch(
        vec![
            BatchCommitRequest::new(root.join("z.md")),
            BatchCommitRequest::new(root.join("a.md")),
        ],
        BatchCommitOptions::default(),
        move |req, _existing| {
            order
                .lock()
                .push(req.abs.file_name().unwrap().to_string_lossy().to_string());
            Ok(PrepareOutcome::Apply("x\n".to_string()))
        },
    )
    .unwrap();

    assert_eq!(
        *seen.lock(),
        vec!["a.md".to_string(), "z.md".to_string()],
        "prepare (and therefore the locks) runs in sorted canonical order"
    );
    let duplicate = st.commit_batch(
        vec![
            BatchCommitRequest::new(root.join("a.md")),
            BatchCommitRequest::new(root.join(".").join("a.md")),
        ],
        BatchCommitOptions::default(),
        apply,
    );
    assert!(matches!(duplicate, Err(AppError::Validation(_))));
}

/// `Apply` writes, `Skip` leaves disk and derived state alone, `Err`
/// aborts the whole batch before any write.
#[test]
fn batch_prepare_apply_skip_and_err_semantics() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let keep = root.join("keep.md");
    std::fs::write(&keep, "keep me").unwrap();

    let items = st
        .commit_batch(
            vec![
                BatchCommitRequest::new(root.join("apply.md")),
                BatchCommitRequest::new(keep.clone()),
            ],
            BatchCommitOptions::default(),
            |req, _existing| {
                if req.abs.ends_with("keep.md") {
                    Ok(PrepareOutcome::Skip)
                } else {
                    Ok(PrepareOutcome::Apply("applied\n".to_string()))
                }
            },
        )
        .unwrap();
    assert!(matches!(items[0], BatchCommitItem::Applied(_)));
    assert!(matches!(items[1], BatchCommitItem::Skipped));
    assert_eq!(
        std::fs::read_to_string(root.join("apply.md")).unwrap(),
        "applied\n"
    );
    assert_eq!(std::fs::read_to_string(&keep).unwrap(), "keep me");

    let rev_before = session.body_revision();
    st.self_writes.lock().clear();
    let aborted = st.commit_batch(
        vec![
            BatchCommitRequest::new(root.join("first.md")),
            BatchCommitRequest::new(root.join("second.md")),
        ],
        BatchCommitOptions::default(),
        |req, _existing| {
            if req.abs.ends_with("second.md") {
                Err(AppError::Validation("refused".to_string()))
            } else {
                Ok(PrepareOutcome::Apply("x".to_string()))
            }
        },
    );
    assert!(aborted.is_err());
    assert!(
        !root.join("first.md").exists(),
        "nothing written before prepare"
    );
    assert!(!root.join("second.md").exists());
    assert_eq!(session.body_revision(), rev_before);
    assert!(st.self_writes.lock().is_empty());
}

/// A stale revision on any file aborts the batch before disk and before
/// every derived update.
#[test]
fn batch_cas_conflict_mutates_nothing() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let rev_before = session.body_revision();
    let b_before = std::fs::read(root.join("b.md")).unwrap();

    let err = st
        .commit_batch(
            vec![
                BatchCommitRequest::new(root.join("new.md")),
                BatchCommitRequest::new(root.join("b.md"))
                    .expected(ExpectedRev::Rev("deadbeef".to_string())),
            ],
            BatchCommitOptions::default(),
            apply,
        )
        .expect_err("stale rev must conflict");
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert!(!root.join("new.md").exists());
    assert_eq!(std::fs::read(root.join("b.md")).unwrap(), b_before);
    assert_eq!(session.body_revision(), rev_before);

    // A caller holding the exact baseline passes the strict rev check.
    let actual = compute_md5(&b_before);
    st.commit_batch(
        vec![BatchCommitRequest::new(root.join("b.md")).expected(ExpectedRev::Rev(actual))],
        BatchCommitOptions::default(),
        |_req, existing| {
            assert_eq!(existing, Some(&b_before[..]));
            Ok(PrepareOutcome::Apply("strict\n".to_string()))
        },
    )
    .unwrap();
    assert_eq!(
        std::fs::read_to_string(root.join("b.md")).unwrap(),
        "strict\n"
    );
}

/// A stale session generation aborts the batch after prepare but before
/// any self-write marker or disk byte.
#[test]
fn batch_commit_aborts_when_session_generation_is_stale() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    state.generation_source.bump();

    let err = st
        .commit_batch(
            vec![BatchCommitRequest::new(root.join("stale.md"))],
            BatchCommitOptions::default(),
            apply,
        )
        .expect_err("stale session must abort");
    assert!(matches!(err, AppError::Other(_)), "{err}");
    assert!(!root.join("stale.md").exists());
    assert!(st.self_writes.lock().is_empty());
}

/// Mid-batch I/O failure restores the already written file to its exact
/// pre-batch bytes and leaves no markers for the failed target.
#[cfg(unix)]
#[test]
fn batch_io_failure_rolls_back_written_files() {
    use std::os::unix::fs::PermissionsExt;
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let ok = root.join("a-ok.md");
    std::fs::write(&ok, "original").unwrap();
    let ro_dir = root.join("z-ro");
    std::fs::create_dir_all(&ro_dir).unwrap();
    let fail = ro_dir.join("b.md");
    std::fs::write(&fail, "second-original").unwrap();
    st.self_writes.lock().clear();

    std::fs::set_permissions(&ro_dir, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = st.commit_batch(
        vec![
            BatchCommitRequest::new(fail.clone()),
            BatchCommitRequest::new(ok.clone()),
        ],
        BatchCommitOptions::default(),
        apply,
    );
    std::fs::set_permissions(&ro_dir, std::fs::Permissions::from_mode(0o755)).unwrap();

    assert!(result.is_err(), "read-only dir must fail the atomic write");
    assert_eq!(std::fs::read_to_string(&ok).unwrap(), "original");
    assert_eq!(std::fs::read_to_string(&fail).unwrap(), "second-original");
    let markers = st.self_writes.lock();
    assert!(
        markers.contains(&ok.canonicalize().unwrap()),
        "the rollback write keeps its marker registered"
    );
    assert!(!markers.contains(&fail.canonicalize().unwrap()));
}

/// One body-revision bump for the whole batch, cache refreshed per note,
/// and only committed paths notify Base sessions.
#[test]
fn batch_commit_refreshes_cache_bumps_once_and_notifies_committed_paths() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let mut st = WriteState::from_session(&session);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&seen);
    st.notify_base_paths = Some(Arc::new(move |paths: &[String]| {
        sink.lock().extend(paths.iter().cloned());
    }));
    session.body_cache.insert(
        "a.md".to_string(),
        crate::core::session::CachedNote::new("stale"),
    );
    session.body_cache.insert(
        "big.md".to_string(),
        crate::core::session::CachedNote::new("stale big"),
    );
    let oversized = "x".repeat(BODY_CACHE_MAX_NOTE_BYTES + 1);
    let rev_before = session.body_revision();

    st.commit_batch(
        vec![
            BatchCommitRequest::new(root.join("a.md")),
            BatchCommitRequest::new(root.join("b.md")),
            BatchCommitRequest::new(root.join("big.md")),
        ],
        BatchCommitOptions::default(),
        |req, _existing| {
            if req.abs.ends_with("b.md") {
                Ok(PrepareOutcome::Skip)
            } else if req.abs.ends_with("big.md") {
                Ok(PrepareOutcome::Apply(oversized.clone()))
            } else {
                Ok(PrepareOutcome::Apply("fresh a\n".to_string()))
            }
        },
    )
    .unwrap();

    assert_eq!(session.body_revision(), rev_before + 1);
    assert_eq!(
        session.get_cached_note("a.md").as_deref(),
        Some("fresh a\n")
    );
    let cached = session
        .get_cached_note_entry("a.md")
        .expect("cached metadata");
    assert_eq!(
        cached.rev,
        basalt_vault::asset_index::compute_md5_bytes(b"fresh a\n")
    );
    assert_eq!(
        cached.fingerprint,
        crate::core::session::saved_text_fingerprint_parts("fresh a\n")
    );
    assert_eq!(
        session.get_cached_note("big.md"),
        None,
        "oversized notes are invalidated, not pinned"
    );
    assert_eq!(*seen.lock(), vec!["a.md".to_string(), "big.md".to_string()]);
}

/// Batched derived passes: VaultDb note rows + stamps, one search update
/// per note, and one recovery transaction.
#[test]
fn batch_commit_updates_vault_db_search_and_recovery() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let search =
        basalt_search::SearchState::open_fast(&root.join(".search-index"), &root, vec![]).unwrap();
    *session.search.write() = Some(search);
    session.install_workspace_db().unwrap();
    let st = WriteState::from_session(&session);

    st.commit_batch(
        vec![
            BatchCommitRequest::new(root.join("one.md")),
            BatchCommitRequest::new(root.join("two.md")),
        ],
        BatchCommitOptions::recovery(crate::commands::recovery::REASON_EDITED),
        |req, _existing| {
            let name = req.abs.file_stem().unwrap().to_string_lossy();
            Ok(PrepareOutcome::Apply(format!(
                "---\ntags: [{name}]\n---\nuniquebatchtoken {name}\n"
            )))
        },
    )
    .unwrap();

    let stamps = stamps_for(&state, &root);
    let db = crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
        .expect("db opens");
    for path in ["one.md", "two.md"] {
        assert!(db.get_note_metadata(path).unwrap().is_some(), "{path} row");
        assert_eq!(
            stamps.get(path),
            basalt_vault::indexer::file_stamp(&root.join(path)).as_ref(),
            "{path} stamp"
        );
    }
    {
        let guard = session.search.read();
        let search = guard.as_ref().unwrap();
        let hits = search.search_content_with_options(
            "uniquebatchtoken",
            10,
            basalt_types::SearchOptions::default(),
        );
        assert_eq!(hits.total_hits, 2, "both notes indexed in the same pass");
    }
    let workspace = session.current_workspace_db().unwrap();
    for path in ["one.md", "two.md"] {
        assert!(
            !workspace.list_recovery_versions(path).unwrap().is_empty(),
            "{path} captured in the batch recovery transaction"
        );
    }
}

/// Single-file `commit` runs the same tail: stamp row, cache refresh,
/// one revision bump and the Base-session notification.
#[test]
fn single_commit_shares_the_batch_tail() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let mut st = WriteState::from_session(&session);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&seen);
    st.notify_base_paths = Some(Arc::new(move |paths: &[String]| {
        sink.lock().extend(paths.iter().cloned());
    }));
    let abs = root.join("single.md");
    let lock = session.note_write_lock(&abs);
    let rev_before = session.body_revision();
    let mut req = CommitRequest::new(abs.clone(), ExpectedRev::Absent, false, IndexPolicy::Note);
    req.cache_body = true;
    req.touch_timestamps = true;

    let outcome = st
        .commit(&lock, req, |existing| {
            assert!(existing.is_none());
            Ok("single\n".to_string())
        })
        .unwrap();

    assert_eq!(outcome.rev, compute_md5(b"single\n"));
    assert_eq!(session.body_revision(), rev_before + 1);
    assert_eq!(
        session.get_cached_note("single.md").as_deref(),
        Some("single\n")
    );
    assert_eq!(*seen.lock(), vec!["single.md".to_string()]);
    assert_eq!(
        stamps_for(&state, &root).get("single.md"),
        basalt_vault::indexer::file_stamp(&abs).as_ref()
    );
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
    assert_eq!(
        session.body_revision(),
        rev_before + 1,
        "conflict bumps nothing"
    );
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
            CommitRequest::new(
                abs.clone(),
                ExpectedRev::Absent,
                false,
                IndexPolicy::AssetOnly,
            ),
            |_| Ok("views: []\n".to_string()),
        )
        .expect("asset lane commit lands");
    assert_eq!(outcome.relative_path, "lane.base");
    assert_eq!(
        stamps_for(&state, &root).get("lane.base"),
        basalt_vault::indexer::file_stamp(&abs).as_ref()
    );
    let db = crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
        .expect("db opens");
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

#[test]
fn binary_asset_commit_runs_atomic_write_asset_db_revision_and_notify_tail() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let mut st = WriteState::from_session(&session);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&seen);
    st.notify_base_paths = Some(Arc::new(move |paths: &[String]| {
        sink.lock().extend(paths.iter().cloned());
    }));

    let abs = root.join("attachment.pdf");
    let bytes = b"%PDF-1.4\n\x00\xff".to_vec();
    let lock = session.note_write_lock(&abs);
    let rev_before = session.body_revision();
    let outcome = st
        .commit_asset_bytes(
            &lock,
            BinaryAssetRequest::new(abs.clone()).expected(ExpectedRev::Absent),
            &bytes,
        )
        .unwrap();

    assert_eq!(outcome.relative_path, "attachment.pdf");
    assert_eq!(std::fs::read(&abs).unwrap(), bytes);
    assert!(session.vault.read().asset_index.get("attachment.pdf").is_some());
    assert!(
        st.self_writes
            .lock()
            .contains(&basalt_types::path_utils::canonicalize(&abs).unwrap())
    );
    assert_eq!(session.body_revision(), rev_before + 1);
    assert_eq!(*seen.lock(), vec!["attachment.pdf".to_string()]);
    let stamps = stamps_for(&state, &root);
    assert_eq!(
        stamps.get("attachment.pdf"),
        basalt_vault::indexer::file_stamp(&abs).as_ref()
    );

    let err = st
        .commit_asset_bytes(
            &lock,
            BinaryAssetRequest::new(abs.clone()).expected(ExpectedRev::Absent),
            b"overwrite".as_slice(),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert_eq!(std::fs::read(&abs).unwrap(), bytes);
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
