//! Inline-field value normalization, token formatting, and line-scoped edit primitives.

use std::ops::Range;

use basalt_parser::{
    canonical_inline_key, locate_inline_fields, recognize_task_line, InlineFieldForm,
    InlineFieldMatch,
};
use basalt_types::{inline_str_to_typed, TypedValue};

use crate::types::{reject_control_chars, MutatorError};

/// Filter located inline fields to those a property key addresses: exact raw
/// spelling first, then canonical aliases (mirroring row projection).
pub(crate) fn filter_inline_occurrences(
    all: Vec<InlineFieldMatch>,
    key: &str,
) -> Vec<InlineFieldMatch> {
    let canonical_key = canonical_inline_key(key);
    if key == canonical_key {
        all.into_iter()
            .filter(|occurrence| occurrence.canonical_key == canonical_key)
            .collect()
    } else {
        let exact: Vec<InlineFieldMatch> = all
            .iter()
            .filter(|occurrence| occurrence.raw_key == key)
            .cloned()
            .collect();
        if !exact.is_empty() {
            exact
        } else {
            all.into_iter()
                .filter(|occurrence| occurrence.canonical_key == canonical_key)
                .collect()
        }
    }
}

fn append_inline_value(existing: Option<TypedValue>, next: TypedValue) -> TypedValue {
    match existing {
        None => next,
        Some(TypedValue::List { mut items }) => {
            items.push(next);
            TypedValue::List { items }
        }
        Some(previous) => TypedValue::List {
            items: vec![previous, next],
        },
    }
}

/// Project raw inline-field value strings into their `TypedValue` shape.
pub(crate) fn project_inline_values<'a>(
    values: impl IntoIterator<Item = &'a str>,
) -> Option<TypedValue> {
    let mut projected: Option<TypedValue> = None;
    for raw in values {
        let next = inline_str_to_typed(raw);
        let existing = projected.take();
        projected = Some(append_inline_value(existing, next));
    }
    projected
}

pub(crate) fn inline_projected_value(occurrences: &[InlineFieldMatch]) -> Option<TypedValue> {
    project_inline_values(
        occurrences
            .iter()
            .map(|occurrence| occurrence.value.as_str()),
    )
}

pub(crate) fn normalize_inline_scalar(
    value: &TypedValue,
    multi_list_refused: bool,
) -> Result<Option<TypedValue>, MutatorError> {
    match value {
        TypedValue::Null => Ok(None),
        TypedValue::Text { value } if value.is_empty() => Ok(None),
        TypedValue::Number { value } if !value.is_finite() => {
            Err(MutatorError::InvalidValue("non-finite number".to_string()))
        }
        TypedValue::List { items } => {
            if items.is_empty() {
                Ok(None)
            } else if items.len() == 1 {
                normalize_inline_scalar(&items[0], multi_list_refused)
            } else if multi_list_refused {
                Err(MutatorError::InvalidValue(
                    "inline fields do not support multi-item list set".to_string(),
                ))
            } else {
                Err(MutatorError::InvalidValue(
                    "inline field list operations require a scalar item".to_string(),
                ))
            }
        }
        TypedValue::Duration { .. } | TypedValue::Object { .. } => Err(MutatorError::InvalidValue(
            "unsupported inline field value type".to_string(),
        )),
        other => Ok(Some(other.clone())),
    }
}

pub(crate) fn format_inline_token(value: &TypedValue) -> Result<String, MutatorError> {
    let token = match value {
        TypedValue::Text { value } => value.to_string(),
        TypedValue::Number { value } => {
            if !value.is_finite() {
                return Err(MutatorError::InvalidValue("non-finite number".to_string()));
            }
            if value.fract() == 0.0 && *value >= i64::MIN as f64 && *value <= i64::MAX as f64 {
                format!("{}", *value as i64)
            } else {
                format!("{value}")
            }
        }
        TypedValue::Checkbox { value } => {
            if *value {
                "true".to_string()
            } else {
                "false".to_string()
            }
        }
        TypedValue::Date { value } | TypedValue::DateTime { value } => value.to_string(),
        TypedValue::Link { name, path } => {
            if name.is_empty() || name == path {
                format!("[[{path}]]")
            } else {
                format!("[[{path}|{name}]]")
            }
        }
        TypedValue::Null => String::new(),
        TypedValue::List { .. } | TypedValue::Duration { .. } | TypedValue::Object { .. } => {
            return Err(MutatorError::InvalidValue(
                "unsupported inline field value type".to_string(),
            ));
        }
    };
    reject_control_chars(&token, "inline field value")?;
    Ok(token)
}

fn is_inline_space(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t')
}

pub(crate) struct RemovalEdit {
    pub range: Range<usize>,
    pub delete_line: bool,
}

/// Plan removal of one inline-field occurrence inside `line_text` (which
/// excludes the line ending). `delete_line` marks a bare file-prose field
/// whose whole line disappears.
pub(crate) fn removal_edit_for(line_text: &str, occurrence: &InlineFieldMatch) -> RemovalEdit {
    match occurrence.form {
        InlineFieldForm::Bare => {
            if let Some(checkbox) = recognize_task_line(line_text) {
                RemovalEdit {
                    range: checkbox.content_start..line_text.len(),
                    delete_line: false,
                }
            } else {
                RemovalEdit {
                    range: 0..line_text.len(),
                    delete_line: true,
                }
            }
        }
        InlineFieldForm::Bracket | InlineFieldForm::Parenthesis => {
            let mut start = occurrence.token_range.start;
            let mut end = occurrence.token_range.end;
            let bytes = line_text.as_bytes();
            if start > 0 && is_inline_space(bytes[start - 1]) {
                start -= 1;
            } else if end < bytes.len() && is_inline_space(bytes[end]) {
                end += 1;
            }
            RemovalEdit {
                range: start..end,
                delete_line: false,
            }
        }
    }
}

