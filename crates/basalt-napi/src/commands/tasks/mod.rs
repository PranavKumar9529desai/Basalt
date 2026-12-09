//! Task management host commands (ADR-040).
//!
//! Thin IPC wrappers over the task domain. Read-modify-write (file I/O,
//! vault cache, reindex) stays here — it is `AppState`/`index_upsert`
//! territory; the grammar (line parse/serialize, status cycle, priority
//! maps) lives in `basalt-task`; the query engine lives in `basalt-tables`
//! (`task_query`). Both surfaces share the wire shapes defined here.

use crate::core::write_choke::WriteState;
use basalt_tables::QueryResult;
use basalt_tables::{collect_matching_tasks, execute_collected_tasks, TaskPlan, TaskQuery};
use basalt_task::{
    build_task_line, next_in_cycle, next_recurrence_due, parse_task_line, priority_from_name,
    status_from_name, status_symbol, OwnedSignifiers, TaskLineParts, TaskOverrides,
    DEFAULT_STATUS_CYCLE,
};
use basalt_types::TaskStatus;
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{
    atomic_write_file, index_upsert_on, register_self_writes_on, relative_vault_path,
    resolve_vault_path,
};

#[cfg(test)]
mod router_tests;

fn resolve_task_path(path: &str, state: &AppState) -> AppResult<PathBuf> {
    let abs = resolve_vault_path(path, state)?;
    let ext = abs
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("md" | "excalidraw" | "canvas")) {
        return Err(AppError::Validation(
            "only .md, .canvas and .excalidraw files are supported".to_string(),
        ));
    }
    Ok(abs)
}

// ---------------------------------------------------------------------------
// Wire shapes (IPC contract — stays byte-identical for the frontend)
// ---------------------------------------------------------------------------

/// Result of reading a task line.
#[derive(serde::Serialize, ts_rs::TS)]
pub struct TaskLineResult {
    /// The full raw line text.
    pub raw: String,
    /// Checkbox status character: 'x', ' ', '-', '/', '?', etc.
    pub status_char: char,
    /// Description text (without signifiers).
    pub description: String,
    /// Parsed signifiers (wire projection owned by `basalt-task`).
    pub signifiers: OwnedSignifiers,
}

/// Input for updating a task.
#[derive(Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct UpdateTaskInput {
    /// Path of the file containing the task.
    pub path: String,
    /// 1-indexed line number of the task.
    pub line_number: usize,
    /// Expected current line text; when present and the on-disk line differs, the update is refused (same optimistic guard as `toggle_task`).
    #[serde(default)]
    pub expected_line: Option<String>,
    /// New description (optional; replaces existing).
    #[serde(default)]
    pub description: Option<String>,
    /// New status: "todo", "done", "cancelled", "in_progress", "on_hold".
    #[serde(default)]
    pub status: Option<String>,
    /// New priority.
    #[serde(default)]
    pub priority: Option<String>,
    /// New due date (YYYY-MM-DD or empty string to clear).
    #[serde(default)]
    pub due: Option<String>,
    /// New scheduled date.
    #[serde(default)]
    pub scheduled: Option<String>,
    /// New start date.
    #[serde(default)]
    pub start: Option<String>,
    /// New recurrence rule.
    #[serde(default)]
    pub recurrence: Option<String>,
    /// New tags.
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

// ---------------------------------------------------------------------------
// get_tasks — query all tasks with optional filters/sorts
// ---------------------------------------------------------------------------

/// Query tasks across the vault. When `query` is None, returns all tasks
/// sorted by urgency descending.
///
/// WebView renderer). The vault read lock is scoped to [`collect_matching_tasks`].
pub async fn get_tasks(query: Option<TaskQuery>, state: &AppState) -> AppResult<QueryResult> {
    let session = state.session()?;
    let vault = Arc::clone(&session.vault);
    tokio::task::spawn_blocking(move || {
        let plan =
            TaskPlan::from_query(query.as_ref()).map_err(|e| AppError::Query(e.to_string()))?;
        let tasks = {
            let guard = vault.read();
            collect_matching_tasks(&guard, &plan)
        };
        execute_collected_tasks(tasks, &plan).map_err(|e| AppError::Query(e.to_string()))
    })
    .await
    .map_err(|e| AppError::Io(format!("task query task failed: {e}")))?
}

// ---------------------------------------------------------------------------
// toggle_task — cycle task status on a checkbox line
// ---------------------------------------------------------------------------

