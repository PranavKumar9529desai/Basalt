//! Batch-level coverage beyond single-mutation parity: cumulative multi-edit
//! frontmatter, inline fields, task lines from one snapshot, CRLF/BOM, and
//! mixed batches.

use crate::*;
use basalt_types::TypedValue;

fn text(value: &str) -> PropertyMutationOp {
    PropertyMutationOp::Set {
        value: TypedValue::Text {
            value: value.to_string().into(),
        },
    }
}

fn set_value(value: TypedValue) -> PropertyMutationOp {
    PropertyMutationOp::Set { value }
}

fn number(value: f64) -> PropertyMutationOp {
    set_value(TypedValue::Number { value })
}

fn request<'a>(
    row_id: &'a str,
    property: &'a str,
    op: &'a PropertyMutationOp,
    expected_line: Option<&'a str>,
    target: Option<PropertyTarget>,
) -> RowPropertyRequest<'a> {
    RowPropertyRequest {
        row_id,
        property,
        op,
        expected_line,
        target,
    }
}

fn undo_request<'a>(
    payload: &'a PropertyUndoPayload,
    op: &'a PropertyMutationOp,
) -> RowPropertyRequest<'a> {
    RowPropertyRequest {
        row_id: payload.row_id.as_deref().unwrap_or(&payload.path),
        property: &payload.key,
        op,
        expected_line: payload.expected_line.as_deref(),
        target: payload.target,
    }
}

#[test]
fn frontmatter_multi_edits_compose_cumulatively_and_undo_roundtrips() {
    let input = "---\n# keep this comment\ntitle: Alpha\nstatus: todo\ntags:\n  - work\n  - urgent\n---\n# Body\n";
    let mut batch = NoteMutationBatch::new(input);

    let status_done = text("done");
    let applied = batch
        .apply(&request("note.md", "status", &status_done, None, None))
        .unwrap();
    assert_eq!(applied.key, "status");
    assert!(applied.changed);
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::Text {
            value: "todo".to_string().into()
        })
    );
    assert_eq!(
        applied.new_value,
        Some(TypedValue::Text {
            value: "done".to_string().into()
        })
    );
    assert_eq!(applied.target, Some(PropertyTarget::Frontmatter));

    let add_new = PropertyMutationOp::ListAdd {
        item: TypedValue::Text {
            value: "new".to_string().into(),
        },
    };
    let applied = batch
        .apply(&request("note.md", "tags", &add_new, None, None))
        .unwrap();
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "work".to_string().into()
                },
                TypedValue::Text {
                    value: "urgent".to_string().into()
                },
            ],
        })
    );
    assert_eq!(
        applied.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "work".to_string().into()
                },
                TypedValue::Text {
                    value: "urgent".to_string().into()
                },
                TypedValue::Text {
                    value: "new".to_string().into()
                },
            ],
        })
    );

    let remove_urgent = PropertyMutationOp::ListRemove {
        item: TypedValue::Text {
            value: "urgent".to_string().into(),
        },
    };
    let applied = batch
        .apply(&request("note.md", "tags", &remove_urgent, None, None))
        .unwrap();
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "work".to_string().into()
                },
                TypedValue::Text {
                    value: "urgent".to_string().into()
                },
                TypedValue::Text {
                    value: "new".to_string().into()
                },
            ],
        })
    );
    assert_eq!(
        applied.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "work".to_string().into()
                },
                TypedValue::Text {
                    value: "new".to_string().into()
                },
            ],
        })
    );

    let rating = number(5.0);
    let applied = batch
        .apply(&request("note.md", "rating", &rating, None, None))
        .unwrap();
    assert_eq!(applied.previous_value, None);
    assert_eq!(applied.new_value, Some(TypedValue::Number { value: 5.0 }));

    // `note.` canonical property identifiers resolve to the same key.
    let title_beta = text("Beta");
    let applied = batch
        .apply(&request("note.md", "note.title", &title_beta, None, None))
        .unwrap();
    assert_eq!(applied.key, "title");
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::Text {
            value: "Alpha".to_string().into()
        })
    );
    assert_eq!(
        applied.new_value,
        Some(TypedValue::Text {
            value: "Beta".to_string().into()
        })
    );

    assert_eq!(batch.len(), 5);
    assert!(!batch.is_empty());
    let result = batch.finish();
    assert!(result.changed);
    assert_eq!(result.applied_count(), 5);
    assert_eq!(result.skipped_count(), 0);
    assert_eq!(result.outcomes.len(), 5);
    assert_eq!(
        result.content,
        "---\n# keep this comment\ntitle: Beta\nstatus: done\ntags:\n  - work\n  - new\nrating: 5\n---\n# Body\n"
    );

    let undo_entries = result.undo_entries();
    assert_eq!(undo_entries.len(), 5);
    assert_eq!(undo_entries[0].path, "note.md");
    assert_eq!(undo_entries[0].row_id, None);
    assert_eq!(undo_entries[0].expected_line, None);
    assert_eq!(undo_entries[0].target, Some(PropertyTarget::Frontmatter));
    assert_eq!(undo_entries[0].key, "status");
    assert_eq!(undo_entries[1].key, "tags");
    assert_eq!(undo_entries[4].key, "title");
    assert_eq!(
        undo_entries[4].previous_value,
        Some(TypedValue::Text {
            value: "Alpha".to_string().into()
        })
    );
    assert_eq!(
        undo_entries[4].new_value,
        Some(TypedValue::Text {
            value: "Beta".to_string().into()
        })
    );

    // Replaying undo payloads in reverse request order restores original bytes.
    let mut undo_batch = NoteMutationBatch::new(&result.content);
    for payload in undo_entries.iter().rev() {
        let op = match &payload.previous_value {
            Some(value) => PropertyMutationOp::Set {
                value: value.clone(),
            },
            None => PropertyMutationOp::Clear,
        };
        undo_batch
            .apply(&undo_request(payload, &op))
            .unwrap_or_else(|err| panic!("undo failed for {}: {err}", payload.key));
    }
    let restored = undo_batch.finish();
    assert!(restored.changed);
    assert_eq!(restored.content, input);
}

