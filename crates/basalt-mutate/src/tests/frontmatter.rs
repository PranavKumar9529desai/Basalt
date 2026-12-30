use super::*;
use basalt_parser::parse_frontmatter;

#[test]
fn sets_text_property_preserving_comments_and_unrelated_keys() {
    let input = "---\n# keep this comment\ntitle: Alpha\nstatus: todo\ntags:\n  - work\n  - urgent\n---\n# Body\n";
    let edit = mutate_frontmatter_property(
        input,
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "done".to_string().into(),
            },
        },
    )
    .unwrap();

    assert!(edit.changed);
    assert_eq!(edit.key, "status");
    assert_eq!(
        edit.previous_value,
        Some(TypedValue::Text {
            value: "todo".to_string().into()
        })
    );
    assert_eq!(
        edit.new_value,
        Some(TypedValue::Text {
            value: "done".to_string().into()
        })
    );
    assert_eq!(
            edit.content,
            "---\n# keep this comment\ntitle: Alpha\nstatus: done\ntags:\n  - work\n  - urgent\n---\n# Body\n"
        );
}

#[test]
fn supports_all_seven_property_types_and_roundtrips_through_parser() {
    let mut content = "---\ntitle: Init\n---\nBody\n".to_string();
    let cases = vec![
        (
            "text_prop",
            TypedValue::Text {
                value: "hello: world".to_string().into(),
            },
        ),
        ("num_prop", TypedValue::Number { value: 42.5 }),
        ("int_prop", TypedValue::Number { value: 7.0 }),
        ("check_prop", TypedValue::Checkbox { value: true }),
        (
            "date_prop",
            TypedValue::Date {
                value: "2026-12-07".to_string().into(),
            },
        ),
        (
            "dt_prop",
            TypedValue::DateTime {
                value: "2026-12-07T14:30:00".to_string().into(),
            },
        ),
        (
            "link_prop",
            TypedValue::Link {
                name: Box::new("Project Alpha".to_string()),
                path: Box::new("Project Alpha".to_string()),
            },
        ),
        (
            "list_prop",
            TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "one".to_string().into(),
                    },
                    TypedValue::Text {
                        value: "two".to_string().into(),
                    },
                ],
            },
        ),
    ];

    for (key, val) in &cases {
        let edit = mutate_frontmatter_property(
            &content,
            key,
            &PropertyMutationOp::Set { value: val.clone() },
        )
        .unwrap();
        content = edit.content;
    }

    let parsed = parse_frontmatter(&content);
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    for (key, expected) in &cases {
        let entry = parsed
            .entries
            .iter()
            .find(|e| e.key == *key)
            .unwrap_or_else(|| panic!("missing {key} in:\n{content}"));
        assert_eq!(&entry.value, expected, "mismatch for {key}");
    }
}

#[test]
fn maps_file_tags_to_frontmatter_tags_and_reports_body_tags_read_only() {
    let input = "---\ntitle: Note\ntags:\n    - existing\n---\nBody with #inline-tag\n";
    let edit = mutate_frontmatter_property(
        input,
        "file.tags",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "#new-tag".to_string().into(),
            },
        },
    )
    .unwrap();

    assert_eq!(edit.key, "tags");
    assert!(!edit.content.contains("file.tags:"));
    // Preserves 4-space indentation of the existing list.
    assert_eq!(
        edit.content,
        "---\ntitle: Note\ntags:\n    - existing\n    - new-tag\n---\nBody with #inline-tag\n"
    );
    assert_eq!(edit.read_only_body_tags, vec!["inline-tag".to_string()]);
}

#[test]
fn rejects_other_file_and_formula_properties() {
    let input = "---\ntitle: Note\n---\n";
    for ro in ["file.name", "file.path", "file.backlinks", "formula.score"] {
        let err = mutate_frontmatter_property(
            input,
            ro,
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "x".to_string().into(),
                },
            },
        )
        .unwrap_err();
        assert_eq!(err, MutatorError::ReadOnlyProperty(ro.to_string()));
    }
}

