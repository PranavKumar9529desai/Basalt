//! Task row source for DQL `TASK` queries.
//!
//! DataView evaluates task queries with the same pipeline as page queries: it
//! copies each task and merges the page's serialized fields into it, then runs
//! WHERE / SORT / GROUP BY / FLATTEN over those rows. Basalt mirrors that shape
//! here by materializing one synthetic [`PageRow`] per task, so the shared
//! expression evaluator resolves task fields and page fields identically.

use std::collections::{BTreeMap, HashSet};

use basalt_types::{DecodedFrontmatterProperty, FileMetadata, TaskData, TypedValue};
use basalt_vault::Vault;

use crate::page_row::{
    build_page_row, matches_source_with, merge_inline_fields, OutgoingMap, PageRow, PageRowError,
};
use basalt_parser::canonical_inline_key;
use basalt_parser::query::SourceFilter;

/// Keys owned by the task object. Page frontmatter never shadows these —
/// DataView merges page data only into keys the task copy does not already
/// have.
pub(crate) const TASK_KEYS: &[&str] = &[
    "text",
    "description",
    "task",
    "annotated",
    "status",
    "checked",
    "completed",
    "fullyCompleted",
    "priority",
    "line",
    "path",
    "section",
    "tags",
    "outlinks",
    "created",
    "due",
    "completion",
    "start",
    "scheduled",
    "recurrence",
    "id",
    "dependsOn",
];

/// Build one row per task across every note matching `source`.
pub fn build_task_rows(
    vault: &Vault,
    source: Option<&SourceFilter>,
    projected_frontmatter: Option<&HashSet<String>>,
    projected_ids: Option<&HashSet<u32>>,
    needs_tags: bool,
    needs_links: bool,
    outgoing: Option<&OutgoingMap>,
) -> Result<Vec<PageRow>, PageRowError> {
    let (rows, errors) = build_task_rows_collecting(
        vault,
        source,
        projected_frontmatter,
        projected_ids,
        needs_tags,
        needs_links,
        outgoing,
    );
    match errors.into_iter().next() {
        Some(error) => Err(error),
        None => Ok(rows),
    }
}

/// Like [`build_task_rows`] but isolates per-note failures: a note whose
/// page row cannot be built contributes one error and is skipped, so a
/// single corrupt note never empties a whole tasks result.
pub fn build_task_rows_collecting(
    vault: &Vault,
    source: Option<&SourceFilter>,
    projected_frontmatter: Option<&HashSet<String>>,
    projected_ids: Option<&HashSet<u32>>,
    needs_tags: bool,
    needs_links: bool,
    outgoing: Option<&OutgoingMap>,
) -> (Vec<PageRow>, Vec<PageRowError>) {
    let mut rows = Vec::new();
    let mut errors = Vec::new();
    for (_node_id, path, meta) in vault.notes() {
        match build_file_task_rows(
            vault,
            path,
            meta,
            source,
            projected_frontmatter,
            projected_ids,
            needs_tags,
            needs_links,
            outgoing,
        ) {
            Ok(file_rows) => rows.extend(file_rows),
            Err(error) => errors.push(error),
        }
    }
    (rows, errors)
}

/// Collect the task rows of one note only, without walking the rest of the
/// vault. Runs the exact per-file extraction [`build_task_rows_collecting`]
/// uses, so a single-path delta cannot drift from a full-vault build. A path
/// absent from the vault (deleted or never indexed) yields no rows.
pub fn collect_task_rows_for_path(
    vault: &Vault,
    path: &str,
    projected_frontmatter: Option<&HashSet<String>>,
    projected_ids: Option<&HashSet<u32>>,
    needs_tags: bool,
    needs_links: bool,
) -> Result<Vec<PageRow>, PageRowError> {
    match vault.metadata(path) {
        Some(meta) => build_file_task_rows(
            vault,
            path,
            meta,
            None,
            projected_frontmatter,
            projected_ids,
            needs_tags,
            needs_links,
            None,
        ),
        None => Ok(Vec::new()),
    }
}

