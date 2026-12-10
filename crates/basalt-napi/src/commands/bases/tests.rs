use std::sync::Arc;

use super::*;
use crate::{app_state::AppState, core::session::VaultSession};

fn temp_vault() -> (std::path::PathBuf, AppState) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("basalt-bases-test-{n}"));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("alpha.md"), "---\nstatus: done\n---\n# Alpha").unwrap();
    std::fs::write(root.join("beta.md"), "---\nstatus: todo\n---\n# Beta").unwrap();

    let state = AppState::default();
    let session = Arc::new(VaultSession::new(root.clone(), state.generation_token()));
    for path in ["alpha.md", "beta.md"] {
        let content = std::fs::read_to_string(root.join(path)).unwrap();
        session.vault.write().add_note(path, &content);
    }
    *state.session.write() = Some(session);
    (root, state)
}

#[test]
fn temp_vault_create_open_save_query_flow() {
    let (root, state) = temp_vault();

    let created = create_base(None, &state).expect("create");
    assert_eq!(created.name, "Untitled");
    assert_eq!(created.path, "Untitled.base");
    assert!(root.join("Untitled.base").exists());

    let source = open_base(created.path.clone(), &state).expect("open");
    assert_eq!(source, DEFAULT_BASE);

    // Unknown keys and comments survive a save untouched.
    let edited = "# keep me\nfutureKey: yes\nviews:\n  - name: Table\n    type: table\n";
    save_base(created.path.clone(), edited.to_string(), &state).expect("save");
    assert_eq!(
        std::fs::read_to_string(root.join("Untitled.base")).unwrap(),
        edited
    );

    // The asset index knows about the .base file, and it is never a note.
    let session = state.session().unwrap();
    let vault = session.vault.read();
    assert!(vault.asset_index.get("Untitled.base").is_some());
    assert!(vault.metadata("Untitled.base").is_none());
    drop(vault);

    let result =
        run_base(created.path.clone(), None, Some(0), Some(10), None, &state).expect("query");
    assert_eq!(
        result.total, 3,
        "two notes plus the .base asset are all rows"
    );
    assert_eq!(result.view, "Table");
    assert_eq!(result.shown, 3);
}

#[test]
fn create_base_defaults_to_cards_layout() {
    let (_root, state) = temp_vault();
    let created = create_base(None, &state).expect("create");
    let source = open_base(created.path.clone(), &state).expect("open");
    assert!(
        source.contains("type: cards"),
        "expected default .base to use cards layout, got:\n{source}"
    );
    let result = run_base(created.path, None, Some(0), Some(10), None, &state).expect("query");
    assert_eq!(result.view_type, "cards");
}

#[test]
fn save_base_rejects_invalid_yaml_without_writing() {
    let (_root, state) = temp_vault();
    let err = save_base("bad.base".to_string(), "views: [oops".to_string(), &state).unwrap_err();
    assert!(matches!(err, AppError::Validation(_)));
}

#[test]
fn renaming_a_base_keeps_its_suffix_and_stays_an_asset() {
    let (root, state) = temp_vault();
    create_base(None, &state).expect("create");

    let renamed = crate::commands::notes::rename_note(
        "Untitled.base".to_string(),
        "Projects".to_string(),
        &state,
    )
    .expect("rename base");

    assert_eq!(renamed.path, "Projects.base");
    assert!(root.join("Projects.base").exists());
    assert!(!root.join("Untitled.base").exists());

    let session = state.session().unwrap();
    let vault = session.vault.read();
    assert!(vault.asset_index.get("Projects.base").is_some());
    assert!(vault.asset_index.get("Untitled.base").is_none());
    // Never registered as a note: no graph node, no search document.
    assert!(vault.metadata("Projects.base").is_none());
}

#[test]
fn moving_a_base_updates_the_asset_index_and_stays_out_of_the_note_cache() {
    let (root, state) = temp_vault();
    create_base(None, &state).expect("create");
    std::fs::create_dir_all(root.join("archive")).unwrap();

    crate::commands::folders::move_paths(
        vec!["Untitled.base".to_string()],
        Some("archive".to_string()),
        &state,
    )
    .expect("move base");

    assert!(root.join("archive/Untitled.base").exists());

    let session = state.session().unwrap();
    let vault = session.vault.read();
    let moved = vault
        .asset_index
        .get("archive/Untitled.base")
        .unwrap_or_else(|| {
            panic!(
                "moved asset missing; have {:?}",
                vault
                    .asset_index
                    .all()
                    .iter()
                    .map(|a| a.path.clone())
                    .collect::<Vec<_>>()
            )
        });
    assert_eq!(moved.file_name, "Untitled.base");
    assert!(vault.asset_index.get("Untitled.base").is_none());
    assert!(vault.metadata("archive/Untitled.base").is_none());
}

