//! Canonical Base property mutator built on [`basalt_parser::parse_frontmatter`]
//! and [`basalt_types::frontmatter_bounds`].
//!
//! Performs surgical byte-range edits on YAML frontmatter, note-body inline
//! fields, and task-line fields so unrelated keys, comments, prose, wrappers,
//! and markdown body content are preserved byte-for-byte, and returns
//! key-scoped undo/redo payloads.

use std::ops::Range;

use basalt_types::TypedValue;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::config::de_canonicalize;

mod frontmatter;
mod inline;
mod task;

pub use frontmatter::mutate_frontmatter_property;

/// Operation to apply to a single base property on one note.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum PropertyMutationOp {
    /// Set the property to `value` (empty text `""`, empty list `[]`, or `Null` removes the key).
    Set { value: TypedValue },
    /// Append `item` to a list property (creating a 1-item list if absent, deduplicating).
    ListAdd { item: TypedValue },
    /// Remove `item` from a list property (removing the key if the list becomes empty).
    ListRemove { item: TypedValue },
    /// Remove the property key from frontmatter.
    Clear,
}

/// Which surface a row-property mutation resolved to, and the replay hint
/// carried on undo/redo so a cleared inline field returns inline instead of
/// leaking into frontmatter (or vice versa).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum PropertyTarget {
    Frontmatter,
    InlineBody,
    InlineTask,
}

/// Key-scoped inverse/forward payload for undo and redo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct PropertyUndoPayload {
    pub path: String,
    /// Row the edit belongs to (`path#line` for task rows); absent for files.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub row_id: Option<String>,
    /// Task-row replay guard: description the line must still hold.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub expected_line: Option<String>,
    /// Surface the edit actually wrote; undo/redo forwards it as a hint.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub target: Option<PropertyTarget>,
    pub key: String,
    #[ts(optional = nullable)]
    pub previous_value: Option<TypedValue>,
    #[ts(optional = nullable)]
    pub new_value: Option<TypedValue>,
}

/// Result of mutating a single note property in memory.
#[derive(Debug, Clone, PartialEq)]
pub struct NotePropertyEdit {
    pub key: String,
    pub content: String,
    pub changed: bool,
    pub previous_value: Option<TypedValue>,
    pub new_value: Option<TypedValue>,
    /// Description of the task line after the edit (task rows only); stamped
    /// into undo payloads as the stale-line replay guard.
    pub line_description: Option<String>,
    /// Inline `#tags` found in the markdown body when mutating `tags`/`file.tags`.
    /// Body `#tags` are never modified by the mutator and remain read-only.
    pub read_only_body_tags: Vec<String>,
    /// Resolved write surface; `None` for task grammar edits that a target
    /// hint does not govern.
    pub target: Option<PropertyTarget>,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum MutatorError {
    #[error("property '{0}' is read-only and cannot be mutated")]
    ReadOnlyProperty(String),
    #[error("property name cannot be empty")]
    EmptyProperty,
    #[error("invalid frontmatter YAML: {0}")]
    InvalidFrontmatter(String),
    #[error("invalid property value: {0}")]
    InvalidValue(String),
    #[error("{0}")]
    StaleRow(String),
}

impl MutatorError {
    /// Machine-readable refusal code for batch skip reporting.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            MutatorError::ReadOnlyProperty(_) => "readOnlyProperty",
            MutatorError::StaleRow(_) => "staleRow",
            MutatorError::InvalidValue(_) => "invalidValue",
            MutatorError::InvalidFrontmatter(_) => "invalidFrontmatter",
            MutatorError::EmptyProperty => "emptyProperty",
        }
    }
}

/// Resolve the namespace part of a Base property identifier without requiring
/// the key to be valid YAML (inline fields allow spaces and wrappers).
pub(super) fn resolve_property_input(property: &str) -> Result<String, MutatorError> {
    let trimmed = property.trim();
    if trimmed.is_empty() {
        return Err(MutatorError::EmptyProperty);
    }
    if trimmed == "file.tags" {
        return Ok("tags".to_string());
    }
    if trimmed.starts_with("file.") || trimmed.starts_with("formula.") {
        return Err(MutatorError::ReadOnlyProperty(trimmed.to_string()));
    }
    if matches!(trimmed, "tasks.total" | "tasks.done" | "tasks.open") {
        return Err(MutatorError::ReadOnlyProperty(trimmed.to_string()));
    }
    let key = de_canonicalize(trimmed);
    if key.is_empty() {
        return Err(MutatorError::EmptyProperty);
    }
    Ok(key)
}

/// Normalize a Base property identifier into the canonical frontmatter key.
///
/// - `note.<prop>` -> `<prop>`
/// - `file.tags` -> `tags`
/// - Any other `file.*` or `formula.*` -> `MutatorError::ReadOnlyProperty`
pub fn resolve_mutable_property_key(property: &str) -> Result<String, MutatorError> {
    let key = resolve_property_input(property)?;
    if !is_valid_frontmatter_key(&key) {
        return Err(MutatorError::InvalidValue(format!(
            "invalid frontmatter key '{key}'"
        )));
    }
    Ok(key)
}

fn is_valid_frontmatter_key(key: &str) -> bool {
    let mut chars = key.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_alphanumeric() && first != '_' && first != '-' {
        return false;
    }
    chars.all(|c| c.is_alphanumeric() || c == '_' || c == '-')
}

