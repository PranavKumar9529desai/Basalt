use std::sync::Arc;

use super::*;
use crate::commands::args::ExpectedRev;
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
    save_base(
        created.path.clone(),
        edited.to_string(),
        ExpectedRev::Blind,
        false,
        &state,
    )
    .expect("save");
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
    let err = save_base(
        "bad.base".to_string(),
        "views: [oops".to_string(),
        ExpectedRev::Blind,
        false,
        &state,
    )
    .unwrap_err();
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
    assert_eq!(moved.file_name(), "Untitled.base");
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
    let saved = patch_base(created.path.clone(), patch, ExpectedRev::Blind, &state).unwrap();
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
    save_base(
        created.path.clone(),
        source.to_string(),
        ExpectedRev::Blind,
        false,
        &state,
    )
    .unwrap();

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
    let (saved, window) = patch::patch_base_and_query(
        created.path.clone(),
        patch,
        Some(50),
        None,
        ExpectedRev::Blind,
        &state,
    )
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
        rows.iter()
            .find(|row| row.path == "task.md")
            .and_then(|row| row.cells.get("status"))
            .cloned()
    };
    let warm = run_base_window("task.base".to_string(), None, 0, 50, None, &state).expect("warm");
    assert_eq!(
        status_of(&warm.rows),
        Some(basalt_types::TypedValue::Text {
            value: "todo".to_string().into(),
        })
    );
    let res = mutate_base_properties(
        vec![NotePropertyMutation {
            path: "task.md".to_string(),
            row_id: None,
            expected_line: None,
            property: "status".to_string(),
            target: None,
            op: basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string().into(),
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
            value: "done".to_string().into(),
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
                target: None,
                op: basalt_mutate::PropertyMutationOp::ListAdd {
                    item: basalt_types::TypedValue::Text {
                        value: "urgent".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "beta.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string().into(),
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
        Some(v) => basalt_mutate::PropertyMutationOp::Set { value: v.clone() },
        None => basalt_mutate::PropertyMutationOp::Clear,
    };
    mutate_base_properties(
        vec![NotePropertyMutation {
            path: beta_undo.path.clone(),
            row_id: beta_undo.row_id.clone(),
            expected_line: beta_undo.expected_line.clone(),
            property: beta_undo.key.clone(),
            target: None,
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
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "nope".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "tasks.md".to_string(),
                row_id: Some("tasks.md#2".to_string()),
                expected_line: Some("Missing".to_string()),
                property: "status".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "tasks.md".to_string(),
                row_id: Some("tasks.md#1".to_string()),
                expected_line: Some("One".to_string()),
                property: "due".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "2026-02-30".to_string().into(),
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
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "image.png".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "priority".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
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
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "beta.md".to_string(),
                row_id: Some("alpha.md#1".to_string()),
                expected_line: Some("One".to_string()),
                property: "status".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "beta.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "priority".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 2.0 },
                },
            },
            NotePropertyMutation {
                path: "tasks.md".to_string(),
                row_id: Some("tasks.md#1".to_string()),
                expected_line: None,
                property: "status".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string().into(),
                    },
                },
            },
        ],
        &state,
    )
    .expect("mismatched and unguarded entries are skips, valid edits still apply");

    assert_eq!(res.applied, 2, "two applied mutations");
    let skip_codes: Vec<&str> = res.skipped.iter().map(|skip| skip.code.as_str()).collect();
    assert_eq!(
        skip_codes,
        vec!["staleRow", "staleRow"],
        "{:?}",
        res.skipped
    );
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
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "alpha.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "priority".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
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
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "archived".to_string().into(),
                    },
                },
            },
            NotePropertyMutation {
                path: "locked/gamma.md".to_string(),
                row_id: None,
                expected_line: None,
                property: "status".to_string(),
                target: None,
                op: basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "done".to_string().into(),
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
            target: None,
            op: basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string().into(),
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
        Some(v) => basalt_mutate::PropertyMutationOp::Set { value: v.clone() },
        None => basalt_mutate::PropertyMutationOp::Clear,
    };
    mutate_base_properties(
        vec![NotePropertyMutation {
            path: undo_entry.path.clone(),
            row_id: undo_entry.row_id.clone(),
            expected_line: undo_entry.expected_line.clone(),
            property: undo_entry.key.clone(),
            target: None,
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
            target: None,
            op: basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string().into(),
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
            target: None,
            op: basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string().into(),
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
            target: None,
            op: basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string().into(),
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
fn querying_a_base_never_mutates_its_file_bytes_even_with_legacy_manual_order() {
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
    let bytes_before = std::fs::read(root.join("legacy.base")).unwrap();

    let result = run_base(
        "legacy.base".to_string(),
        None,
        Some(0),
        Some(20),
        None,
        &state,
    )
    .expect("legacy query");
    let window =
        run_base_window("legacy.base".to_string(), None, 0, 20, None, &state).expect("window");

    // Read-time queries never rewrite the .base file — not for the legacy
    // child-name `manualOrder`, and not at all.
    assert_eq!(
        std::fs::read(root.join("legacy.base")).unwrap(),
        bytes_before,
        "querying must leave the .base file byte-for-byte unchanged"
    );
    // The legacy keys are preserved verbatim in the returned data-bag and
    // simply not consulted: ordering falls back to `file.name ASC`.
    for res in [&result, &window] {
        let preserved: Vec<&str> = res
            .view_data
            .get("manualOrder")
            .and_then(|value| value.as_sequence())
            .map(|items| items.iter().filter_map(|item| item.as_str()).collect())
            .unwrap_or_default();
        assert_eq!(preserved, ["delta.md", "gamma.md"]);
        assert!(res.view_state.sort.iter().all(|s| s.property != "manual"));
    }
    assert_eq!(result.rows[0].path, "alpha.md");
    assert_eq!(window.rows[0].path, "alpha.md");
}

#[test]
fn manifest_registers_run_base_window_patch_base_and_query_and_mutate_base_properties() {
    let (_root, state) = temp_vault();
    let created = create_base(None, &state).expect("create");
    let rt = tokio::runtime::Runtime::new().unwrap();

    let win_spec = crate::ipc::manifest::find("run_base_window").expect("run_base_window");
    let win_args = serde_json::json!({
        "path": created.path,
        "offset": 0,
        "count": 10
    });
    let win_raw = serde_json::value::to_raw_value(&win_args).unwrap();
    let window_res = crate::ipc::contract::test_json_value(
        rt.block_on((win_spec.handler)(&state, &win_raw))
            .expect("run_base_window"),
    );
    assert_eq!(window_res["total"], 3);

    let patch_spec =
        crate::ipc::manifest::find("patch_base_and_query").expect("patch_base_and_query");
    let patch_args = serde_json::json!({
        "path": created.path,
        "patch": { "view_type": "table", "limit": 1 },
        "count": 10
    });
    let patch_raw = serde_json::value::to_raw_value(&patch_args).unwrap();
    let patched_res = crate::ipc::contract::test_json_value(
        rt.block_on((patch_spec.handler)(&state, &patch_raw))
            .expect("patch_base_and_query"),
    );
    assert_eq!(patched_res["saved"]["saved"], true);
    assert_eq!(patched_res["result"]["view_type"], "table");

    let mut_spec =
        crate::ipc::manifest::find("mutate_base_properties").expect("mutate_base_properties");
    let mut_args = serde_json::json!({
        "mutations": [{
            "path": "alpha.md",
            "property": "rating",
            "op": { "op": "set", "value": { "type": "number", "value": 5.0 } }
        }]
    });
    let mut_raw = serde_json::value::to_raw_value(&mut_args).unwrap();
    let mut_res = crate::ipc::contract::test_json_value(
        rt.block_on((mut_spec.handler)(&state, &mut_raw))
            .expect("mutate_base_properties"),
    );
    assert_eq!(mut_res["applied"], 1);
    assert_eq!(mut_res["skipped"], serde_json::json!([]));
}

#[test]
fn save_base_cas_matrix_stale_absent_force_and_blind() {
    let (root, state) = temp_vault();
    let created = create_base(None, &state).expect("create");
    let abs = root.join("Untitled.base");

    let loaded = open_base_with_rev(created.path.clone(), &state).expect("open with rev");
    assert_eq!(loaded.content, DEFAULT_BASE);
    assert_eq!(
        loaded.rev,
        basalt_vault::asset_index::compute_md5(DEFAULT_BASE.as_bytes())
    );

    // Stale rev conflicts; bytes unchanged.
    let edited = "views:\n  - name: Table\n    type: table\n";
    let err = save_base(
        created.path.clone(),
        edited.to_string(),
        ExpectedRev::Rev("deadbeef".to_string()),
        false,
        &state,
    )
    .unwrap_err();
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), DEFAULT_BASE);

    // Expected-absent on an existing file conflicts too.
    let err = save_base(
        created.path.clone(),
        edited.to_string(),
        ExpectedRev::Absent,
        false,
        &state,
    )
    .unwrap_err();
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), DEFAULT_BASE);

    // Fresh rev lands.
    save_base(
        created.path.clone(),
        edited.to_string(),
        ExpectedRev::Rev(loaded.rev.clone()),
        false,
        &state,
    )
    .expect("matching CAS save");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), edited);

    // Force overwrites regardless of expected rev.
    let forced = "views:\n  - name: Forced\n    type: cards\n";
    save_base(
        created.path.clone(),
        forced.to_string(),
        ExpectedRev::Rev("deadbeef".to_string()),
        true,
        &state,
    )
    .expect("forced save");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), forced);

    // Deleted file: a rev expectation conflicts instead of resurrecting;
    // expected-absent recreates.
    let current = open_base_with_rev(created.path.clone(), &state).expect("reopen");
    std::fs::remove_file(&abs).unwrap();
    let err = save_base(
        created.path.clone(),
        edited.to_string(),
        ExpectedRev::Rev(current.rev),
        false,
        &state,
    )
    .unwrap_err();
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert!(!abs.exists());
    save_base(
        created.path.clone(),
        edited.to_string(),
        ExpectedRev::Absent,
        false,
        &state,
    )
    .expect("expected-absent creates");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), edited);

    // Legacy blind save still lands unconditionally.
    save_base(
        created.path.clone(),
        forced.to_string(),
        ExpectedRev::Blind,
        false,
        &state,
    )
    .expect("blind save");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), forced);
}