#[test]
fn patch_base_writes_through_the_asset_choke_point() {
    let (root, state) = temp_vault();
    let created = create_base(None, &state).unwrap();
    let patch: basalt_bases::BaseConfigPatch = serde_json::from_str(
        r#"{"limit":1,"sort":[{"property":"file.name","direction":"DESC"}],"order":["status"]}"#,
    )
    .unwrap();
    let saved = patch_base(created.path.clone(), patch, &state).unwrap();
    assert!(saved.saved);
    let source = std::fs::read_to_string(root.join("Untitled.base")).unwrap();
    assert!(source.contains("limit: 1"));
    assert!(source.contains("direction: DESC"));
    assert!(state
        .session()
        .unwrap()
        .vault
        .read()
        .asset_index
        .get("Untitled.base")
        .is_some());
}

#[test]
fn create_base_item_applies_filter_derived_frontmatter() {
    let (root, state) = temp_vault();
    let created = create_base(None, &state).unwrap();
    let source = "views:\n  - name: Table\n    type: table\n    filters:\n      and:\n        - 'status == \"done\"'\n        - 'file.hasProperty(\"priority\")'\n";
    save_base(created.path.clone(), source.to_string(), &state).unwrap();

    let item = create_base_item(created.path.clone(), None, &state).unwrap();
    assert!(
        item.matched,
        "derived frontmatter should satisfy the view filter"
    );
    let content = std::fs::read_to_string(root.join(&item.path)).unwrap();
    assert!(content.contains("status: done"), "{content}");
    assert!(content.contains("priority:"), "{content}");
    assert!(state
        .session()
        .unwrap()
        .vault
        .read()
        .metadata(&item.path)
        .is_some());
}

#[test]
fn run_base_with_folder_uri_evaluates_without_writing_to_disk() {
    let (root, state) = temp_vault();
    std::fs::create_dir_all(root.join("projects/sub")).unwrap();
    std::fs::create_dir_all(root.join("projects/empty")).unwrap();
    std::fs::write(root.join("projects/one.md"), "# One").unwrap();
    std::fs::write(root.join("projects/sub/two.md"), "# Two").unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("projects/one.md", "# One");
        vault.add_note("projects/sub/two.md", "# Two");
    }

    let result = run_base(
        "folder://projects".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .expect("virtual folder base");

    assert!(!root.join("projects/projects.base").exists());
    assert_eq!(result.backing_base_path, None);
    assert_eq!(result.view_type, "cards");
    let rows: Vec<(&str, bool)> = result
        .rows
        .iter()
        .map(|row| (row.path.as_str(), row.is_folder.unwrap_or(false)))
        .collect();
    assert_eq!(
        rows,
        vec![
            ("projects/empty", true),
            ("projects/sub", true),
            ("projects/one.md", false),
        ]
    );
}

#[test]
fn run_base_with_folder_uri_loads_existing_folder_base_and_excludes_self() {
    let (root, state) = temp_vault();
    std::fs::create_dir_all(root.join("projects/sub")).unwrap();
    std::fs::write(root.join("projects/one.md"), "# One").unwrap();
    let base_source = "views:\n  - name: Folder List\n    type: list\n";
    std::fs::write(root.join("projects/projects.base"), base_source).unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("projects/one.md", "# One");
        if let Some(info) =
            basalt_vault::build_asset_info(&root.join("projects/projects.base"), &root)
        {
            vault.upsert_asset(info);
        }
    }

    let result = run_folder_base(
        "projects".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .expect("existing folder base");

    assert_eq!(result.view, "Folder List");
    assert_eq!(result.view_type, "list");
    assert_eq!(
        result.backing_base_path.as_deref(),
        Some("projects/projects.base")
    );
    assert!(result
        .rows
        .iter()
        .all(|row| row.path != "projects/projects.base"));
    assert!(result.rows.iter().any(|row| row.path == "projects/one.md"));
    assert!(result
        .rows
        .iter()
        .any(|row| row.path == "projects/sub" && row.is_folder == Some(true)));
}