/// Toggle a task's status on a specific line of a markdown file.
/// Reads the file, finds the line at `line_number` (1-indexed), advances
/// its checkbox status through the cycle, writes back, and re-indexes.
///
/// `status_sequence` is optional and mirrors the `tasksStatusSequence`
/// setting ("in_progress,done" → `[ ] → [/] → [x] → [ ]`); when absent the
/// default cycle is used. Returns the new status name.
///
/// Runs off the main thread (ADR-038) — the read-modify-write + reindex
/// never blocks the WebView renderer, matching `get_tasks`.
pub async fn toggle_task(
    path: String,
    line_number: usize,
    expected_line: Option<String>,
    status_sequence: Option<Vec<String>>,
    state: &AppState,
) -> AppResult<String> {
    let abs = resolve_task_path(&path, state)?;
    let st = WriteState::from_state(state)?;
    tokio::task::spawn_blocking(move || {
        toggle_task_blocking(abs, line_number, expected_line, status_sequence, st)
    })
    .await
    .map_err(|e| AppError::Io(format!("task toggle task failed: {e}")))?
}

fn toggle_task_blocking(
    abs: PathBuf,
    line_number: usize,
    expected_line: Option<String>,
    status_sequence: Option<Vec<String>>,
    st: WriteState,
) -> AppResult<String> {
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;

    let line = line_at(&content, line_number)?;
    if let Some(expected) = &expected_line {
        if line.trim() != expected.trim() {
            return Err(AppError::Validation(
                "task line changed on disk; please refresh tasks".into(),
            ));
        }
    }
    let parsed = parse_task_line(line)
        .ok_or_else(|| AppError::Validation("line is not a task checkbox".into()))?;

    let cycle = match status_sequence {
        Some(names) => {
            let mut cycle = Vec::with_capacity(names.len());
            for name in &names {
                let status = status_from_name(name).ok_or_else(|| {
                    AppError::Validation(format!("unknown status in sequence: {name}"))
                })?;
                cycle.push(status);
            }
            cycle
        }
        None => DEFAULT_STATUS_CYCLE.to_vec(),
    };
    let next = next_in_cycle(parsed.status, &cycle);

    // Preserve every signifier (tags included — this path used to pass
    // tags: None and silently dropped them) and change only the status.
    let new_line = build_task_line(&TaskLineParts::from_parsed(
        &parsed,
        TaskOverrides {
            status: Some(next),
            ..Default::default()
        },
    ));
    let mut new_content = replace_line(&content, line_number, &new_line);

    // When a recurring task is marked done, spawn the next occurrence
    // directly below. The clone keeps description/priority/tags/recurrence
    // but gets a fresh Todo status, the next due date, and cleared
    // done/cancelled dates.
    if next == TaskStatus::Done {
        if let Some(rule_text) = &parsed.signifiers.recurrence {
            if let Some(next_due) = next_recurrence_due(
                parsed.signifiers.due,
                rule_text,
                parsed.signifiers.recurrence_when_done,
            ) {
                let next_task_line = build_task_line(&TaskLineParts::from_parsed(
                    &parsed,
                    TaskOverrides {
                        status: Some(TaskStatus::Todo),
                        due: Some(Some(next_due.as_str())),
                        done: Some(None),
                        cancelled: Some(None),
                        ..Default::default()
                    },
                ));
                new_content = insert_line_after(&new_content, line_number, &next_task_line);
            }
        }
    }

    write_and_reindex(&abs, &new_content, &st)?;

    Ok(next.name().to_string())
}

// ---------------------------------------------------------------------------
// update_task — modify an existing task's signifiers
// ---------------------------------------------------------------------------

/// Update a task's signifiers on a specific line.
/// Rebuilds the line from scratch using the new values, preserving the
/// existing checkbox character/status unless `status` is explicitly
/// provided, and preserving the signifiers the modal does not edit
/// (created/done/cancelled dates, id, dependencies, on-completion).
pub async fn update_task(input: UpdateTaskInput, state: &AppState) -> AppResult<()> {
    let abs = resolve_task_path(&input.path, state)?;
    let st = WriteState::from_state(state)?;
    tokio::task::spawn_blocking(move || update_task_blocking(abs, input, st))
        .await
        .map_err(|e| AppError::Io(format!("task update task failed: {e}")))?
}

