use std::collections::HashMap;

use basalt_types::asset::{AssetInfo, FileType};
use basalt_vault::Vault;

use super::*;

fn asset(path: &str, size: u64) -> AssetInfo {
    let file_name = path.rsplit('/').next().unwrap_or(path).to_string();
    AssetInfo {
        path: path.to_string(),
        file_name,
        file_type: FileType::Other,
        mime_type: "application/octet-stream".to_string(),
        size_bytes: size,
        content_hash: format!("hash-{path}"),
        width: None,
        height: None,
        embeds_by: Vec::new(),
        linked_by: Vec::new(),
    }
}

/// Vault:
/// - `proj/` immediate notes `note2`, `note10`, `Alpha`, asset `pic.png`
/// - subfolder `proj/sub/` with `inner.md`, `deep/deeper.md`
/// - subfolder `proj/empty-ish/` with only `only.md`
/// - outside `other/outside.md`, root `root.md`
/// - hidden `proj/.hidden.md`, `proj/.secret/inner.md`
fn sample_vault() -> Vault {
    let mut vault = Vault::new();
    vault.add_note("proj/note10.md", "# 10");
    vault.add_note("proj/note2.md", "# 2");
    vault.add_note("proj/Alpha.md", "# Alpha");
    vault.add_note("proj/sub/inner.md", "# Inner");
    vault.add_note("proj/sub/deep/deeper.md", "# Deeper");
    vault.add_note("proj/empty-ish/only.md", "# Only");
    vault.add_note("proj/.hidden.md", "# Hidden");
    vault.add_note("proj/.secret/inner.md", "# Secret");
    vault.add_note("other/outside.md", "# Outside");
    vault.add_note("root.md", "# Root");
    vault.upsert_asset(asset("proj/pic.png", 42));
    vault.set_timestamps("proj/note2.md", Some(200), Some(20));
    vault.set_timestamps("proj/note10.md", Some(100), Some(30));
    vault.set_timestamps("proj/Alpha.md", Some(300), Some(10));
    vault.set_timestamps("proj/pic.png", Some(250), Some(25));
    vault
}

fn eval(
    vault: &Vault,
    folder_path: &str,
    state: &FolderViewState,
    subfolder_states: &HashMap<String, FolderViewState>,
    search: Option<&str>,
    offset: usize,
    count: usize,
) -> FolderViewResult {
    evaluate_folder_view(
        vault,
        None,
        folder_path,
        state,
        subfolder_states,
        search,
        offset,
        count,
    )
}

#[test]
fn base_files_and_empty_subfolders_are_included() {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("basalt-fv-empty-{n}"));
    std::fs::create_dir_all(root.join("proj/brand-new")).unwrap();
    let mut vault = Vault::new();
    vault.upsert_asset(asset("proj/proj.base", 12));
    vault.add_note("proj/note.md", "# Note");

    let result = evaluate_folder_view(
        &vault,
        Some(&root),
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        50,
    );
    let _ = std::fs::remove_dir_all(&root);

    assert_eq!(
        paths(&result),
        vec!["proj/brand-new", "proj/note.md", "proj/proj.base"]
    );
    let empty = &result.items[0];
    assert!(empty.is_folder);
    assert_eq!(empty.child_count, Some(0));
    assert_eq!(empty.preview_children.as_deref(), Some(&[][..]));
    assert!(empty.modified_ms.is_some());
}

fn paths(result: &FolderViewResult) -> Vec<&str> {
    result.items.iter().map(|e| e.path.as_str()).collect()
}

fn state_with(field: FolderViewSortField, direction: SortDirection) -> FolderViewState {
    FolderViewState {
        sort: FolderViewSort { field, direction },
        ..Default::default()
    }
}

#[test]
fn normalize_folder_path_strips_prefix_backslashes_and_slashes() {
    assert_eq!(normalize_folder_path(""), "");
    assert_eq!(normalize_folder_path("folder://"), "");
    assert_eq!(normalize_folder_path("/"), "");
    assert_eq!(
        normalize_folder_path("folder://projects/sub/"),
        "projects/sub"
    );
    assert_eq!(normalize_folder_path("projects\\sub"), "projects/sub");
    assert_eq!(normalize_folder_path("/projects/"), "projects");
}