#[test]
fn frontmatter_virtual_block_created_once_preserving_bom_crlf_and_clearing_net_noop() {
    let input = "\u{feff}# Heading\r\nBody line\r\n";
    let mut batch = NoteMutationBatch::new(input);

    let title = text("Alpha");
    let tags = PropertyMutationOp::ListAdd {
        item: TypedValue::Text {
            value: "work".to_string().into(),
        },
    };
    let rating = number(5.0);
    for (property, op) in [("title", &title), ("tags", &tags), ("rating", &rating)] {
        let applied = batch
            .apply(&request("note.md", property, op, None, None))
            .unwrap();
        assert!(applied.changed, "{property} should change");
        assert_eq!(applied.target, Some(PropertyTarget::Frontmatter));
    }

    let result = batch.finish();
    assert!(result.changed);
    assert_eq!(
        result.content,
        "\u{feff}---\r\ntitle: Alpha\r\ntags:\r\n  - work\r\nrating: 5\r\n---\r\n# Heading\r\nBody line\r\n"
    );
    assert_eq!(result.content.matches("---").count(), 2);
    assert!(!result.content.replace("\r\n", "").contains('\n'));
    assert!(result.content.starts_with("\u{feff}---\r\n"));
    assert_eq!(result.applied_count(), 3);

    // Creating and then clearing the only virtual key leaves the note bytes
    // unchanged instead of emitting an empty frontmatter block.
    let plain = "# Heading\r\nBody\r\n";
    let mut cleared = NoteMutationBatch::new(plain);
    let set = text("Alpha");
    let clear = PropertyMutationOp::Clear;
    assert!(
        cleared
            .apply(&request("note.md", "title", &set, None, None))
            .unwrap()
            .changed
    );
    assert!(
        cleared
            .apply(&request("note.md", "title", &clear, None, None))
            .unwrap()
            .changed
    );
    let result = cleared.finish();
    assert!(!result.changed);
    assert_eq!(result.content, plain);
    assert_eq!(result.applied_count(), 2);
    assert_eq!(result.undo_entries().len(), 2);
}

