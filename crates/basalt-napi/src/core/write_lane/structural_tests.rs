//! Contract tests for structural write-lane delete/rename.

use super::*;
use crate::commands::common::tests::temp_vault;
use crate::core::write_choke::resolve_or_open_vault_db;
use crate::core::write_lane::{CommitRequest, IndexPolicy};
use basalt_search::SearchState;

fn search_hits(session: &crate::core::session::VaultSession, token: &str) -> u32 {
    let guard = session.search.read();
    let search = guard.as_ref().expect("search installed");
    search
        .search_content_with_options(token, 10, basalt_types::SearchOptions::default())
        .total_hits
}

fn search_paths(session: &crate::core::session::VaultSession, token: &str) -> Vec<String> {
    let guard = session.search.read();
    let search = guard.as_ref().expect("search installed");
    search
        .search_content_with_options(token, 10, basalt_types::SearchOptions::default())
        .files
        .into_iter()
        .map(|file| file.path)
        .collect()
}

fn install_stores(root: &Path, session: &crate::core::session::VaultSession) {
    let search = SearchState::open_fast(&root.join(".search-index"), root, vec![]).unwrap();
    *session.search.write() = Some(search);
    session.install_workspace_db().unwrap();
}

fn create_note_via_lane(st: &WriteState, lock: &Arc<Mutex<()>>, abs: &Path, content: &str) {
    let mut req = CommitRequest::new(
        abs.to_path_buf(),
        ExpectedRev::Absent,
        false,
        IndexPolicy::Note,
    )
    .recovery(crate::commands::recovery::REASON_EDITED);
    req.cache_body = true;
    req.touch_timestamps = true;
    st.commit(lock, req, |_| Ok(content.to_string())).unwrap();
}

fn canonical(path: &Path) -> std::path::PathBuf {
    basalt_types::path_utils::canonicalize(path).unwrap()
}

#[test]
fn delete_commits_tail_recovery_cache_revision_search_and_notify() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let mut st = WriteState::from_session(&session);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&seen);
    st.notify_base_paths = Some(Arc::new(move |paths: &[String]| {
        sink.lock().extend(paths.iter().cloned());
    }));

    let abs = root.join("note.md");
    let lock = session.note_write_lock(&abs);
    let content = "---\ntags: [tagdelete]\n---\nuniquedeletetoken\n";
    create_note_via_lane(&st, &lock, &abs, content);
    assert_eq!(search_hits(&session, "uniquedeletetoken"), 1);
    assert_eq!(session.get_cached_note("note.md").as_deref(), Some(content));
    let rev_before = session.body_revision();
    let abs_canonical = canonical(&abs);
    st.self_writes.lock().clear();
    seen.lock().clear();

    let outcome = st
        .commit_delete(
            &lock,
            DeleteRequest::new(abs.clone()).recovery(crate::core::workspace::REASON_DELETED),
        )
        .unwrap();

    assert_eq!(outcome.relative_path, "note.md");
    assert_eq!(outcome.rev, compute_md5(content.as_bytes()));
    assert!(!abs.exists());
    assert_eq!(session.body_revision(), rev_before + 1);
    assert_eq!(session.get_cached_note("note.md"), None);
    assert!(
        st.self_writes.lock().contains(&abs_canonical),
        "delete registers the self-write marker before unlinking"
    );
    assert!(session.vault.read().metadata("note.md").is_none());
    assert_eq!(search_hits(&session, "uniquedeletetoken"), 0);

    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db.get_note_metadata("note.md").unwrap().is_none());
    assert!(!db.get_all_stamps().unwrap().contains_key("note.md"));

    let workspace = session.current_workspace_db().unwrap();
    let versions = workspace.list_recovery_versions("note.md").unwrap();
    let deleted = versions
        .iter()
        .find(|version| version.reason == crate::core::workspace::REASON_DELETED)
        .expect("delete captured a recovery version");
    assert_eq!(
        workspace
            .get_recovery_version("note.md", deleted.timestamp)
            .unwrap()
            .as_deref(),
        Some(content)
    );
    assert_eq!(*seen.lock(), vec!["note.md".to_string()]);
}

#[test]
fn delete_cas_conflict_mutates_nothing() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let abs = root.join("note.md");
    let lock = session.note_write_lock(&abs);
    let content = "---\ntags: [tagcas]\n---\nuniquecasdelete\n";
    create_note_via_lane(&st, &lock, &abs, content);
    let rev_before = session.body_revision();
    st.self_writes.lock().clear();

    let err = st
        .commit_delete(
            &lock,
            DeleteRequest::new(abs.clone())
                .expected(ExpectedRev::Rev("deadbeef".to_string()))
                .recovery(crate::core::workspace::REASON_DELETED),
        )
        .unwrap_err();

    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), content);
    assert!(session.vault.read().metadata("note.md").is_some());
    assert_eq!(search_hits(&session, "uniquecasdelete"), 1);
    assert_eq!(session.body_revision(), rev_before);
    assert!(!st.self_writes.lock().contains(&canonical(&abs)));
}

