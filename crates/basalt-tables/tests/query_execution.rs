use basalt_tables::{execute_query, QueryResult};
use basalt_types::TypedValue;
use basalt_vault::Vault;

fn vault_with_docs() -> Vault {
    let mut vault = Vault::new();
    vault.add_note("notes/alpha.md", "# Alpha\n\nTags: #work\n");
    vault.add_note("notes/beta.md", "# Beta\n\nTags: #personal\n");
    vault.add_note("other/gamma.md", "# Gamma\n\nTags: #work\n");
    vault
}

fn assert_total(result: &QueryResult, expected: usize) {
    assert_eq!(result.total, expected, "total mismatch");
}

#[test]
fn table_query_returns_all_pages_and_columns() {
    let vault = vault_with_docs();
    let result = execute_query(&vault, "TABLE file.name FROM #work").unwrap();
    assert_total(&result, 2);
    assert_eq!(result.rows.len(), 2);
    let names: Vec<&str> = result
        .rows
        .iter()
        .map(|r| match &r[0] {
            TypedValue::Text { value } => value.as_str(),
            _ => "",
        })
        .collect();
    assert!(names.contains(&"alpha"));
    assert!(names.contains(&"gamma"));
}

#[test]
fn list_query_returns_file_links() {
    let vault = vault_with_docs();
    let result = execute_query(&vault, "LIST FROM #work").unwrap();
    assert_total(&result, 2);
    assert_eq!(result.columns[0].name, "File");
    let links: Vec<&TypedValue> = result.rows.iter().map(|r| &r[0]).collect();
    assert!(links.iter().all(|v| matches!(v, TypedValue::Link { .. })));
}

#[test]
fn limit_clause_truncates_rows_but_keeps_total() {
    let vault = vault_with_docs();
    let result = execute_query(&vault, "LIST LIMIT 1").unwrap();
    assert_total(&result, 3);
    assert_eq!(result.rows.len(), 1);
}

#[test]
fn sort_orders_by_field() {
    let vault = vault_with_docs();
    let asc = execute_query(&vault, "TABLE file.name FROM #work SORT file.name ASC").unwrap();
    let names: Vec<&str> = asc
        .rows
        .iter()
        .map(|r| match &r[0] {
            TypedValue::Text { value } => value.as_str(),
            _ => "",
        })
        .collect();
    assert_eq!(names, vec!["alpha", "gamma"]);
}

#[test]
fn sort_without_direction_then_limit_executes() {
    let mut vault = Vault::new();
    vault.add_note("notes/alpha.md", "# Alpha\n\n#work\n");
    vault.add_note("notes/beta.md", "# Beta\n\n#work\n");

    let result =
        execute_query(&vault, "TABLE file.name FROM #work SORT file.name LIMIT 1").unwrap();
    assert_eq!(result.rows.len(), 1);
    assert_eq!(
        result.rows[0][0],
        TypedValue::Text {
            value: "alpha".into()
        }
    );
}

#[test]
fn where_contains_filters_pages() {
    let vault = vault_with_docs();
    let result = execute_query(
        &vault,
        r#"TABLE file.name WHERE contains(file.name, "alpha")"#,
    )
    .unwrap();
    assert_total(&result, 1);
    assert_eq!(result.rows.len(), 1);
    match &result.rows[0][0] {
        TypedValue::Text { value } => assert_eq!(value, "alpha"),
        other => panic!("expected Text, got {:?}", other),
    }
}
#[test]
fn malformed_query_returns_error() {
    let vault = vault_with_docs();
    assert!(execute_query(&vault, "NOT A VALID QUERY").is_err());
}
fn vault_with_frontmatter() -> Vault {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/a.md",
        "---\nstatus: todo\npriority: 2\ncomplete: true\n---\n# A\n\nTags: #work\n",
    );
    vault.add_note(
        "notes/b.md",
        "---\nstatus: todo\npriority: 4\ncomplete: false\n---\n# B\n\nTags: #work\n",
    );
    vault.add_note(
        "notes/c.md",
        "---\nstatus: done\npriority: 1\ncomplete: true\n---\n# C\n\nTags: #work\n",
    );
    vault
}

