use super::*;

#[test]
fn task_status_set_rewrites_only_that_line() {
    let input = "---\ntitle: T\n---\n- [ ] One\n- [ ] Two\n";
    let edit = mutate_row_property(
        input,
        "notes/a.md#4",
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "done".to_string().into(),
            },
        },
    )
    .unwrap();
    assert!(edit.changed);
    assert_eq!(edit.content, "---\ntitle: T\n---\n- [x] One\n- [ ] Two\n");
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
}

#[test]
fn task_due_set_preserves_other_signifiers() {
    let input = "- [ ] One ⏫ 📅2026-01-01 🆔abc123\n";
    let edit = mutate_row_property(
        input,
        "a.md#1",
        "due",
        &PropertyMutationOp::Set {
            value: TypedValue::Date {
                value: "2026-02-03".to_string().into(),
            },
        },
    )
    .unwrap();
    assert!(edit.content.contains("📅2026-02-03"));
    assert!(!edit.content.contains("2026-01-01"));
    assert!(edit.content.contains("⏫"));
    assert!(edit.content.contains("🆔abc123"));
}

#[test]
fn task_description_and_priority_clear() {
    let input = "- [ ] Old text ⏫ 📅2026-01-01\n";
    let renamed = mutate_row_property(
        input,
        "a.md#1",
        "description",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "New text".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(renamed.content, "- [ ] New text ⏫ 📅2026-01-01\n");

    let cleared =
        mutate_row_property(input, "a.md#1", "priority", &PropertyMutationOp::Clear).unwrap();
    assert_eq!(cleared.content, "- [ ] Old text 📅2026-01-01\n");
}

#[test]
fn task_tags_list_add_and_remove() {
    let input = "- [ ] One #work\n";
    let added = mutate_row_property(
        input,
        "a.md#1",
        "tags",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "home".to_string().into(),
            },
        },
    )
    .unwrap();
    assert!(added.content.contains("#work"));
    assert!(added.content.contains("#home"));

    let removed = mutate_row_property(
        &added.content,
        "a.md#1",
        "tags",
        &PropertyMutationOp::ListRemove {
            item: TypedValue::Text {
                value: "#work".to_string().into(),
            },
        },
    )
    .unwrap();
    assert!(!removed.content.contains("#work"));
    assert!(removed.content.contains("#home"));
}

#[test]
fn stale_task_row_and_readonly_property_error() {
    let input = "prose\n- [ ] One\n";
    let stale = mutate_row_property(
        input,
        "a.md#1",
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "done".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(stale, MutatorError::StaleRow(_)));

    let out_of_range = mutate_row_property(
        input,
        "a.md#99",
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "done".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(out_of_range, MutatorError::StaleRow(_)));

    let readonly = mutate_row_property(
        input,
        "a.md#2",
        "path",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "elsewhere.md".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(readonly, MutatorError::ReadOnlyProperty(_)));
}

#[test]
fn invalid_task_date_and_status_error() {
    let input = "- [ ] One\n";
    let bad_date = mutate_row_property(
        input,
        "a.md#1",
        "due",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "2026-02-30".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(bad_date, MutatorError::InvalidValue(_)));

    let bad_status = mutate_row_property(
        input,
        "a.md#1",
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "bogus".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(bad_status, MutatorError::InvalidValue(_)));
}

#[test]
fn stale_guard_refuses_shifted_task_line() {
    // Prose inserted above the row: line 2 now holds a different task.
    let input = "inserted prose\n- [ ] Other\n- [ ] One\n";
    let stale = mutate_row_property_guarded(
        input,
        "a.md#2",
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "done".to_string().into(),
            },
        },
        Some("One"),
    )
    .unwrap_err();
    assert!(matches!(stale, MutatorError::StaleRow(_)));

    let guarded = mutate_row_property_guarded(
        input,
        "a.md#2",
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "done".to_string().into(),
            },
        },
        Some("Other"),
    )
    .unwrap();
    assert_eq!(guarded.content, "inserted prose\n- [x] Other\n- [ ] One\n");
    assert_eq!(guarded.line_description.as_deref(), Some("Other"));
}