#[test]
fn patch_base_cas_stale_conflicts_fresh_lands_and_blind_preserves_legacy() {
    let (root, state) = temp_vault();
    let created = create_base(None, &state).expect("create");
    let abs = root.join("Untitled.base");
    let loaded = open_base_with_rev(created.path.clone(), &state).expect("open with rev");

    let patch = |limit: u64| -> basalt_bases::BaseConfigPatch {
        serde_json::from_str(&format!(r#"{{"limit":{limit}}}"#)).unwrap()
    };

    // External edit moves disk past the caller's rev: patch conflicts and
    // the external bytes survive untouched.
    let external = "# external\nviews:\n  - name: Default view\n    type: cards\n";
    std::fs::write(&abs, external).unwrap();
    let err = patch_base(
        created.path.clone(),
        patch(1),
        ExpectedRev::Rev(loaded.rev.clone()),
        &state,
    )
    .unwrap_err();
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), external);

    // Expected-absent also conflicts on the existing file.
    let err = patch_base(created.path.clone(), patch(1), ExpectedRev::Absent, &state).unwrap_err();
    assert!(matches!(err, AppError::Conflict(_)), "{err}");
    assert_eq!(std::fs::read_to_string(&abs).unwrap(), external);

    // Fresh rev (read after the external edit) lands.
    let fresh = open_base_with_rev(created.path.clone(), &state).expect("fresh rev");
    patch_base(
        created.path.clone(),
        patch(1),
        ExpectedRev::Rev(fresh.rev),
        &state,
    )
    .expect("fresh patch");
    let source = std::fs::read_to_string(&abs).unwrap();
    assert!(source.contains("limit: 1"), "{source}");

    // Legacy blind patch (omitted expected_rev on the wire) still lands.
    patch_base(created.path.clone(), patch(2), ExpectedRev::Blind, &state).expect("blind patch");
    assert!(std::fs::read_to_string(&abs).unwrap().contains("limit: 2"));
}

