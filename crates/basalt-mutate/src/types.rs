//! Typed mutation requests, wire payloads, and error/skip codes.

use basalt_types::TypedValue;
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Operation to apply to a single note property.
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

/// Which surface a row-property mutation resolved to, carried on undo/redo as
/// a replay hint so a cleared inline field returns inline instead of leaking
/// into frontmatter (or vice versa).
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
    pub read_only_body_tags: Vec<String>,
    /// Resolved write surface; `None` for task grammar edits that a target
    /// hint does not govern.
    pub target: Option<PropertyTarget>,
}

/// Request to mutate one property of one row (file or task).
#[derive(Debug, Clone, Copy)]
pub struct RowPropertyRequest<'a> {
    pub row_id: &'a str,
    pub property: &'a str,
    pub op: &'a PropertyMutationOp,
    pub expected_line: Option<&'a str>,
    pub target: Option<PropertyTarget>,
}

#[derive(Debug, Error, Clone, PartialEq, Eq)]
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

/// Typed narrow subset mirroring the skip codes emitted by the command layer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum MutationSkipCode {
    StaleRow,
    ReadOnlyProperty,
    InvalidValue,
    InvalidFrontmatter,
    EmptyProperty,
}

impl From<&MutatorError> for MutationSkipCode {
    fn from(error: &MutatorError) -> Self {
        match error {
            MutatorError::StaleRow(_) => Self::StaleRow,
            MutatorError::ReadOnlyProperty(_) => Self::ReadOnlyProperty,
            MutatorError::InvalidValue(_) => Self::InvalidValue,
            MutatorError::InvalidFrontmatter(_) => Self::InvalidFrontmatter,
            MutatorError::EmptyProperty => Self::EmptyProperty,
        }
    }
}

impl MutationSkipCode {
    #[must_use]
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::StaleRow => "staleRow",
            Self::ReadOnlyProperty => "readOnlyProperty",
            Self::InvalidValue => "invalidValue",
            Self::InvalidFrontmatter => "invalidFrontmatter",
            Self::EmptyProperty => "emptyProperty",
        }
    }
}

/// Keys a task row exposes but no edit may target.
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

/// Strip the `note.` namespace prefix while preserving explicit `file.*` and
/// `formula.*` names (mirrors `basalt_bases::de_canonicalize`).
pub(crate) fn de_canonicalize(id: &str) -> String {
    if id == "file.file" {
        return "file".to_string();
    }
    if let Some(rest) = id.strip_prefix("note.") {
        let namespace = rest.split('.').next().unwrap_or("");
        if !matches!(namespace, "file" | "formula" | "note") {
            return rest.to_string();
        }
    }
    id.to_string()
}

/// Resolve the namespace part of a property identifier without requiring the
/// key to be valid YAML (inline fields allow spaces and wrappers).
pub(crate) fn resolve_property_input(property: &str) -> Result<String, MutatorError> {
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

/// Normalize a property identifier into the canonical frontmatter key.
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
/// rows append `#<1-based line>`.
#[must_use]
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

pub(crate) fn reject_control_chars(text: &str, what: &str) -> Result<(), MutatorError> {
    if text.chars().any(|c| c.is_control()) {
        return Err(MutatorError::InvalidValue(format!(
            "{what} cannot contain control characters"
        )));
    }
    Ok(())
}