#[test]
fn immediate_children_only_with_folder_metadata() {
    let vault = sample_vault();
    let result = eval(
        &vault,
        "folder://proj/",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        50,
    );

    assert_eq!(result.folder_path, "proj");
    assert_eq!(result.display_name, "proj");
    assert_eq!(result.total_count, 6, "2 subfolders + 3 notes + 1 asset");
    // folders_first default true + name asc: folders, then files by name.
    assert_eq!(
        paths(&result),
        vec![
            "proj/empty-ish",
            "proj/sub",
            "proj/Alpha.md",
            "proj/note2.md",
            "proj/note10.md",
            "proj/pic.png",
        ]
    );

    let sub = &result.items[1];
    assert!(sub.is_folder);
    assert_eq!(sub.kind, FolderViewEntryKind::Folder);
    assert_eq!(sub.name, "sub");
    assert_eq!(sub.extension, None);
    // inner.md + deep/ subfolder; sub.base excluded.
    assert_eq!(sub.child_count, Some(2));
    assert_eq!(
        sub.preview_children.as_deref(),
        Some(
            &[
                "proj/sub/inner.md".to_string(),
                "proj/sub/deep/deeper.md".to_string()
            ][..]
        )
    );

    let empty_ish = &result.items[0];
    assert_eq!(empty_ish.child_count, Some(1));
    assert_eq!(
        empty_ish.preview_children.as_deref(),
        Some(&["proj/empty-ish/only.md".to_string()][..])
    );

    let alpha = &result.items[2];
    assert_eq!(alpha.name, "Alpha");
    assert_eq!(alpha.kind, FolderViewEntryKind::Note);
    assert_eq!(alpha.extension.as_deref(), Some("md"));
    assert_eq!(alpha.child_count, None);
    assert_eq!(alpha.preview_children, None);
    // Vault stores seconds; the wire value is ms.
    assert_eq!(alpha.modified_ms, Some(300_000.0));
    assert_eq!(alpha.created_ms, Some(10_000.0));

    let pic = &result.items[5];
    assert_eq!(pic.kind, FolderViewEntryKind::Asset);
    assert_eq!(pic.name, "pic.png");
    assert_eq!(pic.extension.as_deref(), Some("png"));
    assert_eq!(pic.size_bytes, Some(42.0));

    // Files omit folder-only fields on the wire.
    let json = serde_json::to_value(alpha).expect("json");
    assert!(json.get("child_count").is_none());
    assert!(json.get("preview_children").is_none());
}

#[test]
fn root_folder_uses_vault_display_name() {
    let vault = sample_vault();
    let result = eval(
        &vault,
        "",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        50,
    );
    assert_eq!(result.folder_path, "");
    assert_eq!(result.display_name, "Vault");
    assert!(paths(&result).contains(&"root.md"));
    assert!(paths(&result).contains(&"proj"));
    assert!(paths(&result).contains(&"other"));
}

#[test]
fn name_sort_respects_direction_and_natural_order() {
    let vault = sample_vault();
    let asc = eval(
        &vault,
        "proj",
        &state_with(FolderViewSortField::Name, SortDirection::Asc),
        &HashMap::new(),
        None,
        0,
        50,
    );
    // note2 before note10 (natural), Alpha first among files.
    let file_paths: Vec<&str> = asc
        .items
        .iter()
        .filter(|e| !e.is_folder)
        .map(|e| e.path.as_str())
        .collect();
    assert_eq!(
        file_paths,
        vec![
            "proj/Alpha.md",
            "proj/note2.md",
            "proj/note10.md",
            "proj/pic.png"
        ]
    );

    let desc = eval(
        &vault,
        "proj",
        &state_with(FolderViewSortField::Name, SortDirection::Desc),
        &HashMap::new(),
        None,
        0,
        50,
    );
    let desc_files: Vec<&str> = desc
        .items
        .iter()
        .filter(|e| !e.is_folder)
        .map(|e| e.path.as_str())
        .collect();
    assert_eq!(
        desc_files,
        vec![
            "proj/pic.png",
            "proj/note10.md",
            "proj/note2.md",
            "proj/Alpha.md"
        ]
    );
}

