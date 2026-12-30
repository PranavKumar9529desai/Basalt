use super::*;
use crate::columns::ColumnKind;
use basalt_types::asset::{AssetInfo, FileType};

const SOURCE: &str = "views:\n  - name: Table\n    type: table\n";

#[test]
fn tasks_source_yields_one_row_per_task() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [ ] One\n- [x] Two\n");
    vault.add_note("b.md", "prose\n");
    let source = "source: tasks\nviews:\n  - name: T\n    type: table\n";

    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    let ids: Vec<&str> = result
        .rows
        .iter()
        .map(|row| row.row_id.as_deref().unwrap_or(""))
        .collect();
    assert_eq!(ids, ["a.md#1", "a.md#2"]);
    assert_eq!(result.source, BaseSource::Tasks);

    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    let window = session.window(0, 50).unwrap();
    let session_ids: Vec<&str> = window
        .rows
        .iter()
        .map(|row| row.row_id.as_deref().unwrap_or(""))
        .collect();
    assert_eq!(session_ids, ["a.md#1", "a.md#2"]);
    assert_eq!(window.source, BaseSource::Tasks);

    let files = run_base(&vault, SOURCE, None, None, 0, 50).unwrap();
    assert_eq!(files.source, BaseSource::Files);
}

#[test]
fn legacy_manual_sort_is_ignored_and_manual_order_preserved_in_view_data() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [ ] One\n- [x] Two\n");
    vault.add_note("b.md", "- [ ] Three\n");
    let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    sort:\n      - property: manual\n        direction: ASC\n    manualOrder:\n      - a.md#2\n      - a.md#1\n";

    // The legacy `manual` sort entry and `manualOrder` no longer affect
    // ordering: rows fall back to the `file.name ASC` default (row-id
    // tie-break within one note), while the persisted `manualOrder`
    // data-bag key round-trips verbatim for an explicit save.
    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    let ids: Vec<&str> = result
        .rows
        .iter()
        .map(|row| row.row_id.as_deref().unwrap_or(""))
        .collect();
    assert_eq!(ids, ["a.md#1", "a.md#2", "b.md#1"]);
    assert!(result.view_state.sort.is_empty());
    let preserved: Vec<&str> = result
        .view_data
        .get("manualOrder")
        .and_then(|value| value.as_sequence())
        .map(|items| items.iter().filter_map(|item| item.as_str()).collect())
        .unwrap_or_default();
    assert_eq!(preserved, ["a.md#2", "a.md#1"]);

    // The cached session window applies the same fallback ordering.
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    let window = session.window(0, 50).unwrap();
    let session_ids: Vec<&str> = window
        .rows
        .iter()
        .map(|row| row.row_id.as_deref().unwrap_or(""))
        .collect();
    assert_eq!(session_ids, ["a.md#1", "a.md#2", "b.md#1"]);
    assert_eq!(window.view_state.sort[0].property, "file.name");
}

#[test]
fn legacy_child_name_manual_order_is_not_migrated_or_applied() {
    let vault = vault();
    let source = "views:\n  - name: Table\n    type: table\n    sort:\n      - property: manual\n        direction: ASC\n    manualOrder:\n      - beta.md\n      - alpha.md\n";

    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    let paths: Vec<&str> = result.rows.iter().map(|row| row.path.as_str()).collect();
    assert_eq!(
        paths,
        ["notes/alpha.md", "notes/beta.md", "assets/photo.png"]
    );
    // No migration: the persisted child names surface unchanged.
    let preserved: Vec<&str> = result
        .view_data
        .get("manualOrder")
        .and_then(|value| value.as_sequence())
        .map(|items| items.iter().filter_map(|item| item.as_str()).collect())
        .unwrap_or_default();
    assert_eq!(preserved, ["beta.md", "alpha.md"]);
}

#[test]
fn file_rows_carry_derived_task_aggregates() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [x] One\n- [ ] Two\n- [/] Three\n");
    vault.add_note("b.md", "---\ntasks.total: 99\n---\n- [ ] Solo\n");
    vault.add_note("c.md", "no tasks here\n");

    let source = "views:\n  - name: T\n    type: table\n    order:\n      - tasks.total\n      - tasks.done\n      - tasks.open\n";
    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    let by_path: std::collections::HashMap<&str, &BaseRow> = result
        .rows
        .iter()
        .map(|row| (row.path.as_str(), row))
        .collect();

    let number = |row: &BaseRow, key: &str| match row.cells.get(key) {
        Some(TypedValue::Number { value }) => *value,
        other => panic!("expected numeric {key}, got {other:?}"),
    };
    let a = by_path["a.md"];
    assert_eq!(number(a, "tasks.total"), 3.0);
    assert_eq!(number(a, "tasks.done"), 1.0);
    assert_eq!(number(a, "tasks.open"), 2.0);

    // Real frontmatter wins on collision; derived counts still fill the rest.
    let b = by_path["b.md"];
    assert_eq!(number(b, "tasks.total"), 99.0);
    assert_eq!(number(b, "tasks.done"), 0.0);
    assert_eq!(number(b, "tasks.open"), 1.0);

    let c = by_path["c.md"];
    assert_eq!(number(c, "tasks.total"), 0.0);
    assert_eq!(number(c, "tasks.done"), 0.0);
    assert_eq!(number(c, "tasks.open"), 0.0);

    assert!(result.properties.iter().any(|p| p.id == "tasks.total"));
    assert!(result.properties.iter().any(|p| p.id == "tasks.done"));
    assert!(result.properties.iter().any(|p| p.id == "tasks.open"));
}

#[test]
fn tasks_source_without_order_resolves_task_default_columns() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [ ] Write spec 📅 2026-12-11\n- [x] Ship it\n");
    vault.add_note("b.md", "- [/] Review\n");

    // No `order:` at all (the UI-created-then-flipped shape).
    let source = "source: tasks\nviews:\n  - name: T\n    type: table\n";
    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    let column_ids: Vec<&str> = result.columns.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(column_ids, crate::catalog::default_order(BaseSource::Tasks));
    assert_eq!(result.identity_property, "description");
    assert_eq!(result.rows.len(), 3);
    // Task text actually reaches the client in the identity column.
    let first = &result.rows[0].cells["description"];
    assert!(matches!(first, TypedValue::Text { .. }));
    // The catalog offers conditional fields even with sparse data.
    assert!(result.properties.iter().any(|p| p.id == "due"));
    assert!(result.properties.iter().any(|p| p.id == "completed"));
    assert!(result.properties.iter().any(|p| p.id == "line"));

    // Session path resolves identically.
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    let window = session.window(0, 50).unwrap();
    let ids: Vec<&str> = window.columns.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(ids, crate::catalog::default_order(BaseSource::Tasks));
    assert_eq!(window.identity_property, "description");
}

