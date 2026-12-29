use super::*;

fn temp_vault_with_folder() -> (std::path::PathBuf, crate::app_state::AppState) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("basalt-path-rename-test-{n}"));
    let folder = root.join("Project");
    std::fs::create_dir_all(&folder).unwrap();

    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    for (file, content) in [
        ("Project/a.md", "Self: [[Project/a.md]]\n"),
        ("Project/b.md", "I am B.\n"),
        ("c.md", "See [[Project/b]] and [[Bare]]\n"),
        ("other.md", "Unrelated [[NotHere]]\n"),
    ] {
        let p = root.join(file);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, content).unwrap();
        session.vault.write().add_note(file, content);
    }
    *state.session.write() = Some(session);
    (root, state)
}

#[test]
fn rename_folder_rewrites_path_links_and_moves_docs() {
    let (root, state) = temp_vault_with_folder();
    let folder_str = root.join("Project").to_string_lossy().to_string();

    let res = rename_path_impl(&folder_str, "Docs", &state).unwrap();

    assert_eq!(res.name, "Docs");
    assert!(root.join("Docs").is_dir(), "folder renamed on disk");
    assert!(!root.join("Project").exists(), "old folder removed");

    // Wikilinks across the vault follow the folder.
    let c = std::fs::read_to_string(root.join("c.md")).unwrap();
    assert!(c.contains("[[Docs/b]]"), "path-form link rewritten");
    assert!(c.contains("[[Bare]]"), "bare links untouched");
    let a = std::fs::read_to_string(root.join("Docs/a.md")).unwrap();
    assert!(
        a.contains("[[Docs/a.md]]"),
        "moved note's self path-link rewritten"
    );
    let other = std::fs::read_to_string(root.join("other.md")).unwrap();
    assert!(other.contains("[[NotHere]]"), "unrelated notes untouched");

    // Report the two moved documents.
    assert_eq!(res.moved.len(), 2, "both notes reported as moved");
    assert!(res
        .moved
        .iter()
        .any(|(o, n)| o.ends_with("Project/a.md") && n.ends_with("Docs/a.md")));
    assert!(res
        .moved
        .iter()
        .any(|(o, n)| o.ends_with("Project/b.md") && n.ends_with("Docs/b.md")));
    assert!(res.updated_files.iter().any(|p| p.ends_with("c.md")));
    assert!(res.updated_files.iter().any(|p| p.ends_with("Docs/a.md")));

    let session = state.session().unwrap();
    let vault = session.vault.read();
    let cached = vault.note_paths();
    assert!(
        !cached.iter().any(|p| p.contains("/Project/")),
        "old paths dropped"
    );
    assert!(
        vault
            .metadata("Docs/a.md")
            .unwrap()
            .links
            .contains(&basalt_types::CompactString::from("Docs/a.md")),
        "cached links follow the folder"
    );
    // ADR-063 regression: the external rewritten note (`c.md`) must be a
    // self-write (watcher stays silent) and its cache entry must carry the
    // rewritten link, not the pre-rename one.
    let c_abs = root.join("c.md");
    assert!(
        session.self_writes.lock().contains(&c_abs),
        "external rewritten note registered as a self-write"
    );
    assert!(
        vault
            .metadata("c.md")
            .unwrap()
            .links
            .contains(&basalt_types::CompactString::from("Docs/b")),
        "external rewritten note's cached links follow the folder"
    );
    let writes = session.self_writes.lock();
    for p in [
        root.join("Project"),
        root.join("Docs"),
        root.join("Project/a.md"),
        root.join("Project/b.md"),
        root.join("Docs/a.md"),
        root.join("Docs/b.md"),
    ] {
        assert!(writes.contains(&p), "self-write marker for {p:?}");
    }
}

