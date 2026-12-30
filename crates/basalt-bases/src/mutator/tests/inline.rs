use super::*;

#[test]
fn inline_fields_edit_all_forms_and_preserve_non_target_bytes() {
    let input = "Intro\r\nRating:: 3\r\nA [genre:: sci-fi] here and (mood:: calm).\r\nAuthor Name:: Ada\r\n";
    let bare = mutate_row_property(
        input,
        "a.md",
        "Rating",
        &set_op(TypedValue::Number { value: 5.0 }),
    )
    .unwrap();
    assert_eq!(
            bare.content,
            "Intro\r\nRating:: 5\r\nA [genre:: sci-fi] here and (mood:: calm).\r\nAuthor Name:: Ada\r\n"
        );
    assert_eq!(bare.previous_value, Some(TypedValue::Number { value: 3.0 }));
    assert_eq!(bare.new_value, Some(TypedValue::Number { value: 5.0 }));
    assert_eq!(bare.target, Some(PropertyTarget::InlineBody));

    let bracket = mutate_row_property(
        &bare.content,
        "a.md",
        "genre",
        &set_op(TypedValue::Text {
            value: "fantasy".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
            bracket.content,
            "Intro\r\nRating:: 5\r\nA [genre:: fantasy] here and (mood:: calm).\r\nAuthor Name:: Ada\r\n"
        );

    let paren = mutate_row_property(
        &bracket.content,
        "a.md",
        "mood",
        &set_op(TypedValue::Text {
            value: "focused".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
            paren.content,
            "Intro\r\nRating:: 5\r\nA [genre:: fantasy] here and (mood:: focused).\r\nAuthor Name:: Ada\r\n"
        );

    // Canonical alias edits the raw field without rewriting its key spelling.
    let canonical = mutate_row_property(
        &paren.content,
        "a.md",
        "author-name",
        &set_op(TypedValue::Text {
            value: "Grace".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
            canonical.content,
            "Intro\r\nRating:: 5\r\nA [genre:: fantasy] here and (mood:: focused).\r\nAuthor Name:: Grace\r\n"
        );
    assert_eq!(
        canonical.new_value,
        Some(TypedValue::Text {
            value: "Grace".to_string().into()
        })
    );
}

#[test]
fn inline_field_clears_preserve_prose_and_task_checkbox_lines() {
    let input =
        "Sentence with (mood:: calm).\nLink [rating:: 5] here\n- [ ] Priority:: High\nKeep prose\n";
    let mood = mutate_row_property(input, "a.md", "mood", &PropertyMutationOp::Clear).unwrap();
    assert_eq!(
        mood.content,
        "Sentence with.\nLink [rating:: 5] here\n- [ ] Priority:: High\nKeep prose\n"
    );

    let rating =
        mutate_row_property(&mood.content, "a.md", "rating", &PropertyMutationOp::Clear).unwrap();
    assert_eq!(
        rating.content,
        "Sentence with.\nLink here\n- [ ] Priority:: High\nKeep prose\n"
    );

    let task = mutate_row_property(
        &rating.content,
        "a.md",
        "Priority",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(
        task.content,
        "Sentence with.\nLink here\n- [ ]\nKeep prose\n"
    );
    assert_eq!(
        task.previous_value,
        Some(TypedValue::Text {
            value: "High".to_string().into()
        })
    );
    assert_eq!(task.new_value, None);

    let bare = mutate_row_property(
        "Title:: Old\nBody\n",
        "a.md",
        "Title",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(bare.content, "Body\n");
    assert_eq!(
        bare.previous_value,
        Some(TypedValue::Text {
            value: "Old".to_string().into()
        })
    );
}

#[test]
fn inline_field_operations_ignore_code_fences_and_inline_code() {
    let input = "Real:: old\n`Ignored:: code`\n```\nFenced:: code\n```\n";
    let edit = mutate_row_property(
        input,
        "a.md",
        "Real",
        &set_op(TypedValue::Text {
            value: "new".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
        edit.content,
        "Real:: new\n`Ignored:: code`\n```\nFenced:: code\n```\n"
    );

    let fallback = mutate_row_property(
        input,
        "a.md",
        "Ignored",
        &set_op(TypedValue::Text {
            value: "new".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(
        fallback.content,
        "---\nIgnored: new\n---\nReal:: old\n`Ignored:: code`\n```\nFenced:: code\n```\n"
    );
}

#[test]
fn inline_field_repeated_keys_collapse_append_and_remove() {
    let input = "Tag:: one\n  Tag:: two\nTail\n";
    let added = mutate_row_property(
        input,
        "a.md",
        "Tag",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "three".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(
        added.content,
        "Tag:: one\n  Tag:: two\n  Tag:: three\nTail\n"
    );
    assert_eq!(
        added.previous_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "one".to_string().into()
                },
                TypedValue::Text {
                    value: "two".to_string().into()
                },
            ]
        })
    );
    assert_eq!(
        added.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "one".to_string().into()
                },
                TypedValue::Text {
                    value: "two".to_string().into()
                },
                TypedValue::Text {
                    value: "three".to_string().into()
                },
            ]
        })
    );

    let duplicate = mutate_row_property(
        &added.content,
        "a.md",
        "Tag",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "two".to_string().into(),
            },
        },
    )
    .unwrap();
    assert!(!duplicate.changed);
    assert_eq!(duplicate.content, added.content);

    let removed = mutate_row_property(
        &added.content,
        "a.md",
        "Tag",
        &PropertyMutationOp::ListRemove {
            item: TypedValue::Text {
                value: "two".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(removed.content, "Tag:: one\n  Tag:: three\nTail\n");
    assert_eq!(
        removed.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "one".to_string().into()
                },
                TypedValue::Text {
                    value: "three".to_string().into()
                },
            ]
        })
    );

    let collapsed = mutate_row_property(
        input,
        "a.md",
        "Tag",
        &set_op(TypedValue::Text {
            value: "solo".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(collapsed.content, "Tag:: solo\nTail\n");
    assert_eq!(
        collapsed.new_value,
        Some(TypedValue::Text {
            value: "solo".to_string().into()
        })
    );

    let empty_set = mutate_row_property(
        input,
        "a.md",
        "Tag",
        &set_op(TypedValue::Text {
            value: String::new().into(),
        }),
    )
    .unwrap();
    assert_eq!(empty_set.content, "Tail\n");
    assert_eq!(empty_set.new_value, None);

    let refused = mutate_row_property(
        input,
        "a.md",
        "Tag",
        &set_op(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "a".to_string().into(),
                },
                TypedValue::Text {
                    value: "b".to_string().into(),
                },
            ],
        }),
    )
    .unwrap_err();
    assert!(matches!(refused, MutatorError::InvalidValue(_)));
}

#[test]
fn inline_field_list_operations_work_on_delimited_occurrences() {
    let input = "See [tags:: a] in prose\n";
    let added = mutate_row_property(
        input,
        "a.md",
        "tags",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "b".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(added.content, "See [tags:: a] in prose\ntags:: b\n");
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
            ]
        })
    );

    let removed = mutate_row_property(
        input,
        "a.md",
        "tags",
        &PropertyMutationOp::ListRemove {
            item: TypedValue::Text {
                value: "a".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(removed.content, "See in prose\n");
    assert_eq!(removed.new_value, None);
}