#[test]
fn leading_where_filters_by_interned_frontmatter_key_before_projection() {
    let vault = vault_with_frontmatter();
    let result = execute_query(&vault, "TABLE priority WHERE status = \"done\"").unwrap();

    assert_total(&result, 1);
    assert_eq!(result.rows.len(), 1);
    assert_eq!(result.rows[0][0], TypedValue::Number { value: 1.0 });
}

fn row_label(v: &TypedValue) -> &str {
    match v {
        TypedValue::Text { value } => value.as_str(),
        TypedValue::Link { name, .. } => name.as_str(),
        _ => "",
    }
}

fn rows_names(result: &QueryResult) -> Vec<&str> {
    result.rows.iter().map(|r| row_label(&r[0])).collect()
}

#[test]
fn unsorted_query_returns_path_order() {
    let mut vault = Vault::new();
    vault.add_note("other/b.md", "# B\n\n#work\n");
    vault.add_note("notes/c.md", "# C\n\n#work\n");
    vault.add_note("notes/a.md", "# A\n\n#work\n");

    let result = execute_query(&vault, "TABLE file.name FROM #work").unwrap();
    assert_eq!(rows_names(&result), vec!["a", "c", "b"]);
}

#[test]
fn sort_ties_break_by_path() {
    let mut vault = Vault::new();
    vault.add_note("other/b.md", "---\npriority: 1\n---\n# B\n");
    vault.add_note("notes/c.md", "---\npriority: 1\n---\n# C\n");
    vault.add_note("notes/a.md", "---\npriority: 1\n---\n# A\n");

    let sorted = execute_query(&vault, "TABLE file.name SORT priority ASC").unwrap();
    assert_eq!(rows_names(&sorted), vec!["a", "c", "b"]);
    let top_two = execute_query(&vault, "TABLE file.name SORT priority ASC LIMIT 2").unwrap();
    assert_eq!(rows_names(&top_two), vec!["a", "c"]);
}

#[test]
fn unsorted_group_query_is_deterministic() {
    let mut vault = Vault::new();
    vault.add_note("other/z.md", "---\npriority: 2\n---\n# Z\n");
    vault.add_note("notes/a.md", "---\npriority: 1\n---\n# A\n");

    let result = execute_query(&vault, "TABLE priority, count(rows) GROUP BY priority").unwrap();
    assert_eq!(result.rows[0][0], TypedValue::Number { value: 1.0 });
    assert_eq!(result.rows[1][0], TypedValue::Number { value: 2.0 });
}
#[test]
fn group_by_count_rows() {
    let vault = vault_with_frontmatter();
    let result = execute_query(
        &vault,
        "TABLE status, count(rows) FROM #work GROUP BY status",
    )
    .unwrap();
    assert_total(&result, 2);
    assert_eq!(result.rows.len(), 2);
    // todo (a, b) -> 2, done (c) -> 1, in either group order.
    let counts: Vec<f64> = result
        .rows
        .iter()
        .map(|r| match &r[1] {
            TypedValue::Number { value } => *value,
            other => panic!("expected number, got {:?}", other),
        })
        .collect();
    assert!(counts.contains(&2.0));
    assert!(counts.contains(&1.0));
}

#[test]
fn group_by_count_field_counts_non_null() {
    // `complete` is absent on d, so it is not counted.
    let mut vault = vault_with_frontmatter();
    vault.add_note("notes/d.md", "---\nstatus: todo\n---\n# D\n\nTags: #work\n");
    let result = execute_query(
        &vault,
        r#"TABLE status, count(rows.complete) FROM #work GROUP BY status"#,
    )
    .unwrap();
    assert_total(&result, 2);
    // todo: a(true), b(false), d(missing) -> 2 non-null; done: c -> 1.
    let counts: Vec<f64> = result
        .rows
        .iter()
        .map(|r| match &r[1] {
            TypedValue::Number { value } => *value,
            other => panic!("expected number, got {:?}", other),
        })
        .collect();
    assert!(counts.contains(&2.0));
    assert!(counts.contains(&1.0));
}

#[test]
fn group_by_bare_and_rows_prefixed_fields_agree() {
    let vault = vault_with_frontmatter();
    let bare = execute_query(
        &vault,
        "TABLE status, count(complete) FROM #work GROUP BY status",
    )
    .unwrap();
    let rows_prefixed = execute_query(
        &vault,
        "TABLE status, count(rows.complete) FROM #work GROUP BY status",
    )
    .unwrap();
    assert_eq!(bare.rows[0][1], rows_prefixed.rows[0][1]);
    assert_eq!(bare.rows[1][1], rows_prefixed.rows[1][1]);
}

