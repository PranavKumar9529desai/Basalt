//! Inline-field edit planning and byte-range rewriting.
//!
//! Locates inline fields at edit time from the current note text and returns
//! surgical byte-range edits that preserve every non-target byte and both LF
//! and CRLF line endings.

use std::ops::Range;

use basalt_parser::{
    canonical_inline_key, locate_inline_fields, recognize_task_line, InlineFieldForm,
    InlineFieldMatch,
};
use basalt_tables::project_inline_values;
use basalt_types::{split_line_ending, TypedValue};

use super::{line_span, reject_control_chars, MutatorError, PropertyTarget};

mod edit;
pub(super) use edit::mutate_inline_field_occurrences;

/// Filter located inline fields to those a property key addresses: exact raw
/// spelling first, then canonical aliases (mirroring row projection).
pub(super) fn filter_inline_occurrences(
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

pub(super) fn inline_occurrences(input: &str, key: &str) -> Vec<InlineFieldMatch> {
    filter_inline_occurrences(locate_inline_fields(input), key)
}

#[derive(Clone, Copy)]
pub(super) enum InlineSurface {
    File,
    Task { line_no: u32 },
}

impl InlineSurface {
    fn target(self) -> PropertyTarget {
        match self {
            Self::File => PropertyTarget::InlineBody,
            Self::Task { .. } => PropertyTarget::InlineTask,
        }
    }
}

/// Locate inline fields on one task line (after its checkbox), with ranges
/// into the whole `input`. Missing/non-task lines are stale-row errors.
pub(super) fn task_line_inline_occurrences(
    input: &str,
    line_no: u32,
) -> Result<Vec<InlineFieldMatch>, MutatorError> {
    let span = line_span(input, line_no).ok_or_else(|| {
        MutatorError::StaleRow(format!("task row line {line_no} is out of range"))
    })?;
    let raw = &input[span.clone()];
    let (line_text, _) = split_line_ending(raw);
    let checkbox = recognize_task_line(line_text).ok_or_else(|| {
        MutatorError::StaleRow(format!(
            "line {line_no} is not a task line; the row is stale"
        ))
    })?;
    let slice_start = span.start + checkbox.content_start;
    let slice_end = span.start + line_text.len();
    let mut occurrences = locate_inline_fields(&input[slice_start..slice_end]);
    for occurrence in &mut occurrences {
        occurrence.value_range = (occurrence.value_range.start + slice_start)
            ..(occurrence.value_range.end + slice_start);
        occurrence.token_range = (occurrence.token_range.start + slice_start)
            ..(occurrence.token_range.end + slice_start);
        occurrence.line_range = span.clone();
    }
    Ok(occurrences)
}

/// Description of the (edited) task line, used as the stale-line replay guard.
pub(super) fn task_line_description_after(
    input: &str,
    line_no: u32,
) -> Result<String, MutatorError> {
    let span = line_span(input, line_no).ok_or_else(|| {
        MutatorError::StaleRow(format!("task row line {line_no} is out of range"))
    })?;
    let raw = &input[span];
    let (line_text, _) = split_line_ending(raw);
    parse_task_description(line_text, line_no)
}

fn parse_task_description(line_text: &str, line_no: u32) -> Result<String, MutatorError> {
    basalt_task::parse_task_line(line_text)
        .map(|parsed| parsed.description)
        .ok_or_else(|| {
            MutatorError::StaleRow(format!(
                "line {line_no} is not a task line; the row is stale"
            ))
        })
}

fn inline_projected_value(occurrences: &[InlineFieldMatch]) -> Option<TypedValue> {
    project_inline_values(
        occurrences
            .iter()
            .map(|occurrence| occurrence.value.as_str()),
    )
}

fn normalize_inline_scalar(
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

fn format_inline_token(value: &TypedValue) -> Result<String, MutatorError> {
    let token = match value {
        TypedValue::Text { value } => value.clone(),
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
        TypedValue::Date { value } | TypedValue::DateTime { value } => value.clone(),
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

fn removal_edit_for(input: &str, occurrence: &InlineFieldMatch) -> (Range<usize>, String) {
    match occurrence.form {
        InlineFieldForm::Bare => {
            let line = &input[occurrence.line_range.clone()];
            let (content, _) = split_line_ending(line);
            if let Some(checkbox) = recognize_task_line(content) {
                let start = occurrence.line_range.start + checkbox.content_start;
                let end = occurrence.line_range.start + content.len();
                (start..end, String::new())
            } else {
                (occurrence.line_range.clone(), String::new())
            }
        }
        InlineFieldForm::Bracket | InlineFieldForm::Parenthesis => {
            let token = occurrence.token_range.clone();
            let bytes = input.as_bytes();
            let mut start = token.start;
            let mut end = token.end;
            if start > 0 && is_inline_space(bytes[start - 1]) {
                start -= 1;
            } else if end < bytes.len() && is_inline_space(bytes[end]) {
                end += 1;
            }
            (start..end, String::new())
        }
    }
}

fn apply_text_edits(input: &str, mut edits: Vec<(Range<usize>, String)>) -> String {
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

fn validate_inline_key_for_write(key: &str) -> Result<(), MutatorError> {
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