#[test]
fn delete_and_rename_reject_paths_outside_vault() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    let st = WriteState::from_session(&session);
    let outside_dir = tempfile::tempdir().unwrap();
    let outside = outside_dir.path().join("outside.md");
    std::fs::write(&outside, "outside").unwrap();

    let outside_lock = session.note_write_lock(&outside);
    let err = st
        .commit_delete(&outside_lock, DeleteRequest::new(outside.clone()))
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&outside).unwrap(), "outside");

    let inside = root.join("inside.md");
    std::fs::write(&inside, "inside").unwrap();
    session.vault.write().add_note("inside.md", "inside");
    let inside_lock = session.note_write_lock(&inside);
    let err = st
        .commit_rename(
            &inside_lock,
            &outside_lock,
            RenameRequest::new(inside.clone(), outside.clone()),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&inside).unwrap(), "inside");
    assert_eq!(std::fs::read_to_string(&outside).unwrap(), "outside");
}

#[cfg(unix)]
#[test]
fn delete_io_failure_keeps_bytes_and_derived_state() {
    use std::os::unix::fs::PermissionsExt;
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let locked = root.join("locked");
    std::fs::create_dir_all(&locked).unwrap();
    let abs = locked.join("note.md");
    let lock = session.note_write_lock(&abs);
    let content = "uniqueiofailtoken\n";
    create_note_via_lane(&st, &lock, &abs, content);
    let rev_before = session.body_revision();
    st.self_writes.lock().clear();

    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = st.commit_delete(&lock, DeleteRequest::new(abs.clone()));
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();

    assert!(result.is_err(), "unlink in a read-only directory must fail");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), content);
    assert!(session.vault.read().metadata("locked/note.md").is_some());
    assert_eq!(search_hits(&session, "uniqueiofailtoken"), 1);
    assert_eq!(session.body_revision(), rev_before);
    assert!(!st.self_writes.lock().contains(&canonical(&abs)));

    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db.get_note_metadata("locked/note.md").unwrap().is_some());
}

#[test]
fn rename_commits_tail_recovery_cache_revision_search_and_notify() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let mut st = WriteState::from_session(&session);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&seen);
    st.notify_base_paths = Some(Arc::new(move |paths: &[String]| {
        sink.lock().extend(paths.iter().cloned());
    }));

    let from_abs = root.join("from.md");
    let from_lock = session.note_write_lock(&from_abs);
    let content = "---\ntags: [tagrename]\n---\nuniquerenametoken [[target]]\n";
    create_note_via_lane(&st, &from_lock, &from_abs, content);
    session.vault.write().add_note("target.md", "# Target\n");
    let workspace_before = session.current_workspace_db().unwrap();
    assert!(!workspace_before
        .list_recovery_versions("from.md")
        .unwrap()
        .is_empty());
    assert_eq!(search_hits(&session, "uniquerenametoken"), 1);
    let rev_before = session.body_revision();
    let from_canonical = canonical(&from_abs);
    st.self_writes.lock().clear();
    seen.lock().clear();

    let to_abs = root.join("nested").join("renamed.md");
    let to_lock = session.note_write_lock(&to_abs);
    let outcome = st
        .commit_rename(
            &from_lock,
            &to_lock,
            RenameRequest::new(from_abs.clone(), to_abs.clone())
                .recovery(crate::commands::recovery::REASON_EDITED),
        )
        .unwrap();

    assert_eq!(outcome.from_relative_path, "from.md");
    assert_eq!(outcome.to_relative_path, "nested/renamed.md");
    assert_eq!(outcome.rev, compute_md5(content.as_bytes()));
    assert!(!from_abs.exists());
    assert_eq!(std::fs::read_to_string(&to_abs).unwrap(), content);
    assert_eq!(session.body_revision(), rev_before + 1);
    assert_eq!(session.get_cached_note("from.md"), None);
    assert_eq!(
        session.get_cached_note("nested/renamed.md").as_deref(),
        Some(content)
    );
    {
        let markers = st.self_writes.lock();
        assert!(markers.contains(&from_canonical));
        assert!(markers.contains(&canonical(&to_abs)));
        assert!(markers.contains(&canonical(&root.join("nested"))));
    }
    {
        let vault = session.vault.read();
        assert!(vault.metadata("from.md").is_none());
        let meta = vault
            .metadata("nested/renamed.md")
            .expect("renamed note indexed");
        assert!(meta.tags().iter().any(|tag| tag == "tagrename"));
        assert!(meta.links().iter().any(|link| link == "target"));
        assert_eq!(
            vault.tag_notes("tagrename"),
            vec!["nested/renamed.md".to_string()]
        );
    }
    assert_eq!(
        search_paths(&session, "uniquerenametoken"),
        vec!["nested/renamed.md".to_string()]
    );

    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db.get_note_metadata("from.md").unwrap().is_none());
    assert!(db.get_note_metadata("nested/renamed.md").unwrap().is_some());
    let stamps = db.get_all_stamps().unwrap();
    assert!(!stamps.contains_key("from.md"));
    assert_eq!(
        stamps.get("nested/renamed.md"),
        basalt_vault::indexer::file_stamp(&to_abs).as_ref()
    );

    let workspace = session.current_workspace_db().unwrap();
    assert!(workspace
        .list_recovery_versions("from.md")
        .unwrap()
        .is_empty());
    let versions = workspace
        .list_recovery_versions("nested/renamed.md")
        .unwrap();
    assert!(!versions.is_empty());
    assert_eq!(
        workspace
            .get_recovery_version("nested/renamed.md", versions[0].timestamp)
            .unwrap()
            .as_deref(),
        Some(content)
    );
    assert_eq!(
        *seen.lock(),
        vec!["from.md".to_string(), "nested/renamed.md".to_string()]
    );
}