pub(crate) fn apply_text_edits(input: &str, mut edits: Vec<(Range<usize>, String)>) -> String {
    edits.sort_by_key(|(range, _)| (range.start, range.end));
    let mut merged: Vec<(Range<usize>, String)> = Vec::with_capacity(edits.len());
    for (range, replacement) in edits {
        if let Some((last_range, last_replacement)) = merged.last_mut() {
            if range.start <= last_range.end
                && last_replacement.is_empty()
                && replacement.is_empty()
            {
                last_range.end = last_range.end.max(range.end);
                continue;
            }
        }
        merged.push((range, replacement));
    }
    let mut result = input.to_string();
    for (range, replacement) in merged.into_iter().rev() {
        result.replace_range(range, &replacement);
    }
    result
}

pub(crate) fn validate_inline_key_for_write(key: &str) -> Result<(), MutatorError> {
    if key.is_empty()
        || !key.chars().any(|c| c.is_alphanumeric())
        || !key
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '_' | '-'))
    {
        return Err(MutatorError::InvalidValue(format!(
            "invalid inline field key '{key}'"
        )));
    }
    Ok(())
}

pub(crate) fn inline_value_matches(
    occurrence: &InlineFieldMatch,
    token: &str,
    normalized: &TypedValue,
) -> bool {
    occurrence.value == token || inline_str_to_typed(&occurrence.value) == *normalized
}

/// Locate inline fields on a task line after its checkbox, with ranges local
/// to `line_text` (content without line ending).
pub(crate) fn task_line_fields(
    line_text: &str,
    line_no: u32,
) -> Result<Vec<InlineFieldMatch>, MutatorError> {
    let checkbox = recognize_task_line(line_text).ok_or_else(|| {
        MutatorError::StaleRow(format!(
            "line {line_no} is not a task line; the row is stale"
        ))
    })?;
    let slice_start = checkbox.content_start;
    let mut occurrences = locate_inline_fields(&line_text[slice_start..]);
    for occurrence in &mut occurrences {
        occurrence.value_range = (occurrence.value_range.start + slice_start)
            ..(occurrence.value_range.end + slice_start);
        occurrence.token_range = (occurrence.token_range.start + slice_start)
            ..(occurrence.token_range.end + slice_start);
        occurrence.line_range = 0..line_text.len();
    }
    Ok(occurrences)
}

pub(crate) fn task_fields_for_key(
    line_text: &str,
    line_no: u32,
    key: &str,
) -> Result<Vec<InlineFieldMatch>, MutatorError> {
    Ok(filter_inline_occurrences(
        task_line_fields(line_text, line_no)?,
        key,
    ))
}

pub(crate) fn append_inline_field_to_task_line(
    line_text: &str,
    line_no: u32,
    key: &str,
    token: &str,
) -> Result<String, MutatorError> {
    validate_inline_key_for_write(key)?;
    let checkbox = recognize_task_line(line_text).ok_or_else(|| {
        MutatorError::StaleRow(format!(
            "line {line_no} is not a task line; the row is stale"
        ))
    })?;
    let content = &line_text[checkbox.content_start..];
    if content.trim().is_empty() {
        Ok(format!(
            "{} {key}:: {token}",
            &line_text[..checkbox.content_start]
        ))
    } else {
        let separator = if content.chars().last().is_some_and(char::is_whitespace) {
            ""
        } else {
            " "
        };
        Ok(format!("{line_text}{separator}[{key}:: {token}]"))
    }
}

pub(crate) fn append_task_line_inline_edit(
    line_text: &str,
    occurrence: &InlineFieldMatch,
    token: &str,
) -> Result<(Range<usize>, String), MutatorError> {
    validate_inline_key_for_write(&occurrence.raw_key)?;
    match occurrence.form {
        InlineFieldForm::Bare => {
            let original = &line_text[occurrence.token_range.clone()];
            let leading_len = original.len() - original.trim_start_matches([' ', '\t']).len();
            let trailing_start = original.trim_end_matches([' ', '\t']).len();
            let pair = format!(
                "[{}:: {}] [{}:: {token}]",
                occurrence.raw_key, occurrence.value, occurrence.raw_key
            );
            Ok((
                occurrence.token_range.clone(),
                format!(
                    "{}{pair}{}",
                    &original[..leading_len],
                    &original[trailing_start..]
                ),
            ))
        }
        InlineFieldForm::Bracket | InlineFieldForm::Parenthesis => {
            let separator = if line_text.chars().last().is_some_and(char::is_whitespace) {
                ""
            } else {
                " "
            };
            let field = if occurrence.form == InlineFieldForm::Bracket {
                format!("[{}:: {token}]", occurrence.raw_key)
            } else {
                format!("({}:: {token})", occurrence.raw_key)
            };
            let position = line_text.len();
            Ok((position..position, format!("{separator}{field}")))
        }
    }
}