#[test]
fn run_folder_base_rejects_missing_folder_and_vault_escape() {
    let (_root, state) = temp_vault();
    let escape = run_base(
        "folder://../outside".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .unwrap_err();
    assert!(matches!(escape, AppError::Validation(_)));

    let missing = run_base(
        "folder://does-not-exist".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .unwrap_err();
    assert!(matches!(missing, AppError::Validation(_)));
}

#[test]
fn folder_base_workspacedb_persistence_preview_reset_and_explicit_export() {
    let (root, state) = temp_vault();
    state
        .install_workspace_db(&root.to_string_lossy())
        .expect("install workspace db");

    std::fs::create_dir_all(root.join("projects/sub")).unwrap();
    std::fs::write(root.join("projects/one.md"), "# One").unwrap();
    std::fs::write(root.join("projects/two.md"), "# Two").unwrap();
    std::fs::write(root.join("projects/sub/a.md"), "# A").unwrap();
    std::fs::write(root.join("projects/sub/z.md"), "# Z").unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("projects/one.md", "# One");
        vault.add_note("projects/two.md", "# Two");
        vault.add_note("projects/sub/a.md", "# A");
        vault.add_note("projects/sub/z.md", "# Z");
    }

    // Persist customization on root (`folder://`), `projects`, and `projects/sub` without writing any .base files.
    let root_patch: crate::workspace::FolderBaseStatePatch =
        serde_json::from_value(serde_json::json!({
            "path": "folder://",
            "view_type": "list",
            "folders_first": false,
            "sort": [{ "property": "manual", "direction": "asc" }],
            "manual_order": ["beta.md", "projects", "alpha.md"],
        }))
        .unwrap();
    patch_folder_base(root_patch, &state).expect("patch root");

    let sub_patch: crate::workspace::FolderBaseStatePatch =
        serde_json::from_value(serde_json::json!({
            "path": "projects/sub",
            "sort": [{ "property": "manual", "direction": "asc" }],
            "manual_order": ["z.md", "missing.md", "a.md"],
        }))
        .unwrap();
    patch_folder_base(sub_patch, &state).expect("patch sub");

    let proj_patch: crate::workspace::FolderBaseStatePatch =
        serde_json::from_value(serde_json::json!({
            "path": "projects",
            "sort": [{ "property": "manual", "direction": "asc" }],
            "manual_order": ["two.md", "gone.md", "sub"],
        }))
        .unwrap();
    patch_folder_base(proj_patch, &state).expect("patch proj");

    // Zero .base files created in the vault.
    assert!(!root.join("projects/projects.base").exists());
    assert!(!root.join("projects/sub/sub.base").exists());
    assert!(!root.join("Untitled.base").exists());

    // Root evaluation reflects saved state.
    let root_res = run_base(
        "folder://".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .unwrap();
    assert_eq!(root_res.view_type, "list");
    assert_eq!(root_res.folders_first, Some(false));
    let root_paths: Vec<&str> = root_res.rows.iter().map(|r| r.path.as_str()).collect();
    assert_eq!(root_paths, vec!["beta.md", "projects", "alpha.md"]);

    // Projects evaluation migrates legacy child names to row keys, drops "gone.md", appends untracked "one.md", and orders sub's preview_children.
    let proj_res = run_base(
        "folder://projects".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .unwrap();
    let proj_paths: Vec<&str> = proj_res.rows.iter().map(|r| r.path.as_str()).collect();
    assert_eq!(
        proj_paths,
        vec!["projects/two.md", "projects/sub", "projects/one.md"]
    );
    assert_eq!(
        proj_res.manual_order.as_deref(),
        Some(&["projects/two.md".to_string(), "projects/sub".to_string()][..])
    );
    let sub_row = proj_res
        .rows
        .iter()
        .find(|r| r.path == "projects/sub")
        .unwrap();
    assert_eq!(
        sub_row.preview_children.as_deref(),
        Some(
            &[
                "projects/sub/z.md".to_string(),
                "projects/sub/a.md".to_string()
            ][..]
        )
    );

    // Migrated row-key order persisted to WorkspaceDb.
    let stored_proj = state
        .current_workspace_db()
        .unwrap()
        .get_folder_base_state("projects")
        .unwrap()
        .unwrap();
    assert_eq!(
        stored_proj.manual_order.as_deref(),
        Some(&["projects/two.md".to_string(), "projects/sub".to_string()][..])
    );

    // Explicit Save as .base exports valid YAML without "manual" sort and clears WorkspaceDb overrides.
    let exported = save_folder_as_base("projects".to_string(), &state).expect("export");
    assert!(exported.saved);
    assert_eq!(exported.path, "projects/projects.base");
    let yaml = std::fs::read_to_string(root.join("projects/projects.base")).unwrap();
    assert!(
        !yaml.contains("manual"),
        "Obsidian .base export must omit Basalt-only manual sort: {yaml}"
    );
    assert!(yaml.contains("file.inFolder(\"projects\")"), "{yaml}");
    assert_eq!(
        state
            .current_workspace_db()
            .unwrap()
            .get_folder_base_state("projects")
            .unwrap(),
        None,
        "save_folder_as_base must clear WorkspaceDb entry"
    );

    // Even if stale WorkspaceDb state exists alongside <folderName>.base, the .base file is authoritative.
    patch_folder_base(
        serde_json::from_value(serde_json::json!({
            "path": "projects",
            "view_type": "table",
            "manual_order": ["one.md", "two.md"],
        }))
        .unwrap(),
        &state,
    )
    .expect("patch stale state");
    let backed_res = run_base(
        "folder://projects".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .unwrap();
    assert_eq!(
        backed_res.backing_base_path.as_deref(),
        Some("projects/projects.base")
    );
    assert_eq!(backed_res.view_type, "cards");
    assert_eq!(backed_res.manual_order, None);

    // Reset to default clears WorkspaceDb entry.
    reset_folder_base("folder://".to_string(), &state).expect("reset root");
    let reset_res = run_base(
        "folder://".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .unwrap();
    assert_eq!(reset_res.view_type, "cards");
    assert_eq!(reset_res.folders_first, Some(true));
    assert_eq!(reset_res.manual_order, None);
}

#[test]
fn run_base_window_serves_continuous_windows_and_generation_isolates_cache() {
    let (root, state) = temp_vault();
    std::fs::create_dir_all(root.join("bulk")).unwrap();
    let created = create_base(None, &state).expect("create");
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.begin_note_batch();
        for i in 0..250 {
            vault.add_note(
                &format!("bulk/note-{i:03}.md"),
                &format!("---\nidx: {i}\n---\n# Note {i}"),
            );
        }
        vault.end_note_batch();
    }

    // Continuous window beyond 200 rows.
    let all = run_base_window(created.path.clone(), None, 0, 260, None, &state).expect("window");
    assert_eq!(all.total, 253);
    assert_eq!(all.shown, 253);
    assert!(!all.has_more);

    let slice = run_base_window(created.path.clone(), None, 200, 30, None, &state).expect("slice");
    assert_eq!(slice.shown, 30);
    assert_eq!(slice.offset, Some(200));
    assert!(slice.has_more);

    // Folder base continuous window.
    let folder_slice =
        run_base_window("folder://bulk".to_string(), None, 150, 100, None, &state).expect("folder");
    assert_eq!(folder_slice.total, 250);
    assert_eq!(folder_slice.shown, 100);
    assert_eq!(folder_slice.offset, Some(150));
    assert!(!folder_slice.has_more);

    // Swap VaultSession to a new generation: old cached entries must not bleed across.
    let (_root2, state2) = temp_vault();
    let created2 = create_base(None, &state2).expect("create2");
    let res2 = run_base_window(created2.path, None, 0, 50, None, &state2).expect("window2");
    assert_eq!(res2.total, 3);
}

#[test]
fn patch_base_refreshes_session_cache_and_returns_updated_initial_window() {
    let (_root, state) = temp_vault();
    let created = create_base(None, &state).expect("create");

    // Warm the BaseSessionCache with the initial cards view (all 3 rows).
    let initial = run_base_window(created.path.clone(), None, 0, 50, None, &state).expect("warm");
    assert_eq!(initial.view_type, "cards");
    assert_eq!(initial.total, 3);

    // Patch global_filters, view_type, view_data, formulas, and properties in one call.
    let patch: basalt_bases::BaseConfigPatch = serde_json::from_str(
        r#"{
            "global_filters": "status == \"done\"",
            "view_type": "table",
            "view_data": {"rowHeight": "tall"},
            "formulas": {"badge": "html(\"<b>\" + status + \"</b>\")"},
            "properties": {"status": {"displayName": "Workflow"}},
            "order": ["file.name", "status", "formula.badge"]
        }"#,
    )
    .unwrap();
    let (saved, window) =
        patch::patch_base_and_query(created.path.clone(), patch, Some(50), None, &state)
            .expect("patch_base_and_query");
    assert!(saved.saved);
    let result = window.expect("refreshed initial window");
    assert_eq!(result.view_type, "table");
    assert_eq!(result.total, 1);
    assert_eq!(result.rows[0].path, "alpha.md");
    assert_eq!(
        result.view_data.get("rowHeight").and_then(|v| v.as_str()),
        Some("tall")
    );
    assert!(result.columns.iter().any(|c| c.id == "formula.badge"));
    assert!(result
        .columns
        .iter()
        .any(|c| c.id == "status" && c.name == "Workflow"));
}

#[test]
fn mutate_then_requery_serves_updated_row_without_watcher_nudge() {
    let (root, state) = temp_vault();
    std::fs::write(root.join("task.md"), "---\nstatus: todo\n---\n# Task\n").unwrap();
    std::fs::write(
        root.join("task.base"),
        "views:\n  - name: Table\n    type: table\n    order:\n      - file.name\n      - status\n",
    )
    .unwrap();
    {
        let session = state.session().unwrap();
        let content = std::fs::read_to_string(root.join("task.md")).unwrap();
        session.vault.write().add_note("task.md", &content);
    }
    let status_of = |rows: &[basalt_bases::BaseRow]| {
        rows
            .iter()
            .find(|row| row.path == "task.md")
            .and_then(|row| row.cells.get("status"))
            .cloned()
    };
    let warm = run_base_window("task.base".to_string(), None, 0, 50, None, &state).expect("warm");
    assert_eq!(
        status_of(&warm.rows),
        Some(basalt_types::TypedValue::Text {
            value: "todo".to_string(),
        })
    );
    let res = mutate_base_properties(
        vec![NotePropertyMutation {
            path: "task.md".to_string(),
            row_id: None,
            expected_line: None,
            property: "status".to_string(),
            op: basalt_bases::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        }],
        &state,
    )
    .expect("mutate");
    assert_eq!(res.applied, 1);
    let after = run_base_window("task.base".to_string(), None, 0, 50, None, &state).expect("after");
    assert_eq!(
        status_of(&after.rows),
        Some(basalt_types::TypedValue::Text {
            value: "done".to_string(),
        })
    );
}

#[test]
fn mutate_base_properties_batch_updates_notes_vault_and_returns_key_scoped_undo() {
    let (root, state) = temp_vault();
    std::fs::write(
        root.join("alpha.md"),
        "---\n# comment\nstatus: done\ntags:\n  - work\n---\n# Alpha\nBody #inline-tag\n",
    )
    .unwrap();
    {
        let session = state.session().unwrap();
        let content = std::fs::read_to_string(root.join("alpha.md")).unwrap();
        session.vault.write().add_note("alpha.md", &content);
    }

    let res = mutate_base_properties(
        vec![
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "file.tags".to_string(),
                op: basalt_bases::PropertyMutationOp::ListAdd {
                    item: basalt_types::TypedValue::Text {
                        value: "urgent".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "beta.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string(),
                    },
                },
            },
        ],
        &state,
    )
    .expect("batch mutate");

    assert_eq!(res.applied, 2);
    assert_eq!(res.undo_entries.len(), 2);
    assert_eq!(res.body_tags_read_only.len(), 1);
    assert_eq!(res.body_tags_read_only[0].path, "alpha.md");
    assert_eq!(
        res.body_tags_read_only[0].tags,
        vec!["inline-tag".to_string()]
    );

    let alpha_disk = std::fs::read_to_string(root.join("alpha.md")).unwrap();
    assert_eq!(
        alpha_disk,
        "---\n# comment\nstatus: done\ntags:\n  - work\n  - urgent\n---\n# Alpha\nBody #inline-tag\n"
    );
    let beta_disk = std::fs::read_to_string(root.join("beta.md")).unwrap();
    assert_eq!(beta_disk, "---\nstatus: done\n---\n# Beta");

    // Key-scoped undo restores beta.md `status` to `todo` even after an unrelated edit.
    std::fs::write(
        root.join("beta.md"),
        "---\nstatus: done\npriority: 2\n---\n# Beta",
    )
    .unwrap();
    let beta_undo = res
        .undo_entries
        .iter()
        .find(|u| u.path == "beta.md")
        .unwrap();
    let undo_op = match &beta_undo.previous_value {
        Some(v) => basalt_bases::PropertyMutationOp::Set { value: v.clone() },
        None => basalt_bases::PropertyMutationOp::Clear,
    };
    mutate_base_properties(
        vec![NotePropertyMutation {
            path: beta_undo.path.clone(),
            row_id: beta_undo.row_id.clone(),
            expected_line: beta_undo.expected_line.clone(),
            property: beta_undo.key.clone(),
            op: undo_op,
        }],
        &state,
    )
    .expect("undo");
    assert_eq!(
        std::fs::read_to_string(root.join("beta.md")).unwrap(),
        "---\nstatus: todo\npriority: 2\n---\n# Beta"
    );
}

// Replaces the former validation-atomicity test: a refused mutation is now
// a typed skip, and the valid mutations in the same batch still apply.
#[test]
fn mutate_base_properties_skips_refused_mutations_and_applies_valid_ones() {
    let (root, state) = temp_vault();
    std::fs::write(root.join("tasks.md"), "- [ ] One\n- [ ] Two\n").unwrap();
    let before_alpha = std::fs::read_to_string(root.join("alpha.md")).unwrap();
    let before_beta = std::fs::read_to_string(root.join("beta.md")).unwrap();
    let before_tasks = std::fs::read_to_string(root.join("tasks.md")).unwrap();

    let res = mutate_base_properties(
        vec![
            NotePropertyMutation {
                path: "beta.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "file.name".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "nope".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "tasks.md".to_string(),
                row_id: Some("tasks.md#2".to_string()),
                expected_line: Some("Missing".to_string()),
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "tasks.md".to_string(),
                row_id: Some("tasks.md#1".to_string()),
                expected_line: Some("One".to_string()),
                property: "due".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "2026-02-30".to_string(),
                    },
                },
            },
        ],
        &state,
    )
    .expect("mixed batch applies valid edits and reports skips");

    assert_eq!(res.applied, 1, "one applied mutation");
    let skip_codes: Vec<&str> = res.skipped.iter().map(|skip| skip.code.as_str()).collect();
    assert_eq!(
        skip_codes,
        vec!["readOnlyProperty", "staleRow", "invalidValue"],
        "skips in request order: {:?}",
        res.skipped
    );
    assert_eq!(res.skipped[0].path, "beta.md");
    assert_eq!(res.skipped[0].row_id, "beta.md");
    assert_eq!(res.skipped[0].property, "file.name");
    assert_eq!(res.skipped[1].row_id, "tasks.md#2");
    assert_eq!(res.skipped[1].property, "status");
    assert_eq!(res.skipped[2].row_id, "tasks.md#1");
    assert_eq!(res.skipped[2].property, "due");
    assert!(
        res.skipped.iter().all(|skip| !skip.message.is_empty()),
        "every skip carries a human-readable message: {:?}",
        res.skipped
    );

    assert_eq!(res.undo_entries.len(), 1, "undo only for the applied edit");
    assert_eq!(res.undo_entries[0].path, "alpha.md");
    assert_eq!(res.undo_entries[0].key, "status");

    assert_eq!(
        std::fs::read_to_string(root.join("alpha.md")).unwrap(),
        "---\nstatus: archived\n---\n# Alpha"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("beta.md")).unwrap(),
        before_beta
    );
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        before_tasks
    );
    assert_ne!(
        std::fs::read_to_string(root.join("alpha.md")).unwrap(),
        before_alpha
    );
}

