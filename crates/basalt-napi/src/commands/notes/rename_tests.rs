use super::*;
use crate::commands::common::tests::temp_vault;

fn temp_vault_with_self_refs() -> (std::path::PathBuf, crate::app_state::AppState) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("basalt-rename-test-self-{n}"));
    std::fs::create_dir_all(&root).unwrap();

    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    for (file, content) in [
        ("a.md", "See [[b]].\n"),
        ("b.md", "Self: [[b]] and [[b|alias]].\n"),
        ("c.md", "Unrelated.\n"),
    ] {
        let p = root.join(file);
        std::fs::write(&p, content).unwrap();
        let str = p.to_string_lossy().to_string();
        session.vault.write().add_note(&str, content);
    }
    *state.session.write() = Some(session);
    (root, state)
}
#[test]
fn rename_rewrites_links_in_other_notes_and_graph() {
    let (root, state) = temp_vault();
    let b_str = root.join("b.md").to_string_lossy().to_string();

    let res = rename_note_impl(&b_str, "renamedB", &state, None).unwrap();

    assert_eq!(res.name, "renamedB");
    assert!(res.path.ends_with("renamedB.md"));
    assert!(root.join("renamedB.md").exists(), "file renamed on disk");
    assert!(!root.join("b.md").exists(), "old file removed");

    let a_str = root.join("a.md").to_string_lossy().to_string();
    let a_content = std::fs::read_to_string(&a_str).unwrap();
    assert!(a_content.contains("[[renamedB]]"), "bare link rewritten");
    assert!(
        a_content.contains("[[renamedB#Heading]]"),
        "anchored link rewritten"
    );
    assert!(
        !a_content.contains("[[b"),
        "no stale old-target links remain"
    );
    assert!(
        res.updated_files.contains(&a_str),
        "a.md reported as updated"
    );

    let session = state.session().unwrap();
    let vault = session.vault.read();
    let has_old = vault.note_paths().iter().any(|p| p == &b_str);
    let has_new = vault.note_paths().iter().any(|p| p == &res.path);
    assert!(!has_old, "old path dropped from cache");
    assert!(has_new, "new path indexed in cache");
    let a_meta = vault.metadata(&a_str).unwrap();
    assert!(
        a_meta
            .links
            .contains(&basalt_types::CompactString::from("renamedB")),
        "a.md's cached links point at the new stem"
    );
}

#[test]
fn rename_rewrites_self_links_inside_the_note() {
    let (root, state) = temp_vault_with_self_refs();
    let b_str = root.join("b.md").to_string_lossy().to_string();
    let res = rename_note_impl(&b_str, "renamedB", &state, None).unwrap();
    let content = std::fs::read_to_string(root.join("renamedB.md")).unwrap();
    assert!(content.contains("[[renamedB]]"));
    assert!(content.contains("[[renamedB|alias]]"));
    assert!(res.path.ends_with("renamedB.md"));
}

#[test]
fn rename_rejects_collision() {
    let (root, state) = temp_vault();
    let b_str = root.join("b.md").to_string_lossy().to_string();
    let err = rename_note_impl(&b_str, "c", &state, None)
        .unwrap_err()
        .to_string();
    assert!(err.contains("already exists"));
}

#[test]
fn rename_rejects_same_name() {
    let (root, state) = temp_vault();
    let b_str = root.join("b.md").to_string_lossy().to_string();
    let err = rename_note_impl(&b_str, "B", &state, None)
        .unwrap_err()
        .to_string();
    assert!(err.contains("already has that name"));
}

#[test]
fn rename_strips_trailing_md_extension() {
    let (root, state) = temp_vault();
    let b_str = root.join("b.md").to_string_lossy().to_string();
    let res = rename_note_impl(&b_str, "final.md", &state, None).unwrap();
    assert_eq!(res.name, "final");
    assert!(root.join("final.md").exists());
}

#[test]
fn rename_rejects_invalid_names() {
    let (root, state) = temp_vault();
    let b_str = root.join("b.md").to_string_lossy().to_string();
    assert!(rename_note_impl(&b_str, "   ", &state, None).is_err());
    assert!(rename_note_impl(&b_str, "a/b", &state, None).is_err());
    assert!(rename_note_impl(&b_str, "..", &state, None).is_err());
}