fn update_task_blocking(abs: PathBuf, input: UpdateTaskInput, st: WriteState) -> AppResult<()> {
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;

    let old_line = line_at(&content, input.line_number)?;
    if let Some(expected) = &input.expected_line {
        if old_line.trim() != expected.trim() {
            return Err(AppError::Validation(
                "task line changed on disk; please refresh tasks".into(),
            ));
        }
    }
    let parsed = parse_task_line(old_line)
        .ok_or_else(|| AppError::Validation("line is not a task checkbox".into()))?;

    let new_status = match input.status.as_deref() {
        Some(name) => status_from_name(name)
            .ok_or_else(|| AppError::Validation(format!("unknown status: {name}")))?,
        None => parsed.status,
    };
    let new_priority = input
        .priority
        .as_deref()
        .and_then(priority_from_name)
        .or(parsed.signifiers.priority);
    let new_desc = input
        .description
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&parsed.description);

    // Anything the modal does not edit is preserved by `from_parsed`
    // (created/done/cancelled, id, dependencies, on-completion, tags);
    // the overrides below carry only the fields the modal can change,
    // where an empty string means "clear".
    let tags: Vec<&str> =
        stripped_tags(input.tags.as_deref()).unwrap_or_else(|| parsed.signifiers.tags.clone());
    let new_line = build_task_line(&TaskLineParts::from_parsed(
        &parsed,
        TaskOverrides {
            status: Some(new_status),
            description: Some(new_desc),
            priority: new_priority,
            due: clearable(input.due.as_deref()),
            scheduled: clearable(input.scheduled.as_deref()),
            start: clearable(input.start.as_deref()),
            recurrence: clearable(input.recurrence.as_deref()),
            done: None,
            cancelled: None,
            tags: Some(&tags),
        },
    ));

    let new_content = replace_line(&content, input.line_number, &new_line);

    write_and_reindex(&abs, &new_content, &st)?;

    Ok(())
}

// ---------------------------------------------------------------------------
// get_task_line — read a single task line (for modal editing)
// ---------------------------------------------------------------------------

/// Read a task line and return its parsed components.
pub async fn get_task_line(
    path: String,
    line_number: usize,
    state: &AppState,
) -> AppResult<TaskLineResult> {
    let abs = resolve_task_path(&path, state)?;
    tokio::task::spawn_blocking(move || get_task_line_blocking(abs, line_number))
        .await
        .map_err(|e| AppError::Io(format!("task line read task failed: {e}")))?
}

fn get_task_line_blocking(abs: PathBuf, line_number: usize) -> AppResult<TaskLineResult> {
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;

    let line = line_at(&content, line_number)?;
    let parsed = parse_task_line(line)
        .ok_or_else(|| AppError::Validation("line is not a task checkbox".into()))?;

    Ok(TaskLineResult {
        raw: line.to_string(),
        status_char: status_symbol(parsed.status),
        description: parsed.description.clone(),
        signifiers: parsed.signifiers.to_owned_signifiers(),
    })
}

// ---------------------------------------------------------------------------
// Shared read/write helpers (CRLF-preserving)
// ---------------------------------------------------------------------------

/// Return the 1-indexed line, validating the range.
fn line_at(content: &str, line_number: usize) -> AppResult<&str> {
    let line = content
        .lines()
        .nth(
            line_number
                .checked_sub(1)
                .ok_or_else(|| AppError::Validation(format!("line {line_number} out of range")))?,
        )
        .ok_or_else(|| {
            AppError::Validation(format!(
                "line {line_number} out of range (1–{})",
                content.lines().count()
            ))
        })?;
    Ok(line)
}

/// Replace one content line (1-indexed), preserving the file's line-ending
/// style (`\n` vs `\r\n`) — the scanner handles CRLF; the writers must too.
fn replace_line(content: &str, line_number: usize, new_line: &str) -> String {
    let eol = if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let mut out = String::with_capacity(content.len() + new_line.len());
    for (idx, line) in content.lines().enumerate() {
        if idx > 0 {
            out.push_str(eol);
        }
        if idx + 1 == line_number {
            out.push_str(new_line);
        } else {
            out.push_str(line);
        }
    }
    out
}
/// Insert a new line after the given 1-indexed line, preserving EOL style.
fn insert_line_after(content: &str, line_number: usize, new_line: &str) -> String {
    let eol = if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let mut out = String::with_capacity(content.len() + new_line.len() + eol.len());
    for (idx, line) in content.lines().enumerate() {
        if idx > 0 {
            out.push_str(eol);
        }
        out.push_str(line);
        if idx + 1 == line_number {
            out.push_str(eol);
            out.push_str(new_line);
        }
    }
    out
}