#[test]
fn group_by_sum_avg_min_max() {
    let vault = vault_with_frontmatter();
    let result = execute_query(
            &vault,
            r#"TABLE status, sum(rows.priority) AS "sum", avg(rows.priority) AS "avg", min(rows.priority) AS "min", max(rows.priority) AS "max" FROM #work GROUP BY status"#,
        )
        .unwrap();
    let todo = result
        .rows
        .iter()
        .find(|r| {
            r[0] == TypedValue::Text {
                value: "todo".into(),
            }
        })
        .unwrap();
    let done = result
        .rows
        .iter()
        .find(|r| {
            r[0] == TypedValue::Text {
                value: "done".into(),
            }
        })
        .unwrap();
    // todo: priorities 2, 4 -> sum 6, avg 3, min 2, max 4
    assert_eq!(todo[1], TypedValue::Number { value: 6.0 });
    assert_eq!(todo[2], TypedValue::Number { value: 3.0 });
    assert_eq!(todo[3], TypedValue::Number { value: 2.0 });
    assert_eq!(todo[4], TypedValue::Number { value: 4.0 });
    // done: priority 1
    assert_eq!(done[1], TypedValue::Number { value: 1.0 });
    assert_eq!(done[2], TypedValue::Number { value: 1.0 });
}

#[test]
fn group_by_then_sort_orders_by_group_key() {
    let vault = vault_with_frontmatter();
    let result = execute_query(
        &vault,
        "TABLE status, count(rows) FROM #work GROUP BY status SORT key DESC",
    )
    .unwrap();
    // Alphabetically "todo" > "done", so DESC sorts todo first.
    assert_eq!(
        result.rows[0][0],
        TypedValue::Text {
            value: "todo".into()
        }
    );
    assert_eq!(
        result.rows[1][0],
        TypedValue::Text {
            value: "done".into()
        }
    );
}
#[test]
fn commands_execute_in_written_order() {
    let vault = vault_with_docs();
    // LIMIT 2 runs first — takes 2 of 3 pages in non-deterministic
    // iteration order, then DESC sort orders them.  The exact pair
    // depends on HashMap iteration order, so we only assert the count
    // and that the pair is in DESC order.
    let limited_first = execute_query(&vault, "LIST LIMIT 2 SORT file.name DESC").unwrap();
    assert_total(&limited_first, 3);
    assert_eq!(limited_first.rows.len(), 2);
    let names = rows_names(&limited_first);
    assert!(names.len() == 2);
    assert!(names[0] >= names[1], "expected DESC order, got {:?}", names);

    // Control: sort first, then limit — deterministic regardless of
    // input iteration order (SORT processes all rows).
    let sorted_first = execute_query(&vault, "LIST SORT file.name DESC LIMIT 2").unwrap();
    assert_eq!(rows_names(&sorted_first), vec!["gamma", "beta"]);
}

#[test]
fn where_bare_checkbox_filters_by_truthiness() {
    let vault = vault_with_frontmatter();
    let result = execute_query(&vault, "TABLE file.name WHERE complete").unwrap();
    assert_total(&result, 2);
    let names = rows_names(&result);
    assert!(names.contains(&"a"));
    assert!(names.contains(&"c"));
}

#[test]
fn aggregate_without_group_by_uses_empty_rows() {
    // `rows` only exists inside a group; outside one it is null and
    // `count`/`length` of null is 0 (DataView `length(null) == 0`).
    let vault = vault_with_frontmatter();
    let result = execute_query(&vault, "TABLE count(rows) FROM #work").unwrap();
    assert_eq!(result.rows[0][0], TypedValue::Number { value: 0.0 });
}