#[test]
fn rename_rejects_target_collision_and_cas_conflict() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let from_abs = root.join("from.md");
    let from_lock = session.note_write_lock(&from_abs);
    let from_content = "uniqueconflicttoken from\n";
    create_note_via_lane(&st, &from_lock, &from_abs, from_content);
    let existing_abs = root.join("existing.md");
    let existing_lock = session.note_write_lock(&existing_abs);
    create_note_via_lane(&st, &existing_lock, &existing_abs, "existing body\n");
    let rev_before = session.body_revision();
    st.self_writes.lock().clear();

    let err = st
        .commit_rename(
            &from_lock,
            &existing_lock,
            RenameRequest::new(from_abs.clone(), existing_abs.clone()),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&from_abs).unwrap(), from_content);
    assert_eq!(
        std::fs::read_to_string(&existing_abs).unwrap(),
        "existing body\n"
    );
    assert_eq!(session.body_revision(), rev_before);
    assert!(session.vault.read().metadata("from.md").is_some());
    assert!(session.vault.read().metadata("existing.md").is_some());
    assert!(st.self_writes.lock().is_empty());

    let dest_abs = root.join("dest.md");
    let dest_lock = session.note_write_lock(&dest_abs);
    let err = st
        .commit_rename(
            &from_lock,
            &dest_lock,
            RenameRequest::new(from_abs.clone(), dest_abs.clone())
                .expected(ExpectedRev::Rev("deadbeef".to_string())),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&from_abs).unwrap(), from_content);
    assert!(!dest_abs.exists());
    assert_eq!(session.body_revision(), rev_before);
    assert_eq!(search_hits(&session, "uniqueconflicttoken"), 1);
    assert!(st.self_writes.lock().is_empty());

    let err = st
        .commit_rename(
            &from_lock,
            &from_lock,
            RenameRequest::new(from_abs.clone(), from_abs.clone()),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&from_abs).unwrap(), from_content);
}

#[cfg(unix)]
#[test]
fn rename_io_failure_restores_source_and_markers() {
    use std::os::unix::fs::PermissionsExt;
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let from_abs = root.join("from.md");
    let from_lock = session.note_write_lock(&from_abs);
    let content = "uniquerenamefailtoken\n";
    create_note_via_lane(&st, &from_lock, &from_abs, content);
    let locked = root.join("locked");
    std::fs::create_dir_all(&locked).unwrap();
    let dest_abs = locked.join("renamed.md");
    let dest_lock = session.note_write_lock(&dest_abs);
    let rev_before = session.body_revision();
    st.self_writes.lock().clear();

    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = st.commit_rename(
        &from_lock,
        &dest_lock,
        RenameRequest::new(from_abs.clone(), dest_abs.clone())
            .recovery(crate::commands::recovery::REASON_EDITED),
    );
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();

    assert!(
        result.is_err(),
        "rename into a read-only directory must fail"
    );
    assert_eq!(std::fs::read_to_string(&from_abs).unwrap(), content);
    assert!(!dest_abs.exists());
    assert!(session.vault.read().metadata("from.md").is_some());
    assert!(session.vault.read().metadata("locked/renamed.md").is_none());
    assert_eq!(search_hits(&session, "uniquerenamefailtoken"), 1);
    assert_eq!(session.body_revision(), rev_before);
    assert!(st.self_writes.lock().is_empty());

    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db.get_note_metadata("from.md").unwrap().is_some());
    assert!(db.get_note_metadata("locked/renamed.md").unwrap().is_none());
    let workspace = session.current_workspace_db().unwrap();
    assert!(!workspace
        .list_recovery_versions("from.md")
        .unwrap()
        .is_empty());
    assert!(workspace
        .list_recovery_versions("locked/renamed.md")
        .unwrap()
        .is_empty());
}

