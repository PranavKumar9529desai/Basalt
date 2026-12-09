use super::*;
use basalt_bases::FolderSortDirection;
use std::path::Path;

fn open(dir: &Path) -> WorkspaceDb {
    WorkspaceDb::open_or_create(&dir.join("workspace.redb")).expect("open workspace db")
}

#[test]
fn patch_roundtrip_normalizes_root_and_clears_null_fields() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = open(dir.path());

    let patch: FolderBaseStatePatch = serde_json::from_value(serde_json::json!({
        "path": "folder://",
        "view_type": "list",
        "sort": [{ "property": "manual", "direction": "asc" }],
        "folders_first": false,
        "manual_order": ["Sub", "alpha.md", "Sub"],
    }))
    .expect("patch");
    let saved = db.patch_folder_base_state(&patch).expect("save root");
    assert_eq!(saved.view_type.as_deref(), Some("list"));
    assert_eq!(saved.folders_first, Some(false));
    assert_eq!(
        saved.manual_order.as_deref(),
        Some(&["Sub".to_string(), "alpha.md".to_string()][..])
    );
    assert_eq!(
        saved.sort.as_deref(),
        Some(&[FolderBaseSort {
            property: "manual".to_string(),
            direction: FolderSortDirection::Asc,
        }][..])
    );

    let loaded = db
        .get_folder_base_state("")
        .expect("get root")
        .expect("present");
    assert_eq!(loaded, saved);

    // Partial patch keeps untouched fields and clears explicit null.
    let partial: FolderBaseStatePatch = serde_json::from_value(serde_json::json!({
        "path": "/",
        "folders_first": null,
    }))
    .expect("partial");
    let updated = db.patch_folder_base_state(&partial).expect("patch");
    assert_eq!(updated.folders_first, None);
    assert_eq!(updated.view_type.as_deref(), Some("list"));

    assert!(db.reset_folder_base_state("folder://").expect("reset"));
    assert_eq!(db.get_folder_base_state("").expect("after reset"), None);
}

#[test]
fn migrate_move_updates_folder_keys_descendants_and_parent_manual_order() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = open(dir.path());

    db.patch_folder_base_state(&FolderBaseStatePatch {
        path: "".to_string(),
        manual_order: Some(Some(vec!["Projects".to_string(), "readme.md".to_string()])),
        ..Default::default()
    })
    .unwrap();
    db.patch_folder_base_state(&FolderBaseStatePatch {
        path: "Projects".to_string(),
        view_type: Some(Some("list".to_string())),
        manual_order: Some(Some(vec![
            "Projects/Sub".to_string(),
            "Projects/note.md".to_string(),
        ])),
        ..Default::default()
    })
    .unwrap();
    db.patch_folder_base_state(&FolderBaseStatePatch {
        path: "Projects/Sub".to_string(),
        manual_order: Some(Some(vec!["Projects/Sub/deep.md".to_string()])),
        ..Default::default()
    })
    .unwrap();

    // In-place rename of folder `Projects` -> `Work`
    db.migrate_folder_base_move("Projects", "Work", true)
        .expect("rename folder");

    assert_eq!(db.get_folder_base_state("Projects").unwrap(), None);
    assert_eq!(db.get_folder_base_state("Projects/Sub").unwrap(), None);
    assert_eq!(
        db.get_folder_base_state("Work")
            .unwrap()
            .unwrap()
            .view_type
            .as_deref(),
        Some("list")
    );
    assert_eq!(
        db.get_folder_base_state("Work/Sub")
            .unwrap()
            .unwrap()
            .manual_order
            .as_deref(),
        Some(&["Work/Sub/deep.md".to_string()][..])
    );
    assert_eq!(
        db.get_folder_base_state("")
            .unwrap()
            .unwrap()
            .manual_order
            .as_deref(),
        Some(&["Work".to_string(), "readme.md".to_string()][..])
    );

    // In-place rename of child note `Work/note.md` -> `Work/renamed.md`
    db.migrate_folder_base_move("Work/note.md", "Work/renamed.md", false)
        .expect("rename note");
    assert_eq!(
        db.get_folder_base_state("Work")
            .unwrap()
            .unwrap()
            .manual_order
            .as_deref(),
        Some(&["Work/Sub".to_string(), "Work/renamed.md".to_string()][..])
    );

    // Cross-folder move `Work/renamed.md` -> `Work/Sub/renamed.md`
    db.migrate_folder_base_move("Work/renamed.md", "Work/Sub/renamed.md", false)
        .expect("move note");
    assert_eq!(
        db.get_folder_base_state("Work")
            .unwrap()
            .unwrap()
            .manual_order
            .as_deref(),
        Some(&["Work/Sub".to_string()][..])
    );
    assert_eq!(
        db.get_folder_base_state("Work/Sub")
            .unwrap()
            .unwrap()
            .manual_order
            .as_deref(),
        Some(
            &[
                "Work/Sub/deep.md".to_string(),
                "Work/Sub/renamed.md".to_string()
            ][..]
        )
    );
}

#[test]
fn load_subfolder_base_states_returns_only_immediate_subfolders() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = open(dir.path());

    for path in ["", "a", "a/b", "a/c", "a/b/deep", "other"] {
        db.patch_folder_base_state(&FolderBaseStatePatch {
            path: path.to_string(),
            view_type: Some(Some("cards".to_string())),
            ..Default::default()
        })
        .unwrap();
    }

    let root_subs = db.load_subfolder_base_states("").unwrap();
    let mut root_keys: Vec<_> = root_subs.keys().cloned().collect();
    root_keys.sort();
    assert_eq!(root_keys, vec!["a", "other"]);

    let a_subs = db.load_subfolder_base_states("a").unwrap();
    let mut a_keys: Vec<_> = a_subs.keys().cloned().collect();
    a_keys.sort();
    assert_eq!(a_keys, vec!["a/b", "a/c"]);
}