#[test]
fn group_by_iso_date() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/a.md",
        "---\ndue: 2024-01-15\n---\n# A\n\nTags: #work\n",
    );
    vault.add_note(
        "notes/b.md",
        "---\ndue: 2024-01-15\n---\n# B\n\nTags: #work\n",
    );
    vault.add_note(
        "notes/c.md",
        "---\ndue: 2024-03-01\n---\n# C\n\nTags: #work\n",
    );
    let result = execute_query(&vault, "TABLE due, count(rows) FROM #work GROUP BY due").unwrap();
    assert_total(&result, 2);
    let counts: Vec<f64> = result
        .rows
        .iter()
        .map(|r| match &r[1] {
            TypedValue::Number { value } => *value,
            other => panic!("expected number, got {:?}", other),
        })
        .collect();
    assert!(counts.contains(&2.0));
    assert!(counts.contains(&1.0));
    // Both columns resolve to date-typed values.
    assert!(result
        .rows
        .iter()
        .all(|r| matches!(r[0], TypedValue::Date { .. })));
}

#[test]
fn sort_by_iso_date_ascending() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/a.md",
        "---\ndue: 2024-03-01\n---\n# A\n\nTags: #work\n",
    );
    vault.add_note(
        "notes/b.md",
        "---\ndue: 2024-01-15\n---\n# B\n\nTags: #work\n",
    );
    let result = execute_query(&vault, "TABLE file.name FROM #work SORT due ASC").unwrap();
    assert_eq!(rows_names(&result), vec!["b", "a"]);
}

#[test]
fn flatten_scalar_injects_computed_field() {
    let vault = vault_with_frontmatter();
    let result = execute_query(
        &vault,
        "TABLE score FROM #work FLATTEN priority AS \"score\"",
    )
    .unwrap();
    assert_total(&result, 3);
    assert_eq!(result.rows.len(), 3);
    let scores: Vec<f64> = result
        .rows
        .iter()
        .map(|r| match &r[0] {
            TypedValue::Number { value } => *value,
            other => panic!("expected number, got {:?}", other),
        })
        .collect();
    assert!(scores.contains(&2.0));
    assert!(scores.contains(&4.0));
    assert!(scores.contains(&1.0));
}

#[test]
fn flatten_field_usable_in_later_where() {
    let vault = vault_with_frontmatter();
    let result = execute_query(
        &vault,
        r#"TABLE file.name FROM #work FLATTEN priority AS "score" WHERE score > 2"#,
    )
    .unwrap();
    assert_total(&result, 1);
    assert_eq!(rows_names(&result), vec!["b"]); // priority 4
}

#[test]
fn flatten_field_groupable() {
    let vault = vault_with_frontmatter();
    let result = execute_query(
        &vault,
        r#"TABLE score, count(rows) FROM #work FLATTEN priority AS "score" GROUP BY score"#,
    )
    .unwrap();
    // three distinct priority values -> three groups of one.
    assert_total(&result, 3);
    assert!(result
        .rows
        .iter()
        .all(|r| matches!(r[1], TypedValue::Number { value: 1.0 })));
}

fn vault_with_array_frontmatter() -> Vault {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/a.md",
        "---\nlabels: [rust, nom]\n---\n# A\n\nTags: #work\n",
    );
    vault.add_note(
        "notes/b.md",
        "---\nlabels: [nom]\n---\n# B\n\nTags: #work\n",
    );
    vault
}

#[test]
fn flatten_list_splits_into_rows() {
    let vault = vault_with_array_frontmatter();
    let result =
        execute_query(&vault, "TABLE label FROM #work FLATTEN labels AS \"label\"").unwrap();

    // a: [rust, nom] -> 2 rows, b: [nom] -> 1 row = 3 total.
    assert_total(&result, 3);
    assert_eq!(result.rows.len(), 3);
    let mut labels: Vec<&str> = result
        .rows
        .iter()
        .map(|r| match &r[0] {
            TypedValue::Text { value } => value.as_str(),
            other => panic!("expected text, got {:?}", other),
        })
        .collect();
    labels.sort();
    assert_eq!(labels, vec!["nom", "nom", "rust"]);
}

#[test]
fn flatten_empty_list_yields_no_rows() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/empty.md",
        "---\nlabels: []\n---\n# Empty\n\nTags: #work\n",
    );
    let result = execute_query(
        &vault,
        "TABLE file.name, label FROM #work FLATTEN labels AS \"label\"",
    )
    .unwrap();
    // DataView flattening an empty array yields zero rows.
    assert_eq!(result.rows.len(), 0);
}