/// The one place a note's tasks become rows: source matching, page-row build,
/// and one task row per task. Shared by full-vault and single-path collection.
#[allow(clippy::too_many_arguments)]
fn build_file_task_rows(
    vault: &Vault,
    path: &str,
    meta: &FileMetadata,
    source: Option<&SourceFilter>,
    projected_frontmatter: Option<&HashSet<String>>,
    projected_ids: Option<&HashSet<u32>>,
    needs_tags: bool,
    needs_links: bool,
    outgoing: Option<&OutgoingMap>,
) -> Result<Vec<PageRow>, PageRowError> {
    if meta.tasks.is_empty() {
        return Ok(Vec::new());
    }
    let folder = path.rfind('/').map(|i| &path[..i]).unwrap_or("");
    if source.is_some_and(|source| {
        !matches_source_with(
            Some(path),
            folder,
            &meta.tags,
            &meta.links,
            source,
            outgoing,
        )
    }) {
        return Ok(Vec::new());
    }
    let page = build_page_row(
        vault,
        path,
        meta,
        projected_frontmatter,
        projected_ids,
        needs_tags,
        needs_links,
        true,
    )?;
    Ok(meta
        .tasks
        .iter()
        .map(|task| task_row(vault, &page, meta, task, needs_tags, needs_links))
        .collect())
}

fn task_row(
    vault: &Vault,
    page: &PageRow,
    meta: &FileMetadata,
    task: &TaskData,
    needs_tags: bool,
    needs_links: bool,
) -> PageRow {
    let pool = vault.frontmatter_pool();
    let mut inline_properties: Vec<DecodedFrontmatterProperty> = Vec::new();
    let inline_field_keys = if !task.inline_fields().is_empty() {
        merge_inline_fields(&mut inline_properties, task.inline_fields(), None, pool)
    } else {
        HashSet::new()
    };
    let inline_property_keys: HashSet<String> = inline_properties
        .iter()
        .map(|property| property.key.clone())
        .collect();
    let inline_canonical_keys: HashSet<String> = task
        .inline_fields()
        .iter()
        .map(|(key, _)| canonical_inline_key(key))
        .collect();

    let mut fields = task_fields(task, &page.path);
    let mut task_keys: HashSet<String> = fields.iter().map(|(key, _)| key.clone()).collect();
    task_keys.extend(inline_property_keys.iter().cloned());
    // Task-line inline fields win over signifier-derived task fields.
    fields.retain(|(key, _)| !inline_property_keys.contains(key));

    // Page frontmatter for keys the task does not own, in page order.
    let mut frontmatter: Vec<DecodedFrontmatterProperty> = fields
        .into_iter()
        .map(|(key, value)| DecodedFrontmatterProperty {
            key_id: pool.get(&key),
            key,
            value,
        })
        .collect();
    for property in &page.frontmatter {
        if task_keys.contains(&property.key)
            || inline_canonical_keys.contains(&canonical_inline_key(&property.key))
        {
            continue;
        }
        frontmatter.push(property.clone());
    }
    // Inline fields on the task line are task-scoped and override both the
    // signifier-derived fields above and the containing note's frontmatter.
    frontmatter.extend(inline_properties);

    PageRow {
        path: page.path.clone(),
        tags: if needs_tags {
            basalt_types::to_string_vec(&meta.tags)
        } else {
            page.tags.clone()
        },
        links: if needs_links {
            basalt_types::to_string_vec(&meta.links)
        } else {
            page.links.clone()
        },
        frontmatter,
        inline_field_keys,
        size: page.size,
        mtime: page.mtime,
        ctime: page.ctime,
        embeds: page.embeds.clone(),
        backlinks: page.backlinks.clone(),
    }
}