#[test]
fn rename_moves_non_note_asset_bytes_without_note_rows() {
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let from_abs = root.join("image.bin");
    let bytes = [0u8, 1, 2, 3, 255, 254];
    std::fs::write(&from_abs, bytes).unwrap();
    let from_lock = session.note_write_lock(&from_abs);
    let to_abs = root.join("moved.bin");
    let to_lock = session.note_write_lock(&to_abs);
    let rev_before = session.body_revision();

    let outcome = st
        .commit_rename(
            &from_lock,
            &to_lock,
            RenameRequest::new(from_abs.clone(), to_abs.clone()),
        )
        .unwrap();

    assert_eq!(outcome.to_relative_path, "moved.bin");
    assert!(!from_abs.exists());
    assert_eq!(std::fs::read(&to_abs).unwrap(), bytes);
    assert_eq!(session.body_revision(), rev_before + 1);
    assert!(session.vault.read().metadata("from.md").is_none());
    assert!(session.vault.read().metadata("moved.bin").is_none());
    assert_eq!(session.get_cached_note("moved.bin"), None);
    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db.get_note_metadata("from.md").unwrap().is_none());
    assert!(db.get_note_metadata("moved.bin").unwrap().is_none());
}

fn tree_vault() -> (tempfile::TempDir, std::path::PathBuf, crate::app_state::AppState) {
    let dir = tempfile::tempdir().unwrap();
    let root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
    let state = crate::app_state::AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    *state.session.write() = Some(session);
    (dir, root, state)
}

#[test]
fn tree_rename_commits_descendant_tail_workspace_and_notify() {
    let (_dir, root, state) = tree_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let mut st = WriteState::from_session(&session);
    let note_a = root.join("Project/a.md");
    let lock_a = session.note_write_lock(&note_a);
    let content_a = "---\ntags: [tree]\n---\nuniquetreetoken [[Project/a.md]]\n";
    create_note_via_lane(&st, &lock_a, &note_a, content_a);
    let note_b = root.join("Project/b.md");
    let lock_b = session.note_write_lock(&note_b);
    create_note_via_lane(&st, &lock_b, &note_b, "second note\n");

    let data_base = root.join("Project/data.base");
    std::fs::write(&data_base, "views: []\n").unwrap();
    {
        let mut vault = session.vault.write();
        if let Some(info) = basalt_vault::build_asset_info(&data_base, &root) {
            vault.upsert_asset(info);
        }
    }

    let workspace = session.current_workspace_db().unwrap();
    workspace
        .save_file_view_state("Project/a.md", b"view-state")
        .unwrap();
    workspace
        .patch_folder_view_state(&crate::workspace::FolderViewStatePatch {
            path: "".to_string(),
            manual_order: Some(vec!["Project".to_string(), "other.md".to_string()]),
            ..Default::default()
        })
        .unwrap();
    workspace
        .patch_folder_view_state(&crate::workspace::FolderViewStatePatch {
            path: "Project".to_string(),
            manual_order: Some(vec![
                "Project/a.md".to_string(),
                "Project/b.md".to_string(),
            ]),
            ..Default::default()
        })
        .unwrap();
    workspace
        .capture_version(
            "Project/a.md",
            "snapshot body",
            "edited",
            1_700_000_000_000,
            true,
        )
        .unwrap();
    let rev_before = session.body_revision();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&seen);
    st.notify_base_paths = Some(Arc::new(move |paths: &[String]| {
        sink.lock().extend(paths.iter().cloned());
    }));
    st.self_writes.lock().clear();

    let outcome = st
        .commit_tree_rename(
            RenameRequest::new(root.join("Project"), root.join("Docs")).noun("folder"),
        )
        .unwrap();

    assert_eq!(outcome.to_relative_path, "Docs");
    assert!(outcome
        .moved
        .contains(&("Project/a.md".to_string(), "Docs/a.md".to_string())));
    assert!(outcome
        .moved
        .contains(&("Project/b.md".to_string(), "Docs/b.md".to_string())));
    assert!(!root.join("Project").exists());
    assert_eq!(std::fs::read_to_string(root.join("Docs/a.md")).unwrap(), content_a);
    assert_eq!(session.body_revision(), rev_before + 1);
    assert_eq!(session.get_cached_note("Project/a.md"), None);
    assert_eq!(
        session.get_cached_note("Docs/a.md").as_deref(),
        Some(content_a)
    );
    {
        let markers = st.self_writes.lock();
        for marker in [
            root.join("Project"),
            root.join("Docs"),
            root.join("Project/a.md"),
            root.join("Project/b.md"),
            root.join("Docs/a.md"),
            root.join("Docs/b.md"),
        ] {
            assert!(markers.contains(&marker), "missing marker {marker:?}");
        }
    }
    {
        let vault = session.vault.read();
        assert!(vault.metadata("Project/a.md").is_none());
        let meta = vault.metadata("Docs/a.md").expect("moved note indexed");
        assert!(meta.tags().iter().any(|tag| tag == "tree"));
        assert!(vault.metadata("Project/b.md").is_none());
        assert!(vault.metadata("Docs/b.md").is_some());
        assert!(vault.asset_index.get("Project/data.base").is_none());
        let asset = vault
            .asset_index
            .get("Docs/data.base")
            .expect("descendant asset rekeyed");
        assert_eq!(asset.file_name(), "data.base");
    }
    assert_eq!(
        search_paths(&session, "uniquetreetoken"),
        vec!["Docs/a.md".to_string()]
    );
    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db.get_note_metadata("Project/a.md").unwrap().is_none());
    assert!(db.get_note_metadata("Docs/a.md").unwrap().is_some());
    let stamps = db.get_all_stamps().unwrap();
    assert!(!stamps.contains_key("Project/a.md"));
    assert!(stamps.contains_key("Docs/a.md"));

    assert!(workspace.get_folder_view_state("Project").unwrap().is_none());
    let docs_state = workspace.get_folder_view_state("Docs").unwrap().unwrap();
    assert_eq!(
        docs_state.manual_order,
        ["Docs/a.md".to_string(), "Docs/b.md".to_string()]
    );
    assert_eq!(
        workspace
            .get_folder_view_state("")
            .unwrap()
            .unwrap()
            .manual_order,
        ["Docs".to_string(), "other.md".to_string()]
    );
    assert_eq!(
        workspace
            .get_file_view_state("Docs/a.md")
            .unwrap()
            .as_deref(),
        Some(&b"view-state"[..])
    );
    assert!(workspace.get_file_view_state("Project/a.md").unwrap().is_none());
    assert!(workspace
        .list_recovery_versions("Project/a.md")
        .unwrap()
        .is_empty());
    assert_eq!(
        workspace
            .get_recovery_version("Docs/a.md", 1_700_000_000_000)
            .unwrap()
            .as_deref(),
        Some("snapshot body")
    );
    let notified = seen.lock();
    assert!(notified.contains(&"Project".to_string()));
    assert!(notified.contains(&"Docs".to_string()));
    assert!(notified.contains(&"Docs/a.md".to_string()));
}