#[test]
fn frontmatter_crlf_delete_and_bom_existing_block_preserve_surrounding_bytes() {
    let input = "\u{feff}---\r\n# comment\r\ntitle: Alpha\r\nstatus: todo\r\ntags:\r\n  - work\r\n---\r\nBody\r\n";
    let mut batch = NoteMutationBatch::new(input);
    let clear = PropertyMutationOp::Clear;
    let title_beta = text("Beta");

    let applied = batch
        .apply(&request("note.md", "status", &clear, None, None))
        .unwrap();
    assert!(applied.changed);
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::Text {
            value: "todo".to_string().into()
        })
    );
    assert_eq!(applied.new_value, None);

    let applied = batch
        .apply(&request("note.md", "title", &title_beta, None, None))
        .unwrap();
    assert!(applied.changed);

    let result = batch.finish();
    assert_eq!(
        result.content,
        "\u{feff}---\r\n# comment\r\ntitle: Beta\r\ntags:\r\n  - work\r\n---\r\nBody\r\n"
    );
    assert!(result.content.starts_with('\u{feff}'));
    assert!(!result.content.replace("\r\n", "").contains('\n'));
}

#[test]
fn inline_fields_batch_updates_deletes_and_multiple_fields_on_same_line() {
    let input = "Intro\r\nA [a:: 1] B and [b:: 2] C and (a:: old) D\r\nTail\r\n";
    let mut batch = NoteMutationBatch::new(input);

    let a_ten = number(10.0);
    let applied = batch
        .apply(&request("note.md", "a", &a_ten, None, None))
        .unwrap();
    assert!(applied.changed);
    assert_eq!(applied.key, "a");
    assert_eq!(applied.target, Some(PropertyTarget::InlineBody));
    assert_eq!(applied.line_description, None);
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Number { value: 1.0 },
                TypedValue::Text {
                    value: "old".to_string().into()
                },
            ],
        })
    );
    assert_eq!(applied.new_value, Some(TypedValue::Number { value: 10.0 }));

    let b_twenty = number(20.0);
    let applied = batch
        .apply(&request("note.md", "b", &b_twenty, None, None))
        .unwrap();
    assert_eq!(applied.target, Some(PropertyTarget::InlineBody));
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::Number { value: 2.0 })
    );
    assert_eq!(applied.new_value, Some(TypedValue::Number { value: 20.0 }));

    let clear = PropertyMutationOp::Clear;
    let applied = batch
        .apply(&request("note.md", "a", &clear, None, None))
        .unwrap();
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::Number { value: 10.0 })
    );
    assert_eq!(applied.new_value, None);
    assert_eq!(applied.target, Some(PropertyTarget::InlineBody));

    let applied = batch
        .apply(&request("note.md", "b", &clear, None, None))
        .unwrap();
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::Number { value: 20.0 })
    );
    assert_eq!(applied.new_value, None);

    let result = batch.finish();
    assert!(result.changed);
    assert_eq!(result.content, "Intro\r\nA B and C and D\r\nTail\r\n");
    assert!(!result.content.replace("\r\n", "").contains('\n'));

    let undo_entries = result.undo_entries();
    assert_eq!(undo_entries.len(), 4);
    for payload in &undo_entries {
        assert_eq!(payload.path, "note.md");
        assert_eq!(payload.row_id, None);
        assert_eq!(payload.expected_line, None);
        assert_eq!(payload.target, Some(PropertyTarget::InlineBody));
    }
    assert_eq!(undo_entries[0].key, "a");
    assert_eq!(undo_entries[1].key, "b");
    assert_eq!(
        undo_entries[2].previous_value,
        Some(TypedValue::Number { value: 10.0 })
    );
    assert_eq!(undo_entries[2].new_value, None);
    assert_eq!(
        undo_entries[3].previous_value,
        Some(TypedValue::Number { value: 20.0 })
    );
}