#[test]
fn mutate_base_properties_skips_non_markdown_and_counts_applied_mutations() {
    let (root, state) = temp_vault();
    std::fs::write(
        root.join("alpha.md"),
        "---\nstatus: done\npriority: 1\n---\n# Alpha",
    )
    .unwrap();
    std::fs::write(root.join("image.png"), "not really a png").unwrap();
    let before_beta = std::fs::read_to_string(root.join("beta.md")).unwrap();

    let res = mutate_base_properties(
        vec![
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "image.png".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "priority".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 5.0 },
                },
            },
        ],
        &state,
    )
    .expect("non-markdown entry is a skip, valid edits in the batch still apply");

    assert_eq!(res.applied, 2, "two applied mutations on one note");
    assert_eq!(res.skipped.len(), 1, "{:?}", res.skipped);
    assert_eq!(res.skipped[0].code.as_str(), "notMarkdown");
    assert_eq!(res.skipped[0].path, "image.png");
    assert_eq!(res.skipped[0].row_id, "image.png");
    assert_eq!(res.skipped[0].property, "status");
    assert_eq!(res.undo_entries.len(), 2);
    assert_eq!(
        std::fs::read_to_string(root.join("alpha.md")).unwrap(),
        "---\nstatus: archived\npriority: 5\n---\n# Alpha"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("image.png")).unwrap(),
        "not really a png"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("beta.md")).unwrap(),
        before_beta
    );
}

