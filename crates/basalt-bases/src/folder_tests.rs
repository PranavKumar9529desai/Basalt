use std::collections::HashMap;

use basalt_types::asset::{AssetInfo, FileType};
use basalt_types::TypedValue;

use super::*;
use crate::folder_state::{folder_base_path, FolderBaseSort, FolderBaseState, FolderSortDirection};

fn sample_vault() -> Vault {
    let mut vault = Vault::new();
    vault.add_note("projects/alpha.md", "# Alpha");
    vault.add_note("projects/beta.md", "# Beta");
    vault.add_note("projects/sub/nested.md", "# Nested");
    vault.add_note("projects/sub/deep/deeper.md", "# Deeper");
    vault.add_note("projects_other/outside.md", "# Outside");
    vault.add_note("root.md", "# Root");
    vault.upsert_asset(AssetInfo {
        path: "projects/projects.base".to_string(),
        file_name: "projects.base".to_string(),
        file_type: FileType::Other,
        mime_type: "text/yaml".to_string(),
        size_bytes: 20,
        content_hash: "h1".to_string(),
        width: None,
        height: None,
        embeds_by: Vec::new(),
        linked_by: Vec::new(),
    });
    vault.upsert_asset(AssetInfo {
        path: "projects/other.base".to_string(),
        file_name: "other.base".to_string(),
        file_type: FileType::Other,
        mime_type: "text/yaml".to_string(),
        size_bytes: 20,
        content_hash: "h2".to_string(),
        width: None,
        height: None,
        embeds_by: Vec::new(),
        linked_by: Vec::new(),
    });
    vault
}