#[test]
fn inline_batch_cumulative_set_list_add_and_remove_compose_on_overlay() {
    let input = "rating:: 1\n";
    let mut batch = NoteMutationBatch::new(input);

    let two = number(2.0);
    let three = number(3.0);
    for (op, new) in [(&two, 2.0_f64), (&three, 3.0_f64)] {
        let applied = batch
            .apply(&request("note.md", "rating", op, None, None))
            .unwrap();
        assert!(applied.changed);
        assert_eq!(applied.new_value, Some(TypedValue::Number { value: new }));
    }

    let add_four = PropertyMutationOp::ListAdd {
        item: TypedValue::Number { value: 4.0 },
    };
    let applied = batch
        .apply(&request("note.md", "rating", &add_four, None, None))
        .unwrap();
    assert!(applied.changed);
    assert_eq!(
        applied.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Number { value: 3.0 },
                TypedValue::Number { value: 4.0 },
            ],
        })
    );
    let duplicate = batch
        .apply(&request("note.md", "rating", &add_four, None, None))
        .unwrap();
    assert!(!duplicate.changed);

    let remove_three = PropertyMutationOp::ListRemove {
        item: TypedValue::Number { value: 3.0 },
    };
    let applied = batch
        .apply(&request("note.md", "rating", &remove_three, None, None))
        .unwrap();
    assert!(applied.changed);
    assert_eq!(applied.new_value, Some(TypedValue::Number { value: 4.0 }));

    let five = number(5.0);
    let applied = batch
        .apply(&request("note.md", "rating", &five, None, None))
        .unwrap();
    assert!(applied.changed);
    assert_eq!(
        applied.previous_value,
        Some(TypedValue::Number { value: 4.0 })
    );
    assert_eq!(applied.new_value, Some(TypedValue::Number { value: 5.0 }));

    let result = batch.finish();
    assert_eq!(result.content, "rating:: 5\n");
    assert_eq!(result.outcomes.len(), 6);
    assert_eq!(result.applied_count(), 6);
    // Only the duplicate add was unchanged; it emits no undo payload.
    assert_eq!(result.undo_entries().len(), 5);
}

#[test]
fn task_row_multiple_edits_from_one_snapshot_compose_and_stale_guard_uses_pre_batch_line() {
    let input = "# Tasks\n- [ ] Write docs ⏫ 📅2026-01-01 #work\n- [ ] Second\n";
    let row = "tasks.md#2";
    let snapshot = Some("Write docs");
    let mut batch = NoteMutationBatch::new(input);

    let desc = text("Write notes");
    let priority = text("low");
    let due = set_value(TypedValue::Date {
        value: "2026-05-20".to_string().into(),
    });
    let done = text("done");
    let add_tag = PropertyMutationOp::ListAdd {
        item: TypedValue::Text {
            value: "urgent".to_string().into(),
        },
    };

    let desc_edit = batch
        .apply(&request(row, "description", &desc, snapshot, None))
        .unwrap();
    assert!(desc_edit.changed);
    assert_eq!(desc_edit.key, "description");
    assert_eq!(desc_edit.target, None);
    assert_eq!(desc_edit.line_description.as_deref(), Some("Write notes"));
    assert_eq!(
        desc_edit.previous_value,
        Some(TypedValue::Text {
            value: "Write docs".to_string().into()
        })
    );

    // The second edit still carries the original UI-snapshot description.
    let priority_edit = batch
        .apply(&request(row, "priority", &priority, snapshot, None))
        .unwrap();
    assert!(priority_edit.changed);
    assert_eq!(priority_edit.target, None);
    assert_eq!(
        priority_edit.line_description.as_deref(),
        Some("Write notes")
    );
    assert_eq!(
        priority_edit.previous_value,
        Some(TypedValue::Text {
            value: "high".to_string().into()
        })
    );
    assert_eq!(
        priority_edit.new_value,
        Some(TypedValue::Text {
            value: "low".to_string().into()
        })
    );

    let due_edit = batch
        .apply(&request(row, "due", &due, snapshot, None))
        .unwrap();
    assert!(due_edit.changed);
    assert_eq!(
        due_edit.previous_value,
        Some(TypedValue::Date {
            value: "2026-01-01".to_string().into()
        })
    );
    assert_eq!(
        due_edit.new_value,
        Some(TypedValue::Date {
            value: "2026-05-20".to_string().into()
        })
    );

    let status_edit = batch
        .apply(&request(row, "status", &done, snapshot, None))
        .unwrap();
    assert!(status_edit.changed);
    assert_eq!(
        status_edit.previous_value,
        Some(TypedValue::Text {
            value: "todo".to_string().into()
        })
    );
    assert_eq!(
        status_edit.new_value,
        Some(TypedValue::Text {
            value: "done".to_string().into()
        })
    );

    let tag_edit = batch
        .apply(&request(row, "tags", &add_tag, snapshot, None))
        .unwrap();
    assert!(tag_edit.changed);
    assert_eq!(
        tag_edit.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "#work".to_string().into()
                },
                TypedValue::Text {
                    value: "#urgent".to_string().into()
                },
            ],
        })
    );
    assert_eq!(tag_edit.line_description.as_deref(), Some("Write notes"));

    // A later edit carrying the post-edit description is stale against the
    // pre-batch snapshot, and the failed outcome does not mutate the line.
    let stale = batch
        .apply(&request(
            row,
            "status",
            &text("todo"),
            Some("Write notes"),
            None,
        ))
        .unwrap_err();
    assert!(matches!(stale, MutatorError::StaleRow(_)));
    assert_eq!(batch.len(), 6);
    assert_eq!(batch.outcomes()[5].code(), Some("staleRow"));
    assert_eq!(batch.outcomes()[5].undo_payload(), None);

    let result = batch.finish();
    assert!(result.changed);
    assert_eq!(
        result.content,
        "# Tasks\n- [x] Write notes 🔽 📅2026-05-20 #work #urgent\n- [ ] Second\n"
    );
    assert_eq!(result.applied_count(), 5);
    assert_eq!(result.skipped_count(), 1);

    let undo_entries = result.undo_entries();
    assert_eq!(undo_entries.len(), 5);
    for payload in &undo_entries {
        assert_eq!(payload.path, "tasks.md");
        assert_eq!(payload.row_id.as_deref(), Some(row));
        assert_eq!(payload.expected_line.as_deref(), Some("Write notes"));
        assert_eq!(payload.target, None);
    }
    assert_eq!(undo_entries[0].key, "description");
    assert_eq!(undo_entries[4].key, "tags");
}