#[test]
fn session_delta_keeps_task_aggregates() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [x] One\n- [ ] Two\n");
    let source = "views:\n  - name: T\n    type: table\n    order:\n      - tasks.total\n      - tasks.done\n      - tasks.open\n";
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();

    let number = |row: &BaseRow, key: &str| match row.cells.get(key) {
        Some(TypedValue::Number { value }) => *value,
        other => panic!("expected numeric {key}, got {other:?}"),
    };
    let first = session.window(0, 50).unwrap();
    assert_eq!(number(&first.rows[0], "tasks.total"), 2.0);
    assert_eq!(number(&first.rows[0], "tasks.done"), 1.0);

    vault.add_note("a.md", "- [x] One\n- [x] Two\n- [ ] Three\n");
    session.apply_file_delta(&vault, "a.md").unwrap();

    let second = session.window(0, 50).unwrap();
    assert_eq!(number(&second.rows[0], "tasks.total"), 3.0);
    assert_eq!(number(&second.rows[0], "tasks.done"), 2.0);
    assert_eq!(number(&second.rows[0], "tasks.open"), 1.0);
}

#[test]
fn task_file_delta_adds_updates_empties_and_deletes_against_a_fresh_query() {
    let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    order: [file.name, description, status]\n    sort:\n      - property: description\n        direction: ASC\n    groupBy:\n      property: status\n      direction: ASC\n";
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [ ] A1\n- [ ] A2\n");
    vault.add_note("b.md", "- [x] B1\n");
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();

    let snapshot = |result: &BaseResult| {
        let rows: Vec<_> = result
            .rows
            .iter()
            .map(|row| {
                (
                    row.row_id.clone(),
                    row.line_description.clone(),
                    row.group.clone(),
                    row.cells.clone(),
                )
            })
            .collect();
        let groups: Vec<_> = result
            .groups
            .iter()
            .map(|group| (group.label.clone(), group.count))
            .collect();
        (rows, groups, result.total)
    };
    let assert_parity = |session: &mut BaseQuerySession, vault: &Vault, label: &str| {
        let fresh = run_base(vault, source, None, None, 0, 50).unwrap();
        let window = session.window(0, 50).unwrap();
        assert_eq!(
            snapshot(&window),
            snapshot(&fresh),
            "parity drift at {label}"
        );
    };

    assert_parity(&mut session, &vault, "initial");

    // Add: a new note with two tasks appears without touching the rest.
    vault.add_note("c.md", "- [ ] C1\n- [x] C2\n");
    session.apply_file_delta(&vault, "c.md").unwrap();
    assert_eq!(session.last_rebuilt_count(), 2);
    let ids: Vec<String> = session
        .window(0, 50)
        .unwrap()
        .rows
        .iter()
        .filter_map(|row| row.row_id.clone())
        .collect();
    assert!(ids.contains(&"c.md#1".to_string()));
    assert!(ids.contains(&"c.md#2".to_string()));
    assert_parity(&mut session, &vault, "after add");

    // Update: b.md grows from one completed task to three, replacing only
    // b.md's rows (stale b.md#1 is refreshed, new lines added).
    vault.add_note("b.md", "- [x] B1\n- [ ] B2\n- [/] B3\n");
    session.apply_file_delta(&vault, "b.md").unwrap();
    assert_eq!(session.last_rebuilt_count(), 3);
    let fresh = session.window(0, 50).unwrap();
    let b_ids: Vec<&str> = fresh
        .rows
        .iter()
        .filter(|row| row.path == "b.md")
        .map(|row| row.row_id.as_deref().unwrap_or(""))
        .collect();
    assert_eq!(b_ids.len(), 3, "old b rows are replaced, not duplicated");
    assert_parity(&mut session, &vault, "after update");

    // Empty file: removing all tasks in a.md clears every a.md row.
    vault.add_note("a.md", "No tasks here anymore.\n");
    session.apply_file_delta(&vault, "a.md").unwrap();
    assert_eq!(
        session.last_rebuilt_count(),
        2,
        "two stale a.md rows removed"
    );
    assert!(
        session
            .window(0, 50)
            .unwrap()
            .rows
            .iter()
            .all(|row| row.path != "a.md"),
        "emptied note keeps no stale task rows"
    );
    assert_parity(&mut session, &vault, "after empty");

    // Delete: removing the note file removes all of its cached rows.
    vault.remove_note("c.md");
    session.apply_file_delta(&vault, "c.md").unwrap();
    assert_eq!(
        session.last_rebuilt_count(),
        2,
        "two stale c.md rows removed"
    );
    assert!(
        session
            .window(0, 50)
            .unwrap()
            .rows
            .iter()
            .all(|row| row.path != "c.md"),
        "deleted note keeps no stale task rows"
    );
    assert_parity(&mut session, &vault, "after delete");
}

#[test]
fn sync_with_vault_tasks_path_uses_per_path_rows_and_matches_fresh_query() {
    let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    order: [file.name, description, status]\n    sort:\n      - property: description\n        direction: ASC\n";
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [ ] A1\n");
    vault.add_note("b.md", "- [x] B1\n- [ ] B2\n");
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();

    vault.add_note("a.md", "- [ ] A1\n- [ ] A2\n");
    vault.add_note("c.md", "- [/] C1\n");
    session
        .sync_with_vault(&vault, source, None, None, None)
        .unwrap();

    let fresh = run_base(&vault, source, None, None, 0, 50).unwrap();
    let window = session.window(0, 50).unwrap();
    let rows = |result: &BaseResult| {
        result
            .rows
            .iter()
            .map(|row| (row.row_id.clone(), row.cells.clone()))
            .collect::<Vec<_>>()
    };
    assert_eq!(rows(&window), rows(&fresh));
    assert_eq!(window.total, fresh.total);
}

