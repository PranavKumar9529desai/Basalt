use super::*;
use basalt_folder_view::{FolderViewLayout, FolderViewSortField, SortDirection};
use std::path::Path;

fn open(dir: &Path) -> WorkspaceDb {
    WorkspaceDb::open_or_create(&dir.join("workspace.redb")).expect("open workspace db")
}

fn sort(field: FolderViewSortField, direction: SortDirection) -> FolderViewSort {
    FolderViewSort { field, direction }
}

#[test]
fn patch_roundtrip_survives_reopen_and_resets() {
    let dir = tempfile::tempdir().expect("tempdir");
    let path = dir.path().join("workspace.redb");
    let db = WorkspaceDb::open_or_create(&path).expect("open");

    let patch: FolderViewStatePatch = serde_json::from_value(serde_json::json!({
        "path": "folder://Projects",
        "layout": "list",
        "sort": { "field": "modified", "direction": "desc" },
        "folders_first": false,
        "manual_order": ["Projects/b.md", "Projects/a.md", "Projects/b.md"],
    }))
    .expect("patch");
    let saved = db.patch_folder_view_state(&patch).expect("save");
    assert_eq!(saved.layout, FolderViewLayout::List);
    assert_eq!(
        saved.sort,
        sort(FolderViewSortField::Modified, SortDirection::Desc)
    );
    assert!(!saved.folders_first);
    assert_eq!(
        saved.manual_order,
        vec!["Projects/b.md".to_string(), "Projects/a.md".to_string()]
    );

    drop(db);
    let reopened = WorkspaceDb::open_or_create(&path).expect("reopen");
    let loaded = reopened
        .get_folder_view_state("Projects")
        .expect("get")
        .expect("present");
    assert_eq!(loaded.version, 1);
    assert_eq!(loaded.layout, FolderViewLayout::List);
    assert_eq!(loaded.manual_order.len(), 2);

    // Partial patch keeps untouched fields.
    let partial: FolderViewStatePatch =
        serde_json::from_value(serde_json::json!({ "path": "Projects", "folders_first": true }))
            .expect("partial");
    let updated = reopened.patch_folder_view_state(&partial).expect("patch");
    assert!(updated.folders_first);
    assert_eq!(updated.layout, FolderViewLayout::List);
    assert_eq!(updated.manual_order.len(), 2);

    // Patching everything back to defaults removes the row.
    let back_to_default: FolderViewStatePatch = serde_json::from_value(serde_json::json!({
        "path": "Projects",
        "layout": "cards",
        "sort": { "field": "name", "direction": "asc" },
        "folders_first": true,
        "manual_order": [],
    }))
    .expect("default patch");
    let cleared = reopened
        .patch_folder_view_state(&back_to_default)
        .expect("patch defaults");
    assert!(cleared.is_empty());
    assert_eq!(reopened.get_folder_view_state("Projects").expect("get"), None);

    reopened
        .patch_folder_view_state(&FolderViewStatePatch {
            path: "Projects".to_string(),
            layout: Some(FolderViewLayout::List),
            ..Default::default()
        })
        .unwrap();
    assert!(reopened.reset_folder_view_state("folder://Projects/").expect("reset"));
    assert!(!reopened.reset_folder_view_state("Projects").expect("reset again"));
    assert_eq!(reopened.get_folder_view_state("Projects").expect("after reset"), None);
}

#[test]
fn migrate_move_rekeys_folder_descendants_and_parent_manual_order() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = open(dir.path());

    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "".to_string(),
        layout: Some(FolderViewLayout::List),
        manual_order: Some(vec!["Projects".to_string(), "readme.md".to_string()]),
        ..Default::default()
    })
    .unwrap();
    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "Projects".to_string(),
        layout: Some(FolderViewLayout::List),
        manual_order: Some(vec![
            "Projects/Sub".to_string(),
            "Projects/note.md".to_string(),
        ]),
        ..Default::default()
    })
    .unwrap();
    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "Projects/Sub".to_string(),
        manual_order: Some(vec!["Projects/Sub/deep.md".to_string()]),
        ..Default::default()
    })
    .unwrap();

    db.migrate_folder_view_move("Projects", "Work", true)
        .expect("rename folder");

    assert_eq!(db.get_folder_view_state("Projects").unwrap(), None);
    assert_eq!(db.get_folder_view_state("Projects/Sub").unwrap(), None);
    assert_eq!(
        db.get_folder_view_state("Work").unwrap().unwrap().layout,
        FolderViewLayout::List
    );
    assert_eq!(
        db.get_folder_view_state("Work/Sub")
            .unwrap()
            .unwrap()
            .manual_order,
        vec!["Work/Sub/deep.md".to_string()]
    );
    assert_eq!(
        db.get_folder_view_state("").unwrap().unwrap().manual_order,
        vec!["Work".to_string(), "readme.md".to_string()]
    );

    // File rename inside the renamed folder.
    db.migrate_folder_view_move("Work/note.md", "Work/renamed.md", false)
        .expect("rename note");
    assert_eq!(
        db.get_folder_view_state("Work").unwrap().unwrap().manual_order,
        vec!["Work/Sub".to_string(), "Work/renamed.md".to_string()]
    );

    // Cross-folder file move removes from old parent and appends to new parent.
    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "Archive".to_string(),
        layout: Some(FolderViewLayout::List),
        manual_order: Some(vec!["Archive/keep.md".to_string()]),
        ..Default::default()
    })
    .unwrap();
    db.migrate_folder_view_move("Work/renamed.md", "Archive/renamed.md", false)
        .expect("move note");
    assert_eq!(
        db.get_folder_view_state("Work").unwrap().unwrap().manual_order,
        vec!["Work/Sub".to_string()]
    );
    assert_eq!(
        db.get_folder_view_state("Archive").unwrap().unwrap().manual_order,
        vec!["Archive/keep.md".to_string(), "Archive/renamed.md".to_string()]
    );
}