#[test]
fn tree_rename_rejects_collision_descendant_and_rolls_back_io_failure() {
    let (_dir, root, state) = tree_vault();
    let session = state.session().unwrap();
    let note = root.join("Project/a.md");
    std::fs::create_dir_all(note.parent().unwrap()).unwrap();
    std::fs::write(&note, "project body\n").unwrap();
    session.vault.write().add_note("Project/a.md", "project body\n");
    let st = WriteState::from_session(&session);

    std::fs::create_dir_all(root.join("Taken")).unwrap();
    st.self_writes.lock().clear();
    let err = st
        .commit_tree_rename(
            RenameRequest::new(root.join("Project"), root.join("Taken")).noun("folder"),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert!(note.exists());
    assert!(st.self_writes.lock().is_empty());

    let err = st
        .commit_tree_rename(
            RenameRequest::new(root.join("Project"), root.join("Project/Moved")).noun("folder"),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert!(note.exists());
    assert!(st.self_writes.lock().is_empty());

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let locked = root.join("Locked");
        std::fs::create_dir_all(&locked).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o555)).unwrap();
        let result = st.commit_tree_rename(
            RenameRequest::new(root.join("Project"), locked.join("Moved")).noun("folder"),
        );
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(result.is_err(), "rename into read-only folder must fail");
        assert_eq!(std::fs::read_to_string(&note).unwrap(), "project body\n");
        assert!(session.vault.read().metadata("Project/a.md").is_some());
        assert!(st.self_writes.lock().is_empty());
    }
}

#[cfg(unix)]
#[test]
fn rename_and_tree_rename_reject_symlink_escape() {
    use std::os::unix::fs::symlink;
    let dir = tempfile::tempdir().unwrap();
    let root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
    let state = crate::app_state::AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    *state.session.write() = Some(session.clone());
    let st = WriteState::from_session(&session);
    let outside_dir = tempfile::tempdir().unwrap();
    let outside_file = outside_dir.path().join("outside.md");
    std::fs::write(&outside_file, "outside\n").unwrap();
    symlink(&outside_file, root.join("escape.md")).unwrap();
    let from_lock = session.note_write_lock(&root.join("escape.md"));
    let to_lock = session.note_write_lock(&root.join("renamed.md"));
    let err = st
        .commit_rename(
            &from_lock,
            &to_lock,
            RenameRequest::new(root.join("escape.md"), root.join("renamed.md")),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&outside_file).unwrap(), "outside\n");
    assert!(!root.join("renamed.md").exists());
    assert!(st.self_writes.lock().is_empty());

    let outside_tree = outside_dir.path().join("tree");
    std::fs::create_dir_all(&outside_tree).unwrap();
    std::fs::write(outside_tree.join("secret.md"), "secret\n").unwrap();
    symlink(&outside_tree, root.join("escape_tree")).unwrap();
    let err = st
        .commit_tree_rename(
            RenameRequest::new(root.join("escape_tree"), root.join("moved_tree")).noun("folder"),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(
        std::fs::read_to_string(outside_tree.join("secret.md")).unwrap(),
        "secret\n"
    );
    assert!(!root.join("moved_tree").exists());
    assert!(st.self_writes.lock().is_empty());
}