fn mutation(
    path: &str,
    property: &str,
    op: basalt_mutate::PropertyMutationOp,
) -> NotePropertyMutation {
    NotePropertyMutation {
        path: path.to_string(),
        row_id: None,
        expected_line: None,
        property: property.to_string(),
        op,
        target: None,
    }
}

#[test]
fn mutate_base_properties_edits_inline_fields_on_disk_and_requeries() {
    let (root, state) = temp_vault();
    let book = "# Book\nRating:: 3\nA [genre:: sci-fi] here.\nAuthor Name:: Ada\n";
    std::fs::write(root.join("book.md"), book).unwrap();
    std::fs::write(
        root.join("books.base"),
        "views:\n  - name: T\n    type: table\n    order:\n      - file.name\n      - Rating\n      - genre\n      - author-name\n",
    )
    .unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("book.md", book);
        vault.add_note(
            "books.base",
            &std::fs::read_to_string(root.join("books.base")).unwrap(),
        );
    }

    let res = mutate_base_properties(
        vec![
            mutation(
                "book.md",
                "Rating",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 5.0 },
                },
            ),
            mutation(
                "book.md",
                "genre",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "fantasy".to_string().into(),
                    },
                },
            ),
            mutation(
                "book.md",
                "author-name",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "Grace".to_string().into(),
                    },
                },
            ),
        ],
        &state,
    )
    .expect("inline batch");
    assert_eq!(res.applied, 3);
    assert!(res.skipped.is_empty(), "{:?}", res.skipped);
    assert_eq!(
        std::fs::read_to_string(root.join("book.md")).unwrap(),
        "# Book\nRating:: 5\nA [genre:: fantasy] here.\nAuthor Name:: Grace\n"
    );
    assert_eq!(res.undo_entries.len(), 3);
    assert!(res
        .undo_entries
        .iter()
        .all(|entry| entry.target == Some(basalt_mutate::PropertyTarget::InlineBody)));

    let window = run_base_window("books.base".to_string(), None, 0, 20, None, &state).unwrap();
    let row = window
        .rows
        .iter()
        .find(|row| row.path == "book.md")
        .expect("book row");
    assert_eq!(
        row.cells.get("Rating"),
        Some(&basalt_types::TypedValue::Number { value: 5.0 })
    );
    assert_eq!(
        row.cells.get("genre"),
        Some(&basalt_types::TypedValue::Text {
            value: "fantasy".to_string().into()
        })
    );
    assert_eq!(
        row.cells.get("author-name"),
        Some(&basalt_types::TypedValue::Text {
            value: "Grace".to_string().into()
        })
    );
    let descriptor = window
        .properties
        .iter()
        .find(|property| property.id == "genre")
        .expect("genre descriptor");
    assert_eq!(descriptor.origin, basalt_bases::PropertyOrigin::InlineField);
    assert!(descriptor.editable);
    let rating = window
        .properties
        .iter()
        .find(|property| property.id == "Rating")
        .expect("Rating descriptor");
    assert_eq!(rating.origin, basalt_bases::PropertyOrigin::InlineField);
    assert!(rating.editable);
}

#[test]
fn mutate_base_properties_inline_clear_undo_returns_to_inline_target() {
    let (root, state) = temp_vault();
    std::fs::write(root.join("inline.md"), "Key:: old\n").unwrap();
    {
        let session = state.session().unwrap();
        session.vault.write().add_note("inline.md", "Key:: old\n");
    }

    let cleared = mutate_base_properties(
        vec![mutation(
            "inline.md",
            "Key",
            basalt_mutate::PropertyMutationOp::Clear,
        )],
        &state,
    )
    .expect("clear inline");
    assert_eq!(cleared.applied, 1);
    assert_eq!(std::fs::read_to_string(root.join("inline.md")).unwrap(), "");
    let undo = &cleared.undo_entries[0];
    assert_eq!(undo.target, Some(basalt_mutate::PropertyTarget::InlineBody));
    assert_eq!(
        undo.previous_value,
        Some(basalt_types::TypedValue::Text {
            value: "old".to_string().into()
        })
    );
    assert_eq!(undo.new_value, None);

    let undo_op = basalt_mutate::PropertyMutationOp::Set {
        value: undo.previous_value.clone().expect("previous value"),
    };
    let restored = mutate_base_properties(
        vec![NotePropertyMutation {
            path: undo.path.clone(),
            row_id: undo.row_id.clone(),
            expected_line: undo.expected_line.clone(),
            property: undo.key.clone(),
            op: undo_op,
            target: undo.target,
        }],
        &state,
    )
    .expect("undo inline");
    assert_eq!(restored.applied, 1);
    assert!(restored.skipped.is_empty(), "{:?}", restored.skipped);
    assert_eq!(
        std::fs::read_to_string(root.join("inline.md")).unwrap(),
        "Key:: old"
    );
    assert_eq!(
        restored.undo_entries[0].target,
        Some(basalt_mutate::PropertyTarget::InlineBody)
    );
}

