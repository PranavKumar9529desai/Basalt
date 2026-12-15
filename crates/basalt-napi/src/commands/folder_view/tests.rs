use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use super::*;
use crate::{app_state::AppState, core::session::VaultSession};

const EXISTING_BASE: &str = "views:\n  - name: Keep me\n    type: cards\n";

fn scan_base_files(root: &Path) -> BTreeMap<PathBuf, String> {
    fn walk(dir: &Path, out: &mut BTreeMap<PathBuf, String>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                walk(&path, out);
            } else if path.extension().and_then(|e| e.to_str()) == Some("base") {
                out.insert(
                    path.clone(),
                    std::fs::read_to_string(&path).unwrap_or_default(),
                );
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(root, &mut out);
    out
}

fn temp_vault() -> (PathBuf, AppState) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("basalt-folder-view-test-{n}"));
    std::fs::create_dir_all(root.join("projects/sub")).unwrap();
    std::fs::write(root.join("root.md"), "# Root").unwrap();
    std::fs::write(root.join("alpha.md"), "# Alpha").unwrap();
    std::fs::write(root.join("projects/one.md"), "# One").unwrap();
    std::fs::write(root.join("projects/two.md"), "# Two").unwrap();
    std::fs::write(root.join("projects/pic.png"), b"png").unwrap();
    std::fs::write(root.join("projects/sub/a.md"), "# A").unwrap();
    std::fs::write(root.join("projects/sub/z.md"), "# Z").unwrap();
    std::fs::write(root.join("projects/projects.base"), EXISTING_BASE).unwrap();

    let state = AppState::default();
    let session = Arc::new(VaultSession::new(root.clone(), state.generation_token()));
    {
        let mut vault = session.vault.write();
        for path in [
            "root.md",
            "alpha.md",
            "projects/one.md",
            "projects/two.md",
            "projects/sub/a.md",
            "projects/sub/z.md",
        ] {
            let content = std::fs::read_to_string(root.join(path)).unwrap();
            vault.add_note(path, &content);
        }
        for rel in ["projects/pic.png", "projects/projects.base"] {
            if let Some(info) = basalt_vault::build_asset_info(&root.join(rel), &root) {
                vault.upsert_asset(info);
            }
        }
    }
    *state.session.write() = Some(session);
    state
        .install_workspace_db(&root.to_string_lossy())
        .expect("install workspace db");
    (root, state)
}

fn run_args(path: &str, offset: u32, count: u32) -> RunFolderViewWindowArgs {
    RunFolderViewWindowArgs {
        path: path.to_string(),
        offset,
        count,
        search: None,
    }
}

#[test]
fn run_folder_view_window_lists_immediate_entries_and_windows() {
    let (_root, state) = temp_vault();

    let all =
        run_folder_view_window(run_args("folder://projects", 0, 200), &state).expect("run window");
    assert_eq!(all.folder_path, "projects");
    assert_eq!(all.display_name, "projects");
    assert_eq!(
        all.total_count, 5,
        "sub folder + one + two + pic + projects.base (ordinary asset)"
    );
    assert_eq!(all.state, FolderViewState::default());
    let paths: Vec<&str> = all.items.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(
        paths,
        vec![
            "projects/sub",
            "projects/one.md",
            "projects/pic.png",
            "projects/projects.base",
            "projects/two.md"
        ]
    );
    let sub = all.items.first().expect("sub folder first");
    assert!(sub.is_folder);
    assert_eq!(sub.child_count, Some(2));
    assert_eq!(
        sub.preview_children.as_deref(),
        Some(
            &[
                "projects/sub/a.md".to_string(),
                "projects/sub/z.md".to_string()
            ][..]
        )
    );

    let window = run_folder_view_window(run_args("projects", 1, 2), &state).expect("window");
    assert_eq!(window.offset, 1);
    assert!(window.has_more);
    let window_paths: Vec<&str> = window.items.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(window_paths, vec!["projects/one.md", "projects/pic.png"]);

    let searched = run_folder_view_window(
        RunFolderViewWindowArgs {
            path: "projects".to_string(),
            offset: 0,
            count: 200,
            search: Some("ONE".to_string()),
        },
        &state,
    )
    .expect("search window");
    assert_eq!(searched.total_count, 1);
    assert_eq!(searched.items[0].path, "projects/one.md");

    let root = run_folder_view_window(run_args("folder://", 0, 200), &state).expect("root");
    assert_eq!(root.folder_path, "");
    assert_eq!(root.display_name, "Vault");
    let root_paths: Vec<&str> = root.items.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(root_paths, vec!["projects", "alpha.md", "root.md"]);
}