#[test]
fn rename_rejects_existing_directory_target() {
    let (_dir, root, state) = tree_vault();
    let session = state.session().unwrap();
    let from = root.join("inside.md");
    std::fs::write(&from, "inside\n").unwrap();
    session.vault.write().add_note("inside.md", "inside\n");
    let target = root.join("taken");
    std::fs::create_dir_all(&target).unwrap();
    let st = WriteState::from_session(&session);
    let from_lock = session.note_write_lock(&from);
    let to_lock = session.note_write_lock(&target);
    let err = st
        .commit_rename(
            &from_lock,
            &to_lock,
            RenameRequest::new(from.clone(), target.clone()),
        )
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&from).unwrap(), "inside\n");
    assert!(target.is_dir());
    assert!(st.self_writes.lock().is_empty());
}

#[test]
fn tree_rename_serializes_concurrent_descendant_create() {
    let (_dir, root, state) = tree_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let base = root.join("Project/a.md");
    let base_lock = session.note_write_lock(&base);
    create_note_via_lane(&st, &base_lock, &base, "base tree note\n");

    let new_abs = root.join("Project/new.md");
    let new_content = "uniquecreateduringrename\n";
    let (entered_tx, entered_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    let creator_st = st.clone();
    let creator_abs = new_abs.clone();
    let creator_lock = session.note_write_lock(&new_abs);
    let creator = std::thread::spawn(move || {
        let mut req = CommitRequest::new(
            creator_abs,
            ExpectedRev::Absent,
            false,
            IndexPolicy::Note,
        )
        .recovery(crate::commands::recovery::REASON_EDITED);
        req.touch_timestamps = true;
        req.cache_body = true;
        creator_st
            .commit(&creator_lock, req, |_existing| {
                entered_tx.send(()).unwrap();
                release_rx.recv().unwrap();
                Ok(new_content.to_string())
            })
            .unwrap();
    });
    entered_rx
        .recv()
        .expect("creator entered prepare holding the structural read guard");

    let (renamed_tx, renamed_rx) = std::sync::mpsc::channel();
    let renamer_st = st.clone();
    let renamer_root = root.clone();
    let renamer = std::thread::spawn(move || {
        let outcome = renamer_st
            .commit_tree_rename(
                RenameRequest::new(
                    renamer_root.join("Project"),
                    renamer_root.join("Docs"),
                )
                .noun("folder"),
            )
            .unwrap();
        renamed_tx.send(()).unwrap();
        outcome
    });
    assert!(
        renamed_rx
            .recv_timeout(std::time::Duration::from_millis(100))
            .is_err(),
        "tree rename must wait for the in-flight descendant create"
    );

    release_tx.send(()).unwrap();
    creator.join().unwrap();
    let outcome = renamer.join().unwrap();

    assert!(outcome
        .moved
        .contains(&("Project/new.md".to_string(), "Docs/new.md".to_string())));
    assert!(!root.join("Project").exists(), "old folder must not resurrect");
    assert_eq!(
        std::fs::read_to_string(root.join("Docs/new.md")).unwrap(),
        new_content
    );
    assert_eq!(search_paths(&session, "uniquecreateduringrename"), vec!["Docs/new.md".to_string()]);
    assert_eq!(session.get_cached_note("Project/new.md"), None);
    assert_eq!(session.get_cached_note("Docs/new.md").as_deref(), Some(new_content));
    {
        let vault = session.vault.read();
        assert!(vault.metadata("Project/new.md").is_none());
        assert!(vault.metadata("Docs/new.md").is_some());
    }
    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db.get_note_metadata("Project/new.md").unwrap().is_none());
    assert!(db.get_note_metadata("Docs/new.md").unwrap().is_some());
    let stamps = db.get_all_stamps().unwrap();
    assert!(!stamps.contains_key("Project/new.md"));
    assert!(stamps.contains_key("Docs/new.md"));
}