#[test]
fn key_scoped_undo_preserves_concurrent_unrelated_edits() {
    let initial = "---\nstatus: todo\npriority: 1\n---\n# Note\n";
    let edit = mutate_frontmatter_property(
        initial,
        "note.status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "done".to_string().into(),
            },
        },
    )
    .unwrap();

    // Simulate a concurrent edit to an unrelated key (`priority`) and note body.
    let concurrently_edited = edit
        .content
        .replace("priority: 1", "priority: 5")
        .replace("# Note\n", "# Note\nAdded paragraph.\n");

    // Apply key-scoped undo using `edit.previous_value`.
    let undo_op = match edit.previous_value {
        Some(value) => PropertyMutationOp::Set { value },
        None => PropertyMutationOp::Clear,
    };
    let undone = mutate_frontmatter_property(&concurrently_edited, &edit.key, &undo_op).unwrap();
    assert_eq!(
        undone.content,
        "---\nstatus: todo\npriority: 5\n---\n# Note\nAdded paragraph.\n"
    );
}

#[test]
fn creates_frontmatter_when_missing_and_removes_key_on_empty_or_last_list_remove() {
    let no_fm = "# Just a heading\n";
    let created = mutate_frontmatter_property(
        no_fm,
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "open".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(
        created.content,
        "---\nstatus: open\n---\n# Just a heading\n"
    );
    assert_eq!(created.previous_value, None);

    // Removing via empty string deletes the key.
    let cleared = mutate_frontmatter_property(
        &created.content,
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: String::new().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(cleared.content, "---\n---\n# Just a heading\n");
    assert_eq!(cleared.new_value, None);

    // ListRemove of the last item removes the key.
    let with_list = "---\ntags:\n  - solo\nother: 1\n---\n";
    let removed = mutate_frontmatter_property(
        with_list,
        "tags",
        &PropertyMutationOp::ListRemove {
            item: TypedValue::Text {
                value: "solo".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(removed.content, "---\nother: 1\n---\n");
}

#[test]
fn rejects_invalid_yaml_frontmatter() {
    let broken = "---\ntitle: [unclosed\n---\nBody\n";
    let err = mutate_frontmatter_property(
        broken,
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "ok".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(err, MutatorError::InvalidFrontmatter(_)));
}

#[test]
fn parse_row_id_splits_only_trailing_line_numbers() {
    assert_eq!(
        parse_row_id("notes/a.md#12"),
        ("notes/a.md".to_string(), Some(12))
    );
    assert_eq!(
        parse_row_id("notes/a#b.md"),
        ("notes/a#b.md".to_string(), None)
    );
    assert_eq!(parse_row_id("notes/a.md"), ("notes/a.md".to_string(), None));
    assert_eq!(
        parse_row_id("notes/a.md#0"),
        ("notes/a.md#0".to_string(), None)
    );
}

#[test]
fn file_row_id_delegates_to_frontmatter() {
    let input = "---\nstatus: todo\n---\n- [ ] One\n";
    let edit = mutate_row_property(
        input,
        "notes/a.md",
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "done".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(edit.content, "---\nstatus: done\n---\n- [ ] One\n");
}

#[test]
fn file_row_frontmatter_canonical_alias_wins_over_inline() {
    let input = "---\nAuthor Name: Ada\n---\nBody [author-name:: Bob]\n";
    let edit = mutate_row_property(
        input,
        "a.md",
        "author-name",
        &set_op(TypedValue::Text {
            value: "Grace".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(edit.target, Some(PropertyTarget::Frontmatter));
    assert_eq!(
        edit.content,
        "---\nAuthor Name: Grace\n---\nBody [author-name:: Bob]\n"
    );
    assert_eq!(
        edit.previous_value,
        Some(TypedValue::Text {
            value: "Ada".to_string().into()
        })
    );
    assert_eq!(
        edit.new_value,
        Some(TypedValue::Text {
            value: "Grace".to_string().into()
        })
    );

    let cleared = mutate_row_property(
        &edit.content,
        "a.md",
        "author-name",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(cleared.content, "---\n---\nBody [author-name:: Bob]\n");
    assert_eq!(cleared.target, Some(PropertyTarget::Frontmatter));
}