#[test]
fn mutate_base_properties_skips_mismatched_and_unguarded_rows_and_applies_siblings() {
    let (root, state) = temp_vault();
    std::fs::write(root.join("tasks.md"), "- [ ] One\n").unwrap();
    let before_tasks = std::fs::read_to_string(root.join("tasks.md")).unwrap();

    let res = mutate_base_properties(
        vec![
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "beta.md".to_string(),
                row_id: Some("alpha.md#1".to_string()),
                expected_line: Some("One".to_string()),
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "beta.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "priority".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 2.0 },
                },
            },
            NotePropertyMutation {
                path: "tasks.md".to_string(),
                row_id: Some("tasks.md#1".to_string()),
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string(),
                    },
                },
            },
        ],
        &state,
    )
    .expect("mismatched and unguarded entries are skips, valid edits still apply");

    assert_eq!(res.applied, 2, "two applied mutations");
    let skip_codes: Vec<&str> = res.skipped.iter().map(|skip| skip.code.as_str()).collect();
    assert_eq!(skip_codes, vec!["staleRow", "staleRow"], "{:?}", res.skipped);
    assert_eq!(res.skipped[0].path, "beta.md");
    assert_eq!(res.skipped[0].row_id, "alpha.md#1");
    assert_eq!(res.skipped[0].property, "status");
    assert_eq!(res.skipped[1].path, "tasks.md");
    assert_eq!(res.skipped[1].row_id, "tasks.md#1");
    assert_eq!(res.skipped[1].property, "status");
    assert_eq!(res.undo_entries.len(), 2);

    assert_eq!(
        std::fs::read_to_string(root.join("alpha.md")).unwrap(),
        "---\nstatus: archived\n---\n# Alpha"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("beta.md")).unwrap(),
        "---\nstatus: todo\npriority: 2\n---\n# Beta"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        before_tasks
    );
}