#[test]
fn tree_rename_serializes_concurrent_descendant_write() {
    let (_dir, root, state) = tree_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let note = root.join("Project/a.md");
    let note_lock = session.note_write_lock(&note);
    create_note_via_lane(&st, &note_lock, &note, "before writer\n");
    let updated = "uniquewrittenduringrename\n";

    let (entered_tx, entered_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    let writer_st = st.clone();
    let writer_abs = note.clone();
    let writer_lock = session.note_write_lock(&note);
    let writer = std::thread::spawn(move || {
        let mut req = CommitRequest::new(
            writer_abs,
            ExpectedRev::Blind,
            false,
            IndexPolicy::Note,
        )
        .recovery(crate::commands::recovery::REASON_EDITED);
        req.touch_timestamps = true;
        req.cache_body = true;
        writer_st
            .commit(&writer_lock, req, |_existing| {
                entered_tx.send(()).unwrap();
                release_rx.recv().unwrap();
                Ok(updated.to_string())
            })
            .unwrap();
    });
    entered_rx
        .recv()
        .expect("writer entered prepare holding the structural read guard");

    let (renamed_tx, renamed_rx) = std::sync::mpsc::channel();
    let renamer_st = st.clone();
    let renamer_root = root.clone();
    let renamer = std::thread::spawn(move || {
        let outcome = renamer_st
            .commit_tree_rename(
                RenameRequest::new(
                    renamer_root.join("Project"),
                    renamer_root.join("Docs"),
                )
                .noun("folder"),
            )
            .unwrap();
        renamed_tx.send(()).unwrap();
        outcome
    });
    assert!(
        renamed_rx
            .recv_timeout(std::time::Duration::from_millis(100))
            .is_err(),
        "tree rename must wait for the in-flight descendant write"
    );

    release_tx.send(()).unwrap();
    writer.join().unwrap();
    let outcome = renamer.join().unwrap();

    assert!(outcome
        .moved
        .contains(&("Project/a.md".to_string(), "Docs/a.md".to_string())));
    assert!(!root.join("Project").exists());
    assert_eq!(std::fs::read_to_string(root.join("Docs/a.md")).unwrap(), updated);
    assert_eq!(search_paths(&session, "uniquewrittenduringrename"), vec!["Docs/a.md".to_string()]);
    {
        let vault = session.vault.read();
        assert!(vault.metadata("Project/a.md").is_none());
        assert!(vault.metadata("Docs/a.md").is_some());
    }
    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db.get_note_metadata("Project/a.md").unwrap().is_none());
    assert!(db.get_note_metadata("Docs/a.md").unwrap().is_some());
}