#[test]
fn rename_attachment_preserves_extension() {
    let root = std::env::temp_dir().join(format!(
        "basalt-attach-rename-test-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("img.png"), "fake bytes").unwrap();
    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    *state.session.write() = Some(session);

    let old = root.join("img.png").to_string_lossy().to_string();
    let res = rename_path_impl(&old, "logo", &state).unwrap();

    assert_eq!(res.name, "logo.png");
    assert!(root.join("logo.png").is_file(), "extension preserved");
    assert!(!root.join("img.png").exists());
    assert!(res.moved.is_empty(), "attachments move no documents");

    // Explicit extension input is respected (any case).
    let res2 = rename_path_impl(
        root.join("logo.png").to_string_lossy().as_ref(),
        "final.PNG",
        &state,
    )
    .unwrap();
    assert_eq!(res2.name, "final.PNG");
    assert!(root.join("final.PNG").exists());
}

#[test]
fn rename_non_folder_rekeys_asset_and_searchable_metadata() {
    let root = std::env::temp_dir().join(format!(
        "basalt-rename-rekey-test-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("Projects.base"), "views: []\n").unwrap();
    std::fs::write(root.join("paper.pdf"), "%PDF-fake").unwrap();
    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    {
        let mut vault = session.vault.write();
        if let Some(info) = basalt_vault::build_asset_info(&root.join("Projects.base"), &root) {
            vault.upsert_asset(info);
        }
        // Searchable files live in graph metadata, not the asset index.
        vault.add_note("paper.pdf", "");
    }
    *state.session.write() = Some(session.clone());
    let revision_before = session.vault.read().content_revision();

    // .base: asset-index row must follow the rename (watcher is suppressed).
    let res = rename_path_impl(
        root.join("Projects.base").to_string_lossy().as_ref(),
        "Renamed",
        &state,
    )
    .unwrap();
    assert_eq!(res.path, "Renamed.base");
    // PDF: graph metadata must follow the rename.
    let res_pdf = rename_path_impl(
        root.join("paper.pdf").to_string_lossy().as_ref(),
        "report",
        &state,
    )
    .unwrap();
    assert_eq!(res_pdf.path, "report.pdf");

    let vault = session.vault.read();
    let open: Vec<String> = vault
        .candidates(basalt_vault::VaultCandidateScope::OpenFile, &[])
        .iter()
        .map(|c| c.path.to_string())
        .collect();
    assert!(open.contains(&"Renamed.base".to_string()), "{open:?}");
    assert!(!open.contains(&"Projects.base".to_string()), "{open:?}");
    assert!(open.contains(&"report.pdf".to_string()), "{open:?}");
    assert!(!open.contains(&"paper.pdf".to_string()), "{open:?}");
    assert!(vault.asset_index.get("Renamed.base").is_some());
    assert_eq!(
        vault.asset_index.get("Renamed.base").unwrap().file_name(),
        "Renamed.base"
    );
    assert!(vault.asset_index.get("Projects.base").is_none());
    assert!(vault.metadata("report.pdf").is_some());
    assert!(vault.metadata("paper.pdf").is_none());
    assert_ne!(
        vault.content_revision(),
        revision_before,
        "renames advance the composite content revision"
    );
    drop(vault);

    // Self-write markers for both sides suppress the watcher, so it cannot
    // resurrect the old paths.
    let writes = session.self_writes.lock();
    for p in ["Projects.base", "Renamed.base", "paper.pdf", "report.pdf"] {
        assert!(writes.contains(&root.join(p)), "self-write marker for {p}");
    }
}

#[test]
fn rename_folder_rekeys_descendant_assets() {
    let (root, state) = temp_vault_with_folder();
    std::fs::write(root.join("Project/data.base"), "views: []\n").unwrap();
    {
        let session = state.session().unwrap();
        if let Some(info) =
            basalt_vault::build_asset_info(&root.join("Project/data.base"), &root)
        {
            session.vault.write().upsert_asset(info);
        }
    }

    rename_path_impl(
        root.join("Project").to_string_lossy().as_ref(),
        "Docs",
        &state,
    )
    .unwrap();

    let session = state.session().unwrap();
    let vault = session.vault.read();
    let asset = vault
        .asset_index
        .get("Docs/data.base")
        .expect("descendant asset rekeyed to the new folder");
    assert_eq!(asset.file_name(), "data.base");
    assert!(vault.asset_index.get("Project/data.base").is_none());
    let tree: Vec<String> = vault
        .candidates(basalt_vault::VaultCandidateScope::Tree, &[])
        .iter()
        .map(|c| c.path.to_string())
        .collect();
    assert!(tree.contains(&"Docs/data.base".to_string()), "{tree:?}");
    assert!(!tree.contains(&"Project/data.base".to_string()), "{tree:?}");
}

#[test]
fn rename_path_rejects_collision_and_same_name() {
    let (root, state) = temp_vault_with_folder();
    let folder_str = root.join("Project").to_string_lossy().to_string();
    // Rename onto a folder that already exists is a collision.
    std::fs::create_dir_all(root.join("taken")).unwrap();
    let err = rename_path_impl(&folder_str, "taken", &state).unwrap_err();
    assert!(err.to_string().contains("already exists"), "got: {err}");

    // Renaming to the same (trimmed) name is a no-op rejection.
    let res = rename_path_impl(&folder_str, "Project", &state);
    assert!(
        res.is_err()
            && res
                .unwrap_err()
                .to_string()
                .contains("already has that name"),
        "same-name rename rejected"
    );
}

#[test]
fn rename_path_rejects_notes_and_invalid_names() {
    let (root, state) = temp_vault_with_folder();
    let b_str = root.join("Project/b.md").to_string_lossy().to_string();
    assert!(
        rename_path_impl(&b_str, "renamedB", &state).is_err(),
        "notes must go through rename_note"
    );
    let folder_str = root.join("Project").to_string_lossy().to_string();
    assert!(rename_path_impl(&folder_str, "a/b", &state).is_err());
    assert!(rename_path_impl(&folder_str, "..", &state).is_err());
    assert!(rename_path_impl(&folder_str, "   ", &state).is_err());
}

#[test]
fn in_app_rename_and_move_migrate_workspacedb_folder_keys_and_manual_order() {
    let (root, state) = temp_vault_with_folder();
    state
        .install_workspace_db(&root.to_string_lossy())
        .expect("install workspace db");
    std::fs::create_dir_all(root.join("Archive")).unwrap();

    let db = state.current_workspace_db().unwrap();
    db.patch_folder_view_state(&crate::workspace::FolderViewStatePatch {
        path: "".to_string(),
        manual_order: Some(vec![
            "other.md".to_string(),
            "Project".to_string(),
            "c.md".to_string(),
        ]),
        ..Default::default()
    })
    .unwrap();
    db.patch_folder_view_state(&crate::workspace::FolderViewStatePatch {
        path: "Project".to_string(),
        folders_first: Some(false),
        manual_order: Some(vec![
            "Project/b.md".to_string(),
            "Project/a.md".to_string(),
        ]),
        ..Default::default()
    })
    .unwrap();

    // Rename note inside Project -> updates Project's manual_order in place.
    crate::commands::rename_note("Project/b.md".to_string(), "renamed".to_string(), &state)
        .expect("rename note");
    assert_eq!(
        db.get_folder_view_state("Project")
            .unwrap()
            .unwrap()
            .manual_order,
        ["Project/renamed.md".to_string(), "Project/a.md".to_string()]
    );

    // Rename folder Project -> Docs -> migrates folder key and root manual_order entry.
    rename_path_impl(
        root.join("Project").to_string_lossy().as_ref(),
        "Docs",
        &state,
    )
    .expect("rename folder");
    assert_eq!(db.get_folder_view_state("Project").unwrap(), None);
    let docs_state = db.get_folder_view_state("Docs").unwrap().unwrap();
    assert!(!docs_state.folders_first);
    assert_eq!(
        docs_state.manual_order,
        ["Docs/renamed.md".to_string(), "Docs/a.md".to_string()]
    );
    assert_eq!(
        db.get_folder_view_state("").unwrap().unwrap().manual_order,
        ["other.md".to_string(), "Docs".to_string(), "c.md".to_string()]
    );

    // Move folder Docs into Archive -> migrates key to Archive/Docs and removes Docs from root manual_order.
    crate::commands::move_paths(vec!["Docs".to_string()], Some("Archive".to_string()), &state)
        .expect("move folder");
    assert_eq!(db.get_folder_view_state("Docs").unwrap(), None);
    assert!(!db
        .get_folder_view_state("Archive/Docs")
        .unwrap()
        .unwrap()
        .folders_first);
    assert_eq!(
        db.get_folder_view_state("").unwrap().unwrap().manual_order,
        ["other.md".to_string(), "c.md".to_string()]
    );

    // Move a single note out of Archive/Docs back into Archive -> updates vault cache immediately.
    crate::commands::move_paths(
        vec!["Archive/Docs/a.md".to_string()],
        Some("Archive".to_string()),
        &state,
    )
    .expect("move single note");

    {
        let session = state.session().unwrap();
        let vault = session.vault.read();
        let note_paths = vault.note_paths();
        assert!(
            !note_paths.iter().any(|p| p == "Archive/Docs/a.md"),
            "old note path must be dropped from vault cache after move_paths"
        );
        assert!(
            note_paths.iter().any(|p| p == "Archive/a.md"),
            "new note path must be indexed in vault cache after move_paths"
        );
        assert!(
            note_paths.iter().any(|p| p == "Archive/Docs/renamed.md"),
            "moved folder descendant must be re-indexed under Archive/Docs"
        );
    }

    // Re-moving from the stale pre-move path returns an error instead of touching a ghost entry.
    assert!(crate::commands::move_paths(
        vec!["Archive/Docs/a.md".to_string()],
        Some("".to_string()),
        &state,
    )
    .is_err());
}

#[test]
fn folder_rename_and_move_paths_migrate_recovery_tables_for_all_text_leaves() {
    let (root, state) = temp_vault_with_folder();
    state
        .install_workspace_db(&root.to_string_lossy())
        .expect("install workspace db");
    std::fs::create_dir_all(root.join("Archive")).unwrap();
    std::fs::write(root.join("Project/board.canvas"), "{}").unwrap();
    std::fs::write(root.join("Project/sketch.excalidraw"), "{}").unwrap();
    std::fs::write(root.join("Project/data.base"), "views: []\n").unwrap();
    std::fs::write(root.join("single.canvas"), "{}").unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("Project/board.canvas", "{}");
        vault.add_note("Project/sketch.excalidraw", "{}");
        vault.add_note("single.canvas", "{}");
        if let Some(info) = basalt_vault::build_asset_info(&root.join("Project/data.base"), &root) {
            vault.upsert_asset(info);
        }
    }

    let db = state.current_workspace_db().unwrap();
    let t0 = 1_700_000_000_000u64;
    for (p, body) in [
        ("Project/a.md", "a body"),
        ("Project/board.canvas", "canvas body"),
        ("Project/sketch.excalidraw", "excalidraw body"),
        ("Project/data.base", "base body"),
        ("single.canvas", "single body"),
        ("Archive/board.canvas", "existing dest"),
    ] {
        db.capture_version(p, body, "edited", t0, false).unwrap();
    }
    db.capture_version("Project/data.base", "pending base", "edited", t0 + 100, false)
        .unwrap();

    // 1. Single non-.md rename_path migrates recovery.
    rename_path_impl(
        root.join("single.canvas").to_string_lossy().as_ref(),
        "renamed_single",
        &state,
    )
    .unwrap();
    assert!(db.list_recovery_versions("single.canvas").unwrap().is_empty());
    assert_eq!(
        db.get_recovery_version("renamed_single.canvas", t0)
            .unwrap()
            .as_deref(),
        Some("single body")
    );

    // 2. Folder rename_path migrates all descendants + pending mark.
    rename_path_impl(
        root.join("Project").to_string_lossy().as_ref(),
        "Docs",
        &state,
    )
    .unwrap();
    for old in [
        "Project/a.md",
        "Project/board.canvas",
        "Project/sketch.excalidraw",
        "Project/data.base",
    ] {
        assert!(db.list_recovery_versions(old).unwrap().is_empty());
    }
    assert_eq!(
        db.get_recovery_version("Docs/data.base", t0)
            .unwrap()
            .as_deref(),
        Some("base body")
    );
    assert_eq!(db.pending_paths().unwrap(), vec!["Docs/data.base"]);

    // 3. move_paths merges colliding destination file and moves folder prefix.
    crate::commands::move_paths(
        vec!["Docs/board.canvas".to_string()],
        Some("Archive".to_string()),
        &state,
    )
    .unwrap();
    assert!(db.list_recovery_versions("Docs/board.canvas").unwrap().is_empty());
    assert_eq!(
        db.list_recovery_versions("Archive/board.canvas")
            .unwrap()
            .len(),
        2
    );

    crate::commands::move_paths(vec!["Docs".to_string()], Some("Archive".to_string()), &state)
        .unwrap();
    assert_eq!(
        db.get_recovery_version("Archive/Docs/a.md", t0)
            .unwrap()
            .as_deref(),
        Some("a body")
    );
    assert_eq!(
        db.get_recovery_version("Archive/Docs/sketch.excalidraw", t0)
            .unwrap()
            .as_deref(),
        Some("excalidraw body")
    );
    assert_eq!(
        db.get_recovery_version("Archive/Docs/data.base", t0)
            .unwrap()
            .as_deref(),
        Some("base body")
    );
    assert_eq!(
        db.pending_paths().unwrap(),
        vec!["Archive/Docs/data.base"]
    );
}

#[test]
fn move_paths_rejects_self_descendant_collision_and_rolls_back_io_failure() {
    let (root, state) = temp_vault_with_folder();
    std::fs::create_dir_all(root.join("Project/child")).unwrap();
    let err = crate::commands::move_paths(
        vec!["Project".to_string()],
        Some("Project/child".to_string()),
        &state,
    )
    .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert!(root.join("Project/a.md").exists());

    std::fs::create_dir_all(root.join("Archive")).unwrap();
    std::fs::write(root.join("Archive/a.md"), "existing\n").unwrap();
    let err = crate::commands::move_paths(
        vec!["Project/a.md".to_string()],
        Some("Archive".to_string()),
        &state,
    )
    .unwrap_err();
    assert!(err.to_string().contains("already contains"), "{err}");
    assert_eq!(std::fs::read_to_string(root.join("Project/a.md")).unwrap(), "Self: [[Project/a.md]]\n");
    assert_eq!(std::fs::read_to_string(root.join("Archive/a.md")).unwrap(), "existing\n");

    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.md"), "secret\n").unwrap();
        symlink(outside.path(), root.join("EscapeDir")).unwrap();
        let err = crate::commands::move_paths(
            vec!["EscapeDir".to_string()],
            Some("Archive".to_string()),
            &state,
        )
        .unwrap_err();
        assert!(matches!(err, AppError::Validation(_)), "{err}");
        assert_eq!(
            std::fs::read_to_string(outside.path().join("secret.md")).unwrap(),
            "secret\n"
        );
        assert!(!root.join("Archive/EscapeDir").exists());

        use std::os::unix::fs::PermissionsExt;
        let read_only = root.join("ReadOnly");
        std::fs::create_dir_all(&read_only).unwrap();
        std::fs::set_permissions(&read_only, std::fs::Permissions::from_mode(0o555)).unwrap();
        let result = crate::commands::move_paths(
            vec!["Project/a.md".to_string()],
            Some("ReadOnly".to_string()),
            &state,
        );
        std::fs::set_permissions(&read_only, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(result.is_err(), "move into read-only folder must fail");
        assert!(root.join("Project/a.md").exists());
        assert!(!root.join("ReadOnly/a.md").exists());
        let session = state.session().unwrap();
        assert!(session.vault.read().metadata("Project/a.md").is_some());
        assert!(session.self_writes.lock().is_empty());
    }
}

#[cfg(unix)]
#[test]
fn rename_path_rejects_symlink_folder_escape_without_touching_target() {
    use std::os::unix::fs::symlink;
    let (root, state) = temp_vault_with_folder();
    let outside = tempfile::tempdir().unwrap();
    std::fs::write(outside.path().join("secret.md"), "secret\n").unwrap();
    let link = root.join("EscapeDir");
    symlink(outside.path(), &link).unwrap();

    let err = rename_path_impl(&link.to_string_lossy(), "Moved", &state).unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(
        std::fs::read_to_string(outside.path().join("secret.md")).unwrap(),
        "secret\n"
    );
    assert!(!root.join("Moved").exists());
}