#[test]
fn virtual_folder_base_evaluates_immediate_notes_and_subfolders_including_empty_dirs() {
    let vault = sample_vault();
    let temp_dir = std::env::temp_dir().join(format!(
        "basalt-folder-base-test-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(temp_dir.join("projects/empty-sub")).unwrap();
    std::fs::create_dir_all(temp_dir.join("projects/.hidden")).unwrap();

    let result = run_folder_base(
        &vault,
        Some(&temp_dir),
        "projects",
        None,
        Some("projects/projects.base"),
        None,
        None,
        0,
        50,
    )
    .unwrap();

    assert_eq!(result.view_type, "cards");
    assert_eq!(result.backing_base_path, None);

    let rows: Vec<(&str, bool)> = result
        .rows
        .iter()
        .map(|r| (r.path.as_str(), r.is_folder.unwrap_or(false)))
        .collect();
    assert_eq!(
        rows,
        vec![
            ("projects/empty-sub", true),
            ("projects/sub", true),
            ("projects/alpha.md", false),
            ("projects/beta.md", false),
            ("projects/other.base", false),
        ]
    );

    let _ = std::fs::remove_dir_all(&temp_dir);
}

#[test]
fn folder_base_loads_custom_source_and_excludes_self_base() {
    let vault = sample_vault();
    let source = "views:\n  - name: Board\n    type: list\n";
    let result = run_folder_base(
        &vault,
        None,
        "projects",
        Some(source),
        Some("projects/projects.base"),
        Some("projects/projects.base"),
        None,
        0,
        50,
    )
    .unwrap();

    assert_eq!(result.view, "Board");
    assert_eq!(result.view_type, "list");
    assert_eq!(
        result.backing_base_path.as_deref(),
        Some("projects/projects.base")
    );
    assert!(result
        .rows
        .iter()
        .all(|row| row.path != "projects/projects.base"));
    assert!(result
        .rows
        .iter()
        .any(|row| row.path == "projects/other.base"));
}

#[test]
fn dotted_subfolder_name_preserves_full_name_in_file_name_cell() {
    let mut vault = Vault::new();
    vault.add_note("projects/v1.0/readme.md", "# v1");
    let result = run_folder_base(&vault, None, "projects", None, None, None, None, 0, 50).unwrap();

    assert_eq!(result.rows.len(), 1);
    assert_eq!(result.rows[0].path, "projects/v1.0");
    assert_eq!(result.rows[0].is_folder, Some(true));
    assert_eq!(
        result.rows[0].cells.get("file.name"),
        Some(&TypedValue::Text {
            value: "v1.0".to_string()
        })
    );
}

#[test]
fn folder_rows_expose_child_count_and_natural_ordered_preview_children() {
    let mut vault = Vault::new();
    // Normal folder `docs` has 4 notes + 1 asset + 1 immediate subfolder + hidden + self .base
    vault.add_note("root/docs/note10.md", "# 10");
    vault.add_note("root/docs/note2.md", "# 2");
    vault.add_note("root/docs/Alpha.md", "# Alpha");
    vault.add_note("root/docs/zeta.md", "# Zeta");
    vault.add_note("root/docs/.hidden.md", "# Hidden");
    vault.add_note("root/docs/.hidden-dir/secret.md", "# Secret");
    vault.add_note("root/docs/nested/child.md", "# Nested");
    vault.upsert_asset(AssetInfo {
        path: "root/docs/docs.base".to_string(),
        file_name: "docs.base".to_string(),
        file_type: FileType::Other,
        mime_type: "text/yaml".to_string(),
        size_bytes: 10,
        content_hash: "h-self".to_string(),
        width: None,
        height: None,
        embeds_by: Vec::new(),
        linked_by: Vec::new(),
    });
    vault.upsert_asset(AssetInfo {
        path: "root/docs/01-cover.png".to_string(),
        file_name: "01-cover.png".to_string(),
        file_type: FileType::Image,
        mime_type: "image/png".to_string(),
        size_bytes: 10,
        content_hash: "h-img".to_string(),
        width: None,
        height: None,
        embeds_by: Vec::new(),
        linked_by: Vec::new(),
    });
    // Folder with only subfolders
    vault.add_note("root/only-subs/sub-a/a.md", "# A");
    vault.add_note("root/only-subs/sub-b/b.md", "# B");
    // Immediate note in `root`
    vault.add_note("root/readme.md", "# Root readme");

    let temp_dir = std::env::temp_dir().join(format!(
        "basalt-folder-preview-test-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(temp_dir.join("root/empty-dir")).unwrap();

    let result = run_folder_base(
        &vault,
        Some(&temp_dir),
        "root",
        None,
        None,
        None,
        None,
        0,
        50,
    )
    .unwrap();

    let by_path: HashMap<&str, &crate::BaseRow> =
        result.rows.iter().map(|r| (r.path.as_str(), r)).collect();

    let docs = by_path["root/docs"];
    assert_eq!(docs.is_folder, Some(true));
    // 4 notes + 1 png + 1 nested subfolder = 6 (excludes .hidden.md, .hidden-dir, docs.base)
    assert_eq!(docs.child_count, Some(6));
    assert_eq!(
        docs.preview_children.as_deref(),
        Some(
            [
                "root/docs/01-cover.png".to_string(),
                "root/docs/Alpha.md".to_string(),
                "root/docs/note2.md".to_string(),
            ]
            .as_slice()
        )
    );

    let only_subs = by_path["root/only-subs"];
    assert_eq!(only_subs.is_folder, Some(true));
    assert_eq!(only_subs.child_count, Some(2));
    assert_eq!(only_subs.preview_children.as_deref(), Some(&[][..]));

    let empty_dir = by_path["root/empty-dir"];
    assert_eq!(empty_dir.is_folder, Some(true));
    assert_eq!(empty_dir.child_count, Some(0));
    assert_eq!(empty_dir.preview_children.as_deref(), Some(&[][..]));

    let readme = by_path["root/readme.md"];
    assert_eq!(readme.is_folder, None);
    assert_eq!(readme.child_count, None);
    assert_eq!(readme.preview_children, None);
    let serialized = serde_json::to_value(readme).unwrap();
    assert!(serialized.get("child_count").is_none());
    assert!(serialized.get("preview_children").is_none());

    let _ = std::fs::remove_dir_all(&temp_dir);
    let _ = folder_base_path("root");
}

fn manual_order_vault() -> Vault {
    let mut vault = Vault::new();
    vault.add_note("proj/zeta.md", "# Zeta");
    vault.add_note("proj/note10.md", "# 10");
    vault.add_note("proj/note2.md", "# 2");
    vault.add_note("proj/sub-a/inner.md", "# Inner A");
    vault.add_note("proj/sub-b/inner.md", "# Inner B");
    vault
}

fn manual_order_state(manual_order: Vec<String>) -> FolderBaseState {
    FolderBaseState {
        view_type: Some("list".to_string()),
        sort: Some(vec![FolderBaseSort {
            property: "manual".to_string(),
            direction: FolderSortDirection::Asc,
        }]),
        folders_first: Some(true),
        manual_order: Some(manual_order),
    }
}

#[test]
fn manual_order_interleaves_folders_and_notes_appends_untracked_naturally_and_prunes_missing() {
    let vault = manual_order_vault();
    let state = manual_order_state(vec![
        "proj/zeta.md".to_string(),
        "proj/deleted.md".to_string(),
        "proj/sub-b".to_string(),
    ]);

    let eval = run_folder_base_with_state(
        &vault,
        None,
        "proj",
        None,
        None,
        None,
        None,
        0,
        50,
        None,
        Some(&state),
        &HashMap::new(),
    )
    .unwrap();

    assert_eq!(eval.result.view_type, "list");
    assert_eq!(
        eval.migrated_manual_order.as_deref(),
        Some(&["proj/zeta.md".to_string(), "proj/sub-b".to_string()][..])
    );
    let paths: Vec<&str> = eval.result.rows.iter().map(|r| r.path.as_str()).collect();
    // Tracked first in manual_order (zeta.md, sub-b), then untracked in natural title order (note2, note10, sub-a)
    assert_eq!(
        paths,
        vec![
            "proj/zeta.md",
            "proj/sub-b",
            "proj/note2.md",
            "proj/note10.md",
            "proj/sub-a",
        ]
    );
}

#[test]
fn legacy_child_name_manual_order_migrates_to_row_keys_unchanged_in_effect() {
    let vault = manual_order_vault();
    let state = manual_order_state(vec![
        "zeta.md".to_string(),
        "deleted.md".to_string(),
        "sub-b".to_string(),
    ]);

    let eval = run_folder_base_with_state(
        &vault,
        None,
        "proj",
        None,
        None,
        None,
        None,
        0,
        50,
        None,
        Some(&state),
        &HashMap::new(),
    )
    .unwrap();

    assert_eq!(
        eval.migrated_manual_order.as_deref(),
        Some(&["proj/zeta.md".to_string(), "proj/sub-b".to_string()][..])
    );
    assert_eq!(
        eval.result.manual_order.as_deref(),
        Some(&["proj/zeta.md".to_string(), "proj/sub-b".to_string()][..])
    );
    let paths: Vec<&str> = eval.result.rows.iter().map(|r| r.path.as_str()).collect();
    assert_eq!(
        paths,
        vec![
            "proj/zeta.md",
            "proj/sub-b",
            "proj/note2.md",
            "proj/note10.md",
            "proj/sub-a",
        ]
    );
}

#[test]
fn preview_children_respects_subfolder_saved_order() {
    let mut vault = Vault::new();
    vault.add_note("root/docs/alpha.md", "# Alpha");
    vault.add_note("root/docs/beta.md", "# Beta");
    vault.add_note("root/docs/gamma.md", "# Gamma");
    vault.add_note("root/docs/zeta.md", "# Zeta");
    vault.add_note("root/docs/nested/child.md", "# Nested");

    let mut subfolder_states = HashMap::new();
    subfolder_states.insert(
        "root/docs".to_string(),
        FolderBaseState {
            sort: Some(vec![FolderBaseSort {
                property: "manual".to_string(),
                direction: FolderSortDirection::Asc,
            }]),
            manual_order: Some(vec![
                "root/docs/nested".to_string(),
                "root/docs/zeta.md".to_string(),
                "root/docs/gamma.md".to_string(),
            ]),
            ..Default::default()
        },
    );

    let eval = run_folder_base_with_state(
        &vault,
        None,
        "root",
        None,
        None,
        None,
        None,
        0,
        50,
        None,
        None,
        &subfolder_states,
    )
    .unwrap();

    let docs = eval
        .result
        .rows
        .iter()
        .find(|r| r.path == "root/docs")
        .expect("docs row");
    assert_eq!(
        docs.preview_children.as_deref(),
        Some(
            [
                "root/docs/zeta.md".to_string(),
                "root/docs/gamma.md".to_string(),
                "root/docs/alpha.md".to_string(),
            ]
            .as_slice()
        )
    );
}