/// Strip leading `#` from tags (the serializer re-adds it). `None` when the
/// modal supplied none — the caller then preserves the parsed tags.
fn stripped_tags(tags: Option<&[String]>) -> Option<Vec<&str>> {
    tags.map(|t| {
        t.iter()
            .map(|s| s.trim_start_matches('#'))
            .filter(|s| !s.is_empty())
            .collect()
    })
}

/// `input` (with `""` meaning "clear") as an override tri-state:
/// `None` keeps the parsed value, `Some(None)` clears, `Some(Some(v))` sets.
fn clearable(input: Option<&str>) -> Option<Option<&str>> {
    match input {
        Some("") => Some(None),
        Some(v) => Some(Some(v)),
        None => None,
    }
}

/// Write content to disk, update vault cache, and re-index.
fn write_and_reindex(abs: &Path, content: &str, st: &WriteState) -> AppResult<()> {
    let relative = relative_vault_path(abs, &st.vault_path)?;

    // 1. Register self-write before touching disk (ADR-063).
    register_self_writes_on(&st.self_writes, std::slice::from_ref(&abs.to_path_buf()));

    // 2. Disk write (atomic temp-file rename); roll back the marker on failure
    //    so external writes to the same path are not permanently suppressed.
    if let Err(e) = atomic_write_file(abs, content) {
        crate::core::write_choke::rollback_self_write_on(&st.self_writes, abs);
        return Err(AppError::Io(format!("failed to write file: {e}")));
    }

    // 3. Update vault cache; retain metadata for the VaultDb sync.
    let saved_meta = {
        let mut vault = st.vault.write();
        vault.add_note(&relative, content);
        vault.metadata(&relative).cloned()
    };

    // 4. Update search index.
    match &saved_meta {
        Some(meta) => crate::core::write_choke::index_upsert_with_tags_on(
            &st.search,
            &relative,
            content,
            &meta.tags.join(" "),
        ),
        None => index_upsert_on(&st.search, &relative, content),
    }

    // 5. Sync to VaultDb.
    if let Some(meta) = saved_meta {
        st.sync_note_to_db(&relative, abs, &meta);
    }

    st.body_cache.invalidate(&relative);

    // 6. Take a recovery version, like the canonical note writer does.
    if let Some(db) = st.workspace_db.read().clone() {
        if let Err(error) = db.capture_version(
            &relative,
            content,
            crate::commands::recovery::REASON_EDITED,
            crate::commands::recovery::now_ms(),
            false,
        ) {
            eprintln!("[recovery] failed to capture {relative}: {error}");
        }
    }

    Ok(())
}

#[cfg(test)]
mod path_confinement_tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn outside_note() -> std::path::PathBuf {
        let n = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("basalt-task-outside-{n}.md"));
        std::fs::write(&path, "- [ ] outside\n").unwrap();
        path
    }

    fn update_input(path: String) -> UpdateTaskInput {
        UpdateTaskInput {
            path,
            line_number: 1,
            expected_line: None,
            description: None,
            status: None,
            priority: None,
            due: None,
            scheduled: None,
            start: None,
            recurrence: None,
            tags: None,
        }
    }

    #[tokio::test]
    async fn task_commands_reject_paths_outside_the_vault() {
        let (_root, state) = temp_vault();
        let outside = outside_note();
        let outside_str = outside.to_string_lossy().to_string();
        let before = std::fs::read_to_string(&outside).unwrap();

        assert!(toggle_task(outside_str.clone(), 1, None, None, &state)
            .await
            .is_err());
        assert!(update_task(update_input(outside_str.clone()), &state)
            .await
            .is_err());
        assert!(get_task_line(outside_str.clone(), 1, &state).await.is_err());

        assert_eq!(std::fs::read_to_string(&outside).unwrap(), before);
        let session = state.session().unwrap();
        assert!(!session.vault.read().note_paths().contains(&outside_str));
    }

    #[tokio::test]
    async fn vault_relative_task_path_is_indexed_under_its_vault_key() {
        let (root, state) = temp_vault();
        std::fs::write(root.join("a.md"), "- [ ] task\n").unwrap();

        toggle_task("a.md".to_string(), 1, None, None, &state)
            .await
            .expect("toggle a vault-relative task");

        assert!(!std::fs::read_to_string(root.join("a.md"))
            .unwrap()
            .contains("- [ ]"));
        let session = state.session().unwrap();
        assert!(session
            .vault
            .read()
            .note_paths()
            .contains(&"a.md".to_string()));
    }
}