#[test]
fn mutate_base_properties_inline_skip_codes_and_wire_target() {
    let (root, state) = temp_vault();
    let original = "Key:: old\n";
    std::fs::write(root.join("inline.md"), original).unwrap();
    {
        let session = state.session().unwrap();
        session.vault.write().add_note("inline.md", original);
    }

    let res = mutate_base_properties(
        vec![
            mutation(
                "inline.md",
                "Key",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::List {
                        items: vec![
                            basalt_types::TypedValue::Text {
                                value: "a".to_string().into(),
                            },
                            basalt_types::TypedValue::Text {
                                value: "b".to_string().into(),
                            },
                        ],
                    },
                },
            ),
            mutation(
                "inline.md",
                "Key",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "bad\nvalue".to_string().into(),
                    },
                },
            ),
            mutation(
                "inline.md",
                "file.name",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 1.0 },
                },
            ),
        ],
        &state,
    )
    .expect("refused inline mutations are typed skips");
    assert_eq!(res.applied, 0);
    assert!(res.undo_entries.is_empty());
    assert_eq!(
        res.skipped
            .iter()
            .map(|skip| skip.code.as_str())
            .collect::<Vec<_>>(),
        vec!["invalidValue", "invalidValue", "readOnlyProperty"]
    );
    assert_eq!(
        std::fs::read_to_string(root.join("inline.md")).unwrap(),
        original
    );

    let with_target: NotePropertyMutation = serde_json::from_str(
        r#"{"path":"inline.md","property":"Key","op":{"op":"clear"},"target":"inlineBody"}"#,
    )
    .unwrap();
    assert_eq!(
        with_target.target,
        Some(basalt_mutate::PropertyTarget::InlineBody)
    );
    let without_target: NotePropertyMutation =
        serde_json::from_str(r#"{"path":"inline.md","property":"Key","op":{"op":"clear"}}"#)
            .unwrap();
    assert_eq!(without_target.target, None);
    let wire_undo = serde_json::to_value(&res.undo_entries).unwrap();
    assert_eq!(wire_undo, serde_json::json!([]));
}

#[test]
fn mutate_base_properties_frontmatter_wins_and_clear_reveals_inline_on_requery() {
    let (root, state) = temp_vault();
    let shadow = "---\nrating: 10\n---\n# Shadow\nrating:: 5\n";
    std::fs::write(root.join("shadow.md"), shadow).unwrap();
    std::fs::write(
        root.join("shadow.base"),
        "views:\n  - name: T\n    type: table\n    order:\n      - file.name\n      - rating\n",
    )
    .unwrap();
    {
        let session = state.session().unwrap();
        session.vault.write().add_note("shadow.md", shadow);
    }
    let rating_of = |rows: &[basalt_bases::BaseRow]| {
        rows.iter()
            .find(|row| row.path == "shadow.md")
            .and_then(|row| row.cells.get("rating"))
            .cloned()
    };
    let before = run_base_window("shadow.base".to_string(), None, 0, 20, None, &state).unwrap();
    assert_eq!(
        rating_of(&before.rows),
        Some(basalt_types::TypedValue::Number { value: 10.0 })
    );

    let cleared = mutate_base_properties(
        vec![mutation(
            "shadow.md",
            "rating",
            basalt_mutate::PropertyMutationOp::Clear,
        )],
        &state,
    )
    .expect("clear frontmatter winner");
    assert_eq!(cleared.applied, 1);
    assert_eq!(
        cleared.undo_entries[0].target,
        Some(basalt_mutate::PropertyTarget::Frontmatter)
    );
    assert_eq!(
        std::fs::read_to_string(root.join("shadow.md")).unwrap(),
        "---\n---\n# Shadow\nrating:: 5\n"
    );

    let after = run_base_window("shadow.base".to_string(), None, 0, 20, None, &state).unwrap();
    assert_eq!(
        rating_of(&after.rows),
        Some(basalt_types::TypedValue::Number { value: 5.0 })
    );
    let descriptor = after
        .properties
        .iter()
        .find(|property| property.id == "rating")
        .expect("rating descriptor");
    assert_eq!(descriptor.origin, basalt_bases::PropertyOrigin::InlineField);
    assert!(descriptor.editable);
}

fn task_row_mutation(
    path: &str,
    row_id: &str,
    expected_line: &str,
    property: &str,
    op: basalt_mutate::PropertyMutationOp,
    target: Option<basalt_mutate::PropertyTarget>,
) -> NotePropertyMutation {
    NotePropertyMutation {
        path: path.to_string(),
        row_id: Some(row_id.to_string()),
        expected_line: Some(expected_line.to_string()),
        property: property.to_string(),
        op,
        target,
    }
}