#[test]
fn folders_first_false_interleaves_by_name() {
    let vault = sample_vault();
    let mut state = state_with(FolderViewSortField::Name, SortDirection::Asc);
    state.folders_first = false;
    let result = eval(&vault, "proj", &state, &HashMap::new(), None, 0, 50);
    // Pure name order across folders and files.
    assert_eq!(
        paths(&result),
        vec![
            "proj/Alpha.md",
            "proj/empty-ish",
            "proj/note2.md",
            "proj/note10.md",
            "proj/pic.png",
            "proj/sub",
        ]
    );
}

#[test]
fn modified_and_created_sorts_respect_direction_with_name_tiebreak() {
    let vault = sample_vault();
    // Modified asc (folders first by default): note10(100) < pic(250) < note2(200)
    // ordering is 100,200,250,300 -> note10, note2, pic, Alpha.
    let asc = eval(
        &vault,
        "proj",
        &state_with(FolderViewSortField::Modified, SortDirection::Asc),
        &HashMap::new(),
        None,
        0,
        50,
    );
    assert_eq!(
        paths(&asc),
        vec![
            "proj/empty-ish",
            "proj/sub",
            "proj/note10.md",
            "proj/note2.md",
            "proj/pic.png",
            "proj/Alpha.md",
        ]
    );

    let desc = eval(
        &vault,
        "proj",
        &state_with(FolderViewSortField::Modified, SortDirection::Desc),
        &HashMap::new(),
        None,
        0,
        50,
    );
    assert_eq!(
        paths(&desc),
        vec![
            "proj/empty-ish",
            "proj/sub",
            "proj/Alpha.md",
            "proj/pic.png",
            "proj/note2.md",
            "proj/note10.md",
        ]
    );

    // Created asc: Alpha(10) < note2(20) < pic(25) < note10(30).
    let created = eval(
        &vault,
        "proj",
        &state_with(FolderViewSortField::Created, SortDirection::Asc),
        &HashMap::new(),
        None,
        0,
        50,
    );
    assert_eq!(
        paths(&created),
        vec![
            "proj/empty-ish",
            "proj/sub",
            "proj/Alpha.md",
            "proj/note2.md",
            "proj/pic.png",
            "proj/note10.md",
        ]
    );
}

#[test]
fn kind_sort_groups_by_kind_then_extension() {
    let vault = sample_vault();
    // folders_first=false so the Kind grouping itself is observable.
    let mut state = state_with(FolderViewSortField::Kind, SortDirection::Asc);
    state.folders_first = false;
    let asc = eval(&vault, "proj", &state, &HashMap::new(), None, 0, 50);
    assert_eq!(
        paths(&asc),
        vec![
            "proj/empty-ish",
            "proj/sub",
            "proj/Alpha.md",
            "proj/note2.md",
            "proj/note10.md",
            "proj/pic.png",
        ]
    );

    state.sort.direction = SortDirection::Desc;
    let desc = eval(&vault, "proj", &state, &HashMap::new(), None, 0, 50);
    // Desc reverses kind/extension grouping; the name tie-break stays asc.
    assert_eq!(
        paths(&desc),
        vec![
            "proj/pic.png",
            "proj/Alpha.md",
            "proj/note2.md",
            "proj/note10.md",
            "proj/empty-ish",
            "proj/sub",
        ]
    );
}

#[test]
fn manual_sort_tracks_stored_order_then_natural_untracked() {
    let vault = sample_vault();
    // folders_first=true must NOT partition a manual sort (folder-base parity).
    let mut state = state_with(FolderViewSortField::Manual, SortDirection::Asc);
    state.manual_order = vec![
        "proj/note10.md".to_string(),
        "proj/sub".to_string(),
        "proj/missing.md".to_string(),
    ];
    let result = eval(&vault, "proj", &state, &HashMap::new(), None, 0, 50);
    assert_eq!(
        paths(&result),
        vec![
            "proj/note10.md",
            "proj/sub",
            "proj/Alpha.md",
            "proj/empty-ish",
            "proj/note2.md",
            "proj/pic.png",
        ]
    );
}

#[test]
fn search_filters_case_insensitively_on_display_name() {
    let vault = sample_vault();
    let result = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        Some("  NOTE "),
        0,
        50,
    );
    assert_eq!(result.total_count, 2);
    assert_eq!(paths(&result), vec!["proj/note2.md", "proj/note10.md"]);

    let by_folder = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        Some("SUB"),
        0,
        50,
    );
    assert_eq!(paths(&by_folder), vec!["proj/sub"]);

    let blank = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        Some("   "),
        0,
        50,
    );
    assert_eq!(blank.total_count, 6);
}

