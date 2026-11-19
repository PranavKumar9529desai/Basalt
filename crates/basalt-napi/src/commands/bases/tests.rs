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

    let created = create_base(None, crate::host::State(&state)).expect("create");
    assert_eq!(created.name, "Untitled");
    assert_eq!(created.path, "Untitled.base");
    assert!(root.join("Untitled.base").exists());

    let source = open_base(created.path.clone(), crate::host::State(&state)).expect("open");
    assert_eq!(source, DEFAULT_BASE);

    // Unknown keys and comments survive a save untouched.
    let edited = "# keep me\nfutureKey: yes\nviews:\n  - name: Table\n    type: table\n";
    save_base(created.path.clone(), edited.to_string(), crate::host::State(&state)).expect("save");
    assert_eq!(std::fs::read_to_string(root.join("Untitled.base")).unwrap(), edited);

    // The asset index knows about the .base file, and it is never a note.
    let session = state.session().unwrap();
    let vault = session.vault.read();
    assert!(vault.asset_index.get("Untitled.base").is_some());
    assert!(vault.metadata("Untitled.base").is_none());
    drop(vault);

    let result = run_base(created.path.clone(), None, Some(0), Some(10), crate::host::State(&state)).expect("query");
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
        crate::host::State(&state),
    )
    .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)));
}

#[test]
fn renaming_a_base_keeps_its_suffix_and_stays_an_asset() {
    let (root, state) = temp_vault();
    create_base(None, crate::host::State(&state)).expect("create");

    let renamed = crate::commands::notes::rename_note(
        "Untitled.base".to_string(),
        "Projects".to_string(),
        crate::host::State(&state),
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
    create_base(None, crate::host::State(&state)).expect("create");
    std::fs::create_dir_all(root.join("archive")).unwrap();

    crate::commands::folders::move_paths(
        vec!["Untitled.base".to_string()],
        Some("archive".to_string()),
        crate::host::State(&state),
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