#[test]
fn rename_with_note_moves_attachments_and_rewrites_embeds() {
    use basalt_types::AssetInfo;
    use std::collections::HashMap;

    let (root, state) = temp_vault();
    let b_str = root.join("b.md").to_string_lossy().to_string();

    // Create _attachments/b/logo.png (simulating by_note org).
    let attach_dir = root.join("_attachments").join("b");
    std::fs::create_dir_all(&attach_dir).unwrap();
    let png_path = attach_dir.join("logo.png");
    std::fs::write(&png_path, [0x89u8, 0x50, 0x4E, 0x47]).unwrap(); // PNG magic bytes
    let attach_rel = "_attachments/b/logo.png".to_string();
    let embed_target = "_attachments/b/logo".to_string();

    state
        .session()
        .unwrap()
        .vault
        .write()
        .asset_index
        .upsert(AssetInfo {
            path: attach_rel.clone(),
            file_name: "logo.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 4,
            content_hash: "test123".into(),
            width: None,
            height: None,
            embeds_by: vec!["b.md".into()],
            linked_by: vec![],
        });

    // Note C references the asset via ![[embed_target]].
    let c_str = root.join("c.md").to_string_lossy().to_string();
    let c_content = format!("Logo: ![[{embed_target}]]\n");
    std::fs::write(&c_str, &c_content).unwrap();
    state
        .session()
        .unwrap()
        .vault
        .write()
        .add_note("c.md", &c_content);

    // Simulate by_note settings.
    let mut settings: HashMap<String, serde_json::Value> = HashMap::new();
    settings.insert(
        "attachmentOrganization".into(),
        serde_json::Value::String("by_note".into()),
    );
    settings.insert(
        "renameAttachmentsWithNote".into(),
        serde_json::Value::Bool(true),
    );
    settings.insert(
        "attachmentFolder".into(),
        serde_json::Value::String("_attachments".into()),
    );

    let res = rename_note_impl(&b_str, "renamedB", &state, Some(&settings)).unwrap();

    assert_eq!(res.name, "renamedB");
    assert!(root.join("renamedB.md").exists(), "note renamed");
    assert!(!root.join("b.md").exists(), "old note gone");

    // Asset moved from _attachments/b/ → _attachments/renamedB/.
    let new_attach = root.join("_attachments").join("renamedB").join("logo.png");
    assert!(new_attach.exists(), "asset moved to new note dir");
    assert!(!png_path.exists(), "old asset path gone");

    // Embed in note C rewritten to new path.
    let c_after = std::fs::read_to_string(&c_str).unwrap();
    assert!(
        c_after.contains("_attachments/renamedB/logo"),
        "embed rewritten: {c_after}"
    );
    assert!(
        !c_after.contains("_attachments/b/logo"),
        "old embed removed: {c_after}"
    );

    // ADR-063 regression: the rewritten referring note is a self-write and its
    // cached embeds follow, not just its on-disk content.
    let session = state.session().unwrap();
    assert!(
        session.self_writes.lock().contains(&root.join("c.md")),
        "rewritten note registered as a self-write"
    );
    assert!(
        session
            .vault
            .read()
            .metadata("c.md")
            .unwrap()
            .embeds
            .contains(&basalt_types::CompactString::from(
                "_attachments/renamedB/logo"
            )),
        "cached embeds follow the rewritten embed"
    );
}

#[test]
fn rename_drawing_file_preserves_extension() {
    let (root, state) = temp_vault();
    let draw_path = root.join("architecture.excalidraw.md");
    let scene = "---\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n---\n# Excalidraw Data\n## Text Elements\n- Microservice arch\n\n%%\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"version\":2,\"elements\":[]}\n```\n";
    std::fs::write(&draw_path, scene).unwrap();
    state
        .session()
        .unwrap()
        .vault
        .write()
        .add_note(&draw_path.to_string_lossy(), scene);

    let res =
        rename_note_impl(&draw_path.to_string_lossy(), "system_design", &state, None).unwrap();

    assert_eq!(res.name, "system_design");
    assert!(res.path.ends_with("system_design.excalidraw.md"));
    assert!(
        root.join("system_design.excalidraw.md").exists(),
        "file renamed with .excalidraw.md preserved"
    );
    assert!(
        !root.join("architecture.excalidraw.md").exists(),
        "old drawing file removed"
    );
}
#[test]
fn rename_canvas_file_preserves_extension() {
    let (root, state) = temp_vault();
    let canvas_path = root.join("board.canvas");
    let scene = r#"{"nodes":[],"edges":[]}"#;
    std::fs::write(&canvas_path, scene).unwrap();
    state
        .session()
        .unwrap()
        .vault
        .write()
        .add_note(&canvas_path.to_string_lossy(), scene);

    let res = rename_note_impl(
        &canvas_path.to_string_lossy(),
        "renamed_board",
        &state,
        None,
    )
    .unwrap();

    assert_eq!(res.name, "renamed_board");
    assert!(res.path.ends_with("renamed_board.canvas"));
    assert!(
        root.join("renamed_board.canvas").exists(),
        "file renamed with .canvas preserved"
    );
    assert!(!root.join("board.canvas").exists(), "old canvas removed");
}

