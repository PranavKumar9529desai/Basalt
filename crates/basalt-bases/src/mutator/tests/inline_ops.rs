use super::*;

#[test]
fn inline_field_precedence_shadow_reveal_unknown_create_and_target_hints() {
    let note = "---\nrating: 10\n---\n# Note\nrating:: 5\n";
    let frontmatter = mutate_row_property(
        note,
        "a.md",
        "rating",
        &set_op(TypedValue::Number { value: 7.0 }),
    )
    .unwrap();
    assert_eq!(
        frontmatter.content,
        "---\nrating: 7\n---\n# Note\nrating:: 5\n"
    );
    assert_eq!(frontmatter.target, Some(PropertyTarget::Frontmatter));

    let cleared = mutate_row_property(
        &frontmatter.content,
        "a.md",
        "rating",
        &PropertyMutationOp::Clear,
    )
    .unwrap();
    assert_eq!(cleared.content, "---\n---\n# Note\nrating:: 5\n");
    assert_eq!(
        cleared.previous_value,
        Some(TypedValue::Number { value: 7.0 })
    );
    assert_eq!(cleared.target, Some(PropertyTarget::Frontmatter));

    let restored = mutate_row_property_guarded_with_target(
        &cleared.content,
        "a.md",
        "rating",
        &set_op(TypedValue::Number { value: 10.0 }),
        None,
        Some(PropertyTarget::Frontmatter),
    )
    .unwrap();
    assert_eq!(
        restored.content,
        "---\nrating: 10\n---\n# Note\nrating:: 5\n"
    );
    assert_eq!(restored.target, Some(PropertyTarget::Frontmatter));

    let cleared_inline =
        mutate_row_property("rating:: 5\n", "a.md", "rating", &PropertyMutationOp::Clear).unwrap();
    assert_eq!(cleared_inline.content, "");
    assert_eq!(cleared_inline.target, Some(PropertyTarget::InlineBody));
    let restored_inline = mutate_row_property_guarded_with_target(
        &cleared_inline.content,
        "a.md",
        "rating",
        &set_op(TypedValue::Number { value: 5.0 }),
        None,
        Some(PropertyTarget::InlineBody),
    )
    .unwrap();
    assert_eq!(restored_inline.content, "rating:: 5");
    assert_eq!(restored_inline.target, Some(PropertyTarget::InlineBody));
    assert_eq!(
        restored_inline.new_value,
        Some(TypedValue::Number { value: 5.0 })
    );

    // A hint only wins while its surface still matches; frontmatter wins
    // over an inline-body replay hint once the key exists there.
    let fallback = mutate_row_property_guarded_with_target(
        "---\nrating: 1\n---\n",
        "a.md",
        "rating",
        &set_op(TypedValue::Number { value: 5.0 }),
        None,
        Some(PropertyTarget::InlineBody),
    )
    .unwrap();
    assert_eq!(fallback.content, "---\nrating: 5\n---\n");
    assert_eq!(fallback.target, Some(PropertyTarget::Frontmatter));

    let unknown = mutate_row_property(
        "# Note\n",
        "a.md",
        "newProp",
        &set_op(TypedValue::Text {
            value: "v".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(unknown.content, "---\nnewProp: v\n---\n# Note\n");

    let created = mutate_row_property_guarded_with_target(
        "",
        "a.md",
        "newProp",
        &set_op(TypedValue::Text {
            value: "v".to_string().into(),
        }),
        None,
        Some(PropertyTarget::InlineBody),
    )
    .unwrap();
    assert_eq!(created.content, "newProp:: v");
    assert_eq!(created.target, Some(PropertyTarget::InlineBody));
}

#[test]
fn inline_field_values_render_as_plain_reparse_tokens() {
    let input = "Key:: old\n";
    let text_number = mutate_row_property(
        input,
        "a.md",
        "Key",
        &set_op(TypedValue::Text {
            value: "123".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(text_number.content, "Key:: 123\n");
    assert_eq!(
        text_number.new_value,
        Some(TypedValue::Number { value: 123.0 })
    );

    let number = mutate_row_property(
        input,
        "a.md",
        "Key",
        &set_op(TypedValue::Number { value: 5.0 }),
    )
    .unwrap();
    assert_eq!(number.content, "Key:: 5\n");

    let boolean = mutate_row_property(
        input,
        "a.md",
        "Key",
        &set_op(TypedValue::Checkbox { value: true }),
    )
    .unwrap();
    assert_eq!(boolean.content, "Key:: true\n");
    assert_eq!(
        boolean.new_value,
        Some(TypedValue::Checkbox { value: true })
    );

    let date = mutate_row_property(
        input,
        "a.md",
        "Key",
        &set_op(TypedValue::Date {
            value: "2026-12-20".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(date.content, "Key:: 2026-12-20\n");
    assert_eq!(
        date.new_value,
        Some(TypedValue::Date {
            value: "2026-12-20".to_string().into()
        })
    );

    let link = mutate_row_property(
        input,
        "a.md",
        "Key",
        &set_op(TypedValue::Link {
            name: Box::new("Home".to_string()),
            path: Box::new("Home".to_string()),
        }),
    )
    .unwrap();
    assert_eq!(link.content, "Key:: [[Home]]\n");
    assert_eq!(
        link.new_value,
        Some(TypedValue::Link {
            name: Box::new("Home".to_string()),
            path: Box::new("Home".to_string())
        })
    );

    let alias = mutate_row_property(
        input,
        "a.md",
        "Key",
        &set_op(TypedValue::Link {
            name: Box::new("Alias".to_string()),
            path: Box::new("Home".to_string()),
        }),
    )
    .unwrap();
    assert_eq!(alias.content, "Key:: [[Home|Alias]]\n");
    assert_eq!(
        alias.new_value,
        Some(TypedValue::Link {
            name: Box::new("Alias".to_string()),
            path: Box::new("Home".to_string())
        })
    );

    for bad in ["bad\nvalue", "bad\tvalue"] {
        let rejected = mutate_row_property(
            input,
            "a.md",
            "Key",
            &set_op(TypedValue::Text {
                value: bad.to_string().into(),
            }),
        )
        .unwrap_err();
        assert!(matches!(rejected, MutatorError::InvalidValue(_)), "{bad:?}");
    }
}

#[test]
fn inline_fields_preserve_multibyte_prose_and_literal_tag_values() {
    let input = "Café [note:: naïve] – 日本語\n";
    let edit = mutate_row_property(
        input,
        "a.md",
        "note",
        &set_op(TypedValue::Text {
            value: "souhaité".to_string().into(),
        }),
    )
    .unwrap();
    assert_eq!(edit.content, "Café [note:: souhaité] – 日本語\n");
    assert_eq!(
        edit.previous_value,
        Some(TypedValue::Text {
            value: "naïve".to_string().into()
        })
    );
    assert_eq!(
        edit.new_value,
        Some(TypedValue::Text {
            value: "souhaité".to_string().into()
        })
    );

    let tags = mutate_row_property(
        "Tags:: #work\nKey:: x\n",
        "a.md",
        "Tags",
        &PropertyMutationOp::ListAdd {
            item: TypedValue::Text {
                value: "#home".to_string().into(),
            },
        },
    )
    .unwrap();
    assert_eq!(tags.content, "Tags:: #work\nTags:: #home\nKey:: x\n");
    assert_eq!(
        tags.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "#work".to_string().into()
                },
                TypedValue::Text {
                    value: "#home".to_string().into()
                },
            ]
        })
    );
}
