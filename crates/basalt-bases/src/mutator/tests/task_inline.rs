use super::*;

#[test]
fn task_inline_fields_edit_forms_and_preserve_prose_and_crlf() {
    let input = "- [ ] Write [p:: old] and (q:: one) prose\r\n- [ ] Second\r\n";
    let bracket = mutate_row_property(
        input,
        "a.md#1",
        "p",
        &set_op(TypedValue::Text {
            value: "new".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
        bracket.content,
        "- [ ] Write [p:: new] and (q:: one) prose\r\n- [ ] Second\r\n"
    );
    assert_eq!(
        bracket.previous_value,
        Some(TypedValue::Text {
            value: "old".to_string().into()
        })
    );
    assert_eq!(
        bracket.new_value,
        Some(TypedValue::Text {
            value: "new".to_string().into()
        })
    );
    assert_eq!(bracket.target, Some(PropertyTarget::InlineTask));
    assert!(bracket.line_description.is_some());

    let paren = mutate_row_property(
        &bracket.content,
        "a.md#1",
        "q",
        &set_op(TypedValue::Number { value: 2.0 }),
    )
    .unwrap();
    assert_eq!(
        paren.content,
        "- [ ] Write [p:: new] and (q:: 2) prose\r\n- [ ] Second\r\n"
    );
    assert_eq!(paren.target, Some(PropertyTarget::InlineTask));

    let bare_input = "- [ ] Priority:: High\r\n- [ ] Other\r\n";
    let bare = mutate_row_property(
        bare_input,
        "a.md#1",
        "Priority",
        &set_op(TypedValue::Text {
            value: "Low".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(bare.content, "- [ ] Priority:: Low\r\n- [ ] Other\r\n");
    assert_eq!(bare.target, Some(PropertyTarget::InlineTask));

    let author = mutate_row_property(
        "- [ ] Write [Author Name:: Ada]\n",
        "a.md#1",
        "author-name",
        &set_op(TypedValue::Text {
            value: "Grace".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(author.content, "- [ ] Write [Author Name:: Grace]\n");
    assert_eq!(
        author.new_value,
        Some(TypedValue::Text {
            value: "Grace".to_string().into()
        })
    );
}

#[test]
fn task_inline_clears_preserve_checkbox_and_surrounding_prose() {
    let bare = mutate_row_property(
        "- [x] Priority:: High\r\n- [ ] Keep\n",
        "a.md#1",
        "Priority",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(bare.content, "- [x]\r\n- [ ] Keep\n");
    assert_eq!(bare.target, Some(PropertyTarget::InlineTask));
    assert_eq!(
        bare.previous_value,
        Some(TypedValue::Text {
            value: "High".to_string().into()
        })
    );
    assert_eq!(bare.new_value, None);

    let delimited = mutate_row_property(
        "- [ ] Write [p:: old] next\n",
        "a.md#1",
        "p",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(delimited.content, "- [ ] Write next\n");
    let dotted = mutate_row_property(
        "- [ ] Write (p:: old).\n",
        "a.md#1",
        "p",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(dotted.content, "- [ ] Write.\n");
}

#[test]
fn task_inline_precedence_grammar_fallback_and_readonly_matrix() {
    let input = "---\nproject: page\n---\n- [ ] Pay invoice 📅 2026-01-01 [due:: 2026-12-25] [project:: task]\n";
    let due = mutate_row_property(
        input,
        "a.md#4",
        "due",
        &set_op(TypedValue::Date {
            value: "2026-12-26".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
            due.content,
            "---\nproject: page\n---\n- [ ] Pay invoice 📅 2026-01-01 [due:: 2026-12-26] [project:: task]\n"
        );
    assert_eq!(
        due.previous_value,
        Some(TypedValue::Date {
            value: "2026-12-25".to_string().into()
        })
    );
    assert_eq!(
        due.new_value,
        Some(TypedValue::Date {
            value: "2026-12-26".to_string().into()
        })
    );
    assert_eq!(due.target, Some(PropertyTarget::InlineTask));

    let project = mutate_row_property(
        &due.content,
        "a.md#4",
        "project",
        &set_op(TypedValue::Text {
            value: "updated".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
            project.content,
            "---\nproject: page\n---\n- [ ] Pay invoice 📅 2026-01-01 [due:: 2026-12-26] [project:: updated]\n"
        );
    assert_eq!(project.target, Some(PropertyTarget::InlineTask));

    let status = mutate_row_property(
        &project.content,
        "a.md#4",
        "status",
        &set_op(TypedValue::Text {
            value: "done".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
            status.content,
            "---\nproject: page\n---\n- [x] Pay invoice [due:: 2026-12-26] [project:: updated] 📅2026-01-01\n"
        );
    assert_eq!(status.target, None);

    let area = mutate_row_property(
        &status.content,
        "a.md#4",
        "area",
        &set_op(TypedValue::Text {
            value: "work".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
            area.content,
            "---\nproject: page\narea: work\n---\n- [x] Pay invoice [due:: 2026-12-26] [project:: updated] 📅2026-01-01\n"
        );
    assert_eq!(area.target, Some(PropertyTarget::Frontmatter));

    for property in [
        "line",
        "path",
        "task",
        "annotated",
        "outlinks",
        "section",
        "id",
        "dependsOn",
        "fullyCompleted",
        "file.name",
        "formula.score",
        "tasks.total",
        "tasks.done",
        "tasks.open",
    ] {
        let refused = mutate_row_property(
            input,
            "a.md#4",
            property,
            &set_op(TypedValue::Text {
                value: "nope".to_string().into(),
            }),
        )
        .unwrap_err();
        assert!(
            matches!(refused, MutatorError::ReadOnlyProperty(_)),
            "{property}: {refused:?}"
        );
    }
}

#[test]
fn task_inline_list_operations_target_hint_undo_and_stale_guard() {
    let input = "- [ ] Task [tag:: a] [tag:: b]\n";
    let collapsed = mutate_row_property(
        input,
        "a.md#1",
        "tag",
        &set_op(TypedValue::Text {
            value: "solo".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(collapsed.content, "- [ ] Task [tag:: solo]\n");
    assert_eq!(
        collapsed.previous_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "a".to_string().into()
                },
                TypedValue::Text {
                    value: "b".to_string().into()
                },
            ]
        })
    );
    assert_eq!(
        collapsed.new_value,
        Some(TypedValue::Text {
            value: "solo".to_string().into()
        })
    );

    let added = mutate_row_property(
        input,
        "a.md#1",
        "tag",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "c".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(added.content, "- [ ] Task [tag:: a] [tag:: b] [tag:: c]\n");
    assert_eq!(
        added.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "a".to_string().into()
                },
                TypedValue::Text {
                    value: "b".to_string().into()
                },
                TypedValue::Text {
                    value: "c".to_string().into()
                },
            ]
        })
    );
    let duplicate = mutate_row_property(
        &added.content,
        "a.md#1",
        "tag",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "b".to_string().into(),
            },
        },
    )
    .unwrap();
    assert!(!duplicate.changed);
    assert_eq!(duplicate.content, added.content);

    let removed = mutate_row_property(
        input,
        "a.md#1",
        "tag",
        &PropertyMutationOp::ListRemove {
            item: TypedValue::Text {
                value: "a".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(removed.content, "- [ ] Task [tag:: b]\n");
    assert_eq!(
        removed.new_value,
        Some(TypedValue::Text {
            value: "b".to_string().into()
        })
    );

    let cleared = mutate_row_property(
        input,
        "a.md#1",
        "tag",
        &set_op(TypedValue::Text {
            value: String::new().into(),
        }),
    )
    .unwrap();
    assert_eq!(cleared.content, "- [ ] Task\n");
    assert_eq!(cleared.new_value, None);

    let refused = mutate_row_property(
        input,
        "a.md#1",
        "tag",
        &set_op(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "x".to_string().into(),
                },
                TypedValue::Text {
                    value: "y".to_string().into(),
                },
            ],
        }),
    )
    .unwrap_err();
    assert!(matches!(refused, MutatorError::InvalidValue(_)));

    let stale = mutate_row_property_guarded(
        input,
        "a.md#1",
        "tag",
        &set_op(TypedValue::Text {
            value: "new".to_string().into(),
        }),
        Some("Wrong description"),
    )
    .unwrap_err();
    assert!(matches!(stale, MutatorError::StaleRow(_)));

    let cleared_bare = mutate_row_property(
        "- [ ] Priority:: High\n",
        "a.md#1",
        "Priority",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(cleared_bare.content, "- [ ]\n");
    assert_eq!(cleared_bare.line_description.as_deref(), Some(""));
    let undo_bare = mutate_row_property_guarded_with_target(
        &cleared_bare.content,
        "a.md#1",
        "Priority",
        &set_op(TypedValue::Text {
            value: "High".to_string().into(),
        }),
        cleared_bare.line_description.as_deref(),
        Some(PropertyTarget::InlineTask),
    )
    .unwrap();
    assert_eq!(undo_bare.content, "- [ ] Priority:: High\n");
    assert_eq!(undo_bare.target, Some(PropertyTarget::InlineTask));
    assert_eq!(
        undo_bare.new_value,
        Some(TypedValue::Text {
            value: "High".to_string().into()
        })
    );

    let cleared_delimited = mutate_row_property(
        "- [ ] Write [p:: old]\n",
        "a.md#1",
        "p",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(cleared_delimited.content, "- [ ] Write\n");
    let undo_delimited = mutate_row_property_guarded_with_target(
        &cleared_delimited.content,
        "a.md#1",
        "p",
        &set_op(TypedValue::Text {
            value: "old".to_string().into(),
        }),
        cleared_delimited.line_description.as_deref(),
        Some(PropertyTarget::InlineTask),
    )
    .unwrap();
    assert_eq!(undo_delimited.content, "- [ ] Write [p:: old]\n");
    assert_eq!(undo_delimited.target, Some(PropertyTarget::InlineTask));
}

#[test]
fn task_bare_inline_list_add_extends_same_task_line() {
    let input = "- [ ] Priority:: High\r\n- [ ] Other\r\n";
    let added = mutate_row_property(
        input,
        "a.md#1",
        "Priority",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "Low".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(
        added.content,
        "- [ ] [Priority:: High] [Priority:: Low]\r\n- [ ] Other\r\n"
    );
    assert_eq!(
        added.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "High".to_string().into()
                },
                TypedValue::Text {
                    value: "Low".to_string().into()
                },
            ]
        })
    );
    assert_eq!(added.target, Some(PropertyTarget::InlineTask));
    assert_eq!(
        added.line_description.as_deref(),
        Some("[Priority:: High] [Priority:: Low]")
    );

    let duplicate = mutate_row_property(
        &added.content,
        "a.md#1",
        "Priority",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "Low".to_string().into(),
            },
        },
    )
    .unwrap();
    assert!(!duplicate.changed);
    assert_eq!(duplicate.content, added.content);

    let removed = mutate_row_property(
        &added.content,
        "a.md#1",
        "Priority",
        &PropertyMutationOp::ListRemove {
            item: TypedValue::Text {
                value: "Low".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(
        removed.content,
        "- [ ] [Priority:: High]\r\n- [ ] Other\r\n"
    );
    assert_eq!(
        removed.new_value,
        Some(TypedValue::Text {
            value: "High".to_string().into()
        })
    );
}
