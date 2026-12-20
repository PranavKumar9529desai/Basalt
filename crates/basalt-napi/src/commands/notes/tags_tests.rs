use super::*;
use std::fs;
use std::path::Path;

/// Build a state over `root` with one note per (path, content) pair,
/// populated the way the notes test suite already builds test vaults.
fn state_with_notes(root: &Path, notes: &[(&str, &str)]) -> crate::app_state::AppState {
    let state = crate::app_state::AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.to_path_buf(),
        state.generation_token(),
    ));
    for (rel, content) in notes {
        let p = root.join(rel);
        if let Some(parent) = p.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(&p, content).unwrap();
        session.vault.write().add_note(rel, content);
    }
    *state.session.write() = Some(session);
    state
}

#[test]
fn rename_updates_inline_and_frontmatter() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(
        root,
        &[(
            "a.md",
            "---\ntags:\n  - old\n---\n#old\nsee #old/child and #other\n",
        )],
    );

    let n = tag_rename_impl("old", "new", &state).unwrap();
    assert_eq!(n, 1);
    let written = fs::read_to_string(root.join("a.md")).unwrap();
    assert_eq!(
        written,
        "---\ntags:\n  - new\n---\n#new\nsee #new/child and #other\n"
    );
    let tags = state
        .session()
        .unwrap()
        .vault
        .read()
        .metadata("a.md")
        .unwrap()
        .tags
        .clone();
    assert!(tags.contains(&basalt_types::CompactString::from("new")));
    assert!(tags.contains(&basalt_types::CompactString::from("other")));
}

#[test]
fn nested_child_tags_follow_parent_rename() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(root, &[("a.md", "#foo/bar and #foo/baz and #other\n")]);

    tag_rename_impl("foo", "bar", &state).unwrap();
    let written = fs::read_to_string(root.join("a.md")).unwrap();
    assert_eq!(written, "#bar/bar and #bar/baz and #other\n");
}

#[test]
fn deleting_tag_removes_it_everywhere() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(
        root,
        &[("a.md", "---\ntags:\n  - old\n---\n#old\n#other\n")],
    );

    let n = tag_delete_impl("old", &state).unwrap();
    assert_eq!(n, 1);
    let written = fs::read_to_string(root.join("a.md")).unwrap();
    assert!(!written.contains("#old"));
    assert!(!written.contains("- old"));
    assert!(written.contains("#other"));
}

#[test]
#[cfg(unix)]
fn rollback_removes_self_write_markers_on_write_failure() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(root, &[("a.md", "#old\n")]);
    std::fs::set_permissions(root, fs::Permissions::from_mode(0o555)).unwrap();

    let err = tag_rename_impl("old", "new", &state).unwrap_err();
    std::fs::set_permissions(root, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(err.to_string().contains("failed to write"));
    let markers = state.session().unwrap().self_writes.lock().clone();
    assert!(markers.is_empty());
}

#[test]
fn no_op_when_tag_absent() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(root, &[("a.md", "#other\n")]);

    let n = tag_rename_impl("old", "new", &state).unwrap();
    assert_eq!(n, 0);
}

#[test]
fn rename_with_vault_relative_path_keys() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let p = root.join("notes/daily.md");
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(&p, "# Note\n#old\n").unwrap();

    let state = crate::app_state::AppState::default();
    let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
        root.to_path_buf(),
        state.generation_token(),
    ));
    session
        .vault
        .write()
        .add_note("notes/daily.md", "# Note\n#old\n");
    *state.session.write() = Some(session);

    let n = tag_rename_impl("old", "new", &state).unwrap();
    assert_eq!(n, 1);
    let written = fs::read_to_string(&p).unwrap();
    assert_eq!(written, "# Note\n#new\n");
    let tags = state
        .session()
        .unwrap()
        .vault
        .read()
        .metadata("notes/daily.md")
        .unwrap()
        .tags
        .clone();
    assert!(tags.contains(&basalt_types::CompactString::from("new")));
}

#[test]
fn deleting_the_only_frontmatter_tag_leaves_a_valid_empty_list() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(root, &[("a.md", "---\ntags:\n  - gone\n---\nbody\n")]);

    let n = tag_rename_impl("gone", "", &state).unwrap();
    assert_eq!(n, 1);
    let written = fs::read_to_string(root.join("a.md")).unwrap();
    assert_eq!(written, "---\ntags: []\n---\nbody\n");
}