#[test]
fn flatten_list_then_group_by_count() {
    let vault = vault_with_array_frontmatter();
    let result = execute_query(
        &vault,
        "TABLE label, count(rows) FROM #work FLATTEN labels AS \"label\" GROUP BY label",
    )
    .unwrap();
    // rust: 1 (from a), nom: 2 (from a + b).
    assert_total(&result, 2);
    let nom_row = result
        .rows
        .iter()
        .find(|r| {
            r[0] == TypedValue::Text {
                value: "nom".into(),
            }
        })
        .unwrap();
    let rust_row = result
        .rows
        .iter()
        .find(|r| {
            r[0] == TypedValue::Text {
                value: "rust".into(),
            }
        })
        .unwrap();
    assert_eq!(nom_row[1], TypedValue::Number { value: 2.0 });
    assert_eq!(rust_row[1], TypedValue::Number { value: 1.0 });
}

#[test]
fn length_of_list_returns_count() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/multi.md",
        "---\nlabels: [rust, nom, tokio]\n---\nMulti\n\nTags: #work\n",
    );
    vault.add_note(
        "notes/single.md",
        "---\nlabels: [rust]\n---\nSingle\n\nTags: #work\n",
    );
    // FLATTEN splits lists, then GROUP BY file.name counts elements per file.
    let result = execute_query(
        &vault,
        "TABLE file.name, count(rows) FROM #work FLATTEN labels AS \"label\" GROUP BY file.name",
    )
    .unwrap();
    // multi has 3 labels, single has 1.
    assert_total(&result, 2);
    let multi_row = result
        .rows
        .iter()
        .find(|r| matches!(&r[0], TypedValue::Text { value } if value == "multi"))
        .unwrap();
    let single_row = result
        .rows
        .iter()
        .find(|r| matches!(&r[0], TypedValue::Text { value } if value == "single"))
        .unwrap();
    assert_eq!(multi_row[1], TypedValue::Number { value: 3.0 });
    assert_eq!(single_row[1], TypedValue::Number { value: 1.0 });
}

#[test]
fn contains_list_matches_element() {
    let vault = vault_with_array_frontmatter();
    // WHERE contains(labels, "rust") filters to only docs with "rust" in labels.
    let result = execute_query(
        &vault,
        "TABLE file.name FROM #work WHERE contains(labels, \"rust\")",
    )
    .unwrap();
    // Only doc "a" has rust in labels.
    assert_total(&result, 1);
    assert_eq!(result.rows.len(), 1);
}

#[test]
fn where_length_filters_list() {
    let vault = vault_with_array_frontmatter();
    // WHERE length(labels) > 1 filters to only docs with >1 label.
    // a: [rust, nom] -> length 2 -> included. b: [nom] -> length 1 -> excluded.
    let result = execute_query(
        &vault,
        "TABLE file.name FROM #work WHERE length(labels) > 1",
    )
    .unwrap();
    assert_eq!(result.rows.len(), 1);
    assert_eq!(result.rows[0][0], TypedValue::Text { value: "a".into() });
}

#[test]
fn where_compound_and_or_not_execution() {
    let vault = vault_with_frontmatter();
    // notes/a: status todo, priority 2
    // notes/b: status todo, priority 4
    // notes/c: status done, priority 1
    let result = execute_query(
        &vault,
        "TABLE file.name WHERE priority > 1 AND status = \"todo\"",
    )
    .unwrap();
    assert_eq!(result.rows.len(), 2);

    let result_or =
        execute_query(&vault, "TABLE file.name WHERE priority = 1 OR priority = 4").unwrap();
    assert_eq!(result_or.rows.len(), 2);

    let result_not = execute_query(
        &vault,
        "TABLE file.name WHERE NOT status = \"todo\" AND priority = 1",
    )
    .unwrap();
    assert_eq!(result_not.rows.len(), 1);
    assert_eq!(
        result_not.rows[0][0],
        TypedValue::Text { value: "c".into() }
    );
}

#[test]
fn flatten_unroll_tags_where_not_empty_string() {
    let mut vault = Vault::new();
    vault.add_note("notes/tagged.md", "# Tagged\n\n#algorithms #rust");
    vault.add_note("notes/untagged.md", "# Untagged\n\nPlain text without tags");

    let result = execute_query(
        &vault,
        "TABLE file.name, tag FLATTEN file.tags AS \"tag\" WHERE tag != \"\" LIMIT 5",
    )
    .unwrap();

    // The note without tags produces tag = "" which is filtered out by `tag != ""`
    // The note with tags produces 2 rows
    assert_eq!(result.rows.len(), 2);
}

