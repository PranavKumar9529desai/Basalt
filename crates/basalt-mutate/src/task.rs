//! Task-line grammar mutation (non-inline task keys and canonical serializer fallback).

use basalt_task::{
    build_task_line, parse_task_line, priority_from_name, status_from_name, status_from_symbol,
    TaskLineParts, TaskLineRef, TaskOverrides,
};
use basalt_types::{TaskStatus, TypedValue};

use crate::body::BodyOverlay;
use crate::types::PropertyMutationOp;
use crate::types::{reject_control_chars, MutatorError, TASK_INTERNAL_KEYS};

pub(crate) struct TaskGrammarOutcome {
    pub key: String,
    pub changed: bool,
    pub previous_value: Option<TypedValue>,
    pub new_value: Option<TypedValue>,
    pub line_description: Option<String>,
}

fn task_value_text(value: &TypedValue) -> Option<String> {
    match value {
        TypedValue::Text { value } | TypedValue::Date { value } => Some(value.to_string()),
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

pub(crate) fn is_task_read_only_key(key: &str) -> bool {
    TASK_INTERNAL_KEYS.contains(&key) || key == "fullyCompleted"
}

pub(crate) fn is_task_grammar_key(key: &str) -> bool {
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
        value: text.to_string().into(),
    }
}

fn task_line_value(parsed: &TaskLineRef<'_>, key: &str) -> Option<TypedValue> {
    let signifiers = &parsed.signifiers;
    match key {
        "description" => Some(TypedValue::Text {
            value: parsed.description.clone().into(),
        }),
        "status" => Some(TypedValue::Text {
            value: parsed.status.name().to_string().into(),
        }),
        "checked" => Some(TypedValue::Checkbox {
            value: !matches!(parsed.status, TaskStatus::Todo),
        }),
        "completed" | "fullyCompleted" => Some(TypedValue::Checkbox {
            value: parsed.status == TaskStatus::Done,
        }),
        "priority" => Some(TypedValue::Text {
            value: signifiers.priority.unwrap_or_default().name().to_string().into(),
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
                value: text.to_string().into(),
            }),
        "tags" => Some(TypedValue::List {
            items: signifiers
                .tags
                .iter()
                .map(|tag| TypedValue::Text {
                    value: format!("#{}", tag.trim_start_matches('#')).into(),
                })
                .collect(),
        }),
        _ => None,
    }
}

struct OwnedFields {
    description: Option<String>,
    date: Option<String>,
    recurrence: Option<String>,
    tags: Option<Vec<String>>,
}

fn apply_grammar_op(
    key: &str,
    op: &PropertyMutationOp,
    parsed: &TaskLineRef<'_>,
    parts: &mut TaskLineParts<'_>,
    fields: &mut OwnedFields,
) -> Result<(), MutatorError> {
    match key {
        "description" => apply_description_op(op, fields),
        "status" => apply_status_op(op, parts),
        "checked" | "completed" => apply_checkbox_op(op, parts),
        "priority" => apply_priority_op(op, parts),
        "due" | "created" | "start" | "scheduled" | "completion" => {
            apply_date_op(key, op, parts, fields)
        }
        "recurrence" => apply_recurrence_op(op, parts, fields),
        "tags" => apply_tags_op(op, parsed, fields),
        _ => {
            if TASK_INTERNAL_KEYS.contains(&key) {
                return Err(MutatorError::ReadOnlyProperty(key.to_string()));
            }
            Ok(())
        }
    }
}

fn apply_description_op(
    op: &PropertyMutationOp,
    fields: &mut OwnedFields,
) -> Result<(), MutatorError> {
    let PropertyMutationOp::Set { value } = op else {
        return Err(MutatorError::InvalidValue(
            "task description cannot be cleared or listed".to_string(),
        ));
    };
    let text = task_value_text(value)
        .ok_or_else(|| MutatorError::InvalidValue("task description must be text".to_string()))?;
    if text.trim().is_empty() {
        return Err(MutatorError::InvalidValue(
            "task description cannot be empty".to_string(),
        ));
    }
    reject_control_chars(&text, "task description")?;
    fields.description = Some(text);
    Ok(())
}

fn apply_status_op(
    op: &PropertyMutationOp,
    parts: &mut TaskLineParts<'_>,
) -> Result<(), MutatorError> {
    let PropertyMutationOp::Set { value } = op else {
        return Err(MutatorError::InvalidValue(
            "task status cannot be cleared or listed".to_string(),
        ));
    };
    parts.status = task_status_value(value)?;
    Ok(())
}

fn apply_checkbox_op(
    op: &PropertyMutationOp,
    parts: &mut TaskLineParts<'_>,
) -> Result<(), MutatorError> {
    let PropertyMutationOp::Set { value } = op else {
        return Err(MutatorError::InvalidValue(
            "task checkbox cannot be cleared or listed".to_string(),
        ));
    };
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
    Ok(())
}

fn apply_priority_op(
    op: &PropertyMutationOp,
    parts: &mut TaskLineParts<'_>,
) -> Result<(), MutatorError> {
    match op {
        PropertyMutationOp::Set { value } => {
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
            Ok(())
        }
        PropertyMutationOp::Clear => {
            parts.priority = None;
            Ok(())
        }
        _ => Err(MutatorError::InvalidValue(
            "task priority does not support list operations".to_string(),
        )),
    }
}

fn apply_date_op(
    key: &str,
    op: &PropertyMutationOp,
    parts: &mut TaskLineParts<'_>,
    fields: &mut OwnedFields,
) -> Result<(), MutatorError> {
    match op {
        PropertyMutationOp::Set { value } => {
            let text = task_value_text(value).ok_or_else(|| {
                MutatorError::InvalidValue("task date must be a YYYY-MM-DD value".to_string())
            })?;
            if !is_valid_task_date(&text) {
                return Err(MutatorError::InvalidValue(format!(
                    "invalid task date '{text}' (expected YYYY-MM-DD)"
                )));
            }
            fields.date = Some(text);
            Ok(())
        }
        PropertyMutationOp::Clear => {
            match key {
                "due" => parts.due = None,
                "created" => parts.created = None,
                "start" => parts.start = None,
                "scheduled" => parts.scheduled = None,
                _ => parts.done = None,
            }
            Ok(())
        }
        _ => Err(MutatorError::InvalidValue(
            "task dates do not support list operations".to_string(),
        )),
    }
}

fn apply_recurrence_op(
    op: &PropertyMutationOp,
    parts: &mut TaskLineParts<'_>,
    fields: &mut OwnedFields,
) -> Result<(), MutatorError> {
    match op {
        PropertyMutationOp::Set { value } => {
            let text = task_value_text(value).ok_or_else(|| {
                MutatorError::InvalidValue("task recurrence must be text".to_string())
            })?;
            if text.trim().is_empty() {
                return Err(MutatorError::InvalidValue(
                    "task recurrence cannot be empty".to_string(),
                ));
            }
            reject_control_chars(&text, "task recurrence")?;
            fields.recurrence = Some(text);
        }
        PropertyMutationOp::Clear => parts.recurrence = None,
        _ => {}
    }
    Ok(())
}

fn apply_tags_op(
    op: &PropertyMutationOp,
    parsed: &TaskLineRef<'_>,
    fields: &mut OwnedFields,
) -> Result<(), MutatorError> {
    match op {
        PropertyMutationOp::Set { value } => {
            let items = match value {
                TypedValue::List { items } => items
                    .iter()
                    .map(task_tag_text)
                    .collect::<Result<Vec<String>, MutatorError>>()?,
                other => vec![task_tag_text(other)?],
            };
            fields.tags = Some(items);
        }
        PropertyMutationOp::ListAdd { item } => {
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
            fields.tags = Some(tags);
        }
        PropertyMutationOp::ListRemove { item } => {
            let tag = task_tag_text(item)?;
            fields.tags = Some(
                parsed
                    .signifiers
                    .tags
                    .iter()
                    .map(|existing| existing.trim_start_matches('#').to_string())
                    .filter(|existing| existing != &tag)
                    .collect(),
            );
        }
        PropertyMutationOp::Clear => fields.tags = Some(Vec::new()),
    }
    Ok(())
}

pub(crate) fn mutate_task_line_grammar(
    body: &mut BodyOverlay<'_>,
    line_no: u32,
    key: &str,
    op: &PropertyMutationOp,
) -> Result<TaskGrammarOutcome, MutatorError> {
    let current = body.task_line_text(line_no).ok_or_else(|| {
        MutatorError::StaleRow(format!("task row line {line_no} is out of range"))
    })?;
    let parsed = parse_task_line(&current).ok_or_else(|| {
        MutatorError::StaleRow(format!(
            "line {line_no} is not a task line; the row is stale"
        ))
    })?;
    let mut previous_value = task_line_value(&parsed, key);
    if matches!(key, "checked" | "completed")
        && !matches!(parsed.status, TaskStatus::Todo | TaskStatus::Done)
    {
        previous_value = Some(TypedValue::Text {
            value: parsed.status.name().to_string().into(),
        });
    }

    let mut parts = TaskLineParts::from_parsed(&parsed, TaskOverrides::default());
    let mut fields = OwnedFields {
        description: None,
        date: None,
        recurrence: None,
        tags: None,
    };
    apply_grammar_op(key, op, &parsed, &mut parts, &mut fields)?;

    if let Some(description) = &fields.description {
        parts.description = description;
    }
    if let Some(date) = &fields.date {
        match key {
            "due" => parts.due = Some(date),
            "created" => parts.created = Some(date),
            "start" => parts.start = Some(date),
            "scheduled" => parts.scheduled = Some(date),
            _ => parts.done = Some(date),
        }
    }
    if let Some(recurrence) = &fields.recurrence {
        parts.recurrence = Some(recurrence);
    }
    let mut tag_refs: Vec<&str> = Vec::new();
    if let Some(tags) = &fields.tags {
        tag_refs.extend(tags.iter().map(String::as_str));
        parts.tags = &tag_refs;
    }

    let new_line = build_task_line(&parts);
    if new_line == current {
        return Ok(TaskGrammarOutcome {
            key: key.to_string(),
            changed: false,
            previous_value: previous_value.clone(),
            new_value: previous_value,
            line_description: Some(parsed.description.clone()),
        });
    }
    let reparsed = parse_task_line(&new_line);
    let new_value = reparsed.as_ref().and_then(|p| task_line_value(p, key));
    let line_description = reparsed.as_ref().map(|p| p.description.clone());
    body.set_task_line_content(line_no, new_line);
    Ok(TaskGrammarOutcome {
        key: key.to_string(),
        changed: true,
        previous_value,
        new_value,
        line_description,
    })
}