#[test]
fn preview_children_respect_subfolder_saved_state() {
    let mut vault = Vault::new();
    vault.add_note("root/docs/zeta.md", "# Z");
    vault.add_note("root/docs/mid.md", "# M");
    vault.add_note("root/docs/alpha.md", "# A");
    vault.add_note("root/docs/beta.md", "# B");
    vault.add_note("root/docs/sub/inner.md", "# I");
    vault.set_timestamps("root/docs/zeta.md", Some(900), None);
    vault.set_timestamps("root/docs/mid.md", Some(100), None);
    vault.set_timestamps("root/docs/alpha.md", Some(500), None);
    vault.set_timestamps("root/docs/beta.md", Some(300), None);

    // Default: natural name order, truncated to 3.
    let default_result = eval(
        &vault,
        "root",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        50,
    );
    let docs = default_result
        .items
        .iter()
        .find(|e| e.path == "root/docs")
        .expect("docs folder");
    assert_eq!(docs.child_count, Some(5));
    assert_eq!(
        docs.preview_children.as_deref(),
        Some(
            &[
                "root/docs/alpha.md".to_string(),
                "root/docs/beta.md".to_string(),
                "root/docs/mid.md".to_string(),
            ][..]
        )
    );

    // Saved subfolder state: modified descending -> zeta, alpha, beta.
    let mut sub_states = HashMap::new();
    sub_states.insert(
        "root/docs".to_string(),
        state_with(FolderViewSortField::Modified, SortDirection::Desc),
    );
    let sorted = eval(
        &vault,
        "root",
        &FolderViewState::default(),
        &sub_states,
        None,
        0,
        50,
    );
    let docs = sorted
        .items
        .iter()
        .find(|e| e.path == "root/docs")
        .expect("docs");
    assert_eq!(
        docs.preview_children.as_deref(),
        Some(
            &[
                "root/docs/zeta.md".to_string(),
                "root/docs/alpha.md".to_string(),
                "root/docs/beta.md".to_string(),
            ][..]
        )
    );

    // Saved manual order in the subfolder state applies to the preview too.
    let mut manual = state_with(FolderViewSortField::Manual, SortDirection::Asc);
    manual.manual_order = vec![
        "root/docs/beta.md".to_string(),
        "root/docs/zeta.md".to_string(),
    ];
    sub_states.insert("root/docs".to_string(), manual);
    let manual_result = eval(
        &vault,
        "root",
        &FolderViewState::default(),
        &sub_states,
        None,
        0,
        50,
    );
    let docs = manual_result
        .items
        .iter()
        .find(|e| e.path == "root/docs")
        .expect("docs");
    assert_eq!(
        docs.preview_children.as_deref(),
        Some(
            &[
                "root/docs/beta.md".to_string(),
                "root/docs/zeta.md".to_string(),
                "root/docs/alpha.md".to_string(),
            ][..]
        )
    );
}

#[test]
fn windowing_slices_and_reports_has_more() {
    let vault = sample_vault();
    let first = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        2,
    );
    assert_eq!(first.total_count, 6);
    assert_eq!(first.offset, 0);
    assert!(first.has_more);
    assert_eq!(paths(&first), vec!["proj/empty-ish", "proj/sub"]);

    let second = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        2,
        2,
    );
    assert_eq!(second.offset, 2);
    assert!(second.has_more);
    assert_eq!(paths(&second), vec!["proj/Alpha.md", "proj/note2.md"]);

    let last = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        4,
        2,
    );
    assert!(!last.has_more);
    assert_eq!(paths(&last), vec!["proj/note10.md", "proj/pic.png"]);

    // Offset beyond the end is an empty window, never a panic.
    let beyond = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        99,
        10,
    );
    assert_eq!(beyond.total_count, 6);
    assert_eq!(beyond.offset, 99);
    assert!(!beyond.has_more);
    assert!(beyond.items.is_empty());

    // Zero count yields an empty window that still reports more remaining.
    let zero = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        0,
    );
    assert!(zero.items.is_empty());
    assert!(zero.has_more);

    // Oversized count clamps at the end.
    let oversized = eval(
        &vault,
        "proj",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        5,
        usize::MAX,
    );
    assert_eq!(paths(&oversized), vec!["proj/pic.png"]);
    assert!(!oversized.has_more);
}