#[test]
fn rename_kanban_file_preserves_extension() {
    let (root, state) = temp_vault();
    let kanban_path = root.join("project.kanban.md");
    let content = "---\nkanban-plugin: board\n---\n\n## Todo\n";
    std::fs::write(&kanban_path, content).unwrap();
    state
        .session()
        .unwrap()
        .vault
        .write()
        .add_note(&kanban_path.to_string_lossy(), content);

    let res = rename_note_impl(&kanban_path.to_string_lossy(), "sprint_42", &state, None).unwrap();

    assert_eq!(res.name, "sprint_42");
    assert!(res.path.ends_with("sprint_42.kanban.md"));
    assert!(
        root.join("sprint_42.kanban.md").exists(),
        "file renamed with .kanban.md preserved"
    );
    assert!(
        !root.join("project.kanban.md").exists(),
        "old kanban removed"
    );
}

#[test]
fn rename_with_relative_vault_paths_rewrites_wikilinks() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let p_a = root.join("notes/a.md");
    let p_b = root.join("notes/b.md");
    std::fs::create_dir_all(root.join("notes")).unwrap();
    std::fs::write(&p_a, "Link to [[b]] here.\n").unwrap();
    std::fs::write(&p_b, "# Target note\n").unwrap();
    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.to_path_buf(),
        state.generation_token(),
    ));
    session
        .vault
        .write()
        .add_note("notes/a.md", "Link to [[b]] here.\n");
    session
        .vault
        .write()
        .add_note("notes/b.md", "# Target note\n");
    *state.session.write() = Some(session);
    let res = rename_note_impl("notes/b.md", "renamed_target", &state, None).unwrap();
    assert_eq!(res.name, "renamed_target");
    assert_eq!(res.path, "notes/renamed_target.md");
    assert!(root.join("notes/renamed_target.md").exists());
    assert!(!root.join("notes/b.md").exists());

    let a_content = std::fs::read_to_string(&p_a).unwrap();
    assert!(
        a_content.contains("[[renamed_target]]"),
        "wikilink in relative note was rewritten"
    );
}

#[test]
fn rename_rewrites_markdown_style_links() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    std::fs::write(root.join("a.md"), "See [b](b.md).\n").unwrap();
    std::fs::write(root.join("b.md"), "# B\n").unwrap();
    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.to_path_buf(),
        state.generation_token(),
    ));
    session.vault.write().add_note("a.md", "See [b](b.md).\n");
    session.vault.write().add_note("b.md", "# B\n");
    *state.session.write() = Some(session);

    let result = rename_note_impl("b.md", "renamedB", &state, None).unwrap();
    assert_eq!(result.name, "renamedB");
    assert_eq!(
        std::fs::read_to_string(root.join("a.md")).unwrap(),
        "See [b](renamedB.md).\n"
    );
}

#[test]
fn rename_note_migrates_recovery_tables_for_all_text_leaves() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    std::fs::write(root.join("b.md"), "I am B.\n").unwrap();
    std::fs::write(root.join("board.canvas"), "{}").unwrap();
    std::fs::write(
        root.join("diag.excalidraw.md"),
        "---\nexcalidraw-plugin: parsed\n---\n",
    )
    .unwrap();
    std::fs::write(
        root.join("tasks.base"),
        "views:\n  - name: G\n    type: table\n",
    )
    .unwrap();
    {
        let mut vault = session.vault.write();
        vault.add_note("b.md", "I am B.\n");
        vault.add_note("board.canvas", "{}");
        vault.add_note(
            "diag.excalidraw.md",
            "---\nexcalidraw-plugin: parsed\n---\n",
        );
        if let Some(info) = basalt_vault::build_asset_info(&root.join("tasks.base"), &root) {
            vault.upsert_asset(info);
        }
    }
    *state.session.write() = Some(session);
    state
        .install_workspace_db(&root.to_string_lossy())
        .expect("install workspace db");
    let db = state.current_workspace_db().unwrap();
    let t0 = 1_700_000_000_000u64;

    for (old, new_stem, new_full, body) in [
        ("b.md", "b_next", "b_next.md", "I am B.\n"),
        ("board.canvas", "board_next", "board_next.canvas", "{}"),
        (
            "diag.excalidraw.md",
            "diag_next",
            "diag_next.excalidraw.md",
            "---\nexcalidraw-plugin: parsed\n---\n",
        ),
        (
            "tasks.base",
            "tasks_next",
            "tasks_next.base",
            "views:\n  - name: G\n    type: table\n",
        ),
    ] {
        db.capture_version(old, body, "edited", t0, false).unwrap();
        assert_eq!(
            db.capture_version(old, "queued edit", "edited", t0 + 1_000, false)
                .unwrap(),
            None
        );

        let res = rename_note_impl(old, new_stem, &state, None).unwrap();
        assert_eq!(res.path, new_full);

        assert!(db.list_recovery_versions(old).unwrap().is_empty());
        assert_eq!(
            db.get_recovery_version(new_full, t0).unwrap().as_deref(),
            Some(body)
        );
    }

    let files = db.list_recovery_files().unwrap();
    let contents = db.all_recovery_contents().unwrap();
    for old in ["b.md", "board.canvas", "diag.excalidraw.md", "tasks.base"] {
        assert!(!files.contains(&old.to_string()));
        assert!(!contents.iter().any(|(path, _)| path == old));
    }
    let pending = db.pending_paths().unwrap();
    assert_eq!(
        pending,
        vec![
            "b_next.md",
            "board_next.canvas",
            "diag_next.excalidraw.md",
            "tasks_next.base",
        ]
    );
}