#[test]
fn task_inline_multiple_edits_on_same_line_compose_and_guard_pre_batch_snapshot() {
    let input = "# Tasks\n- [ ] Write [p:: old] and (q:: 1)\n";
    let row = "tasks.md#2";
    let snapshot = Some("Write [p:: old] and (q:: 1)");
    let mut batch = NoteMutationBatch::new(input);

    let p_new = text("new");
    let p_newer = text("newer");
    let q_two = number(2.0);
    let q_three = number(3.0);

    let edit = batch
        .apply(&request(row, "p", &p_new, snapshot, None))
        .unwrap();
    assert!(edit.changed);
    assert_eq!(edit.target, Some(PropertyTarget::InlineTask));
    let desc_after_p = edit.line_description.clone();
    assert!(desc_after_p.is_some());

    let edit = batch
        .apply(&request(row, "p", &p_newer, snapshot, None))
        .unwrap();
    assert!(edit.changed);
    assert_eq!(
        edit.previous_value,
        Some(TypedValue::Text {
            value: "new".to_string().into()
        })
    );
    assert_eq!(
        edit.new_value,
        Some(TypedValue::Text {
            value: "newer".to_string().into()
        })
    );
    assert_eq!(
        edit.line_description.as_deref(),
        Some("Write [p:: newer] and (q:: 1)")
    );
    assert_ne!(edit.line_description, desc_after_p);

    let edit = batch
        .apply(&request(row, "q", &q_two, snapshot, None))
        .unwrap();
    assert!(edit.changed);
    assert_eq!(edit.target, Some(PropertyTarget::InlineTask));
    assert_eq!(edit.previous_value, Some(TypedValue::Number { value: 1.0 }));
    assert_eq!(edit.new_value, Some(TypedValue::Number { value: 2.0 }));

    let edit = batch
        .apply(&request(row, "q", &q_three, snapshot, None))
        .unwrap();
    assert!(edit.changed);
    assert_eq!(edit.previous_value, Some(TypedValue::Number { value: 2.0 }));
    assert_eq!(edit.new_value, Some(TypedValue::Number { value: 3.0 }));

    let stale = batch
        .apply(&request(row, "q", &q_two, Some("Wrong description"), None))
        .unwrap_err();
    assert!(matches!(stale, MutatorError::StaleRow(_)));

    let result = batch.finish();
    assert_eq!(
        result.content,
        "# Tasks\n- [ ] Write [p:: newer] and (q:: 3)\n"
    );
    assert_eq!(result.applied_count(), 4);
    assert_eq!(result.skipped_count(), 1);
    let undo_entries = result.undo_entries();
    assert_eq!(undo_entries.len(), 4);
    for payload in &undo_entries {
        assert_eq!(payload.path, "tasks.md");
        assert_eq!(payload.row_id.as_deref(), Some(row));
        assert_eq!(payload.target, Some(PropertyTarget::InlineTask));
        assert!(payload.expected_line.is_some());
    }
}

