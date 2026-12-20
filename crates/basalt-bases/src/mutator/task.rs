//! Task-row property mutation: task-line inline fields, the canonical
//! task-line serializer fallback, and parent-frontmatter fallback.

use super::frontmatter::mutate_frontmatter_property;
use super::inline::{
    filter_inline_occurrences, mutate_inline_field_occurrences, task_line_inline_occurrences,
    InlineSurface,
};
use super::{
    line_span, reject_control_chars, resolve_property_input, MutatorError, NotePropertyEdit,
    PropertyMutationOp, PropertyTarget, TASK_INTERNAL_KEYS,
};
use basalt_task::{
    build_task_line, parse_task_line, priority_from_name, status_from_name, status_from_symbol,
    TaskLineParts, TaskOverrides,
};
use basalt_types::{split_line_ending, TaskStatus, TypedValue};

fn task_value_text(value: &TypedValue) -> Option<String> {
    match value {
        TypedValue::Text { value } | TypedValue::Date { value } => Some(value.clone()),
        _ => None,
    }
}

fn task_status_value(value: &TypedValue) -> Result<TaskStatus, MutatorError> {
    match value {
        TypedValue::Checkbox { value } => Ok(if *value {
            TaskStatus::Done
        } else {
            TaskStatus::Todo
        }),
        TypedValue::Text { value } => {
            let trimmed = value.trim();
            if let Some(status) = status_from_name(&trimmed.to_lowercase().replace('-', "_")) {
                return Ok(status);
            }
            let mut chars = trimmed.chars();
            if let (Some(symbol), None) = (chars.next(), chars.next()) {
                if matches!(symbol, ' ' | '/' | '?' | 'x' | 'X' | '-') {
                    return Ok(status_from_symbol(symbol));
                }
            }
            Err(MutatorError::InvalidValue(format!(
                "invalid task status '{value}'"
            )))
        }
        _ => Err(MutatorError::InvalidValue(
            "task status must be text or checkbox".to_string(),
        )),
    }
}

fn task_bool_value(value: &TypedValue) -> Result<bool, MutatorError> {
    match value {
        TypedValue::Checkbox { value } => Ok(*value),
        TypedValue::Text { value } if value.eq_ignore_ascii_case("true") => Ok(true),
        TypedValue::Text { value } if value.eq_ignore_ascii_case("false") => Ok(false),
        _ => Err(MutatorError::InvalidValue(
            "task checkbox must be a boolean".to_string(),
        )),
    }
}

fn is_task_read_only_key(key: &str) -> bool {
    TASK_INTERNAL_KEYS.contains(&key) || key == "fullyCompleted"
}