#[cfg(unix)]
#[test]
fn rename_note_io_failure_rolls_back_markers_and_preserves_state() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
    std::fs::write(root.join("b.md"), "I am B.\n").unwrap();
    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    session.vault.write().add_note("b.md", "I am B.\n");
    *state.session.write() = Some(session.clone());

    std::fs::set_permissions(&root, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = rename_note_impl("b.md", "renamedB", &state, None);
    std::fs::set_permissions(&root, std::fs::Permissions::from_mode(0o755)).unwrap();

    assert!(result.is_err(), "rename in a read-only folder must fail");
    assert_eq!(std::fs::read_to_string(root.join("b.md")).unwrap(), "I am B.\n");
    assert!(!root.join("renamedB.md").exists());
    assert!(session.self_writes.lock().is_empty());
    let vault = session.vault.read();
    assert!(vault.metadata("b.md").is_some());
    assert!(vault.metadata("renamedB.md").is_none());
}

#[cfg(unix)]
#[test]
fn rename_note_rejects_symlink_escape_without_touching_target() {
    use std::os::unix::fs::symlink;
    let dir = tempfile::tempdir().unwrap();
    let root = basalt_types::path_utils::canonicalize(dir.path()).unwrap();
    let outside_dir = tempfile::tempdir().unwrap();
    let outside = outside_dir.path().join("outside.md");
    std::fs::write(&outside, "outside\n").unwrap();
    symlink(&outside, root.join("escape.md")).unwrap();
    let state = AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.clone(),
        state.generation_token(),
    ));
    *state.session.write() = Some(session.clone());

    let err = rename_note_impl("escape.md", "renamed", &state, None).unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&outside).unwrap(), "outside\n");
    assert!(!root.join("renamed.md").exists());
    assert!(session.self_writes.lock().is_empty());
}

#[test]
fn rename_note_preserves_colliding_attachment_and_skips_relocation() {
    use basalt_types::AssetInfo;
    use std::collections::HashMap;

    let (root, state) = temp_vault();
    let b_str = root.join("b.md").to_string_lossy().to_string();
    let old_dir = root.join("_attachments").join("b");
    std::fs::create_dir_all(&old_dir).unwrap();
    let old_asset = old_dir.join("logo.png");
    std::fs::write(&old_asset, [1u8, 2, 3]).unwrap();
    let new_dir = root.join("_attachments").join("renamedB");
    std::fs::create_dir_all(&new_dir).unwrap();
    let colliding = new_dir.join("logo.png");
    std::fs::write(&colliding, [9u8, 9, 9]).unwrap();

    state
        .session()
        .unwrap()
        .vault
        .write()
        .asset_index
        .upsert(AssetInfo {
            path: "_attachments/b/logo.png".into(),
            file_name: "logo.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 3,
            content_hash: "test123".into(),
            width: None,
            height: None,
            embeds_by: vec!["b.md".into()],
            linked_by: vec![],
        });
    let mut settings: HashMap<String, serde_json::Value> = HashMap::new();
    settings.insert(
        "attachmentOrganization".into(),
        serde_json::Value::String("by_note".into()),
    );
    settings.insert(
        "renameAttachmentsWithNote".into(),
        serde_json::Value::Bool(true),
    );
    settings.insert(
        "attachmentFolder".into(),
        serde_json::Value::String("_attachments".into()),
    );

    let res = rename_note_impl(&b_str, "renamedB", &state, Some(&settings)).unwrap();
    assert_eq!(res.name, "renamedB");
    assert!(root.join("renamedB.md").exists());
    assert!(!root.join("b.md").exists());
    assert_eq!(std::fs::read(&old_asset).unwrap(), vec![1u8, 2, 3]);
    assert_eq!(std::fs::read(&colliding).unwrap(), vec![9u8, 9, 9]);
    let session = state.session().unwrap();
    assert!(!session.self_writes.lock().contains(&old_asset));
    assert!(session
        .vault
        .read()
        .asset_index
        .get("_attachments/b/logo.png")
        .is_some());
}