#[cfg(unix)]
#[test]
fn failed_tree_rename_removes_created_parent_dirs_only() {
    use std::os::unix::fs::PermissionsExt;
    let (_dir, root, state) = tree_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let source_parent = root.join("RoParent");
    let source = source_parent.join("Project");
    std::fs::create_dir_all(&source).unwrap();
    let note = source.join("a.md");
    let content = "uniquefailedrename\n";
    let note_lock = session.note_write_lock(&note);
    create_note_via_lane(&st, &note_lock, &note, content);
    st.self_writes.lock().clear();
    let rev_before = session.body_revision();

    std::fs::set_permissions(&source_parent, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = st.commit_tree_rename(
        RenameRequest::new(source.clone(), root.join("New/Deep/Project")).noun("folder"),
    );
    assert!(result.is_err(), "rename from a read-only parent must fail");
    assert!(note.exists());
    assert!(!root.join("New").exists(), "newly created destination parents must be removed");
    assert_eq!(session.body_revision(), rev_before);
    assert!(st.self_writes.lock().is_empty());
    assert!(session
        .vault
        .read()
        .metadata("RoParent/Project/a.md")
        .is_some());
    assert!(session
        .vault
        .read()
        .metadata("New/Deep/Project/a.md")
        .is_none());
    assert_eq!(
        search_paths(&session, "uniquefailedrename"),
        vec!["RoParent/Project/a.md".to_string()]
    );
    let db = resolve_or_open_vault_db(&session.vault_db, &root).unwrap();
    assert!(db
        .get_note_metadata("RoParent/Project/a.md")
        .unwrap()
        .is_some());
    assert!(db.get_note_metadata("New/Deep/Project/a.md").unwrap().is_none());

    std::fs::create_dir_all(root.join("Existing")).unwrap();
    let result = st.commit_tree_rename(
        RenameRequest::new(source, root.join("Existing/Nested/Project")).noun("folder"),
    );
    std::fs::set_permissions(&source_parent, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(result.is_err(), "rename from a read-only parent must fail");
    assert!(root.join("Existing").is_dir(), "pre-existing parent must survive");
    assert!(
        !root.join("Existing/Nested").exists(),
        "only the newly created nested parent is removed"
    );
    assert!(st.self_writes.lock().is_empty());
}

#[cfg(unix)]
#[test]
fn failed_file_rename_removes_created_parent_dirs_only() {
    use std::os::unix::fs::PermissionsExt;
    let (root, state) = temp_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let st = WriteState::from_session(&session);
    let source_parent = root.join("RoFileParent");
    std::fs::create_dir_all(&source_parent).unwrap();
    let source = source_parent.join("note.md");
    std::fs::write(&source, "file body\n").unwrap();
    session.vault.write().add_note("RoFileParent/note.md", "file body\n");
    let from_lock = session.note_write_lock(&source);
    let to = root.join("NewFile/Deep/note.md");
    let to_lock = session.note_write_lock(&to);
    st.self_writes.lock().clear();

    std::fs::set_permissions(&source_parent, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = st.commit_rename(
        &from_lock,
        &to_lock,
        RenameRequest::new(source.clone(), to),
    );
    std::fs::set_permissions(&source_parent, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(result.is_err(), "file rename from a read-only parent must fail");
    assert!(source.exists());
    assert!(!root.join("NewFile").exists());
    assert!(st.self_writes.lock().is_empty());
}

#[test]
fn attachment_save_waits_for_structural_lock_and_tree_rename_rekeys_asset() {
    use crate::commands::assets::save::save_attachment_impl;
    use basalt_vault::attachment::Settings;

    let (_dir, root, state) = tree_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let state = Arc::new(state);
    let mut settings_map = std::collections::HashMap::new();
    settings_map.insert(
        "attachmentOrganization".to_string(),
        serde_json::json!("flat"),
    );
    settings_map.insert(
        "attachmentNaming".to_string(),
        serde_json::json!("{original_name}"),
    );
    let settings = Settings::from_map(&settings_map);
    let bytes = b"\x89PNG\r\n\x1a\nattachment-structural-lock";
    let saved_path = root.join("_attachments/pic.png");

    let (done_tx, done_rx) = std::sync::mpsc::channel();
    let writer_root = root.clone();
    let writer_state = Arc::clone(&state);
    let exclusive = session.structural_lock.write();
    let writer = std::thread::spawn(move || {
        let result = save_attachment_impl(
            "pic.png",
            bytes,
            None,
            &settings,
            &writer_root,
            &writer_state,
        );
        done_tx.send(()).unwrap();
        result
    });
    assert!(
        done_rx
            .recv_timeout(std::time::Duration::from_millis(100))
            .is_err(),
        "attachment save must wait for the exclusive structural lock"
    );
    assert!(
        !saved_path.exists(),
        "attachment directory/file must not be created while the exclusive lock is held"
    );
    drop(exclusive);

    let saved = writer.join().unwrap().expect("attachment saved");
    assert_eq!(saved.path, "_attachments/pic.png");
    assert_eq!(std::fs::read(&saved_path).unwrap(), bytes);
    assert!(session
        .vault
        .read()
        .asset_index
        .get("_attachments/pic.png")
        .is_some());

    let st = WriteState::from_session(&session);
    st.commit_tree_rename(
        RenameRequest::new(root.join("_attachments"), root.join("Assets")).noun("folder"),
    )
    .unwrap();

    assert!(!root.join("_attachments").exists());
    assert_eq!(std::fs::read(root.join("Assets/pic.png")).unwrap(), bytes);
    let vault = session.vault.read();
    assert!(vault.asset_index.get("_attachments/pic.png").is_none());
    assert!(vault.asset_index.get("Assets/pic.png").is_some());
}

#[test]
fn binary_duplicate_waits_for_structural_lock_and_tree_rename_rekeys_asset() {
    let (_dir, root, state) = tree_vault();
    let session = state.session().unwrap();
    install_stores(&root, &session);
    let docs = root.join("docs");
    std::fs::create_dir_all(&docs).unwrap();
    let source = docs.join("report.pdf");
    let bytes = b"%PDF-1.4\n\x00\xff";
    std::fs::write(&source, bytes).unwrap();
    if let Some(info) = basalt_vault::build_asset_info(&source, &root) {
        session.vault.write().upsert_asset(info);
    }
    let state = Arc::new(state);
    let duplicated = docs.join("report copy.pdf");

    let (done_tx, done_rx) = std::sync::mpsc::channel();
    let writer_state = Arc::clone(&state);
    let exclusive = session.structural_lock.write();
    let writer = std::thread::spawn(move || {
        let result =
            crate::commands::files::duplicate_file("docs/report.pdf".to_string(), &writer_state);
        done_tx.send(()).unwrap();
        result
    });
    assert!(
        done_rx
            .recv_timeout(std::time::Duration::from_millis(100))
            .is_err(),
        "binary duplicate must wait for the exclusive structural lock"
    );
    assert!(
        !duplicated.exists(),
        "binary duplicate must not write while the exclusive lock is held"
    );
    drop(exclusive);

    let dup = writer.join().unwrap().expect("binary duplicate");
    assert_eq!(dup.path, "docs/report copy.pdf");
    assert_eq!(dup.name, "report copy.pdf");
    assert_eq!(std::fs::read(&duplicated).unwrap(), bytes);
    assert!(session
        .vault
        .read()
        .asset_index
        .get("docs/report copy.pdf")
        .is_some());

    let st = WriteState::from_session(&session);
    st.commit_tree_rename(
        RenameRequest::new(root.join("docs"), root.join("Archive")).noun("folder"),
    )
    .unwrap();

    assert!(!root.join("docs").exists());
    assert_eq!(
        std::fs::read(root.join("Archive/report.pdf")).unwrap(),
        bytes
    );
    assert_eq!(
        std::fs::read(root.join("Archive/report copy.pdf")).unwrap(),
        bytes
    );
    let vault = session.vault.read();
    assert!(vault.asset_index.get("docs/report copy.pdf").is_none());
    assert!(vault.asset_index.get("Archive/report copy.pdf").is_some());
}