fn task_fields(task: &TaskData, path: &str) -> Vec<(String, TypedValue)> {
    let mut fields = Vec::with_capacity(24);
    let mut push = |key: &str, value: TypedValue| fields.push((key.to_string(), value));

    push(
        "text",
        TypedValue::Text {
            value: task.description.clone(),
        },
    );
    // Basalt's pre-DataView DQL documented `description`; keep it as an alias.
    push(
        "description",
        TypedValue::Text {
            value: task.description.clone(),
        },
    );
    push("task", TypedValue::Checkbox { value: true });
    push(
        "annotated",
        TypedValue::Checkbox {
            value: !task.inline_fields().is_empty(),
        },
    );
    push(
        "status",
        TypedValue::Text {
            value: task.status.name().to_string(),
        },
    );
    push(
        "checked",
        TypedValue::Checkbox {
            value: task.checked(),
        },
    );
    push(
        "completed",
        TypedValue::Checkbox {
            value: task.completed(),
        },
    );
    push(
        "fullyCompleted",
        TypedValue::Checkbox {
            value: task.fully_completed(),
        },
    );
    push(
        "priority",
        TypedValue::Text {
            value: task.priority.name().to_string(),
        },
    );
    push(
        "line",
        TypedValue::Number {
            value: task.line as f64,
        },
    );
    push(
        "path",
        TypedValue::Text {
            value: path.to_string(),
        },
    );
    push("section", section_value(task, path));
    push(
        "tags",
        TypedValue::List {
            items: task
                .tags
                .iter()
                .map(|tag| TypedValue::Text {
                    value: if tag.starts_with('#') {
                        tag.to_string()
                    } else {
                        format!("#{tag}")
                    },
                })
                .collect(),
        },
    );
    push("outlinks", TypedValue::List { items: Vec::new() });
    // Inline fields on the task line override signifier-derived dates
    // (DataView reads `due`/`completion` from the field map first).
    let inline_keys: HashSet<&str> = task
        .inline_fields()
        .iter()
        .map(|(key, _)| key.as_str())
        .collect();
    push_date(&mut push, "created", task.created, &inline_keys);
    push_date(&mut push, "due", task.due, &inline_keys);
    push_date(&mut push, "completion", task.done, &inline_keys);
    push_date(&mut push, "start", task.start, &inline_keys);
    push_date(&mut push, "scheduled", task.scheduled, &inline_keys);
    if let Some(recurrence) = &task.recurrence {
        push(
            "recurrence",
            TypedValue::Text {
                value: recurrence.clone(),
            },
        );
    }
    if let Some(id) = &task.id {
        push("id", TypedValue::Text { value: id.clone() });
    }
    fields
}

fn push_date(
    push: &mut impl FnMut(&str, TypedValue),
    key: &str,
    date: Option<chrono::NaiveDate>,
    inline_keys: &HashSet<&str>,
) {
    if inline_keys.contains(key) {
        return;
    }
    if let Some(date) = date {
        push(
            key,
            TypedValue::Date {
                value: date.format("%Y-%m-%d").to_string(),
            },
        );
    }
}

/// DataView `section`: a link to the heading containing the task, or to the
/// file when the task has no heading. Encoded as an object so `meta(section)`
/// and `section.subpath` keep the header subpath (the wire `Link` variant has
/// no subpath field).
fn section_value(task: &TaskData, path: &str) -> TypedValue {
    let mut value = BTreeMap::new();
    match task.section() {
        Some(heading) => {
            value.insert(
                "display".to_string(),
                TypedValue::Text {
                    value: heading.to_string(),
                },
            );
            value.insert(
                "path".to_string(),
                TypedValue::Text {
                    value: path.to_string(),
                },
            );
            value.insert(
                "subpath".to_string(),
                TypedValue::Text {
                    value: heading.to_string(),
                },
            );
            value.insert(
                "type".to_string(),
                TypedValue::Text {
                    value: "header".to_string(),
                },
            );
        }
        None => {
            value.insert("display".to_string(), TypedValue::Null);
            value.insert(
                "path".to_string(),
                TypedValue::Text {
                    value: path.to_string(),
                },
            );
            value.insert("subpath".to_string(), TypedValue::Null);
            value.insert(
                "type".to_string(),
                TypedValue::Text {
                    value: "file".to_string(),
                },
            );
        }
    }
    value.insert("embed".to_string(), TypedValue::Checkbox { value: false });
    TypedValue::Object {
        value: Box::new(value),
    }
}