#[test]
fn mixed_batch_updates_frontmatter_inline_body_and_task_line_on_one_note() {
    let input = "---\r\nstatus: todo\r\nproject: page\r\n---\r\n# Heading\r\nrating:: 3\r\n- [ ] Ship release [owner:: Ada] #ship\r\n";
    let row = "note.md#7";
    let mut batch = NoteMutationBatch::new(input);

    let status_done = text("done");
    let file_tags_add = PropertyMutationOp::ListAdd {
        item: TypedValue::Text {
            value: "#review".to_string().into(),
        },
    };
    let rating_five = number(5.0);
    let owner_grace = text("Grace");
    let priority_high = text("high");
    let task_tag_add = PropertyMutationOp::ListAdd {
        item: TypedValue::Text {
            value: "urgency".to_string().into(),
        },
    };
    let snapshot = Some("Ship release [owner:: Ada]");

    let status_edit = batch
        .apply(&request("note.md", "status", &status_done, None, None))
        .unwrap();
    assert_eq!(status_edit.target, Some(PropertyTarget::Frontmatter));
    assert!(status_edit.changed);

    let tags_edit = batch
        .apply(&request("note.md", "file.tags", &file_tags_add, None, None))
        .unwrap();
    assert_eq!(tags_edit.target, Some(PropertyTarget::Frontmatter));
    assert_eq!(tags_edit.key, "tags");
    assert_eq!(tags_edit.read_only_body_tags, vec!["ship".to_string()]);
    assert!(tags_edit.changed);

    let rating_edit = batch
        .apply(&request("note.md", "rating", &rating_five, None, None))
        .unwrap();
    assert_eq!(rating_edit.target, Some(PropertyTarget::InlineBody));
    assert_eq!(
        rating_edit.previous_value,
        Some(TypedValue::Number { value: 3.0 })
    );
    assert_eq!(
        rating_edit.new_value,
        Some(TypedValue::Number { value: 5.0 })
    );

    let owner_edit = batch
        .apply(&request(row, "owner", &owner_grace, snapshot, None))
        .unwrap();
    assert_eq!(owner_edit.target, Some(PropertyTarget::InlineTask));
    assert_eq!(
        owner_edit.previous_value,
        Some(TypedValue::Text {
            value: "Ada".to_string().into()
        })
    );
    assert_eq!(
        owner_edit.new_value,
        Some(TypedValue::Text {
            value: "Grace".to_string().into()
        })
    );

    let priority_edit = batch
        .apply(&request(row, "priority", &priority_high, snapshot, None))
        .unwrap();
    assert_eq!(priority_edit.target, None);
    assert!(priority_edit.changed);

    let task_tags_edit = batch
        .apply(&request(row, "tags", &task_tag_add, snapshot, None))
        .unwrap();
    assert_eq!(task_tags_edit.target, None);
    assert!(task_tags_edit.changed);
    assert_eq!(
        task_tags_edit.new_value,
        Some(TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "#ship".to_string().into()
                },
                TypedValue::Text {
                    value: "#urgency".to_string().into()
                },
            ],
        })
    );

    let result = batch.finish();
    assert!(result.changed);
    assert_eq!(
        result.content,
        "---\r\nstatus: done\r\nproject: page\r\ntags:\r\n  - review\r\n---\r\n# Heading\r\nrating:: 5\r\n- [ ] Ship release [owner:: Grace] ⏫ #ship #urgency\r\n"
    );
    assert!(!result.content.replace("\r\n", "").contains('\n'));
    assert_eq!(result.outcomes.len(), 6);
    assert_eq!(result.applied_count(), 6);
    assert_eq!(result.skipped_count(), 0);

    let undo_entries = result.undo_entries();
    assert_eq!(undo_entries.len(), 6);
    assert_eq!(undo_entries[0].key, "status");
    assert_eq!(undo_entries[0].row_id, None);
    assert_eq!(undo_entries[1].key, "tags");
    assert_eq!(undo_entries[2].key, "rating");
    assert_eq!(undo_entries[2].target, Some(PropertyTarget::InlineBody));
    assert_eq!(undo_entries[3].key, "owner");
    assert_eq!(undo_entries[3].target, Some(PropertyTarget::InlineTask));
    assert_eq!(undo_entries[3].row_id.as_deref(), Some(row));
    assert_eq!(
        undo_entries[3].expected_line.as_deref(),
        Some("Ship release [owner:: Grace]")
    );
    assert_eq!(undo_entries[4].key, "priority");
    assert_eq!(undo_entries[4].target, None);
    assert_eq!(undo_entries[5].key, "tags");
    assert_eq!(undo_entries[5].target, None);
}