#[test]
fn sync_with_vault_rebuilds_candidates_when_source_switches_files_tasks_files() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [ ] Task one\n- [x] Task two\n");
    vault.add_note("b.md", "Just a file note with no tasks\n");

    let files_src = "views:\n  - name: V\n    type: table\n";
    let tasks_src = "views:\n  - name: V\n    type: table\n    source: tasks\n";

    let mut session = BaseQuerySession::new(&vault, files_src, None, None, None).unwrap();
    let initial = session.window(0, 50).unwrap();
    assert_eq!(initial.source, BaseSource::Files);
    assert_eq!(initial.total, 2);

    // Switch Files -> Tasks in the SAME session without touching note revisions.
    session
        .sync_with_vault(&vault, tasks_src, None, None, None)
        .unwrap();
    let as_tasks = session.window(0, 50).unwrap();
    let fresh_tasks = run_base(&vault, tasks_src, None, None, 0, 50).unwrap();
    assert_eq!(as_tasks.source, BaseSource::Tasks);
    assert_eq!(as_tasks.total, fresh_tasks.total);
    assert_eq!(as_tasks.total, 2);
    assert_eq!(
        as_tasks
            .columns
            .iter()
            .map(|c| c.id.as_str())
            .collect::<Vec<_>>(),
        vec!["description", "status", "due", "priority", "file.name"]
    );
    assert!(as_tasks
        .rows
        .iter()
        .all(|r| r.row_id.as_deref().is_some_and(|id| id.contains('#'))));

    // Switch Tasks -> Files back in the SAME session.
    session
        .sync_with_vault(&vault, files_src, None, None, None)
        .unwrap();
    let back_files = session.window(0, 50).unwrap();
    let fresh_files = run_base(&vault, files_src, None, None, 0, 50).unwrap();
    assert_eq!(back_files.source, BaseSource::Files);
    assert_eq!(back_files.total, fresh_files.total);
    assert_eq!(back_files.total, 2);
    assert!(back_files
        .rows
        .iter()
        .all(|r| !r.row_id.as_deref().is_some_and(|id| id.contains('#'))));
}

#[test]
fn task_rows_stamp_line_description_without_description_column() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [ ] One\n");
    let source =
        "source: tasks\nviews:\n  - name: T\n    type: table\n    order:\n      - status\n";

    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    assert_eq!(result.rows[0].line_description.as_deref(), Some("One"));
    assert!(!result.rows[0].cells.contains_key("description"));
}

fn vault() -> Vault {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/alpha.md",
        "---\nstatus: done\nrating: 3\n---\n# Alpha",
    );
    vault.add_note(
        "notes/beta.md",
        "---\nstatus: todo\ntags: [work]\n---\n# Beta",
    );
    vault.upsert_asset(AssetInfo {
        path: "assets/photo.png".into(),
        file_type: FileType::Image,
        mime_type: "image/png".into(),
        size_bytes: 10,
        content_hash: None,
        width: None,
        height: None,
        embeds_by: Vec::new().into(),
        linked_by: Vec::new().into(),
    });
    vault
}

#[test]
fn all_files_are_rows_and_file_ext_excludes_assets() {
    let vault = vault();
    let all = run_base(&vault, SOURCE, None, None, 0, 500).unwrap();
    assert_eq!(all.total, 3, "notes and assets are all rows");

    let with_filter =
        "views:\n  - name: Table\n    type: table\n    filters: 'file.ext == \"md\"'\n";
    let filtered = run_base(&vault, with_filter, None, None, 0, 500).unwrap();
    assert_eq!(filtered.total, 2);
    assert!(filtered.rows.iter().all(|row| row.path.ends_with(".md")));
}

#[test]
fn default_sort_is_file_name_ascending() {
    let vault = vault();
    let result = run_base(&vault, SOURCE, None, None, 0, 500).unwrap();
    let paths: Vec<_> = result.rows.iter().map(|row| row.path.as_str()).collect();
    assert_eq!(
        paths,
        ["notes/alpha.md", "notes/beta.md", "assets/photo.png"]
    );
}

#[test]
fn paging_reports_honest_pre_limit_total() {
    let vault = vault();
    let source = "views:\n  - name: Table\n    type: table\n    limit: 2\n";
    let first = run_base(&vault, source, None, None, 0, 1).unwrap();
    assert_eq!(first.total, 3);
    assert_eq!(first.available, 2);
    assert_eq!(first.shown, 1);
    assert!(first.truncated);
    assert!(first.has_more);

    let last = run_base(&vault, source, None, None, 1, 1).unwrap();
    assert_eq!(last.shown, 1);
    assert!(!last.has_more);
}

#[test]
fn search_finds_rows_outside_the_current_page() {
    let vault = vault();
    let result = run_base_with_search(&vault, SOURCE, None, None, 0, 1, Some("beta")).unwrap();
    assert_eq!(result.total, 1);
    assert_eq!(result.shown, 1);
    assert_eq!(result.rows[0].path, "notes/beta.md");
    assert!(!result.has_more);
}

#[test]
fn search_tokens_cannot_span_property_boundaries() {
    let vault = vault();
    let joined = run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("done5")).unwrap();
    assert_eq!(joined.total, 0);
    let single = run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("done")).unwrap();
    assert_eq!(single.total, 1);
}

#[test]
fn search_folds_accents() {
    let mut vault = vault();
    vault.add_note("notes/cafe.md", "---\ntitle: café\n---\nCafé notes");
    let result = run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("cafe")).unwrap();
    assert!(result.rows.iter().any(|row| row.path == "notes/cafe.md"));
}

#[test]
fn page_size_is_capped() {
    let vault = vault();
    let result = run_base(&vault, SOURCE, None, None, 0, 10_000).unwrap();
    assert_eq!(result.page_size, MAX_PAGE_LIMIT);
}

#[test]
fn backlinks_embeds_and_file_object_are_queryable() {
    let mut vault = Vault::new();
    vault.add_note("notes/target.md", "---\nstatus: done\n---\n# Target");
    vault.add_note(
        "notes/source.md",
        "# Source\n\nLinks [[target]] and embeds ![[image.png]].",
    );
    let source = |filter: &str| {
        format!(
            "views:\n  - name: Table\n    type: table\n    filters: '{}'\n",
            filter
        )
    };

    let backlinks = run_base(&vault, &source("file.backlinks"), None, None, 0, 500).unwrap();
    assert!(
        backlinks
            .rows
            .iter()
            .any(|row| row.path == "notes/target.md"),
        "target has a backlink from source"
    );

    let embeds = run_base(&vault, &source("file.embeds"), None, None, 0, 500).unwrap();
    assert!(
        embeds.rows.iter().any(|row| row.path == "notes/source.md"),
        "source embeds image.png"
    );

    let file_object = run_base(
        &vault,
        &source("file.file.name == \"target\""),
        None,
        None,
        0,
        500,
    )
    .unwrap();
    assert_eq!(file_object.rows.len(), 1);
    assert_eq!(file_object.rows[0].path, "notes/target.md");
}