#[test]
fn mutate_base_properties_same_file_mutations_compose_and_undo_in_request_order() {
    let (root, state) = temp_vault();
    std::fs::write(
        root.join("alpha.md"),
        "---\nstatus: done\npriority: 1\n---\n# Alpha",
    )
    .unwrap();

    let res = mutate_base_properties(
        vec![
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "priority".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 5.0 },
                },
            },
        ],
        &state,
    )
    .expect("same-file batch");

    assert_eq!(res.applied, 2, "two applied mutations on one note");
    assert!(res.skipped.is_empty());
    let undo_keys: Vec<&str> = res
        .undo_entries
        .iter()
        .map(|entry| entry.key.as_str())
        .collect();
    assert_eq!(undo_keys, vec!["status", "priority"]);
    assert_eq!(
        std::fs::read_to_string(root.join("alpha.md")).unwrap(),
        "---\nstatus: archived\npriority: 5\n---\n# Alpha"
    );
}

#[cfg(unix)]
#[test]
fn mutate_base_properties_write_failure_rolls_back_all_touched_files() {
    use std::os::unix::fs::PermissionsExt;

    let (root, state) = temp_vault();
    std::fs::create_dir_all(root.join("locked")).unwrap();
    std::fs::write(
        root.join("locked/gamma.md"),
        "---\nstatus: todo\n---\n# Gamma",
    )
    .unwrap();
    let before_alpha = std::fs::read_to_string(root.join("alpha.md")).unwrap();
    let before_gamma = std::fs::read_to_string(root.join("locked/gamma.md")).unwrap();

    std::fs::set_permissions(root.join("locked"), std::fs::Permissions::from_mode(0o555)).unwrap();
    let res = mutate_base_properties(
        vec![
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string(),
                    },
                },
            },
            NotePropertyMutation {
                path: "locked/gamma.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                op: basalt_bases::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string(),
                    },
                },
            },
        ],
        &state,
    );
    std::fs::set_permissions(root.join("locked"), std::fs::Permissions::from_mode(0o755)).unwrap();

    assert!(
        matches!(res.unwrap_err(), AppError::Io(_)),
        "write-phase failure is an error, not a skip"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("alpha.md")).unwrap(),
        before_alpha,
        "earlier write rolled back"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("locked/gamma.md")).unwrap(),
        before_gamma
    );
}