#[test]
fn group_by_sort_expression_count_rows_desc() {
    let mut vault = Vault::new();
    vault.add_note("DSA/a.md", "# A");
    vault.add_note("DSA/b.md", "# B");
    vault.add_note("DSA/c.md", "# C");
    vault.add_note("Daily/today.md", "# Today");

    let result = execute_query(
        &vault,
        "TABLE file.folder, count(rows) GROUP BY file.folder SORT count(rows) DESC LIMIT 5",
    )
    .unwrap();

    assert_eq!(result.rows.len(), 2);
    // DSA has 3 notes, Daily has 1 note. DESC sort puts DSA first.
    assert_eq!(
        result.rows[0][0],
        TypedValue::Text {
            value: "DSA".into()
        }
    );
    assert_eq!(result.rows[0][1], TypedValue::Number { value: 3.0 });
    assert_eq!(
        result.rows[1][0],
        TypedValue::Text {
            value: "Daily".into()
        }
    );
    assert_eq!(result.rows[1][1], TypedValue::Number { value: 1.0 });
}

#[test]
fn vault_relative_paths_and_folder_matching() {
    let mut vault = Vault::new();
    vault.add_note("DSA/Binary Search.md", "# Binary Search\n\n#leetcode");
    vault.add_note("DSA/Graph BFS.md", "# Graph BFS\n\n#leetcode");
    vault.add_note("Daily/2026-10-01.md", "# Daily note");

    let res_from = execute_query(&vault, "TABLE file.name, file.folder FROM \"DSA\"").unwrap();
    assert_eq!(res_from.rows.len(), 2);
    assert_eq!(
        res_from.rows[0][1],
        TypedValue::Text {
            value: "DSA".into()
        }
    );

    let res_where = execute_query(&vault, "TABLE file.name WHERE file.folder = \"DSA\"").unwrap();
    assert_eq!(res_where.rows.len(), 2);
}

#[test]
fn multi_column_sort_execution() {
    let mut vault = Vault::new();
    vault.add_note(
        "tasks/t1.md",
        "---\ncategory: backend\npriority: 1\n---\n# Task 1",
    );
    vault.add_note(
        "tasks/t2.md",
        "---\ncategory: backend\npriority: 3\n---\n# Task 2",
    );
    vault.add_note(
        "tasks/t3.md",
        "---\ncategory: frontend\npriority: 2\n---\n# Task 3",
    );

    // Primary sort: category ASC ("backend", "backend", "frontend")
    // Secondary sort: priority DESC (Task 2 with priority 3 before Task 1 with priority 1)
    let res = execute_query(
        &vault,
        "TABLE file.name, category, priority SORT category ASC, priority DESC",
    )
    .unwrap();

    assert_eq!(res.rows.len(), 3);
    assert_eq!(res.rows[0][0], TypedValue::Text { value: "t2".into() });
    assert_eq!(res.rows[1][0], TypedValue::Text { value: "t1".into() });
    assert_eq!(res.rows[2][0], TypedValue::Text { value: "t3".into() });
}

#[test]
fn table_without_id_execution() {
    let mut vault = Vault::new();
    vault.add_note("tasks/t1.md", "---\nscore: 95\n---\n# Note 1");

    let res = execute_query(&vault, "TABLE WITHOUT ID score AS \"Score\"").unwrap();

    assert_eq!(res.columns.len(), 1);
    assert_eq!(res.columns[0].name, "Score");
    assert_eq!(res.rows.len(), 1);
    assert_eq!(res.rows[0][0], TypedValue::Number { value: 95.0 });
}

#[test]
fn where_in_operator_execution() {
    let mut vault = Vault::new();
    vault.add_note("tasks/t1.md", "---\nstatus: todo\n---\n# Task 1");
    vault.add_note("tasks/t2.md", "---\nstatus: in_progress\n---\n# Task 2");
    vault.add_note("tasks/t3.md", "---\nstatus: archived\n---\n# Task 3");

    let res = execute_query(
        &vault,
        "TABLE file.name, status WHERE status in [\"todo\", \"in_progress\"] SORT file.name ASC",
    )
    .unwrap();

    assert_eq!(res.rows.len(), 2);
    assert_eq!(res.rows[0][0], TypedValue::Text { value: "t1".into() });
    assert_eq!(res.rows[1][0], TypedValue::Text { value: "t2".into() });
}

