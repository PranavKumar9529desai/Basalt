use std::sync::Arc;

use super::*;
use crate::{app_state::AppState, core::session::VaultSession};

fn temp_vault() -> (std::path::PathBuf, AppState) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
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
    assert_eq!(std::fs::read_to_string(root.join("Untitled.base")).unwrap(), edited);

    // The asset index knows about the .base file, and it is never a note.
    let session = state.session().unwrap();
    let vault = session.vault.read();
    assert!(vault.asset_index.get("Untitled.base").is_some());
    assert!(vault.metadata("Untitled.base").is_none());
    drop(vault);

    let result = run_base(created.path.clone(), None, Some(0), Some(10), None, &state).expect("query");
    assert_eq!(result.total, 3, "two notes plus the .base asset are all rows");
    assert_eq!(result.view, "Table");
    assert_eq!(result.shown, 3);
}

#[test]
fn save_base_rejects_invalid_yaml_without_writing() {
    let (_root, state) = temp_vault();
    let err = save_base(
        "bad.base".to_string(),
        "views: [oops".to_string(),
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
                vault.asset_index.all().iter().map(|a| a.path.clone()).collect::<Vec<_>>()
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
    let saved = patch_base(
        created.path.clone(),
        patch,
        &state,
    )
    .unwrap();
    assert!(saved.saved);
    let source = std::fs::read_to_string(root.join("Untitled.base")).unwrap();
    assert!(source.contains("limit: 1"));
    assert!(source.contains("direction: DESC"));
    assert!(state.session().unwrap().vault.read().asset_index.get("Untitled.base").is_some());
}

#[test]
fn create_base_item_applies_filter_derived_frontmatter() {
    let (root, state) = temp_vault();
    let created = create_base(None, &state).unwrap();
    let source = "views:\n  - name: Table\n    type: table\n    filters:\n      and:\n        - 'status == \"done\"'\n        - 'file.hasProperty(\"priority\")'\n";
    save_base(created.path.clone(), source.to_string(), &state).unwrap();

    let item = create_base_item(
        created.path.clone(),
        None,
        &state,
    )
    .unwrap();
    assert!(item.matched, "derived frontmatter should satisfy the view filter");
    let content = std::fs::read_to_string(root.join(&item.path)).unwrap();
    assert!(content.contains("status: done"), "{content}");
    assert!(content.contains("priority:"), "{content}");
    assert!(state.session().unwrap().vault.read().metadata(&item.path).is_some());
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
        if let Some(info) = basalt_vault::build_asset_info(&root.join("projects/projects.base"), &root) {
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