#[test]
fn state_defaults_and_json_round_trip() {
    let state = FolderViewState::default();
    assert_eq!(state.version, 1);
    assert_eq!(state.layout, FolderViewLayout::Cards);
    assert_eq!(state.sort.field, FolderViewSortField::Name);
    assert_eq!(state.sort.direction, SortDirection::Asc);
    assert!(state.folders_first);
    assert!(state.is_empty());

    let decoded: FolderViewState = serde_json::from_str("{}").expect("empty json");
    assert_eq!(decoded, state);

    let custom = FolderViewState {
        version: 1,
        layout: FolderViewLayout::List,
        sort: FolderViewSort {
            field: FolderViewSortField::Modified,
            direction: SortDirection::Desc,
        },
        folders_first: false,
        manual_order: vec!["proj/note2.md".to_string()],
    };
    let json = serde_json::to_string(&custom).expect("encode");
    assert!(json.contains("\"layout\":\"list\""), "{json}");
    assert!(json.contains("\"field\":\"modified\""), "{json}");
    assert!(json.contains("\"direction\":\"desc\""), "{json}");
    let back: FolderViewState = serde_json::from_str(&json).expect("decode");
    assert_eq!(back, custom);
    assert!(!custom.is_empty());
}

#[test]
fn name_desc_reverses_primary_but_keeps_folders_first_partition() {
    let vault = sample_vault();
    let result = eval(
        &vault,
        "proj",
        &state_with(FolderViewSortField::Name, SortDirection::Desc),
        &HashMap::new(),
        None,
        0,
        50,
    );
    assert_eq!(
        paths(&result),
        vec![
            "proj/sub",
            "proj/empty-ish",
            "proj/pic.png",
            "proj/note10.md",
            "proj/note2.md",
            "proj/Alpha.md",
        ]
    );
}

#[test]
fn preview_children_backfill_newest_descendants_when_immediate_files_fewer_than_three() {
    let mut vault = Vault::new();
    // Nested-only folder: 4 visible descendants + 2 hidden descendants.
    vault.add_note("projects/client/notes.md", "# Notes");
    vault.add_note("projects/client/spec.md", "# Spec");
    vault.add_note("projects/archive/old.md", "# Old");
    vault.add_note("projects/a/b/newest.md", "# Newest");
    vault.add_note("projects/.secret/hidden.md", "# Hidden");
    vault.add_note("projects/a/.hidden/skip.md", "# Skip");
    vault.set_timestamps("projects/client/notes.md", Some(200), None);
    vault.set_timestamps("projects/client/spec.md", Some(300), None);
    vault.set_timestamps("projects/archive/old.md", Some(100), None);
    vault.set_timestamps("projects/a/b/newest.md", Some(400), None);
    vault.set_timestamps("projects/.secret/hidden.md", Some(999), None);
    vault.set_timestamps("projects/a/.hidden/skip.md", Some(999), None);

    // Hybrid folder: 1 immediate file + 3 descendant files.
    vault.add_note("hybrid/top.md", "# Top");
    vault.add_note("hybrid/sub/a.md", "# A");
    vault.add_note("hybrid/sub/b.md", "# B");
    vault.add_note("hybrid/sub/c.md", "# C");
    vault.set_timestamps("hybrid/top.md", Some(10), None);
    vault.set_timestamps("hybrid/sub/a.md", Some(50), None);
    vault.set_timestamps("hybrid/sub/b.md", Some(300), None);
    vault.set_timestamps("hybrid/sub/c.md", Some(200), None);

    let result = eval(
        &vault,
        "",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        50,
    );

    let hybrid = result
        .items
        .iter()
        .find(|e| e.path == "hybrid")
        .expect("hybrid");
    assert_eq!(hybrid.child_count, Some(2));
    assert_eq!(
        hybrid.preview_children.as_deref(),
        Some(
            &[
                "hybrid/top.md".to_string(),
                "hybrid/sub/b.md".to_string(),
                "hybrid/sub/c.md".to_string(),
            ][..]
        )
    );

    let projects = result
        .items
        .iter()
        .find(|e| e.path == "projects")
        .expect("projects");
    // 3 immediate non-hidden subdirs (`a`, `archive`, `client`).
    assert_eq!(projects.child_count, Some(3));
    assert_eq!(
        projects.preview_children.as_deref(),
        Some(
            &[
                "projects/a/b/newest.md".to_string(),
                "projects/client/spec.md".to_string(),
                "projects/client/notes.md".to_string(),
            ][..]
        )
    );
}