#[test]
fn file_properties_are_selectable_columns() {
    let mut vault = Vault::new();
    vault.add_note("notes/a.md", "---\nstatus: done\n---\n# A");
    vault.set_ctime("notes/a.md", 1_700_000_000);
    let source =
        "views:\n  - name: Table\n    type: table\n    order: [file.name, file.ctime, file]\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    assert!(result.properties.iter().any(|p| p.id == "file.ctime"));
    let column = result
        .columns
        .iter()
        .find(|column| column.id == "file.ctime");
    assert!(column.is_some(), "file.ctime must be addable as a column");
    assert!(
        result.rows[0]
            .cells
            .get("file.ctime")
            .is_some_and(|value| !matches!(value, TypedValue::Null)),
        "file.ctime must carry the file's creation time, got {:?}",
        result.rows[0].cells
    );
    // Stored `file` (Obsidian's short spelling) resolves to the catalog's
    // `file.file` column instead of being silently dropped.
    assert!(
        result.columns.iter().any(|column| column.id == "file.file"),
        "stored file alias must resolve to the File column: {:?}",
        result.columns.iter().map(|c| &c.id).collect::<Vec<_>>()
    );
    assert!(
        matches!(
            result.rows[0].cells.get("file.file"),
            Some(TypedValue::Link { .. })
        ),
        "file.file must carry the file link, got {:?}",
        result.rows[0].cells
    );
}

#[test]
fn space_separated_datetime_frontmatter_reaches_cells() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/a.md",
        "---\ntitle: A\ncreated_at: 2026-05-15 15:24\nlast_updated_at: 2026-05-15T03:24:34+05:30\n---\n# A",
    );
    let source = "views:\n  - name: Table\n    type: table\n    order: [file.name, created_at, last_updated_at]\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    let cells = &result.rows[0].cells;
    assert!(
        cells
            .get("created_at")
            .is_some_and(|v| !matches!(v, TypedValue::Null)),
        "created_at must not be empty, got {cells:?}"
    );
}

#[test]
fn view_summaries_are_computed() {
    let vault = vault();
    let source = "views:\n  - name: Table\n    type: table\n    order: [file.name, rating]\n    summaries:\n      rating: Average\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    assert_eq!(
        result.summaries.get("rating"),
        Some(&TypedValue::Number { value: 3.0 })
    );
}

#[test]
fn non_table_views_return_rows_and_grouping() {
    let vault = vault();
    for view_type in ["cards", "list"] {
        let source =
            format!("views:\n  - name: V\n    type: {view_type}\n    order: [file.name, status]\n");
        let result = run_base(&vault, &source, None, None, 0, 500).unwrap();
        assert_eq!(result.view_type, view_type);
        assert_eq!(result.rows.len(), 3);
    }

    let source = "views:\n  - name: Board\n    type: kanban\n    groupBy:\n      property: status\n      direction: ASC\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    assert_eq!(result.view_type, "kanban");
    assert_eq!(result.groups.len(), 3, "done, todo, and the no-value group");
    assert!(result.rows.iter().all(|row| row.group.is_some()));
}

#[test]
fn contains_follows_bases_type_semantics() {
    let mut vault = vault();
    vault.add_note(
        "notes/work.md",
        "---\ntags: [work]\ntitle: Workflow\n---\n# Work",
    );
    vault.add_note(
        "notes/network.md",
        "---\ntags: [network]\ntitle: NET\n---\n# Network",
    );
    let source = |filter: &str| {
        format!(
            "views:\n  - name: Table\n    type: table\n    filters: '{}'\n",
            filter
        )
    };

    let tags = run_base(
        &vault,
        &source("tags.contains(\"work\")"),
        None,
        None,
        0,
        500,
    )
    .unwrap();
    let paths: Vec<_> = tags.rows.iter().map(|row| row.path.as_str()).collect();
    assert!(paths.contains(&"notes/work.md"));
    assert!(
        !paths.contains(&"notes/network.md"),
        "tag matching honors the / boundary"
    );

    let text = run_base(
        &vault,
        &source("title.contains(\"flow\")"),
        None,
        None,
        0,
        500,
    )
    .unwrap();
    assert_eq!(text.total, 1, "text contains is case-insensitive");

    let empty = run_base(&vault, &source("title.contains(\"\")"), None, None, 0, 500).unwrap();
    assert_eq!(empty.total, 0, "an empty needle matches nothing");
}

#[test]
fn formula_catalog_functions_work() {
    let vault = vault();
    let source = "formulas:\n  f: if(rating >= 3, \"high\", \"low\")\n  t: rating.toFixed(2)\n  e: escapeHTML(\"<b>\")\n  z: isEmpty(rating)\nviews:\n  - name: Table\n    type: table\n    order: [file.name, formula.f, formula.t, formula.e, formula.z]\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    let alpha = result
        .rows
        .iter()
        .find(|row| row.path == "notes/alpha.md")
        .unwrap();
    assert_eq!(
        alpha.cells.get("formula.f"),
        Some(&TypedValue::Text {
            value: "high".into()
        })
    );
    assert_eq!(
        alpha.cells.get("formula.t"),
        Some(&TypedValue::Text {
            value: "3.00".into()
        })
    );
    assert_eq!(
        alpha.cells.get("formula.e"),
        Some(&TypedValue::Text {
            value: "&lt;b&gt;".into()
        })
    );
    assert_eq!(
        alpha.cells.get("formula.z"),
        Some(&TypedValue::Checkbox { value: false })
    );
    let beta = result
        .rows
        .iter()
        .find(|row| row.path == "notes/beta.md")
        .unwrap();
    assert_eq!(
        beta.cells.get("formula.z"),
        Some(&TypedValue::Checkbox { value: true })
    );
}

#[test]
fn has_link_filter_matches_outgoing_links() {
    let mut vault = vault();
    vault.add_note(
        "notes/linked.md",
        "---\nstatus: done\n---\n# Linked\n\nSee [[Textbook]] and [[notes/other|Other]].",
    );
    let source =
        "views:\n  - name: Table\n    type: table\n    filters: 'file.hasLink(\"Textbook\")'\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    assert_eq!(
        result.total,
        1,
        "{:?}",
        result.rows.iter().map(|r| &r.path).collect::<Vec<_>>()
    );
    assert_eq!(result.rows[0].path, "notes/linked.md");
}