#[test]
fn mutate_base_properties_edits_inline_task_fields_and_requeries() {
    let (root, state) = temp_vault();
    let tasks_note = "---\nproject: page\n---\n- [ ] Pay 📅 2026-01-01 [due:: 2026-12-25] [project:: task] [custom:: one] (mood:: calm)\n- [ ] Other [custom:: zero]\n";
    std::fs::write(root.join("tasks.md"), tasks_note).unwrap();
    std::fs::write(
        root.join("tasks.base"),
        "source: tasks\nviews:\n  - name: T\n    type: table\n    order:\n      - description\n      - project\n      - due\n      - custom\n      - mood\n",
    )
    .unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("tasks.md", tasks_note);
        vault.add_note(
            "tasks.base",
            &std::fs::read_to_string(root.join("tasks.base")).unwrap(),
        );
    }

    let window = run_base_window("tasks.base".to_string(), None, 0, 20, None, &state).unwrap();
    let pay = window
        .rows
        .iter()
        .find(|row| {
            matches!(
                row.cells.get("custom"),
                Some(basalt_types::TypedValue::Text { value }) if value == "one"
            )
        })
        .expect("pay task row")
        .clone();
    let other = window
        .rows
        .iter()
        .find(|row| {
            matches!(
                row.cells.get("custom"),
                Some(basalt_types::TypedValue::Text { value }) if value == "zero"
            )
        })
        .expect("other task row")
        .clone();
    let pay_row_id = pay.row_id.clone().expect("pay row id");
    let pay_guard = pay.line_description.clone().expect("pay guard");
    let other_row_id = other.row_id.clone().expect("other row id");
    let other_guard = other.line_description.clone().expect("other guard");
    assert_eq!(
        pay.cells.get("project"),
        Some(&basalt_types::TypedValue::Text {
            value: "task".to_string().into()
        })
    );
    assert_eq!(
        pay.cells.get("due"),
        Some(&basalt_types::TypedValue::Date {
            value: "2026-12-25".to_string().into()
        })
    );
    assert_eq!(
        pay.cells.get("mood"),
        Some(&basalt_types::TypedValue::Text {
            value: "calm".to_string().into()
        })
    );
    let custom_descriptor = window
        .properties
        .iter()
        .find(|property| property.id == "custom")
        .expect("custom descriptor");
    assert_eq!(
        custom_descriptor.origin,
        basalt_bases::PropertyOrigin::InlineTask
    );
    assert!(custom_descriptor.editable);
    assert_eq!(custom_descriptor.group, basalt_bases::PropertyGroup::Task);
    let due_descriptor = window
        .properties
        .iter()
        .find(|property| property.id == "due")
        .expect("due descriptor");
    assert_eq!(due_descriptor.origin, basalt_bases::PropertyOrigin::Builtin);
    assert!(due_descriptor.editable);
    assert!(
        !window
            .properties
            .iter()
            .find(|property| property.id == "fullyCompleted")
            .expect("fullyCompleted descriptor")
            .editable
    );
    assert!(
        !window
            .properties
            .iter()
            .find(|property| property.id == "line")
            .expect("line descriptor")
            .editable
    );

    // Two task rows in one note compose in request order on the shared buffer.
    let res = mutate_base_properties(
        vec![
            task_row_mutation(
                "tasks.md",
                &pay_row_id,
                &pay_guard,
                "custom",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "two".to_string().into(),
                    },
                },
                None,
            ),
            task_row_mutation(
                "tasks.md",
                &other_row_id,
                &other_guard,
                "custom",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 7.0 },
                },
                None,
            ),
        ],
        &state,
    )
    .expect("task inline batch");
    assert_eq!(res.applied, 2);
    assert!(res.skipped.is_empty(), "{:?}", res.skipped);
    assert_eq!(res.undo_entries.len(), 2);
    assert!(res
        .undo_entries
        .iter()
        .all(|entry| entry.target == Some(basalt_mutate::PropertyTarget::InlineTask)));
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        "---\nproject: page\n---\n- [ ] Pay 📅 2026-01-01 [due:: 2026-12-25] [project:: task] [custom:: two] (mood:: calm)\n- [ ] Other [custom:: 7]\n"
    );

    // Requery gives the edited values from the task line, then edit the
    // signifier-overridden date, parent shadow, and clear a delimited token.
    let window = run_base_window("tasks.base".to_string(), None, 0, 20, None, &state).unwrap();
    let pay = window
        .rows
        .iter()
        .find(|row| row.row_id.as_deref() == Some(pay_row_id.as_str()))
        .expect("updated pay row")
        .clone();
    assert_eq!(
        pay.cells.get("custom"),
        Some(&basalt_types::TypedValue::Text {
            value: "two".to_string().into()
        })
    );
    let guard = pay.line_description.clone().expect("guard");
    // Same-row inline edits are sequential requests: each request supplies
    // the guard from the prior result (the batch command does not rewrite
    // caller-supplied guards).
    let due_update = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            &pay_row_id,
            &guard,
            "due",
            basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Date {
                    value: "2026-12-26".to_string().into(),
                },
            },
            None,
        )],
        &state,
    )
    .expect("due inline task update");
    assert_eq!(due_update.applied, 1, "skipped: {:?}", due_update.skipped);
    let guard = due_update.undo_entries[0]
        .expected_line
        .clone()
        .expect("updated guard");
    let project_update = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            &pay_row_id,
            &guard,
            "project",
            basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "updated".to_string().into(),
                },
            },
            None,
        )],
        &state,
    )
    .expect("project inline task update");
    assert_eq!(
        project_update.applied, 1,
        "skipped: {:?}",
        project_update.skipped
    );
    let guard = project_update.undo_entries[0]
        .expected_line
        .clone()
        .expect("updated guard");
    let mood_update = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            &pay_row_id,
            &guard,
            "mood",
            basalt_mutate::PropertyMutationOp::Clear,
            None,
        )],
        &state,
    )
    .expect("mood inline task clear");
    assert_eq!(mood_update.applied, 1, "skipped: {:?}", mood_update.skipped);
    assert!(due_update.skipped.is_empty());
    assert!(project_update.skipped.is_empty());
    assert!(mood_update.skipped.is_empty());
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        "---\nproject: page\n---\n- [ ] Pay 📅 2026-01-01 [due:: 2026-12-26] [project:: updated] [custom:: two]\n- [ ] Other [custom:: 7]\n"
    );
    let window = run_base_window("tasks.base".to_string(), None, 0, 20, None, &state).unwrap();
    let pay = window
        .rows
        .iter()
        .find(|row| row.row_id.as_deref() == Some(pay_row_id.as_str()))
        .expect("requeried pay row");
    assert_eq!(
        pay.cells.get("due"),
        Some(&basalt_types::TypedValue::Date {
            value: "2026-12-26".to_string().into()
        })
    );
    assert_eq!(
        pay.cells.get("project"),
        Some(&basalt_types::TypedValue::Text {
            value: "updated".to_string().into()
        })
    );
    assert_eq!(pay.cells.get("mood"), None);
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md"))
            .unwrap()
            .lines()
            .nth(1),
        Some("project: page"),
        "task-line inline edits must not touch parent frontmatter"
    );
}