fn is_task_grammar_key(key: &str) -> bool {
    matches!(
        key,
        "description"
            | "status"
            | "checked"
            | "completed"
            | "priority"
            | "due"
            | "created"
            | "start"
            | "scheduled"
            | "completion"
            | "recurrence"
            | "tags"
    )
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum TaskRoute {
    InlineTask,
    Grammar,
    Frontmatter,
}

fn task_tag_text(value: &TypedValue) -> Result<String, MutatorError> {
    let text = task_value_text(value)
        .ok_or_else(|| MutatorError::InvalidValue("task tag must be text".to_string()))?;
    reject_control_chars(&text, "task tag")?;
    let tag = text.trim_start_matches('#').to_string();
    if tag.is_empty() {
        return Err(MutatorError::InvalidValue(
            "task tag cannot be empty".to_string(),
        ));
    }
    if tag.chars().any(|c| c.is_whitespace() || c == '#') {
        return Err(MutatorError::InvalidValue(
            "task tag cannot contain whitespace or '#'".to_string(),
        ));
    }
    Ok(tag)
}

fn is_valid_task_date(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    if !bytes
        .iter()
        .enumerate()
        .all(|(index, byte)| index == 4 || index == 7 || byte.is_ascii_digit())
    {
        return false;
    }
    let year: i64 = text[..4].parse().unwrap_or_default();
    let month: u32 = text[5..7].parse().unwrap_or_default();
    let day: u32 = text[8..10].parse().unwrap_or_default();
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    day >= 1 && day <= days
}

fn date_value(text: &str) -> TypedValue {
    TypedValue::Date {
        value: text.to_string(),
    }
}

fn task_line_value(parsed: &basalt_task::TaskLineRef<'_>, key: &str) -> Option<TypedValue> {
    let signifiers = &parsed.signifiers;
    match key {
        "description" => Some(TypedValue::Text {
            value: parsed.description.clone(),
        }),
        "status" => Some(TypedValue::Text {
            value: parsed.status.name().to_string(),
        }),
        "checked" => Some(TypedValue::Checkbox {
            value: !matches!(parsed.status, TaskStatus::Todo),
        }),
        "completed" | "fullyCompleted" => Some(TypedValue::Checkbox {
            value: parsed.status == TaskStatus::Done,
        }),
        "priority" => Some(TypedValue::Text {
            value: signifiers.priority.unwrap_or_default().name().to_string(),
        }),
        "due" => signifiers.due.map(date_value),
        "created" => signifiers.created.map(date_value),
        "start" => signifiers.start.map(date_value),
        "scheduled" => signifiers.scheduled.map(date_value),
        "completion" => signifiers.done.map(date_value),
        "recurrence" => signifiers
            .recurrence
            .as_deref()
            .map(|text| TypedValue::Text {
                value: text.to_string(),
            }),
        "tags" => Some(TypedValue::List {
            items: signifiers
                .tags
                .iter()
                .map(|tag| TypedValue::Text {
                    value: format!("#{}", tag.trim_start_matches('#')),
                })
                .collect(),
        }),
        _ => None,
    }
}

pub(super) fn mutate_task_row_property(
    input: &str,
    line_no: u32,
    property: &str,
    op: &PropertyMutationOp,
    expected_line: Option<&str>,
    target: Option<PropertyTarget>,
) -> Result<NotePropertyEdit, MutatorError> {
    let resolved = resolve_property_input(property)?;
    let key = if resolved == "text" {
        "description".to_string()
    } else {
        resolved
    };
    if is_task_read_only_key(&key) {
        return Err(MutatorError::ReadOnlyProperty(property.to_string()));
    }
    let span = line_span(input, line_no).ok_or_else(|| {
        MutatorError::StaleRow(format!("task row line {line_no} is out of range"))
    })?;
    let raw = &input[span.clone()];
    let (line_text, ending) = split_line_ending(raw);
    let parsed = parse_task_line(line_text).ok_or_else(|| {
        MutatorError::StaleRow(format!(
            "line {line_no} is not a task line; the row is stale"
        ))
    })?;
    if let Some(expected) = expected_line {
        if parsed.description != expected {
            return Err(MutatorError::StaleRow(format!(
                "task row line {line_no} no longer holds '{expected}'; the row is stale"
            )));
        }
    }
    let inline_matches =
        filter_inline_occurrences(task_line_inline_occurrences(input, line_no)?, &key);
    let route = match target {
        Some(PropertyTarget::Frontmatter) => TaskRoute::Frontmatter,
        Some(PropertyTarget::InlineTask) => TaskRoute::InlineTask,
        _ if !inline_matches.is_empty() => TaskRoute::InlineTask,
        _ if is_task_grammar_key(&key) => TaskRoute::Grammar,
        _ => TaskRoute::Frontmatter,
    };
    match route {
        TaskRoute::InlineTask => {
            return mutate_inline_field_occurrences(
                input,
                inline_matches,
                &key,
                op,
                InlineSurface::Task { line_no },
            )
        }
        TaskRoute::Frontmatter => return mutate_frontmatter_property(input, property, op),
        TaskRoute::Grammar => {}
    }

    let mut previous_value = task_line_value(&parsed, &key);
    // Checkbox-family edits record the exact prior status so undo of an
    // InProgress/Cancelled task restores it instead of Done/Todo.
    if matches!(key.as_str(), "checked" | "completed")
        && !matches!(parsed.status, TaskStatus::Todo | TaskStatus::Done)
    {
        previous_value = Some(TypedValue::Text {
            value: parsed.status.name().to_string(),
        });
    }

    let mut parts = TaskLineParts::from_parsed(&parsed, TaskOverrides::default());
    let mut owned_description: Option<String> = None;
    let mut owned_date: Option<String> = None;
    let mut owned_recurrence: Option<String> = None;
    let mut tags_override: Option<Vec<String>> = None;

    match (key.as_str(), op) {
        ("description", PropertyMutationOp::Set { value }) => {
            let text = task_value_text(value).ok_or_else(|| {
                MutatorError::InvalidValue("task description must be text".to_string())
            })?;
            if text.trim().is_empty() {
                return Err(MutatorError::InvalidValue(
                    "task description cannot be empty".to_string(),
                ));
            }
            reject_control_chars(&text, "task description")?;
            owned_description = Some(text);
        }
        ("description", _) => {
            return Err(MutatorError::InvalidValue(
                "task description cannot be cleared or listed".to_string(),
            ));
        }
        ("status", PropertyMutationOp::Set { value }) => {
            parts.status = task_status_value(value)?;
        }
        ("status", _) => {
            return Err(MutatorError::InvalidValue(
                "task status cannot be cleared or listed".to_string(),
            ));
        }
        ("checked" | "completed", PropertyMutationOp::Set { value }) => {
            // Accept an exact status name too, so checkbox-family undo can
            // restore a prior InProgress/Cancelled status verbatim.
            let status_name = match value {
                TypedValue::Text { value: text } => {
                    status_from_name(&text.trim().to_lowercase().replace('-', "_"))
                }
                _ => None,
            };
            match status_name {
                Some(status) => parts.status = status,
                None => {
                    let checked = task_bool_value(value)?;
                    parts.status = if checked {
                        TaskStatus::Done
                    } else {
                        TaskStatus::Todo
                    };
                }
            }
        }
        ("checked" | "completed", _) => {
            return Err(MutatorError::InvalidValue(
                "task checkbox cannot be cleared or listed".to_string(),
            ));
        }
        ("priority", PropertyMutationOp::Set { value }) => {
            let text = task_value_text(value).ok_or_else(|| {
                MutatorError::InvalidValue("task priority must be text".to_string())
            })?;
            let trimmed = text.trim();
            if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("none") {
                parts.priority = None;
            } else {
                parts.priority =
                    Some(priority_from_name(&trimmed.to_lowercase()).ok_or_else(|| {
                        MutatorError::InvalidValue(format!("invalid task priority '{text}'"))
                    })?);
            }
        }
        ("priority", PropertyMutationOp::Clear) => parts.priority = None,
        ("priority", _) => {
            return Err(MutatorError::InvalidValue(
                "task priority does not support list operations".to_string(),
            ));
        }
        (
            "due" | "created" | "start" | "scheduled" | "completion",
            PropertyMutationOp::Set { value },
        ) => {
            let text = task_value_text(value).ok_or_else(|| {
                MutatorError::InvalidValue("task date must be a YYYY-MM-DD value".to_string())
            })?;
            if !is_valid_task_date(&text) {
                return Err(MutatorError::InvalidValue(format!(
                    "invalid task date '{text}' (expected YYYY-MM-DD)"
                )));
            }
            owned_date = Some(text);
        }
        ("due" | "created" | "start" | "scheduled" | "completion", PropertyMutationOp::Clear) => {
            match key.as_str() {
                "due" => parts.due = None,
                "created" => parts.created = None,
                "start" => parts.start = None,
                "scheduled" => parts.scheduled = None,
                _ => parts.done = None,
            }
        }
        ("due" | "created" | "start" | "scheduled" | "completion", _) => {
            return Err(MutatorError::InvalidValue(
                "task dates do not support list operations".to_string(),
            ));
        }
        ("recurrence", PropertyMutationOp::Set { value }) => {
            let text = task_value_text(value).ok_or_else(|| {
                MutatorError::InvalidValue("task recurrence must be text".to_string())
            })?;
            if text.trim().is_empty() {
                return Err(MutatorError::InvalidValue(
                    "task recurrence cannot be empty".to_string(),
                ));
            }
            reject_control_chars(&text, "task recurrence")?;
            owned_recurrence = Some(text);
        }
        ("recurrence", PropertyMutationOp::Clear) => parts.recurrence = None,
        ("tags", PropertyMutationOp::Set { value }) => {
            let items = match value {
                TypedValue::List { items } => items.iter().map(task_tag_text).collect::<Result<
                    Vec<String>,
                    MutatorError,
                >>(
                )?,
                other => vec![task_tag_text(other)?],
            };
            tags_override = Some(items);
        }
        ("tags", PropertyMutationOp::ListAdd { item }) => {
            let tag = task_tag_text(item)?;
            let mut tags: Vec<String> = parsed
                .signifiers
                .tags
                .iter()
                .map(|existing| existing.trim_start_matches('#').to_string())
                .collect();
            if !tags.contains(&tag) {
                tags.push(tag);
            }
            tags_override = Some(tags);
        }
        ("tags", PropertyMutationOp::ListRemove { item }) => {
            let tag = task_tag_text(item)?;
            tags_override = Some(
                parsed
                    .signifiers
                    .tags
                    .iter()
                    .map(|existing| existing.trim_start_matches('#').to_string())
                    .filter(|existing| existing != &tag)
                    .collect(),
            );
        }
        ("tags", PropertyMutationOp::Clear) => tags_override = Some(Vec::new()),
        _ => {
            if TASK_INTERNAL_KEYS.contains(&key.as_str()) {
                return Err(MutatorError::ReadOnlyProperty(property.to_string()));
            }
            // Parent-frontmatter keys edit the containing note; the task
            // line itself is untouched (translate key → path at the seam).
            return mutate_frontmatter_property(input, property, op);
        }
    }

    if let Some(description) = &owned_description {
        parts.description = description;
    }
    if let Some(date) = &owned_date {
        match key.as_str() {
            "due" => parts.due = Some(date),
            "created" => parts.created = Some(date),
            "start" => parts.start = Some(date),
            "scheduled" => parts.scheduled = Some(date),
            _ => parts.done = Some(date),
        }
    }
    if let Some(recurrence) = &owned_recurrence {
        parts.recurrence = Some(recurrence);
    }
    let mut tag_refs: Vec<&str> = Vec::new();
    if let Some(tags) = &tags_override {
        tag_refs.extend(tags.iter().map(String::as_str));
        parts.tags = &tag_refs;
    }

    let new_line = build_task_line(&parts);
    if new_line == line_text {
        return Ok(NotePropertyEdit {
            key,
            content: input.to_string(),
            changed: false,
            previous_value: previous_value.clone(),
            new_value: previous_value,
            line_description: Some(parsed.description.clone()),
            read_only_body_tags: Vec::new(),
            target: None,
        });
    }
    let reparsed = parse_task_line(&new_line);
    let new_value = reparsed.as_ref().and_then(|p| task_line_value(p, &key));
    let line_description = reparsed.map(|p| p.description);
    let mut content = String::with_capacity(input.len());
    content.push_str(&input[..span.start]);
    content.push_str(&new_line);
    content.push_str(ending);
    content.push_str(&input[span.end..]);
    Ok(NotePropertyEdit {
        key,
        content,
        changed: true,
        previous_value,
        new_value,
        line_description,
        read_only_body_tags: Vec::new(),
        target: None,
    })
}