#[test]
fn batch_records_skip_codes_and_continues_valid_mutations() {
    let input = "---\ntitle: A\n---\n- [ ] Task\n";
    let mut batch = NoteMutationBatch::new(input);
    let x = text("x");
    let done = text("done");

    let err = batch
        .apply(&request("note.md", "", &x, None, None))
        .unwrap_err();
    assert_eq!(err.code(), "emptyProperty");
    let err = batch
        .apply(&request("note.md", "file.name", &x, None, None))
        .unwrap_err();
    assert_eq!(err.code(), "readOnlyProperty");
    let err = batch
        .apply(&request("note.md#4", "id", &x, None, None))
        .unwrap_err();
    assert_eq!(err.code(), "readOnlyProperty");
    let bad_date = set_value(TypedValue::Text {
        value: "2026-02-30".to_string().into(),
    });
    let err = batch
        .apply(&request("note.md#4", "due", &bad_date, None, None))
        .unwrap_err();
    assert_eq!(err.code(), "invalidValue");
    let err = batch
        .apply(&request("note.md#99", "status", &done, None, None))
        .unwrap_err();
    assert_eq!(err.code(), "staleRow");

    let clear = PropertyMutationOp::Clear;
    let unchanged = batch
        .apply(&request("note.md", "missing", &clear, None, None))
        .unwrap();
    assert!(!unchanged.changed);
    let unchanged_priority = batch
        .apply(&request("note.md#4", "priority", &clear, None, None))
        .unwrap();
    assert!(!unchanged_priority.changed);
    let applied = batch
        .apply(&request("note.md", "status", &done, None, None))
        .unwrap();
    assert!(applied.changed);

    let result = batch.finish();
    assert_eq!(
        result.content,
        "---\ntitle: A\nstatus: done\n---\n- [ ] Task\n"
    );
    assert_eq!(result.outcomes.len(), 8);
    assert_eq!(result.outcomes[0].code(), Some("emptyProperty"));
    assert_eq!(result.outcomes[1].code(), Some("readOnlyProperty"));
    assert_eq!(result.outcomes[2].code(), Some("readOnlyProperty"));
    assert_eq!(result.outcomes[3].code(), Some("invalidValue"));
    assert_eq!(result.outcomes[4].code(), Some("staleRow"));
    assert_eq!(result.outcomes[5].code(), None);
    assert_eq!(result.outcomes[6].code(), None);
    assert_eq!(result.outcomes[7].code(), None);
    assert_eq!(result.outcomes[0].row_id, "note.md");
    assert_eq!(result.outcomes[0].property, "");
    assert_eq!(result.applied_count(), 3);
    assert_eq!(result.skipped_count(), 5);
    // Unchanged mutations do not produce undo payloads.
    assert_eq!(result.undo_entries().len(), 1);
    assert_eq!(result.undo_entries()[0].key, "status");

    let mut invalid_yaml = NoteMutationBatch::new("---\nbad: [\n---\nBody\n");
    let invalid = invalid_yaml
        .apply(&request("note.md", "title", &x, None, None))
        .unwrap_err();
    assert_eq!(invalid.code(), "invalidFrontmatter");
    assert_eq!(
        invalid_yaml.outcomes()[0].code(),
        Some("invalidFrontmatter")
    );
}

#[test]
fn empty_and_bom_only_notes_compose_virtual_frontmatter_and_body_insertions() {
    let title = text("Alpha");
    let rating = number(5.0);

    let mut empty = NoteMutationBatch::new("");
    empty
        .apply(&request("note.md", "title", &title, None, None))
        .unwrap();
    empty
        .apply(&request(
            "note.md",
            "rating",
            &rating,
            None,
            Some(PropertyTarget::InlineBody),
        ))
        .unwrap();
    let result = empty.finish();
    assert_eq!(result.content, "---\ntitle: Alpha\n---\nrating:: 5");

    let mut bom = NoteMutationBatch::new("\u{feff}");
    bom.apply(&request("note.md", "title", &title, None, None))
        .unwrap();
    bom.apply(&request(
        "note.md",
        "rating",
        &rating,
        None,
        Some(PropertyTarget::InlineBody),
    ))
    .unwrap();
    let result = bom.finish();
    assert_eq!(result.content, "\u{feff}---\ntitle: Alpha\n---\nrating:: 5");

    let mut bom_body = NoteMutationBatch::new("\u{feff}");
    bom_body
        .apply(&request(
            "note.md",
            "rating",
            &rating,
            None,
            Some(PropertyTarget::InlineBody),
        ))
        .unwrap();
    let result = bom_body.finish();
    assert_eq!(result.content, "\u{feff}rating:: 5");
}