#[test]
fn mutate_base_properties_task_inline_grammar_fallback_and_undo() {
    let (root, state) = temp_vault();
    let note = "---\nproject: page\n---\n- [ ] Task [p:: old] [project:: task]\n";
    std::fs::write(root.join("tasks.md"), note).unwrap();
    {
        let session = state.session().unwrap();
        session.vault.write().add_note("tasks.md", note);
    }
    // line 4 is the task row.
    let guard = "Task [p:: old] [project:: task]";
    let grammar = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            "tasks.md#4",
            guard,
            "status",
            basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "done".to_string().into(),
                },
            },
            None,
        )],
        &state,
    )
    .expect("task grammar edit");
    assert_eq!(grammar.applied, 1, "skipped: {:?}", grammar.skipped);
    assert_eq!(grammar.undo_entries[0].target, None);
    let after_grammar = std::fs::read_to_string(root.join("tasks.md")).unwrap();
    assert!(
        after_grammar.contains("- [x] Task [p:: old] [project:: task]"),
        "{after_grammar}"
    );

    let current_guard = grammar.undo_entries[0]
        .expected_line
        .clone()
        .unwrap_or_else(|| guard.to_string());
    let parent = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            "tasks.md#4",
            &current_guard,
            "owner",
            basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "me".to_string().into(),
                },
            },
            None,
        )],
        &state,
    )
    .expect("parent frontmatter fallback");
    assert_eq!(parent.applied, 1, "skipped: {:?}", parent.skipped);
    assert_eq!(
        parent.undo_entries[0].target,
        Some(basalt_mutate::PropertyTarget::Frontmatter)
    );
    let disk = std::fs::read_to_string(root.join("tasks.md")).unwrap();
    assert!(disk.contains("owner: me\n---\n"), "{disk}");
    assert!(
        disk.contains("- [x] Task [p:: old] [project:: task]\n"),
        "{disk}"
    );

    // Adding the parent frontmatter key shifted the task down one line;
    // requery semantics use the new row identity for the task-line edit.
    let current_guard = parent.undo_entries[0]
        .expected_line
        .clone()
        .unwrap_or(current_guard);
    let cleared = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            "tasks.md#5",
            &current_guard,
            "p",
            basalt_mutate::PropertyMutationOp::Clear,
            None,
        )],
        &state,
    )
    .expect("clear task inline");
    assert_eq!(cleared.applied, 1, "skipped: {:?}", cleared.skipped);
    let undo = &cleared.undo_entries[0];
    assert_eq!(undo.target, Some(basalt_mutate::PropertyTarget::InlineTask));
    let disk = std::fs::read_to_string(root.join("tasks.md")).unwrap();
    assert!(disk.ends_with("- [x] Task [project:: task]\n"), "{disk}");

    let restored = mutate_base_properties(
        vec![NotePropertyMutation {
            path: undo.path.clone(),
            row_id: undo.row_id.clone(),
            expected_line: undo.expected_line.clone(),
            property: undo.key.clone(),
            op: basalt_mutate::PropertyMutationOp::Set {
                value: undo.previous_value.clone().expect("previous value"),
            },
            target: undo.target,
        }],
        &state,
    )
    .expect("undo task inline");
    assert_eq!(restored.applied, 1, "skipped: {:?}", restored.skipped);
    assert_eq!(
        restored.undo_entries[0].target,
        Some(basalt_mutate::PropertyTarget::InlineTask)
    );
    let disk = std::fs::read_to_string(root.join("tasks.md")).unwrap();
    assert!(
        disk.starts_with("---\nproject: page\nowner: me\n---\n- [x] Task "),
        "{disk}"
    );
    assert!(disk.contains("[p:: old]"), "{disk}");
    assert!(disk.contains("[project:: task]"), "{disk}");
}

#[test]
fn mutate_base_properties_task_inline_bare_clear_undo_and_skip_codes() {
    let (root, state) = temp_vault();
    let note = "- [ ] Priority:: High\n";
    std::fs::write(root.join("tasks.md"), note).unwrap();
    std::fs::write(
        root.join("tasks.base"),
        "source: tasks\nviews:\n  - name: T\n    type: table\n    order:\n      - description\n      - priority\n",
    )
    .unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("tasks.md", note);
        vault.add_note(
            "tasks.base",
            &std::fs::read_to_string(root.join("tasks.base")).unwrap(),
        );
    }
    let window = run_base_window("tasks.base".to_string(), None, 0, 20, None, &state).unwrap();
    let row = window
        .rows
        .iter()
        .find(|row| row.path == "tasks.md")
        .expect("task row")
        .clone();
    let row_id = row.row_id.clone().unwrap();
    let guard = row.line_description.clone().unwrap();

    let skipped = mutate_base_properties(
        vec![
            task_row_mutation(
                "tasks.md",
                &row_id,
                "Wrong line",
                "Priority",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "Low".to_string().into(),
                    },
                },
                None,
            ),
            task_row_mutation(
                "tasks.md",
                &row_id,
                &guard,
                "line",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 9.0 },
                },
                None,
            ),
            task_row_mutation(
                "tasks.md",
                &row_id,
                &guard,
                "Priority",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::List {
                        items: vec![
                            basalt_types::TypedValue::Text {
                                value: "a".to_string().into(),
                            },
                            basalt_types::TypedValue::Text {
                                value: "b".to_string().into(),
                            },
                        ],
                    },
                },
                None,
            ),
        ],
        &state,
    )
    .expect("task inline skip codes");
    assert_eq!(skipped.applied, 0);
    assert!(skipped.undo_entries.is_empty());
    assert_eq!(
        skipped
            .skipped
            .iter()
            .map(|skip| skip.code.as_str())
            .collect::<Vec<_>>(),
        vec!["staleRow", "readOnlyProperty", "invalidValue"]
    );
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        note
    );

    let cleared = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            &row_id,
            &guard,
            "Priority",
            basalt_mutate::PropertyMutationOp::Clear,
            None,
        )],
        &state,
    )
    .expect("clear bare task inline");
    assert_eq!(cleared.applied, 1, "skipped: {:?}", cleared.skipped);
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        "- [ ]\n"
    );
    let undo = &cleared.undo_entries[0];
    assert_eq!(undo.target, Some(basalt_mutate::PropertyTarget::InlineTask));
    assert_eq!(
        undo.previous_value,
        Some(basalt_types::TypedValue::Text {
            value: "High".to_string().into()
        })
    );
    assert_eq!(undo.new_value, None);
    let undo_guard = undo.expected_line.clone().unwrap_or_default();

    let restored = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            &row_id,
            &undo_guard,
            &undo.key,
            basalt_mutate::PropertyMutationOp::Set {
                value: undo.previous_value.clone().expect("previous value"),
            },
            undo.target,
        )],
        &state,
    )
    .expect("undo bare task inline");
    assert_eq!(restored.applied, 1, "skipped: {:?}", restored.skipped);
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        "- [ ] Priority:: High\n"
    );
    let window = run_base_window("tasks.base".to_string(), None, 0, 20, None, &state).unwrap();
    let row = window
        .rows
        .iter()
        .find(|row| row.path == "tasks.md")
        .expect("restored row");
    assert_eq!(
        row.cells.get("priority"),
        Some(&basalt_types::TypedValue::Text {
            value: "High".to_string().into()
        })
    );
}