#[test]
fn folder_with_empty_on_disk_subfolder_counts_immediate_subdir() {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("basalt-fv-nested-empty-{n}"));
    std::fs::create_dir_all(root.join("parent/nested-non-empty/child")).unwrap();
    std::fs::create_dir_all(root.join("parent/only-hidden/.git")).unwrap();
    let vault = Vault::new();

    let result = evaluate_folder_view(
        &vault,
        Some(&root),
        "parent",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        50,
    );
    let _ = std::fs::remove_dir_all(&root);

    let nested = result
        .items
        .iter()
        .find(|e| e.path == "parent/nested-non-empty")
        .expect("nested-non-empty");
    assert_eq!(nested.child_count, Some(1));
    assert_eq!(nested.preview_children.as_deref(), Some(&[][..]));

    let only_hidden = result
        .items
        .iter()
        .find(|e| e.path == "parent/only-hidden")
        .expect("only-hidden");
    assert_eq!(only_hidden.child_count, Some(0));
}

#[test]
fn slicing_a_full_evaluation_matches_per_page_evaluation() {
    // ADR-0140 §54: paging slices the cached full evaluation; every window
    // must equal evaluating that window directly.
    let mut vault = Vault::new();
    for name in ["a.md", "b.md", "c.md", "d.md", "e.md"] {
        vault.add_note(name, "# note");
    }
    let full = evaluate_folder_view(
        &vault,
        None,
        "",
        &FolderViewState::default(),
        &HashMap::new(),
        None,
        0,
        usize::MAX,
    );
    assert_eq!(full.total_count, 5);

    for (offset, count) in [(0, 2), (2, 2), (4, 2), (5, 2), (99, 2)] {
        let sliced = slice_folder_view_window(&full, offset, count);
        let direct = evaluate_folder_view(
            &vault,
            None,
            "",
            &FolderViewState::default(),
            &HashMap::new(),
            None,
            offset,
            count,
        );
        assert_eq!(sliced, direct, "window ({offset}, {count})");
    }
}

#[derive(Clone)]
struct OracleFile {
    path: String,
    kind: FolderViewEntryKind,
    modified_ms: Option<f64>,
    created_ms: Option<f64>,
}

fn oracle_file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn oracle_hidden(name: &str) -> bool {
    name.is_empty() || name.starts_with('.') || name == "node_modules"
}

fn oracle_extension(path: &str) -> Option<String> {
    let name = oracle_file_name(path);
    let (_, ext) = name.rsplit_once('.')?;
    if ext.is_empty() || ext.len() == name.len() {
        return None;
    }
    Some(ext.to_lowercase())
}

fn oracle_display_name(path: &str, kind: FolderViewEntryKind) -> String {
    if kind == FolderViewEntryKind::Note && oracle_extension(path).as_deref() == Some("md") {
        if let Some(stem) = basalt_types::stem_of(path) {
            return stem.to_string();
        }
    }
    oracle_file_name(path).to_string()
}

fn oracle_natural_name_cmp(a: &OracleFile, b: &OracleFile) -> std::cmp::Ordering {
    basalt_vault::tree::natural_cmp(
        &oracle_display_name(&a.path, a.kind),
        &oracle_display_name(&b.path, b.kind),
    )
    .then_with(|| basalt_vault::tree::natural_cmp(&a.path, &b.path))
}

fn oracle_optional_ms(a: Option<f64>, b: Option<f64>, asc: bool) -> std::cmp::Ordering {
    match (a, b) {
        (None, None) => std::cmp::Ordering::Equal,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(_), None) => std::cmp::Ordering::Less,
        (Some(x), Some(y)) => {
            let cmp = x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal);
            if asc {
                cmp
            } else {
                cmp.reverse()
            }
        }
    }
}

fn oracle_kind_rank(kind: FolderViewEntryKind) -> u8 {
    match kind {
        FolderViewEntryKind::Folder => 0,
        FolderViewEntryKind::Note => 1,
        FolderViewEntryKind::Asset => 2,
    }
}