#[test]
fn batch_uses_single_error_outcome_for_single_mutation_wrapper_and_serde_contract() {
    let input = "---\ntitle: A\n---\nBody\n";
    let op = text("B");
    let edit =
        mutate_row_property_request(input, &request("note.md", "title", &op, None, None)).unwrap();
    assert_eq!(edit.key, "title");
    assert!(edit.changed);
    assert_eq!(edit.content, "---\ntitle: B\n---\nBody\n");
    assert_eq!(edit.target, Some(PropertyTarget::Frontmatter));

    let payload = PropertyUndoPayload {
        path: "note.md".to_string(),
        row_id: Some("note.md#3".to_string()),
        expected_line: Some("Write notes".to_string()),
        target: Some(PropertyTarget::InlineTask),
        key: "p".to_string(),
        previous_value: Some(TypedValue::Text {
            value: "old".to_string().into(),
        }),
        new_value: None,
    };
    let json = serde_json::to_value(&payload).unwrap();
    assert_eq!(json["path"], "note.md");
    assert_eq!(json["rowId"], "note.md#3");
    assert_eq!(json["expectedLine"], "Write notes");
    assert_eq!(json["target"], "inlineTask");
    assert_eq!(json["key"], "p");
    assert_eq!(json["previousValue"]["type"], "text");
    assert_eq!(json["previousValue"]["value"], "old");
    assert!(json["newValue"].is_null());
    assert_eq!(
        serde_json::to_value(MutationSkipCode::InvalidFrontmatter).unwrap(),
        "invalidFrontmatter"
    );
}

#[test]
fn pure_frontmatter_mutations_never_initialize_body_overlay() {
    let input = "---\ntitle: Alpha\ntags:\n  - work\n---\n# Heading\ninline:: value\n- [ ] Ship release #ship\n";
    let mut batch = NoteMutationBatch::new(input);
    assert!(
        !batch.body_overlay_initialized(),
        "construction must be lazy"
    );

    let title = text("Beta");
    let applied = batch
        .apply(&request("note.md", "title", &title, None, None))
        .unwrap();
    assert_eq!(applied.target, Some(PropertyTarget::Frontmatter));
    assert!(!batch.body_overlay_initialized());

    // Existing frontmatter key with an inline-body replay target still routes
    // to frontmatter and skips body overlay construction.
    let status = text("done");
    let applied = batch
        .apply(&request(
            "note.md",
            "title",
            &status,
            None,
            Some(PropertyTarget::Frontmatter),
        ))
        .unwrap();
    assert_eq!(applied.target, Some(PropertyTarget::Frontmatter));
    assert!(!batch.body_overlay_initialized());

    // A new property with no inline occurrence resolves to frontmatter without
    // building the task/inline overlay.
    let rating = number(5.0);
    let applied = batch
        .apply(&request("note.md", "rating", &rating, None, None))
        .unwrap();
    assert_eq!(applied.target, Some(PropertyTarget::Frontmatter));
    assert!(!batch.body_overlay_initialized());

    // Frontmatter tags edit reads body tags directly from source, still lazy.
    let add_tag = PropertyMutationOp::ListAdd {
        item: TypedValue::Text {
            value: "new".to_string().into(),
        },
    };
    let applied = batch
        .apply(&request("note.md", "tags", &add_tag, None, None))
        .unwrap();
    assert_eq!(applied.target, Some(PropertyTarget::Frontmatter));
    assert!(!batch.body_overlay_initialized());

    let result = batch.finish();
    assert!(result.changed);
    assert!(result.content.contains("title: done"));
    assert!(result.content.contains("rating: 5"));
    assert!(result.content.contains("inline:: value"));

    // The first inline-field mutation initializes the overlay.
    let mut inline_batch = NoteMutationBatch::new(input);
    let inline = text("updated");
    let applied = inline_batch
        .apply(&request("note.md", "inline", &inline, None, None))
        .unwrap();
    assert_eq!(applied.target, Some(PropertyTarget::InlineBody));
    assert!(inline_batch.body_overlay_initialized());
}