#[cfg(unix)]
#[test]
fn mutate_base_properties_inline_write_failure_rolls_back_all_touched_files() {
    use std::os::unix::fs::PermissionsExt;

    let (root, state) = temp_vault();
    std::fs::create_dir_all(root.join("locked")).unwrap();
    let first = "# Book\nRating:: 3\nAuthor Name:: Ada\n";
    let second = "# Locked\nRating:: 7\n";
    std::fs::write(root.join("inline-a.md"), first).unwrap();
    std::fs::write(root.join("locked/inline-b.md"), second).unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("inline-a.md", first);
        vault.add_note("locked/inline-b.md", second);
    }

    std::fs::set_permissions(root.join("locked"), std::fs::Permissions::from_mode(0o555)).unwrap();
    let res = mutate_base_properties(
        vec![
            mutation(
                "inline-a.md",
                "Rating",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 5.0 },
                },
            ),
            mutation(
                "inline-a.md",
                "author-name",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Text {
                        value: "Grace".to_string().into(),
                    },
                },
            ),
            mutation(
                "locked/inline-b.md",
                "Rating",
                basalt_mutate::PropertyMutationOp::Set {
                    value: basalt_types::TypedValue::Number { value: 9.0 },
                },
            ),
        ],
        &state,
    );
    std::fs::set_permissions(root.join("locked"), std::fs::Permissions::from_mode(0o755)).unwrap();

    assert!(
        matches!(res.unwrap_err(), AppError::Io(_)),
        "write-phase failure is an error, not a skip"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("inline-a.md")).unwrap(),
        first,
        "earlier inline edits rolled back"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("locked/inline-b.md")).unwrap(),
        second
    );
}

#[test]
fn mutate_base_properties_task_bare_inline_list_add_and_requery() {
    let (root, state) = temp_vault();
    let note = "- [ ] Priority:: High\n- [ ] Other\n";
    std::fs::write(root.join("tasks.md"), note).unwrap();
    std::fs::write(
        root.join("tasks.base"),
        "source: tasks\nviews:\n  - name: T\n    type: table\n    order:\n      - description\n      - priority\n",
    )
    .unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("tasks.md", note);
        vault.add_note(
            "tasks.base",
            &std::fs::read_to_string(root.join("tasks.base")).unwrap(),
        );
    }

    let window = run_base_window("tasks.base".to_string(), None, 0, 20, None, &state).unwrap();
    let row = window
        .rows
        .iter()
        .find(|row| row.path == "tasks.md")
        .expect("task row")
        .clone();
    let row_id = row.row_id.clone().unwrap();
    let guard = row.line_description.clone().unwrap();

    let res = mutate_base_properties(
        vec![task_row_mutation(
            "tasks.md",
            &row_id,
            &guard,
            "priority",
            basalt_mutate::PropertyMutationOp::ListAdd {
                item: basalt_types::TypedValue::Text {
                    value: "Low".to_string().into(),
                },
            },
            None,
        )],
        &state,
    )
    .expect("bare task inline list add");
    assert_eq!(res.applied, 1, "skipped: {:?}", res.skipped);
    assert!(res.skipped.is_empty(), "{:?}", res.skipped);
    assert_eq!(
        std::fs::read_to_string(root.join("tasks.md")).unwrap(),
        "- [ ] [Priority:: High] [Priority:: Low]\n- [ ] Other\n"
    );
    let undo = &res.undo_entries[0];
    assert_eq!(undo.target, Some(basalt_mutate::PropertyTarget::InlineTask));
    assert_eq!(
        undo.new_value,
        Some(basalt_types::TypedValue::List {
            items: vec![
                basalt_types::TypedValue::Text {
                    value: "High".to_string().into(),
                },
                basalt_types::TypedValue::Text {
                    value: "Low".to_string().into(),
                },
            ]
        })
    );

    let window = run_base_window("tasks.base".to_string(), None, 0, 20, None, &state).unwrap();
    let row = window
        .rows
        .iter()
        .find(|row| row.path == "tasks.md")
        .expect("requeried task row");
    assert_eq!(
        row.cells.get("priority"),
        Some(&basalt_types::TypedValue::List {
            items: vec![
                basalt_types::TypedValue::Text {
                    value: "High".to_string().into(),
                },
                basalt_types::TypedValue::Text {
                    value: "Low".to_string().into(),
                },
            ]
        })
    );
}