#[test]
fn mutate_base_properties_task_row_rewrites_only_that_line() {
    let (root, state) = temp_vault();
    std::fs::write(root.join("tasks.md"), "- [ ] One\n- [ ] Two\n").unwrap();

    let res = mutate_base_properties(
        vec![NotePropertyMutation {
            path: "tasks.md".to_string(),
            row_id: Some("tasks.md#2".to_string()),
            expected_line: Some("Two".to_string()),
            property: "status".to_string(),
            op: basalt_bases::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        }],
        &state,
    )
    .expect("task row mutate");

    assert_eq!(res.applied, 1);
    assert_eq!(res.undo_entries.len(), 1);
    assert_eq!(res.undo_entries[0].row_id.as_deref(), Some("tasks.md#2"));
    assert_eq!(res.undo_entries[0].expected_line.as_deref(), Some("Two"));
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        "- [ ] One\n- [x] Two\n"
    );

    let undo_entry = res.undo_entries[0].clone();
    let undo_op = match &undo_entry.previous_value {
        Some(v) => basalt_bases::PropertyMutationOp::Set { value: v.clone() },
        None => basalt_bases::PropertyMutationOp::Clear,
    };
    mutate_base_properties(
        vec![NotePropertyMutation {
            path: undo_entry.path.clone(),
            row_id: undo_entry.row_id.clone(),
            expected_line: undo_entry.expected_line.clone(),
            property: undo_entry.key.clone(),
            op: undo_op,
        }],
        &state,
    )
    .expect("task row undo");
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        "- [ ] One\n- [ ] Two\n"
    );
}

#[test]
fn mutate_base_properties_task_row_refuses_stale_line() {
    let (root, state) = temp_vault();
    std::fs::write(root.join("tasks.md"), "inserted\n- [ ] Other\n- [ ] Two\n").unwrap();

    // Row id points at line 2, which no longer holds "Two" (prose inserted):
    // reported as a typed skip; the file is untouched and no undo is emitted.
    let res = mutate_base_properties(
        vec![NotePropertyMutation {
            path: "tasks.md".to_string(),
            row_id: Some("tasks.md#2".to_string()),
            expected_line: Some("Two".to_string()),
            property: "status".to_string(),
            op: basalt_bases::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        }],
        &state,
    )
    .expect("stale row is a skip, not a batch error");
    assert_eq!(res.applied, 0);
    assert!(res.undo_entries.is_empty());
    assert_eq!(res.skipped.len(), 1);
    assert_eq!(res.skipped[0].code.as_str(), "staleRow");
    assert_eq!(res.skipped[0].row_id, "tasks.md#2");
    assert_eq!(res.skipped[0].property, "status");
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        "inserted\n- [ ] Other\n- [ ] Two\n"
    );

    // A row id whose embedded path disagrees with `path` is a typed skip.
    let res = mutate_base_properties(
        vec![NotePropertyMutation {
            path: "other.md".to_string(),
            row_id: Some("tasks.md#2".to_string()),
            expected_line: None,
            property: "status".to_string(),
            op: basalt_bases::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        }],
        &state,
    )
    .expect("mismatched row id is a skip, not a batch error");
    assert_eq!(res.applied, 0);
    assert_eq!(res.skipped.len(), 1);
    assert_eq!(res.skipped[0].code.as_str(), "staleRow");
    assert!(res.skipped[0].message.contains("does not belong"));

    // Task row ids require the guard token: a typed skip, never applied.
    let res = mutate_base_properties(
        vec![NotePropertyMutation {
            path: "tasks.md".to_string(),
            row_id: Some("tasks.md#2".to_string()),
            expected_line: None,
            property: "status".to_string(),
            op: basalt_bases::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        }],
        &state,
    )
    .expect("unguarded task row is a skip, not a batch error");
    assert_eq!(res.applied, 0);
    assert_eq!(res.skipped.len(), 1);
    assert_eq!(res.skipped[0].code.as_str(), "staleRow");
    assert!(res.skipped[0].message.contains("expected_line"));
}