#[test]
fn plan_counts_exact_holders_and_subtags_without_writing() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(
        root,
        &[
            ("a.md", "---\ntags: [alpha, alpha/one]\n---\nbody\n"),
            ("b.md", "---\ntags: [alpha/two]\n---\nbody\n"),
        ],
    );

    let plan = plan_tag_rename_impl("alpha", "beta", &state).unwrap();
    assert_eq!(plan.notes, 2);
    assert_eq!(plan.subtags, 2, "alpha/one and alpha/two");
    assert_eq!(plan.files.len(), 2);
    assert!(plan.files[0].ends_with("a.md"), "{:?}", plan.files);
    assert!(plan.files[1].ends_with("b.md"), "{:?}", plan.files);
    assert_eq!(
        fs::read_to_string(root.join("a.md")).unwrap(),
        "---\ntags: [alpha, alpha/one]\n---\nbody\n",
        "preview never writes"
    );
}

#[test]
fn undo_restores_the_previous_bytes_once() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(root, &[("a.md", "#old\nbody\n")]);

    let n = tag_rename_impl("old", "new", &state).unwrap();
    assert_eq!(n, 1);
    assert_eq!(
        fs::read_to_string(root.join("a.md")).unwrap(),
        "#new\nbody\n"
    );

    let restored = undo_tag_rename_impl(&state).unwrap();
    assert_eq!(restored, 1);
    assert_eq!(
        fs::read_to_string(root.join("a.md")).unwrap(),
        "#old\nbody\n"
    );

    assert!(
        undo_tag_rename_impl(&state).is_err(),
        "a second undo finds no snapshot"
    );
}

#[test]
fn rename_matches_the_written_casing_of_the_same_tag() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(
        root,
        &[(
            "a.md",
            "---\ntags:\n  - Ideas\n  - Ideas/Child\n---\n#Ideas and #ideas/Child\n",
        )],
    );

    let n = tag_rename_impl("ideas", "thoughts", &state).unwrap();
    assert_eq!(n, 1);
    let written = fs::read_to_string(root.join("a.md")).unwrap();
    assert_eq!(
        written,
        "---\ntags:\n  - thoughts\n  - thoughts/Child\n---\n#thoughts and #thoughts/Child\n",
        "casing in the note does not block the rename, child suffix keeps its spelling"
    );
}

struct FenceCase {
    name: &'static str,
    /// Whether the strict leaf rule finds a frontmatter block at all.
    frontmatter: bool,
    input: &'static str,
    renamed: &'static str,
    deleted: &'static str,
}

fn fence_cases() -> Vec<FenceCase> {
    vec![
        FenceCase {
            name: "canonical-lf",
            frontmatter: true,
            input: "---\ntags: [old]\n---\n#old\n#other\n",
            renamed: "---\ntags:\n  - new\n---\n#new\n#other\n",
            deleted: "---\ntags: []\n---\n\n#other\n",
        },
        FenceCase {
            name: "canonical-crlf",
            frontmatter: true,
            input: "---\r\ntags: [old]\r\n---\r\n#old\r\n#other\r\n",
            renamed: "---\ntags:\n  - new\n---\n#new\n#other\n",
            deleted: "---\ntags: []\n---\n\n#other\n",
        },
        FenceCase {
            name: "bom",
            frontmatter: true,
            input: "\u{feff}---\ntags: [old]\n---\n#old\n#other\n",
            renamed: "\u{feff}---\ntags:\n  - new\n---\n#new\n#other\n",
            deleted: "\u{feff}---\ntags: []\n---\n\n#other\n",
        },
        FenceCase {
            name: "dots-closer",
            frontmatter: true,
            input: "---\ntags: [old]\n...\n#old\n#other\n",
            renamed: "---\ntags:\n  - new\n...\n#new\n#other\n",
            deleted: "---\ntags: []\n...\n\n#other\n",
        },
        FenceCase {
            name: "padded-fences",
            frontmatter: false,
            input: "--- \ntags: [old]\n--- \n#old\n#other\n",
            renamed: "--- \ntags: [old]\n--- \n#new\n#other\n",
            deleted: "--- \ntags: [old]\n--- \n\n#other\n",
        },
        FenceCase {
            name: "leading-whitespace",
            frontmatter: false,
            input: " ---\ntags: [old]\n ---\n#old\n#other\n",
            renamed: " ---\ntags: [old]\n ---\n#new\n#other\n",
            deleted: " ---\ntags: [old]\n ---\n\n#other\n",
        },
        FenceCase {
            name: "four-dashes",
            frontmatter: false,
            input: "----\ntags: [old]\n----\n#old\n#other\n",
            renamed: "----\ntags: [old]\n----\n#new\n#other\n",
            deleted: "----\ntags: [old]\n----\n\n#other\n",
        },
        FenceCase {
            name: "eof-closer",
            frontmatter: false,
            input: "---\ntags: [old]\nnote: #old\n---",
            renamed: "---\ntags: [old]\nnote: #new\n---",
            deleted: "---\ntags: [old]\nnote: \n---",
        },
        FenceCase {
            name: "unclosed",
            frontmatter: false,
            input: "---\ntags: [old]\n#old\n#other\n",
            renamed: "---\ntags: [old]\n#new\n#other\n",
            deleted: "---\ntags: [old]\n\n#other\n",
        },
    ]
}