#[test]
fn canonical_filter_shape_with_has_link_runs() {
    let mut vault = vault();
    vault.add_note(
        "notes/book.md",
        "---\ntags: [book]\n---\n# Book\n\nSee [[Textbook]].",
    );
    let source = "views:\n  - name: Table\n    type: table\n    filters:\n      or:\n        - file.hasTag(\"tag\")\n        - and:\n            - file.hasTag(\"book\")\n            - file.hasLink(\"Textbook\")\n        - not:\n            - file.hasTag(\"book\")\n            - file.inFolder(\"Required Reading\")\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    // The canonical tree lowers and runs; the `and(hasTag, hasLink)` branch
    // admits the book note (the NOR branch admits the other rows).
    assert!(
        result.rows.iter().any(|row| row.path == "notes/book.md"),
        "{:?}",
        result.rows.iter().map(|row| &row.path).collect::<Vec<_>>()
    );
}

#[test]
fn this_resolves_to_the_base_file() {
    let vault = vault();
    let source =
        "views:\n  - name: Table\n    type: table\n    filters: 'this.file.name == \"index\"'\n";
    let result = run_base(&vault, source, None, Some("index.base"), 0, 500).unwrap();
    assert_eq!(result.total, 3);
}

#[test]
fn unknown_views_and_non_table_views_error() {
    let vault = vault();
    assert!(run_base(&vault, SOURCE, Some("Missing"), None, 0, 10).is_err());
    // Non-table views now run (cards/list/kanban); only genuinely unknown
    // types are rejected.
    let source = "views:\n  - name: Board\n    type: cards\n";
    assert_eq!(
        run_base(&vault, source, None, None, 0, 10)
            .unwrap()
            .view_type,
        "cards"
    );
    let unknown = "views:\n  - name: Board\n    type: scatter\n";
    assert!(run_base(&vault, unknown, None, None, 0, 10).is_err());
}

#[test]
fn formula_columns_are_evaluated_per_row() {
    let vault = vault();
    let source = "formulas:\n  score: rating * 2\nviews:\n  - name: Table\n    type: table\n    order: [file.name, formula.score]\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    let ids: Vec<_> = result.columns.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(
        ids,
        ["file.name", "formula.score"],
        "view order is authoritative"
    );
    let column = result
        .columns
        .iter()
        .find(|c| c.id == "formula.score")
        .expect("formula column");
    assert_eq!(column.name, "score");
    let alpha = result
        .rows
        .iter()
        .find(|row| row.path == "notes/alpha.md")
        .unwrap();
    assert_eq!(
        alpha.cells.get("formula.score"),
        Some(&TypedValue::Number { value: 6.0 })
    );
    let beta = result
        .rows
        .iter()
        .find(|row| row.path == "notes/beta.md")
        .unwrap();
    assert_eq!(beta.cells.get("formula.score"), Some(&TypedValue::Null));
}

#[test]
fn formulas_work_in_filters_sorts_and_grouping() {
    let vault = vault();
    let source = "formulas:\n  doubled: rating * 2\nviews:\n  - name: Table\n    type: table\n    filters: 'formula.doubled >= 6'\n    sort:\n      - property: formula.doubled\n        direction: DESC\n    groupBy:\n      property: formula.doubled\n      direction: DESC\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    assert_eq!(result.total, 1, "only alpha has rating 3 → doubled 6");
    assert_eq!(result.rows[0].path, "notes/alpha.md");
    assert_eq!(result.groups.len(), 1);
    assert_eq!(result.groups[0].label, "6");
}

#[test]
fn chained_methods_and_formula_references_evaluate() {
    let vault = vault();
    let source = "formulas:\n  base: rating * 2\n  label: if(formula.base > 4, \"high\", \"low\")\n  fixed: formula.base.toFixed(1)\nviews:\n  - name: Table\n    type: table\n    order: [file.name, formula.label, formula.fixed]\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    let alpha = result
        .rows
        .iter()
        .find(|row| row.path == "notes/alpha.md")
        .unwrap();
    assert_eq!(
        alpha.cells.get("formula.label"),
        Some(&TypedValue::Text {
            value: "high".into()
        })
    );
    assert_eq!(
        alpha.cells.get("formula.fixed"),
        Some(&TypedValue::Text {
            value: "6.0".into()
        })
    );
}

#[test]
fn circular_formulas_fail_loudly() {
    let vault = vault();
    let source = "formulas:\n  a: formula.b + 1\n  b: formula.a + 2\nviews:\n  - name: Table\n    type: table\n";
    assert!(run_base(&vault, source, None, None, 0, 10).is_err());
}

#[test]
fn group_by_returns_headers_counts_and_grouped_rows() {
    let vault = vault();
    let source = "views:\n  - name: Table\n    type: table\n    groupBy:\n      property: status\n      direction: ASC\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    assert_eq!(result.groups.len(), 3, "{:?}", result.groups);
    let done = result
        .groups
        .iter()
        .find(|group| group.label == "done")
        .unwrap();
    let todo = result
        .groups
        .iter()
        .find(|group| group.label == "todo")
        .unwrap();
    assert_eq!(done.count, 1);
    assert_eq!(todo.count, 1);
    assert_eq!(result.rows.len(), 3);
    assert!(result.rows.iter().all(|row| row.group.is_some()));
    // The asset has no status: it lands in the no-value group, which sorts last.
    assert_eq!(result.groups.last().unwrap().label, "");
    assert_eq!(result.groups.last().unwrap().count, 1);
}

#[test]
fn ungrouped_rows_have_no_group_id() {
    let vault = vault();
    let result = run_base(&vault, SOURCE, None, None, 0, 500).unwrap();
    assert!(result.groups.is_empty());
    assert!(result.rows.iter().all(|row| row.group.is_none()));
}

#[test]
fn limit_applies_before_grouping() {
    let vault = vault();
    let source = "views:\n  - name: Table\n    type: table\n    limit: 2\n    groupBy:\n      property: status\n";
    let result = run_base(&vault, source, None, None, 0, 500).unwrap();
    assert_eq!(result.total, 3, "total still counts every matching row");
    assert_eq!(result.available, 2);
    assert_eq!(
        result.groups.len(),
        2,
        "only the two limited rows are grouped"
    );
    assert!(result.groups.iter().all(|group| group.count == 1));
    assert_eq!(result.rows.len(), 2);
}