/// Split a row id into (path, task line). File rows are bare paths; task
/// rows append `#<1-based line>`. A trailing `#<digits>` only counts after
/// a separator, so paths containing `#` stay file rows.
pub fn parse_row_id(row_id: &str) -> (String, Option<u32>) {
    if let Some(hash) = row_id.rfind('#') {
        let suffix = &row_id[hash + 1..];
        let all_digits = !suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_digit());
        if hash > 0 && all_digits {
            if let Ok(line) = suffix.parse::<u32>() {
                if line > 0 {
                    return (row_id[..hash].to_string(), Some(line));
                }
            }
        }
    }
    (row_id.to_string(), None)
}

/// Mutate one property of one row. File rows delegate to the frontmatter or
/// inline-field mutator; task rows rewrite the task line (inline field or
/// canonical serializer) or fall back to the containing note's frontmatter.
pub fn mutate_row_property(
    input: &str,
    row_id: &str,
    property: &str,
    op: &PropertyMutationOp,
) -> Result<NotePropertyEdit, MutatorError> {
    mutate_row_property_request(
        input,
        &RowPropertyRequest {
            row_id,
            property,
            op,
            expected_line: None,
            target: None,
        },
    )
}

/// [`mutate_row_property`] with a stale-line guard for task rows: when
/// `expected_line` is `Some(description)`, the target line must still hold
/// that description or the edit is refused instead of rewriting whichever
/// task shifted into the row's line number.
pub fn mutate_row_property_guarded(
    input: &str,
    row_id: &str,
    property: &str,
    op: &PropertyMutationOp,
    expected_line: Option<&str>,
) -> Result<NotePropertyEdit, MutatorError> {
    mutate_row_property_request(
        input,
        &RowPropertyRequest {
            row_id,
            property,
            op,
            expected_line,
            target: None,
        },
    )
}

/// Request to mutate one property of one row (file or task). Carries the
/// optional stale-line guard and write-surface target hint together.
#[derive(Debug, Clone, Copy)]
pub struct RowPropertyRequest<'a> {
    pub row_id: &'a str,
    pub property: &'a str,
    pub op: &'a PropertyMutationOp,
    pub expected_line: Option<&'a str>,
    pub target: Option<PropertyTarget>,
}

/// Mutate one property of one row through [`RowPropertyRequest`].
pub fn mutate_row_property_request(
    input: &str,
    request: &RowPropertyRequest<'_>,
) -> Result<NotePropertyEdit, MutatorError> {
    let (_path, line) = parse_row_id(request.row_id);
    match line {
        None => mutate_file_row_property(input, request.property, request.op, request.target),
        Some(line) => task::mutate_task_row_property(
            input,
            line,
            request.property,
            request.op,
            request.expected_line,
            request.target,
        ),
    }
}

/// File-row mutation with an optional target hint (no stale-line guard).
pub fn mutate_file_row_property(
    input: &str,
    property: &str,
    op: &PropertyMutationOp,
    target: Option<PropertyTarget>,
) -> Result<NotePropertyEdit, MutatorError> {
    let key = resolve_property_input(property)?;
    let inline_matches = inline::inline_occurrences(input, &key);
    let frontmatter_has_key = frontmatter::frontmatter_contains_projected_key(input, &key);
    let builtin_file_tags = property.trim() == "file.tags";
    let route = if builtin_file_tags {
        PropertyTarget::Frontmatter
    } else {
        match target {
            Some(PropertyTarget::Frontmatter) => PropertyTarget::Frontmatter,
            Some(PropertyTarget::InlineBody) if !frontmatter_has_key => PropertyTarget::InlineBody,
            _ if frontmatter_has_key => PropertyTarget::Frontmatter,
            _ if !inline_matches.is_empty() => PropertyTarget::InlineBody,
            _ => PropertyTarget::Frontmatter,
        }
    };
    match route {
        PropertyTarget::Frontmatter => mutate_frontmatter_property(input, property, op),
        PropertyTarget::InlineBody => inline::mutate_inline_field_occurrences(
            input,
            inline_matches,
            &key,
            op,
            inline::InlineSurface::File,
        ),
        PropertyTarget::InlineTask => unreachable!("file rows never resolve to a task-line target"),
    }
}

/// Keys a task row exposes but no edit may target: derived/internal fields
/// that do not correspond to anything writable on the task line or in the
/// parent note's frontmatter.
pub(crate) const TASK_INTERNAL_KEYS: &[&str] = &[
    "line",
    "path",
    "task",
    "annotated",
    "outlinks",
    "section",
    "id",
    "dependsOn",
];

pub(super) fn reject_control_chars(text: &str, what: &str) -> Result<(), MutatorError> {
    if text.chars().any(|c| c.is_control()) {
        return Err(MutatorError::InvalidValue(format!(
            "{what} cannot contain control characters"
        )));
    }
    Ok(())
}

/// Byte span of 1-based `line_no` including its terminator when present.
pub(super) fn line_span(input: &str, line_no: u32) -> Option<Range<usize>> {
    let index = line_no.checked_sub(1)? as usize;
    let mut start = 0usize;
    for (position, line) in input.split_inclusive('\n').enumerate() {
        if position == index {
            return Some(start..start + line.len());
        }
        start += line.len();
    }
    None
}

#[cfg(test)]
mod tests;