#[test]
fn inline_fields_queryable_and_frontmatter_wins_on_collision() {
    let mut vault = Vault::new();
    vault.add_note(
        "books/dune.md",
        "---\nrating: 10\n---\n# Dune\nRating:: 5\nAuthor Name:: Frank Herbert\n[genre:: sci-fi]\n(mood:: epic)\n",
    );
    vault.add_note(
        "books/foundation.md",
        "# Foundation\nRating:: 4\nAuthor Name:: Isaac Asimov\nTag:: classic\nTag:: galactic\n",
    );

    let res = execute_query(
        &vault,
        "TABLE WITHOUT ID file.name, rating, author-name WHERE rating >= 4 SORT rating DESC",
    )
    .unwrap();
    assert_eq!(res.rows.len(), 2);
    assert_eq!(
        res.rows[0][0],
        TypedValue::Text {
            value: "dune".into()
        }
    );
    assert_eq!(res.rows[0][1], TypedValue::Number { value: 10.0 });
    assert_eq!(
        res.rows[0][2],
        TypedValue::Text {
            value: "Frank Herbert".into()
        }
    );
    assert_eq!(
        res.rows[1][0],
        TypedValue::Text {
            value: "foundation".into()
        }
    );
    assert_eq!(res.rows[1][1], TypedValue::Number { value: 4.0 });

    let multi = execute_query(
        &vault,
        "TABLE WITHOUT ID tag WHERE file.name = \"foundation\"",
    )
    .unwrap();
    assert_eq!(
        multi.rows[0][0],
        TypedValue::List {
            items: vec![
                TypedValue::Text {
                    value: "classic".into()
                },
                TypedValue::Text {
                    value: "galactic".into()
                },
            ]
        }
    );
}

#[test]
fn calendar_query_buckets_by_file_day_and_custom_date_expr() {
    let mut vault = Vault::new();
    vault.add_note("Daily/2026-10-13.md", "# Oct 13 A\n");
    vault.add_note("Daily/extra.md", "---\ndate: 2026-10-13\n---\n# Oct 13 B\n");
    vault.add_note("Daily/notes.md", "---\ndate: 2026-10-14\n---\n# Oct 14\n");
    vault.add_note("Daily/undated.md", "# No date\n");

    let res = execute_query(&vault, "CALENDAR file.day FROM \"Daily\"").unwrap();
    assert_eq!(res.columns.len(), 2);
    assert_eq!(res.columns[0].name, "day");
    assert_eq!(res.columns[1].name, "count");
    assert_eq!(res.rows.len(), 2);
    assert_eq!(
        res.rows[0],
        vec![
            TypedValue::Date {
                value: "2026-10-13".into()
            },
            TypedValue::Number { value: 2.0 },
        ]
    );
    assert_eq!(
        res.rows[1],
        vec![
            TypedValue::Date {
                value: "2026-10-14".into()
            },
            TypedValue::Number { value: 1.0 },
        ]
    );
}

#[test]
fn list_format_renders_field_column() {
    let vault = vault_with_docs();
    let result = execute_query(&vault, "LIST file.name FROM #work").unwrap();
    assert_eq!(result.columns.len(), 2);
    assert_eq!(result.columns[0].name, "File");
    assert_eq!(result.columns[1].name, "file.name");
    assert_eq!(result.rows.len(), 2);
    assert!(result
        .rows
        .iter()
        .all(|row| matches!(row.get(1), Some(TypedValue::Text { .. }))));
}

#[test]
fn list_without_id_omits_file_column() {
    let vault = vault_with_docs();
    let result = execute_query(&vault, "LIST WITHOUT ID file.name FROM #work").unwrap();
    assert_eq!(result.columns.len(), 1);
    assert_eq!(result.columns[0].name, "file.name");

    let bare = execute_query(&vault, "LIST WITHOUT ID FROM #work").unwrap();
    assert_eq!(bare.columns.len(), 0);
}