#[test]
fn fence_shape_matrix_rewrites_exact_bytes() {
    for case in fence_cases() {
        assert_eq!(
            frontmatter_bounds(case.input).is_some(),
            case.frontmatter,
            "strict frontmatter decision for {}",
            case.name
        );
        assert_eq!(
            transform_note_content(case.input, "old", "new"),
            case.renamed,
            "rename for {}",
            case.name
        );
        assert_eq!(
            transform_note_content(case.input, "old", ""),
            case.deleted,
            "delete for {}",
            case.name
        );
    }
}

#[test]
fn fence_shape_matrix_undo_restores_original_bytes() {
    for case in fence_cases() {
        let tmp = tempfile::tempdir().unwrap();
        let state = state_with_notes(tmp.path(), &[("a.md", case.input)]);

        let n = tag_rename_impl("old", "new", &state).unwrap();
        assert_eq!(n, 1, "one rewritten note for {}", case.name);
        assert_eq!(
            fs::read(tmp.path().join("a.md")).unwrap(),
            case.renamed.as_bytes(),
            "disk bytes after rename for {}",
            case.name
        );

        let restored = undo_tag_rename_impl(&state).unwrap();
        assert_eq!(restored, 1, "one restored note for {}", case.name);
        assert_eq!(
            fs::read(tmp.path().join("a.md")).unwrap(),
            case.input.as_bytes(),
            "disk bytes after undo for {}",
            case.name
        );
    }
}

/// The batch's `prepare` sees the bytes read under the per-path lock, and the
/// rewrite is computed from those bytes (never from an earlier unlocked read).
#[test]
fn commit_rewrites_prepares_from_the_locked_bytes() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(root, &[("a.md", "#old on disk\n")]);
    let session = state.session().unwrap();
    let abs = root.join("a.md");
    let seen = std::cell::RefCell::new(Vec::new());

    let items = commit_rewrites(
        &session,
        vec![BatchCommitRequest::new(abs.clone())],
        |_request, existing| {
            seen.borrow_mut().push(existing.map(<[u8]>::to_vec));
            let Some(existing) = existing else {
                return Ok(PrepareOutcome::Skip);
            };
            let content = std::str::from_utf8(existing).expect("utf8 note");
            Ok(PrepareOutcome::Apply(transform_note_content(
                content, "old", "new",
            )))
        },
    )
    .unwrap();

    assert_eq!(
        seen.borrow().as_slice(),
        &[Some(b"#old on disk\n".to_vec())],
        "prepare receives exactly the locked file bytes"
    );
    assert!(matches!(items.as_slice(), [BatchCommitItem::Applied(_)]));
    assert_eq!(fs::read_to_string(&abs).unwrap(), "#new on disk\n");
}

/// A note whose locked bytes no longer carry the tag is skipped instead of
/// being overwritten from the pre-lock scan.
#[test]
fn commit_rewrites_skips_when_locked_bytes_are_unchanged() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let state = state_with_notes(root, &[("a.md", "#other\n")]);
    let session = state.session().unwrap();
    let abs = root.join("a.md");

    let items = commit_rewrites(
        &session,
        vec![BatchCommitRequest::new(abs.clone())],
        |_request, existing| {
            let Some(existing) = existing else {
                return Ok(PrepareOutcome::Skip);
            };
            let content = std::str::from_utf8(existing).expect("utf8 note");
            let next = transform_note_content(content, "old", "new");
            if next == content {
                Ok(PrepareOutcome::Skip)
            } else {
                Ok(PrepareOutcome::Apply(next))
            }
        },
    )
    .unwrap();

    assert!(matches!(items.as_slice(), [BatchCommitItem::Skipped]));
    assert_eq!(fs::read_to_string(&abs).unwrap(), "#other\n");
}