#[test]
fn group_order_controls_visibility_and_order() {
    let vault = vault();
    let source = "views:\n  - name: Table\n    type: table\n    groupBy:\n      property: status\n    groupOrder: [todo, done]\n";
    let ordered = run_base(&vault, source, None, None, 0, 500).unwrap();
    let labels: Vec<_> = ordered
        .groups
        .iter()
        .map(|group| group.label.as_str())
        .collect();
    assert_eq!(labels, ["todo", "done", ""]);

    let hidden = "views:\n  - name: Table\n    type: table\n    groupBy:\n      property: status\n    groupOrder: []\n";
    let result = run_base(&vault, hidden, None, None, 0, 500).unwrap();
    assert!(result.groups.is_empty());
    assert!(result.rows.is_empty());
}

#[test]
fn fullname_keeps_the_extension_while_name_drops_it() {
    let vault = vault();
    let by_fullname =
        "views:\n  - name: Table\n    type: table\n    filters: 'file.fullname == \"alpha.md\"'\n";
    assert_eq!(
        run_base(&vault, by_fullname, None, None, 0, 10)
            .unwrap()
            .total,
        1
    );

    let by_name =
        "views:\n  - name: Table\n    type: table\n    filters: 'file.name == \"alpha\"'\n";
    assert_eq!(
        run_base(&vault, by_name, None, None, 0, 10).unwrap().total,
        1
    );
}

#[test]
fn empty_in_folder_is_the_vault_root() {
    let vault = vault();
    let root_only =
        "views:\n  - name: Table\n    type: table\n    filters: 'file.inFolder(\"\")'\n";
    assert_eq!(
        run_base(&vault, root_only, None, None, 0, 10)
            .unwrap()
            .total,
        0,
        "every file in the fixture lives in a folder"
    );

    let notes_folder =
        "views:\n  - name: Table\n    type: table\n    filters: 'file.inFolder(\"notes\")'\n";
    assert_eq!(
        run_base(&vault, notes_folder, None, None, 0, 10)
            .unwrap()
            .total,
        2
    );
}

#[test]
fn columns_follow_first_encounter_order_not_the_alphabet() {
    let vault = vault();
    let source =
        "views:\n  - name: Table\n    type: table\n    order: [file.name, status, rating, tags]\n";
    let result = run_base(&vault, source, None, None, 0, 10).unwrap();
    let ids: Vec<_> = result.columns.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(ids, ["file.name", "status", "rating", "tags"]);
}

#[test]
fn all_14_file_properties_and_vault_catalog_survive_zero_match_filter() {
    let vault = vault();
    let source =
        "views:\n  - name: Table\n    type: table\n    filters: 'status == \"does-not-exist\"'\n";
    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    assert_eq!(result.total, 0);

    for prop in [
        "file.file",
        "file.name",
        "file.basename",
        "file.fullname",
        "file.path",
        "file.folder",
        "file.ext",
        "file.ctime",
        "file.mtime",
        "file.size",
        "file.links",
        "file.backlinks",
        "file.embeds",
        "file.tags",
    ] {
        assert!(
            result.properties.iter().any(|p| p.id == prop),
            "missing built-in property {prop} in {:?}",
            result.properties.iter().map(|p| &p.id).collect::<Vec<_>>()
        );
    }
    assert!(
        result.properties.iter().any(|p| p.id == "status"),
        "vault frontmatter property `status` must remain in catalog on 0-match filter"
    );
    assert!(
        result.properties.iter().any(|p| p.id == "rating"),
        "vault frontmatter property `rating` must remain in catalog on 0-match filter"
    );
    assert_eq!(
        result
            .properties
            .iter()
            .find(|p| p.id == "rating")
            .map(|p| p.kind),
        Some(ColumnKind::Number)
    );
    assert_eq!(
        result
            .properties
            .iter()
            .find(|p| p.id == "status")
            .map(|p| p.kind),
        Some(ColumnKind::Text)
    );
}

#[test]
fn lazy_backlinks_detects_references_across_stages() {
    let plain =
        BaseConfig::parse("views:\n  - name: T\n    type: cards\n    order: [file.name, status]\n")
            .unwrap();
    assert!(!view_references_backlinks(
        &plain,
        plain.views().first().unwrap()
    ));

    let in_order = BaseConfig::parse(
        "views:\n  - name: T\n    type: table\n    order: [file.name, file.backlinks]\n",
    )
    .unwrap();
    assert!(view_references_backlinks(
        &in_order,
        in_order.views().first().unwrap()
    ));

    let in_filter = BaseConfig::parse(
        "views:\n  - name: T\n    type: table\n    filters: 'file.backlinks.length > 0'\n",
    )
    .unwrap();
    assert!(view_references_backlinks(
        &in_filter,
        in_filter.views().first().unwrap()
    ));

    let in_formula = BaseConfig::parse(
        "formulas:\n  cnt: file.backlinks.length\nviews:\n  - name: T\n    type: table\n",
    )
    .unwrap();
    assert!(view_references_backlinks(
        &in_formula,
        in_formula.views().first().unwrap()
    ));

    let in_sort = BaseConfig::parse("views:\n  - name: T\n    type: table\n    sort:\n      - property: file.backlinks\n        direction: DESC\n").unwrap();
    assert!(view_references_backlinks(
        &in_sort,
        in_sort.views().first().unwrap()
    ));
}

#[test]
fn query_session_serves_continuous_windows_beyond_200_rows() {
    let mut vault = Vault::new();
    vault.begin_note_batch();
    for i in 0..650 {
        vault.add_note(
            &format!("notes/n-{i:04}.md"),
            &format!("---\nidx: {i}\n---\n# Note {i}"),
        );
    }
    vault.end_note_batch();

    let source = "views:\n  - name: Cards\n    type: cards\n    order: [file.name, idx]\n";
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();

    let full = session.window(0, 650).unwrap();
    assert_eq!(full.total, 650);
    assert_eq!(full.available, 650);
    assert_eq!(full.shown, 650);
    assert_eq!(full.rows.len(), 650);
    assert!(!full.has_more);

    let mid = session.window(250, 120).unwrap();
    assert_eq!(mid.total, 650);
    assert_eq!(mid.shown, 120);
    assert_eq!(mid.offset, Some(250));
    assert_eq!(mid.rows[0].path, "notes/n-0250.md");
    assert_eq!(mid.rows[119].path, "notes/n-0369.md");
    assert!(mid.has_more);
}