#[test]
fn run_base_persists_migrated_view_manual_order_once() {
    let (root, state) = temp_vault();
    std::fs::create_dir_all(root.join("notes")).unwrap();
    for name in ["gamma", "delta"] {
        let content = format!("---\nstatus: todo\n---\n# {name}");
        std::fs::write(root.join(format!("notes/{name}.md")), &content).unwrap();
        state
            .session()
            .unwrap()
            .vault
            .write()
            .add_note(&format!("notes/{name}.md"), &content);
    }
    let source = "views:\n  - name: Table\n    type: table\n    sort:\n      - property: manual\n        direction: ASC\n    manualOrder:\n      - delta.md\n      - gamma.md\n";
    std::fs::write(root.join("legacy.base"), source).unwrap();

    let result = run_base(
        "legacy.base".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .expect("legacy query");
    assert_eq!(
        result.manual_order.as_deref(),
        Some(&["notes/delta.md".to_string(), "notes/gamma.md".to_string()][..])
    );
    let paths: Vec<&str> = result.rows.iter().map(|row| row.path.as_str()).collect();
    assert_eq!(&paths[..2], ["notes/delta.md", "notes/gamma.md"]);

    let migrated_source = std::fs::read_to_string(root.join("legacy.base")).unwrap();
    assert!(
        migrated_source.contains("notes/delta.md"),
        "{migrated_source}"
    );
    assert!(
        migrated_source.contains("notes/gamma.md"),
        "{migrated_source}"
    );
    assert!(!migrated_source.contains("- delta.md"), "{migrated_source}");

    let window =
        run_base_window("legacy.base".to_string(), None, 0, 20, None, &state).expect("next query");
    assert_eq!(
        window.manual_order.as_deref(),
        result.manual_order.as_deref()
    );
    assert_eq!(
        std::fs::read_to_string(root.join("legacy.base")).unwrap(),
        migrated_source,
        "migration persists once; the next query leaves the file stable"
    );
}

#[test]
fn manifest_registers_run_base_window_patch_base_and_query_and_mutate_base_properties() {
    let (_root, state) = temp_vault();
    let created = create_base(None, &state).expect("create");
    let rt = tokio::runtime::Runtime::new().unwrap();

    let win_spec = crate::ipc::manifest::find("run_base_window").expect("run_base_window");
    let window_res = rt
        .block_on((win_spec.handler)(
            &state,
            serde_json::json!({
                "path": created.path,
                "offset": 0,
                "count": 10
            }),
        ))
        .expect("run_base_window");
    assert_eq!(window_res["total"], 3);

    let patch_spec =
        crate::ipc::manifest::find("patch_base_and_query").expect("patch_base_and_query");
    let patched_res = rt
        .block_on((patch_spec.handler)(
            &state,
            serde_json::json!({
                "path": created.path,
                "patch": { "view_type": "table", "limit": 1 },
                "count": 10
            }),
        ))
        .expect("patch_base_and_query");
    assert_eq!(patched_res["saved"]["saved"], true);
    assert_eq!(patched_res["result"]["view_type"], "table");

    let mut_spec =
        crate::ipc::manifest::find("mutate_base_properties").expect("mutate_base_properties");
    let mut_res = rt
        .block_on((mut_spec.handler)(
            &state,
            serde_json::json!({
                "mutations": [{
                    "path": "alpha.md",
                    "property": "rating",
                    "op": { "op": "set", "value": { "type": "number", "value": 5.0 } }
                }]
            }),
        ))
        .expect("mutate_base_properties");
    assert_eq!(mut_res["applied"], 1);
    assert_eq!(mut_res["skipped"], serde_json::json!([]));
}