#[test]
fn prune_delete_removes_folder_keys_and_parent_reference() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = open(dir.path());

    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "".to_string(),
        manual_order: Some(vec!["Projects".to_string(), "readme.md".to_string()]),
        ..Default::default()
    })
    .unwrap();
    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "Projects".to_string(),
        layout: Some(FolderViewLayout::List),
        manual_order: Some(vec!["Projects/a.md".to_string(), "Projects/b.md".to_string()]),
        ..Default::default()
    })
    .unwrap();
    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "Projects/Sub".to_string(),
        layout: Some(FolderViewLayout::List),
        ..Default::default()
    })
    .unwrap();

    // Deleting a file prunes only the parent reference.
    db.prune_deleted_folder_view_entry("Projects/a.md", false)
        .expect("prune file");
    assert_eq!(
        db.get_folder_view_state("Projects").unwrap().unwrap().manual_order,
        vec!["Projects/b.md".to_string()]
    );

    // Deleting a folder removes it and descendants plus the parent reference.
    db.prune_deleted_folder_view_entry("Projects", true)
        .expect("prune folder");
    assert_eq!(db.get_folder_view_state("Projects").unwrap(), None);
    assert_eq!(db.get_folder_view_state("Projects/Sub").unwrap(), None);
    assert_eq!(
        db.get_folder_view_state("").unwrap().unwrap().manual_order,
        vec!["readme.md".to_string()]
    );
}

#[test]
fn duplicate_insert_lands_after_source_in_parent_manual_order() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = open(dir.path());

    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "Projects".to_string(),
        manual_order: Some(vec![
            "Projects/a.md".to_string(),
            "Projects/b.md".to_string(),
        ]),
        ..Default::default()
    })
    .unwrap();

    db.insert_duplicate_in_folder_view("Projects/a.md", "Projects/a copy.md")
        .expect("insert duplicate");
    assert_eq!(
        db.get_folder_view_state("Projects").unwrap().unwrap().manual_order,
        vec![
            "Projects/a.md".to_string(),
            "Projects/a copy.md".to_string(),
            "Projects/b.md".to_string(),
        ]
    );

    // A duplicate of an untracked sibling appends.
    db.insert_duplicate_in_folder_view("Projects/z.md", "Projects/z copy.md")
        .expect("insert untracked duplicate");
    let order = db.get_folder_view_state("Projects").unwrap().unwrap().manual_order;
    assert_eq!(order.last().unwrap(), "Projects/z copy.md");

    // Cross-parent duplicates are not tracked.
    db.insert_duplicate_in_folder_view("Projects/a.md", "Other/a.md")
        .expect("cross parent no-op");
    assert_eq!(
        db.get_folder_view_state("Projects").unwrap().unwrap().manual_order.len(),
        4
    );
}

#[test]
fn load_subfolder_view_states_returns_only_immediate_subfolders() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = open(dir.path());

    for path in ["", "a", "a/b", "a/c", "a/b/deep", "other"] {
        db.patch_folder_view_state(&FolderViewStatePatch {
            path: path.to_string(),
            layout: Some(FolderViewLayout::List),
            ..Default::default()
        })
        .unwrap();
    }

    let root_subs = db.load_subfolder_view_states("").unwrap();
    let mut root_keys: Vec<_> = root_subs.keys().cloned().collect();
    root_keys.sort();
    assert_eq!(root_keys, vec!["a", "other"]);
    assert_eq!(root_subs["a"].layout, FolderViewLayout::List);

    let a_subs = db.load_subfolder_view_states("folder://a/").unwrap();
    let mut a_keys: Vec<_> = a_subs.keys().cloned().collect();
    a_keys.sort();
    assert_eq!(a_keys, vec!["a/b", "a/c"]);
}

#[test]
fn root_patch_normalizes_folder_uri_and_backslashes() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = open(dir.path());

    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "folder://".to_string(),
        layout: Some(FolderViewLayout::List),
        ..Default::default()
    })
    .unwrap();
    let loaded = db.get_folder_view_state("").unwrap().expect("root present");
    assert_eq!(loaded.layout, FolderViewLayout::List);

    db.patch_folder_view_state(&FolderViewStatePatch {
        path: "folder://Projects\\Sub/".to_string(),
        layout: Some(FolderViewLayout::List),
        ..Default::default()
    })
    .unwrap();
    assert!(db.get_folder_view_state("Projects/Sub").unwrap().is_some());
}