#[test]
fn patch_and_reset_folder_view_persist_without_touching_base_files() {
    let (root, state) = temp_vault();
    let bases_before = scan_base_files(&root);
    assert_eq!(bases_before.len(), 1, "only the pre-existing projects.base");
    assert_eq!(
        bases_before
            .get(&root.join("projects/projects.base"))
            .map(String::as_str),
        Some(EXISTING_BASE)
    );

    // Subfolder manual state drives the parent card preview order.
    let sub_patched = patch_folder_view(
        PatchFolderViewArgs {
            path: "projects/sub".to_string(),
            layout: Some(FolderViewLayout::List),
            sort: Some(FolderViewSort {
                field: basalt_folder_view::FolderViewSortField::Manual,
                direction: basalt_folder_view::SortDirection::Asc,
            }),
            folders_first: None,
            manual_order: Some(vec![
                "projects/sub/z.md".to_string(),
                "projects/sub/a.md".to_string(),
            ]),
            offset: None,
            count: None,
            search: None,
        },
        &state,
    )
    .expect("patch sub");
    assert_eq!(sub_patched.offset, 0);
    assert_eq!(sub_patched.total_count, 2);
    assert_eq!(sub_patched.state.layout, FolderViewLayout::List);

    let patched = patch_folder_view(
        PatchFolderViewArgs {
            path: "projects".to_string(),
            layout: None,
            sort: Some(FolderViewSort {
                field: basalt_folder_view::FolderViewSortField::Manual,
                direction: basalt_folder_view::SortDirection::Asc,
            }),
            folders_first: None,
            manual_order: Some(vec![
                "projects/two.md".to_string(),
                "projects/sub".to_string(),
            ]),
            offset: Some(0),
            count: Some(200),
            search: None,
        },
        &state,
    )
    .expect("patch projects");
    let patched_paths: Vec<&str> = patched.items.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(
        patched_paths,
        vec![
            "projects/two.md",
            "projects/sub",
            "projects/one.md",
            "projects/pic.png",
            "projects/projects.base"
        ]
    );
    let sub_row = patched
        .items
        .iter()
        .find(|e| e.path == "projects/sub")
        .expect("sub row");
    assert_eq!(
        sub_row.preview_children.as_deref(),
        Some(
            &[
                "projects/sub/z.md".to_string(),
                "projects/sub/a.md".to_string()
            ][..]
        )
    );

    // The patch survived in WorkspaceDb and a plain run re-reads it.
    let stored = state
        .current_workspace_db()
        .expect("db")
        .get_folder_view_state("projects")
        .expect("get stored")
        .expect("stored present");
    assert_eq!(stored, patched.state);
    let rerun = run_folder_view_window(run_args("projects", 0, 200), &state).expect("rerun");
    assert_eq!(rerun.state, patched.state);

    // Reset returns the default window and clears the row.
    let reset = reset_folder_view(
        ResetFolderViewArgs {
            path: "projects".to_string(),
            offset: None,
            count: None,
            search: None,
        },
        &state,
    )
    .expect("reset projects");
    assert_eq!(reset.state, FolderViewState::default());
    let reset_paths: Vec<&str> = reset.items.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(
        reset_paths,
        vec![
            "projects/sub",
            "projects/one.md",
            "projects/pic.png",
            "projects/projects.base",
            "projects/two.md"
        ]
    );
    assert_eq!(
        state
            .current_workspace_db()
            .unwrap()
            .get_folder_view_state("projects")
            .unwrap(),
        None,
        "reset clears the WorkspaceDb row"
    );

    // No .base file was created or modified by any of the above.
    assert_eq!(scan_base_files(&root), bases_before);
}

#[test]
fn folder_view_endpoints_are_registered_in_the_manifest() {
    for name in [
        "run_folder_view_window",
        "patch_folder_view",
        "reset_folder_view",
    ] {
        assert!(
            crate::ipc::manifest::find(name).is_some(),
            "endpoint {name} must be registered"
        );
    }
}

#[test]
fn folder_paging_slices_cached_evaluation_and_refreshes_on_vault_change() {
    // ADR-0140 §54: pages after the first slice the cached full evaluation
    // (identical windows), and a vault revision change re-evaluates.
    let (_root, state) = temp_vault();

    let page1 = run_folder_view_window(run_args("projects", 0, 2), &state).expect("page 1");
    let paths1: Vec<&str> = page1.items.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(paths1, vec!["projects/sub", "projects/one.md"]);
    assert_eq!(page1.total_count, 5);
    assert!(page1.has_more);

    let page2 = run_folder_view_window(run_args("projects", 2, 2), &state).expect("page 2");
    let paths2: Vec<&str> = page2.items.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(paths2, vec!["projects/pic.png", "projects/projects.base"]);
    assert_eq!(page2.total_count, 5);
    assert!(page2.has_more);

    let page3 = run_folder_view_window(run_args("projects", 4, 2), &state).expect("page 3");
    let paths3: Vec<&str> = page3.items.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(paths3, vec!["projects/two.md"]);
    assert!(!page3.has_more);

    // A vault change bumps the revision key, so the next window re-evaluates.
    {
        let session = state.session().expect("session");
        session
            .vault
            .write()
            .add_note("projects/three.md", "# Three");
    }
    let refreshed =
        run_folder_view_window(run_args("projects", 0, 200), &state).expect("refreshed");
    assert_eq!(refreshed.total_count, 6);
    assert!(
        refreshed
            .items
            .iter()
            .any(|e| e.path == "projects/three.md"),
        "the new note appears after the revision-keyed cache refresh"
    );
}

#[test]
fn run_folder_view_window_rejects_paths_outside_the_vault() {
    let (_root, state) = temp_vault();
    let err = run_folder_view_window(run_args("../outside", 0, 10), &state).unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err}");
}