/// Task keys used for projection analysis; task fields are synthesized, but
/// page frontmatter keys with the same names must not shadow them.
pub(crate) fn task_projection_keys() -> impl Iterator<Item = String> {
    TASK_KEYS.iter().map(|key| (*key).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::{CompactString, TaskPriority, TaskStatus};

    #[test]
    fn task_fields_include_dataview_names() {
        let task = TaskData {
            description: "Buy milk".into(),
            status: TaskStatus::Done,
            priority: TaskPriority::High,
            extra: Some(Box::new(basalt_types::TaskViewData {
                fully_completed: true,
                ..Default::default()
            })),
            ..TaskData::default()
        };
        let fields = task_fields(&task, "notes/a.md");
        let keys: Vec<&str> = fields.iter().map(|(k, _)| k.as_str()).collect();
        for expected in [
            "text",
            "status",
            "completed",
            "fullyCompleted",
            "priority",
            "section",
        ] {
            assert!(keys.contains(&expected), "missing {expected}");
        }
    }

    #[test]
    fn task_tags_keep_hash_prefix() {
        let mut task = TaskData {
            description: "tagged".into(),
            ..TaskData::default()
        };
        task.tags.push(CompactString::from("work"));
        let fields = task_fields(&task, "notes/a.md");
        let tags = fields
            .iter()
            .find(|(key, _)| key == "tags")
            .map(|(_, value)| value.clone())
            .unwrap();
        assert!(matches!(
            tags,
            TypedValue::List { items } if items == vec![TypedValue::Text { value: "#work".into() }]
        ));
    }

    #[test]
    fn task_rows_carry_page_stats() {
        let mut vault = basalt_vault::Vault::new();
        vault.add_note("a.md", "- [ ] Ship ![[x.png]]\n");
        let rows = build_task_rows(&vault, None, None, None, true, true, None).expect("task rows");
        assert_eq!(rows.len(), 1);
        let full = crate::page_row::build_page_row_full(&vault, "a.md", vault.metadata("a.md"))
            .expect("full row");
        assert_eq!(rows[0].size, full.size);
        assert_eq!(rows[0].mtime, full.mtime);
        assert_eq!(rows[0].ctime, full.ctime);
        assert_eq!(rows[0].embeds, full.embeds);
        assert_eq!(rows[0].embeds, vec!["x.png".to_string()]);
    }

    fn row_snapshot(row: &PageRow) -> String {
        let frontmatter: Vec<String> = row
            .frontmatter
            .iter()
            .map(|property| format!("{}={:?}", property.key, property.value))
            .collect();
        let mut inline: Vec<String> = row.inline_field_keys.iter().cloned().collect();
        inline.sort();
        format!(
            "path={} tags={:?} links={:?} embeds={:?} size={:?} mtime={:?} ctime={:?} inline={:?} frontmatter={:?}",
            row.path,
            row.tags,
            row.links,
            row.embeds,
            row.size,
            row.mtime,
            row.ctime,
            inline,
            frontmatter
        )
    }

    #[test]
    fn collect_task_rows_for_path_matches_full_vault_rows() {
        let mut vault = basalt_vault::Vault::new();
        vault.add_note(
            "notes/a.md",
            "---\nstatus: doing\nowner: ana\n---\n# A\n- [ ] One [due:: 2026-01-02]\n- [x] Two #work\n",
        );
        vault.add_note("notes/b.md", "- [/] Three [[a]]\n");
        vault.add_note("notes/plain.md", "No tasks here.\n");

        let (full, full_errors) =
            build_task_rows_collecting(&vault, None, None, None, true, true, None);
        assert!(full_errors.is_empty());
        for path in ["notes/a.md", "notes/b.md", "notes/plain.md"] {
            let expected: Vec<String> = full
                .iter()
                .filter(|row| row.path == path)
                .map(row_snapshot)
                .collect();
            let single = collect_task_rows_for_path(&vault, path, None, None, true, true)
                .expect("single-path rows");
            let actual: Vec<String> = single.iter().map(row_snapshot).collect();
            assert_eq!(actual, expected, "parity failed for {path}");
        }
    }

    #[test]
    fn collect_task_rows_for_path_tracks_add_update_delete_and_empty_file() {
        let mut vault = basalt_vault::Vault::new();
        // Add.
        vault.add_note("notes/a.md", "- [ ] One\n- [ ] Two\n");
        let added = collect_task_rows_for_path(&vault, "notes/a.md", None, None, true, true)
            .expect("added rows");
        assert_eq!(added.len(), 2);

        // Update (task edited, one completed, one removed).
        vault.add_note("notes/a.md", "- [x] One\n- [ ] Three\n");
        let updated = collect_task_rows_for_path(&vault, "notes/a.md", None, None, true, true)
            .expect("updated rows");
        let texts: Vec<String> = updated
            .iter()
            .map(|row| {
                row.frontmatter
                    .iter()
                    .find(|property| property.key == "text")
                    .map(|property| format!("{:?}", property.value))
                    .unwrap_or_default()
            })
            .collect();
        assert_eq!(updated.len(), 2);
        assert!(texts[0].contains("One"));
        assert!(texts[1].contains("Three"));

        // Empty file (tasks removed in place).
        vault.add_note("notes/a.md", "No tasks anymore.\n");
        let emptied = collect_task_rows_for_path(&vault, "notes/a.md", None, None, true, true)
            .expect("emptied rows");
        assert!(emptied.is_empty());

        // Delete.
        vault.remove_note("notes/a.md");
        let deleted = collect_task_rows_for_path(&vault, "notes/a.md", None, None, true, true)
            .expect("deleted rows");
        assert!(deleted.is_empty());

        // Never-indexed path.
        let missing =
            collect_task_rows_for_path(&vault, "notes/missing.md", None, None, true, true)
                .expect("missing rows");
        assert!(missing.is_empty());
    }
}

#[cfg(test)]
mod key_tests {
    use super::*;
    use basalt_types::{TaskPriority, TaskStatus};

    #[test]
    fn every_emitted_task_field_is_declared_in_task_keys() {
        let task = TaskData {
            line: 3,
            description: "x".into(),
            status: TaskStatus::Done,
            priority: TaskPriority::High,
            created: Some(chrono::NaiveDate::from_ymd_opt(2024, 1, 1).unwrap()),
            due: Some(chrono::NaiveDate::from_ymd_opt(2024, 1, 2).unwrap()),
            done: Some(chrono::NaiveDate::from_ymd_opt(2024, 1, 3).unwrap()),
            start: Some(chrono::NaiveDate::from_ymd_opt(2024, 1, 4).unwrap()),
            scheduled: Some(chrono::NaiveDate::from_ymd_opt(2024, 1, 5).unwrap()),
            recurrence: Some("every week".into()),
            id: Some("abc".into()),
            extra: Some(Box::new(basalt_types::TaskViewData {
                fully_completed: true,
                ..Default::default()
            })),
            ..TaskData::default()
        };
        for (key, _) in task_fields(&task, "notes/a.md") {
            assert!(
                TASK_KEYS.contains(&key.as_str()),
                "task field `{key}` missing from TASK_KEYS"
            );
        }
    }
}