fn oracle_sort(files: &mut [OracleFile], state: &FolderViewState) {
    use std::cmp::Ordering;
    if state.sort.field == FolderViewSortField::Manual {
        let mut positions: HashMap<&str, usize> = HashMap::new();
        for (index, key) in state.manual_order.iter().enumerate() {
            positions.entry(key.as_str()).or_insert(index);
        }
        files.sort_by(|a, b| {
            match (
                positions.get(a.path.as_str()),
                positions.get(b.path.as_str()),
            ) {
                (Some(l), Some(r)) => l.cmp(r),
                (Some(_), None) => Ordering::Less,
                (None, Some(_)) => Ordering::Greater,
                (None, None) => oracle_natural_name_cmp(a, b),
            }
        });
        return;
    }
    let asc = state.sort.direction == SortDirection::Asc;
    files.sort_by(|a, b| {
        let primary = match state.sort.field {
            FolderViewSortField::Name => {
                let cmp = oracle_natural_name_cmp(a, b);
                if asc {
                    cmp
                } else {
                    cmp.reverse()
                }
            }
            FolderViewSortField::Modified => oracle_optional_ms(a.modified_ms, b.modified_ms, asc),
            FolderViewSortField::Created => oracle_optional_ms(a.created_ms, b.created_ms, asc),
            FolderViewSortField::Kind => {
                let cmp = oracle_kind_rank(a.kind)
                    .cmp(&oracle_kind_rank(b.kind))
                    .then_with(|| {
                        basalt_vault::tree::natural_cmp(
                            oracle_extension(&a.path).as_deref().unwrap_or(""),
                            oracle_extension(&b.path).as_deref().unwrap_or(""),
                        )
                    });
                if asc {
                    cmp
                } else {
                    cmp.reverse()
                }
            }
            FolderViewSortField::Manual => unreachable!("manual handled above"),
        };
        if primary != Ordering::Equal {
            return primary;
        }
        oracle_natural_name_cmp(a, b)
    });
}

/// Independent full-collection oracle: gathers every immediate file and every
/// descendant under `subdir`, sorts them exactly like Folder View documents,
/// and returns `(child_count, preview_children)`.
fn oracle_folder_card(vault: &Vault, subdir: &str, state: &FolderViewState) -> (u32, Vec<String>) {
    let prefix = format!("{subdir}/");
    let mut direct = Vec::new();
    let mut descendants = Vec::new();
    let mut child_dirs = std::collections::HashSet::new();
    let mut push_file = |path: &str, kind: FolderViewEntryKind| {
        let Some(rest) = path.strip_prefix(&prefix) else {
            return;
        };
        let (modified_ms, created_ms) = match vault.get_timestamps(path) {
            Some((m, c)) => (m.map(|v| v as f64 * 1000.0), c.map(|v| v as f64 * 1000.0)),
            None => (None, None),
        };
        let file = OracleFile {
            path: path.to_string(),
            kind,
            modified_ms,
            created_ms,
        };
        if let Some((first, tail)) = rest.split_once('/') {
            if !oracle_hidden(first) {
                child_dirs.insert(first.to_string());
            }
            if tail.is_empty() || rest.split('/').any(oracle_hidden) {
                return;
            }
            descendants.push(file);
        } else {
            if oracle_hidden(rest) {
                return;
            }
            direct.push(file);
        }
    };
    for (_id, path, _meta) in vault.notes() {
        push_file(path, FolderViewEntryKind::Note);
    }
    for asset in vault.asset_index.iter() {
        if vault.metadata(&asset.path).is_some() {
            continue;
        }
        push_file(&asset.path, FolderViewEntryKind::Asset);
    }

    let child_count = (direct.len() + child_dirs.len()) as u32;
    oracle_sort(&mut direct, state);
    let mut preview: Vec<String> = direct
        .iter()
        .take(3)
        .map(|file| file.path.clone())
        .collect();
    if preview.len() < 3 && !descendants.is_empty() {
        descendants.sort_by(|a, b| {
            oracle_optional_ms(a.modified_ms, b.modified_ms, false)
                .then_with(|| oracle_natural_name_cmp(a, b))
        });
        let needed = 3 - preview.len();
        preview.extend(descendants.into_iter().take(needed).map(|file| file.path));
    }
    (child_count, preview)
}