#[test]
fn query_session_updates_single_file_delta_and_search_incrementally() {
    let mut vault = vault();
    let source = "views:\n  - name: Cards\n    type: cards\n    order: [file.name, status]\n";
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    assert_eq!(session.last_rebuilt_count(), 3);

    // Search change only: 0 rows rebuilt.
    session
        .sync_with_vault(&vault, source, None, None, Some("done"))
        .unwrap();
    assert_eq!(session.last_rebuilt_count(), 0);
    let searched = session.window(0, 50).unwrap();
    assert_eq!(searched.total, 1);
    assert_eq!(searched.rows[0].path, "notes/alpha.md");

    // Clear search, then edit one note in Vault: only 1 row rebuilt.
    vault.add_note("notes/beta.md", "---\nstatus: done\n---\n# Beta");
    session
        .sync_with_vault(&vault, source, None, None, None)
        .unwrap();
    assert_eq!(session.last_rebuilt_count(), 1);

    session
        .sync_with_vault(&vault, source, None, None, Some("done"))
        .unwrap();
    let after_edit = session.window(0, 50).unwrap();
    assert_eq!(after_edit.total, 2);

    // Explicit 1-file delta on delete.
    vault.remove_note("notes/alpha.md");
    session.apply_file_delta(&vault, "notes/alpha.md").unwrap();
    let after_delete = session.window(0, 50).unwrap();
    assert_eq!(after_delete.total, 1);
    assert_eq!(after_delete.rows[0].path, "notes/beta.md");
}

#[test]
fn query_session_window_evaluates_formulas_and_searches_them() {
    let vault = vault();
    let source = "formulas:\n  score: rating * 2\n  label: if(rating >= 3, \"high-priority\", \"low\")\nviews:\n  - name: Cards\n    type: cards\n    order: [file.name, formula.score, formula.label]\n";
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    let res = session.window(0, 50).unwrap();
    let alpha = res
        .rows
        .iter()
        .find(|r| r.path == "notes/alpha.md")
        .expect("alpha row");
    assert_eq!(
        alpha.cells.get("formula.score"),
        Some(&TypedValue::Number { value: 6.0 })
    );
    assert_eq!(
        alpha.cells.get("formula.label"),
        Some(&TypedValue::Text {
            value: "high-priority".to_string().into()
        })
    );

    // Search matches computed formula output too.
    session
        .sync_with_vault(&vault, source, None, None, Some("high-priority"))
        .unwrap();
    let searched = session.window(0, 50).unwrap();
    assert_eq!(searched.total, 1);
    assert_eq!(searched.rows[0].path, "notes/alpha.md");
}

#[test]
fn same_count_tag_edit_refreshes_session_row() {
    // Regression (ADR-0140 §15): the old count fingerprint hashed only
    // tag/link *counts*, so swapping #work for #play (same count, no
    // frontmatter blob change) left the session row stale forever.
    let mut vault = Vault::new();
    vault.add_note("a.md", "#work\nbody");
    vault.add_note("b.md", "#other\nbody");
    let source =
        "views:\n  - name: Table\n    type: table\n    filters: 'tags.contains(\"work\")'\n";
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    assert_eq!(session.window(0, 50).unwrap().total, 1);

    vault.add_note("a.md", "#play\nbody");
    session
        .sync_with_vault(&vault, source, None, None, None)
        .unwrap();
    assert_eq!(
        session.last_rebuilt_count(),
        1,
        "exactly the edited note rebuilds"
    );
    assert_eq!(
        session.window(0, 50).unwrap().total,
        0,
        "a.md no longer carries #work after the same-count swap"
    );
}

#[test]
fn link_only_edit_delta_syncs_without_full_rebuild() {
    // Regression (ADR-0140 §15): any link_revision change used to
    // rebuild every row. Now the edited note rebuilds and only the
    // target whose backlink set changed refreshes in place.
    let mut vault = Vault::new();
    vault.add_note("target.md", "target body");
    vault.add_note("linker.md", "see [[target]]");
    vault.add_note("other.md", "prose");
    vault.add_note("third.md", "more prose");
    let source = "views:\n  - name: T\n    type: table\n    filters: 'file.backlinks'\n";
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    let before = session.window(0, 50).unwrap();
    assert_eq!(before.total, 1, "only target.md has a backlink");
    assert_eq!(before.rows[0].path, "target.md");

    vault.add_note("linker.md", "no links anymore");
    session
        .sync_with_vault(&vault, source, None, None, None)
        .unwrap();
    assert_eq!(
        session.last_rebuilt_count(),
        2,
        "linker rebuild + target backlink refresh; other/third untouched"
    );
    assert_eq!(
        session.window(0, 50).unwrap().total,
        0,
        "target.md lost its only backlink"
    );
}

#[test]
fn tasks_source_syncs_per_note_delta() {
    // Regression (ADR-0140 §51): the tasks source rebuilt every row on
    // any vault change. A one-note task edit now rebuilds one row.
    let mut vault = Vault::new();
    vault.add_note("a.md", "- [ ] One\n- [ ] Uno\n");
    vault.add_note("b.md", "- [ ] Two\n");
    vault.add_note("c.md", "prose without tasks\n");
    let source = "source: tasks\nviews:\n  - name: T\n    type: table\n";
    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    assert_eq!(session.window(0, 50).unwrap().total, 3);

    vault.add_note("b.md", "- [ ] Two changed\n");
    session
        .sync_with_vault(&vault, source, None, None, None)
        .unwrap();
    assert_eq!(
        session.last_rebuilt_count(),
        1,
        "only b.md's task row rebuilds"
    );
    let after = session.window(0, 50).unwrap();
    assert_eq!(after.total, 3);
    assert!(
        after
            .rows
            .iter()
            .any(|r| r.line_description.as_deref() == Some("Two changed")),
        "edited task text must show in the window"
    );

    // Explicit 1-file delta on the tasks source is per-note too.
    vault.add_note("a.md", "- [x] One\n- [ ] Uno\n");
    session.apply_file_delta(&vault, "a.md").unwrap();
    assert_eq!(session.last_rebuilt_count(), 2, "a.md's two task rows");
    assert_eq!(session.window(0, 50).unwrap().total, 3);
}