#[test]
fn task_edits_reject_newline_injection_and_bad_tags() {
    let input = "- [ ] One\n";
    let injected = mutate_row_property(
        input,
        "a.md#1",
        "description",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "One\n- [x] Pwned".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(injected, MutatorError::InvalidValue(_)));

    let bad_tag_item = mutate_row_property(
        input,
        "a.md#1",
        "tags",
        &PropertyMutationOp::Set {
            value: TypedValue::List {
                items: vec![TypedValue::Number { value: 3.0 }],
            },
        },
    )
    .unwrap_err();
    assert!(matches!(bad_tag_item, MutatorError::InvalidValue(_)));

    let empty_tag = mutate_row_property(
        input,
        "a.md#1",
        "tags",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "#".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(empty_tag, MutatorError::InvalidValue(_)));

    let unknown_symbol = mutate_row_property(
        input,
        "a.md#1",
        "status",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "z".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(unknown_symbol, MutatorError::InvalidValue(_)));

    let control_char = mutate_row_property(
        input,
        "a.md#1",
        "description",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "One\u{1}Two".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(control_char, MutatorError::InvalidValue(_)));

    let spaced_tag = mutate_row_property(
        input,
        "a.md#1",
        "tags",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "a b".to_string().into(),
            },
        },
    )
    .unwrap_err();
    assert!(matches!(spaced_tag, MutatorError::InvalidValue(_)));
}

#[test]
fn checked_edit_records_exact_prior_status() {
    let input = "- [/] One\n";
    let edit = mutate_row_property(
        input,
        "a.md#1",
        "checked",
        &PropertyMutationOp::Set {
            value: TypedValue::Checkbox { value: false },
        },
    )
    .unwrap();
    assert_eq!(edit.content, "- [ ] One\n");
    assert_eq!(
        edit.previous_value,
        Some(TypedValue::Text {
            value: "in_progress".to_string().into()
        })
    );

    // Undo replays the exact status name through the checked key.
    let undone = mutate_row_property(
        &edit.content,
        "a.md#1",
        "checked",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "in_progress".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(undone.content, "- [/] One\n");
}

#[test]
fn parent_frontmatter_key_delegates_and_internal_key_is_read_only() {
    let input = "---\nproject: old\n---\n- [ ] One\n";
    let edit = mutate_row_property(
        input,
        "a.md#4",
        "project",
        &PropertyMutationOp::Set {
            value: TypedValue::Text {
                value: "new".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(edit.content, "---\nproject: new\n---\n- [ ] One\n");
    assert_eq!(edit.line_description, None);

    let internal = mutate_row_property(
        input,
        "a.md#4",
        "line",
        &PropertyMutationOp::Set {
            value: TypedValue::Number { value: 9.0 },
        },
    )
    .unwrap_err();
    assert!(matches!(internal, MutatorError::ReadOnlyProperty(_)));
}

#[test]
fn mutator_error_codes_are_stable_machine_readable_strings() {
    assert_eq!(
        MutatorError::ReadOnlyProperty("file.name".to_string()).code(),
        "readOnlyProperty"
    );
    assert_eq!(
        MutatorError::StaleRow("gone".to_string()).code(),
        "staleRow"
    );
    assert_eq!(
        MutatorError::InvalidValue("bad".to_string()).code(),
        "invalidValue"
    );
    assert_eq!(
        MutatorError::InvalidFrontmatter("bad yaml".to_string()).code(),
        "invalidFrontmatter"
    );
    assert_eq!(MutatorError::EmptyProperty.code(), "emptyProperty");
    // Stale messages keep their pre-StaleRow wording.
    assert_eq!(
        MutatorError::StaleRow("task row line 2 is out of range".to_string()).to_string(),
        "task row line 2 is out of range"
    );
}