#[test]
fn top3_preview_matches_full_sort_oracle_across_nested_ties_and_assets() {
    let mut vault = Vault::new();
    // Immediate files with tied timestamps, notes + assets, mixed extensions.
    for (index, name) in [
        "zeta.md",
        "alpha.md",
        "beta.md",
        "Gamma.MD",
        "delta.txt",
        "pic.PNG",
        "archive.tar.gz",
    ]
    .iter()
    .enumerate()
    {
        if name.ends_with(".md") || name.ends_with(".MD") {
            vault.add_note(&format!("root/docs/{name}"), "# note");
        } else {
            vault.upsert_asset(asset(&format!("root/docs/{name}"), 10 + index as u64));
        }
        // Deliberate ties: pairs share the same timestamp.
        let secs = Some(100 + (index / 2) as u64 * 50);
        vault.set_timestamps(&format!("root/docs/{name}"), secs, secs);
    }
    // Deeper descendants, including timestamp ties and missing timestamps.
    vault.add_note("root/docs/deep/a.md", "# a");
    vault.upsert_asset(asset("root/docs/deep/img.png", 11));
    vault.add_note("root/docs/deep/more/b.md", "# b");
    vault.add_note("root/docs/deep/more/c.md", "# c");
    vault.set_timestamps("root/docs/deep/a.md", Some(300), Some(300));
    vault.set_timestamps("root/docs/deep/img.png", Some(300), None);
    vault.set_timestamps("root/docs/deep/more/c.md", Some(500), None);
    // Hidden segments never participate.
    vault.add_note("root/docs/.secret/hidden.md", "# hidden");
    vault.add_note("root/docs/deep/.hidden/skip.md", "# skip");
    // Sparse immediate folder: one immediate file, backfill from descendants.
    vault.add_note("root/sparse/one.md", "# one");
    vault.add_note("root/sparse/nested/two.md", "# two");
    vault.upsert_asset(asset("root/sparse/nested/z.png", 9));
    vault.set_timestamps("root/sparse/one.md", Some(10), None);
    vault.set_timestamps("root/sparse/nested/two.md", Some(40), None);
    vault.set_timestamps("root/sparse/nested/z.png", Some(40), None);

    let states = vec![
        FolderViewState::default(),
        FolderViewState {
            sort: FolderViewSort {
                field: FolderViewSortField::Name,
                direction: SortDirection::Desc,
            },
            ..Default::default()
        },
        state_with(FolderViewSortField::Modified, SortDirection::Asc),
        state_with(FolderViewSortField::Modified, SortDirection::Desc),
        state_with(FolderViewSortField::Created, SortDirection::Asc),
        state_with(FolderViewSortField::Created, SortDirection::Desc),
        state_with(FolderViewSortField::Kind, SortDirection::Asc),
        state_with(FolderViewSortField::Kind, SortDirection::Desc),
        FolderViewState {
            sort: FolderViewSort {
                field: FolderViewSortField::Manual,
                direction: SortDirection::Asc,
            },
            manual_order: vec![
                "root/docs/beta.md".to_string(),
                "root/docs/pic.PNG".to_string(),
                "root/docs/missing.md".to_string(),
                "root/sparse/nested/two.md".to_string(),
                "root/sparse/one.md".to_string(),
            ],
            ..Default::default()
        },
    ];

    let folders = [
        "root/docs",
        "root/sparse",
        "root/docs/deep",
        "root/sparse/nested",
    ];
    for state in &states {
        let mut sub_states = HashMap::new();
        for folder in folders {
            sub_states.insert(folder.to_string(), state.clone());
        }
        for target in ["root", "root/docs", "root/sparse"] {
            let result = eval(
                &vault,
                target,
                &FolderViewState::default(),
                &sub_states,
                None,
                0,
                usize::MAX,
            );
            for folder in result.items.iter().filter(|entry| entry.is_folder) {
                let folder_state = sub_states.get(&folder.path).cloned().unwrap_or_default();
                let (expected_count, expected_preview) =
                    oracle_folder_card(&vault, &folder.path, &folder_state);
                assert_eq!(
                    folder.child_count,
                    Some(expected_count),
                    "child_count {} under {target} ({state:?})",
                    folder.path
                );
                assert_eq!(
                    folder.preview_children.as_deref(),
                    Some(expected_preview.as_slice()),
                    "preview {} under {target} ({state:?})",
                    folder.path
                );
            }
        }
    }
}