#[test]
fn files_catalog_marks_projected_inline_fields_origin_without_hiding_frontmatter_winners() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "# A\nInlineOnly:: value\nAuthor Name:: Ada\n");
    vault.add_note("b.md", "---\nrating: 10\n---\n# B\nRating:: 5\n");
    let source = "views:\n  - name: T\n    type: table\n";

    let check = |result: &BaseResult| {
        let by_id = |id: &str| {
            result
                .properties
                .iter()
                .find(|property| property.id == id)
                .unwrap_or_else(|| panic!("missing property {id}"))
        };
        let inline_only = by_id("InlineOnly");
        assert_eq!(
            inline_only.origin,
            crate::catalog::PropertyOrigin::InlineField
        );
        assert!(inline_only.editable);
        assert_eq!(
            inline_only.group,
            crate::catalog::PropertyGroup::Frontmatter
        );
        let author = by_id("Author Name");
        assert_eq!(author.origin, crate::catalog::PropertyOrigin::InlineField);
        assert!(author.editable);
        let alias = by_id("author-name");
        assert_eq!(alias.origin, crate::catalog::PropertyOrigin::InlineField);
        assert!(alias.editable);
        // The frontmatter `rating` descriptor is the visible winner on b.md;
        // its raw inline `Rating` counterpart is tracked under its own key.
        let rating = by_id("rating");
        assert_eq!(rating.origin, crate::catalog::PropertyOrigin::Frontmatter);
        assert!(rating.editable);
    };

    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    check(&result);

    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    let window = session.window(0, 50).unwrap();
    check(&window);
}

#[test]
fn tasks_catalog_exposes_editable_inline_task_fields_and_projection_winner() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/tasks.md",
        "---\nproject: page\ntasks.total: 99\n---\n# T\n\n- [ ] Ship 📅 2026-01-01 [due:: 2026-12-25] [project:: task] [Author Name:: Ada] [tag:: a] [tag:: b]\n",
    );
    let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    order:\n      - description\n      - project\n      - due\n      - Author Name\n      - tag\n";

    let check = |result: &BaseResult| {
        assert_eq!(result.rows.len(), 1);
        let row = &result.rows[0];
        assert_eq!(
            row.cells.get("due"),
            Some(&TypedValue::Date {
                value: "2026-12-25".to_string().into()
            })
        );
        assert_eq!(
            row.cells.get("project"),
            Some(&TypedValue::Text {
                value: "task".to_string().into()
            })
        );
        assert_eq!(
            row.cells.get("Author Name"),
            Some(&TypedValue::Text {
                value: "Ada".to_string().into()
            })
        );
        assert_eq!(
            row.cells.get("tag"),
            Some(&TypedValue::List {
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

        let by_id = |id: &str| {
            result
                .properties
                .iter()
                .find(|property| property.id == id)
                .unwrap_or_else(|| panic!("missing property {id}"))
        };
        for id in ["project", "Author Name", "tag"] {
            let descriptor = by_id(id);
            assert_eq!(
                descriptor.origin,
                crate::catalog::PropertyOrigin::InlineTask,
                "{id}"
            );
            assert!(descriptor.editable, "{id}");
            assert_eq!(
                descriptor.group,
                crate::catalog::PropertyGroup::Task,
                "{id}"
            );
        }
        // Signifier-derived field descriptors stay builtin; inline values
        // still win in projection and routing.
        let due = by_id("due");
        assert_eq!(due.origin, crate::catalog::PropertyOrigin::Builtin);
        assert!(due.editable);
        // Derived/internal properties remain read-only.
        assert!(!by_id("fullyCompleted").editable);
        assert!(!by_id("line").editable);
        assert!(!by_id("tasks.total").editable);
    };

    let result = run_base(&vault, source, None, None, 0, 50).unwrap();
    check(&result);

    let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
    let window = session.window(0, 50).unwrap();
    check(&window);
}

#[test]
fn descendant_tag_self_links_and_unresolved_suffix_links_work_with_pushdown() {
    let mut vault = Vault::new();
    vault.add_note(
        "both.md",
        "---\ntags:\n  - proj\n  - proj/sub\n---\n[[both]] [[missing/Target]]\n",
    );
    vault.add_note("existing/Target.md", "---\nother_prop: keep\n---\nbody\n");

    // Strict descendant tag `#proj/` must include note carrying both `#proj` and `#proj/sub`.
    let desc_source =
        "filters:\n  and:\n    - 'file.hasTag(\"proj/\")'\nviews:\n  - name: T\n    type: table\n";
    let desc = run_base(&vault, desc_source, None, None, 0, 50).unwrap();
    assert_eq!(desc.rows.len(), 1);
    assert_eq!(desc.rows[0].path, "both.md");

    // Self-link pushdown must preserve `both.md` linking to `[[both]]`.
    let self_link_source =
        "filters:\n  and:\n    - 'file.hasLink(\"both\")'\nviews:\n  - name: T\n    type: table\n";
    let self_res = run_base(&vault, self_link_source, None, None, 0, 50).unwrap();
    assert_eq!(self_res.rows.len(), 1);
    assert_eq!(self_res.rows[0].path, "both.md");

    // Unresolved suffix link `[[missing/Target]]` must still match `file.hasLink("Target")`.
    let suffix_source = "filters:\n  and:\n    - 'file.hasLink(\"Target\")'\nviews:\n  - name: T\n    type: table\n";
    let suffix_res = run_base(&vault, suffix_source, None, None, 0, 50).unwrap();
    assert_eq!(suffix_res.rows.len(), 1);
    assert_eq!(suffix_res.rows[0].path, "both.md");

    // Filtered session delta removal must preserve vault-wide properties on non-candidate notes.
    let mut session = BaseQuerySession::new(&vault, desc_source, None, None, None).unwrap();
    let before = session.window(0, 50).unwrap();
    assert!(before.properties.iter().any(|p| p.id == "other_prop"));
    vault.remove_note("both.md");
    session.apply_file_delta(&vault, "both.md").unwrap();
    let after = session.window(0, 50).unwrap();
    assert!(
        after.properties.iter().any(|p| p.id == "other_prop"),
        "vault-wide properties outside pushed-down filter must survive delta removal"
    );

    // Adding a new frontmatter property to an excluded note updates vault_props via O(1) delta.
    vault.add_note(
        "existing/Target.md",
        "---\nother_prop: keep\nnewly_added_prop: fresh\n---\nbody\n",
    );
    session
        .apply_file_delta(&vault, "existing/Target.md")
        .unwrap();
    let after_excluded = session.window(0, 50).unwrap();
    assert!(
        after_excluded
            .properties
            .iter()
            .any(|p| p.id == "newly_added_prop"),
        "excluded note delta must still expose newly added frontmatter property"
    );
}