#[test]
fn mutate_base_properties_canonical_frontmatter_wins_and_clear_reveals_inline() {
    let (root, state) = temp_vault();
    let note = "---\nAuthor Name: Ada\n---\nBody [author-name:: Bob]\n";
    std::fs::write(root.join("inline.md"), note).unwrap();
    std::fs::write(
        root.join("inline.base"),
        "views:\n  - name: T\n    type: table\n    order:\n      - file.name\n      - author-name\n",
    )
    .unwrap();
    {
        let session = state.session().unwrap();
        let mut vault = session.vault.write();
        vault.add_note("inline.md", note);
        vault.add_note(
            "inline.base",
            &std::fs::read_to_string(root.join("inline.base")).unwrap(),
        );
    }

    let edited = mutate_base_properties(
        vec![mutation(
            "inline.md",
            "author-name",
            basalt_mutate::PropertyMutationOp::Set {
                value: basalt_types::TypedValue::Text {
                    value: "Grace".to_string().into(),
                },
            },
        )],
        &state,
    )
    .expect("edit canonical frontmatter winner");
    assert_eq!(edited.applied, 1, "skipped: {:?}", edited.skipped);
    assert!(edited.skipped.is_empty(), "{:?}", edited.skipped);
    assert_eq!(
        std::fs::read_to_string(root.join("inline.md")).unwrap(),
        "---\nAuthor Name: Grace\n---\nBody [author-name:: Bob]\n"
    );
    assert_eq!(
        edited.undo_entries[0].target,
        Some(basalt_mutate::PropertyTarget::Frontmatter)
    );

    let cleared = mutate_base_properties(
        vec![mutation(
            "inline.md",
            "author-name",
            basalt_mutate::PropertyMutationOp::Clear,
        )],
        &state,
    )
    .expect("clear canonical frontmatter winner");
    assert_eq!(cleared.applied, 1, "skipped: {:?}", cleared.skipped);
    assert_eq!(
        std::fs::read_to_string(root.join("inline.md")).unwrap(),
        "---\n---\nBody [author-name:: Bob]\n"
    );
    let window = run_base_window("inline.base".to_string(), None, 0, 20, None, &state).unwrap();
    let row = window
        .rows
        .iter()
        .find(|row| row.path == "inline.md")
        .expect("inline row");
    assert_eq!(
        row.cells.get("author-name"),
        Some(&basalt_types::TypedValue::Text {
            value: "Bob".to_string().into()
        })
    );
}

#[test]
fn canonical_file_property_ids_roundtrip_across_order_sort_and_groupby() {
    let (root, state) = temp_vault();
    let created = create_base(None, &state).expect("create base");
    let source = "views:\n  - name: Table\n    type: table\n    order: [file, status]\n    sort:\n      - property: file\n        direction: DESC\n    groupBy:\n      property: file\n      direction: ASC\n";
    save_base(
        created.path.clone(),
        source.to_string(),
        ExpectedRev::Blind,
        false,
        &state,
    )
    .expect("save base with file alias");

    // The query result is the TS contract: every stored `file` alias must be
    // canonical `file.file` on the wire.
    let initial = run_base(created.path.clone(), None, Some(0), Some(10), None, &state)
        .expect("query base");
    let initial_wire = serde_json::to_value(&initial).expect("serialize query result");
    assert_eq!(
        initial_wire["view_state"]["order"],
        serde_json::json!(["file.file", "status"])
    );
    assert_eq!(
        initial_wire["view_state"]["sort"][0]["property"],
        serde_json::json!("file.file")
    );
    assert_eq!(
        initial_wire["view_state"]["group_by"]["property"],
        serde_json::json!("file.file")
    );

    // A TS config patch using canonical `file.file` ids must write the stored
    // de-canonicalized `file` alias and query back canonically.
    let patch: basalt_bases::BaseConfigPatch = serde_json::from_str(
        r#"{"order":["file.file","status"],"group_by":{"property":"file.file","direction":"desc"},"sort":[{"property":"file.file","direction":"asc"}]}"#,
    )
    .expect("canonical patch json");
    let patched = patch_base_and_query(
        created.path.clone(),
        patch,
        Some(10),
        None,
        ExpectedRev::Blind,
        &state,
    )
    .expect("patch and query");
    let saved_source = std::fs::read_to_string(root.join(&created.path)).expect("saved base");
    assert!(
        !saved_source.contains("file.file"),
        "stored .base YAML must de-canonicalize file.file to file:\n{saved_source}"
    );
    let patched_query = patched.result.expect("query window");
    let patched_wire = serde_json::to_value(&patched_query).expect("serialize patched result");
    assert_eq!(
        patched_wire["view_state"]["order"],
        serde_json::json!(["file.file", "status"])
    );
    assert_eq!(
        patched_wire["view_state"]["sort"][0]["property"],
        serde_json::json!("file.file")
    );
    assert_eq!(
        patched_wire["view_state"]["sort"][0]["direction"],
        serde_json::json!("asc")
    );
    assert_eq!(
        patched_wire["view_state"]["group_by"]["property"],
        serde_json::json!("file.file")
    );
    assert_eq!(
        patched_wire["view_state"]["group_by"]["direction"],
        serde_json::json!("desc")
    );

    // The reverse patch (stored alias spelling) also canonicalizes on the way
    // back out, so TS and Rust agree in both directions.
    let alias_patch: basalt_bases::BaseConfigPatch = serde_json::from_str(
        r#"{"order":["file"],"group_by":{"property":"file","direction":"asc"},"sort":[{"property":"file","direction":"desc"}]}"#,
    )
    .expect("alias patch json");
    let alias = patch_base_and_query(
        created.path,
        alias_patch,
        Some(10),
        None,
        ExpectedRev::Blind,
        &state,
    )
    .expect("alias patch and query");
    let alias_wire =
        serde_json::to_value(alias.result.expect("alias window")).expect("serialize alias result");
    assert_eq!(
        alias_wire["view_state"]["order"],
        serde_json::json!(["file.file"])
    );
    assert_eq!(
        alias_wire["view_state"]["sort"][0]["property"],
        serde_json::json!("file.file")
    );
    assert_eq!(
        alias_wire["view_state"]["group_by"]["property"],
        serde_json::json!("file.file")
    );
}
