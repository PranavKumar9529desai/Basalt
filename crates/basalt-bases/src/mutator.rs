//! Canonical Base property mutator built on [`basalt_parser::parse_frontmatter`]
//! and [`basalt_types::frontmatter_bounds`].
//!
//! Performs surgical byte-range edits on YAML frontmatter so unrelated keys,
//! comments, multi-line list indentation, and markdown body content are
//! preserved byte-for-byte, and returns key-scoped undo/redo payloads.

use std::ops::Range;

use basalt_parser::{
    canonical_inline_key, extract_metadata, locate_inline_fields, parse_frontmatter,
    recognize_task_line, InlineFieldForm, InlineFieldMatch,
};
use basalt_task::{
    build_task_line, parse_task_line, priority_from_name, status_from_name, status_from_symbol,
    TaskLineParts, TaskOverrides,
};
use basalt_types::{
    frontmatter_bounds, inline_str_to_typed, FrontmatterDiagnosticKind, TaskStatus, TypedValue,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::config::de_canonicalize;

/// Operation to apply to a single frontmatter property on one note.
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

/// Result of mutating a single note's frontmatter in memory.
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
fn resolve_property_input(property: &str) -> Result<String, MutatorError> {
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

/// Mutate a single frontmatter property on `input` markdown, returning the
/// updated markdown and key-scoped undo metadata.
pub fn mutate_frontmatter_property(
    input: &str,
    property: &str,
    op: &PropertyMutationOp,
) -> Result<NotePropertyEdit, MutatorError> {
    let key = resolve_mutable_property_key(property)?;
    let model = parse_frontmatter(input);

    if let Some(diag) = model
        .diagnostics
        .iter()
        .find(|d| d.kind == FrontmatterDiagnosticKind::InvalidYaml)
    {
        return Err(MutatorError::InvalidFrontmatter(diag.message.clone()));
    }

    let bounds = frontmatter_bounds(input);
    let body_start = bounds.map_or(0, |b| b.body_start);
    let read_only_body_tags = if key == "tags" {
        extract_metadata(&input[body_start..])
            .tags
            .iter()
            .map(ToString::to_string)
            .collect()
    } else {
        Vec::new()
    };

    let existing_entry = model.entries.iter().find(|e| e.key == key);
    let previous_value = existing_entry
        .map(|e| e.value.clone())
        .filter(|v| !matches!(v, TypedValue::Null));

    let target_value = compute_target_value(&key, previous_value.as_ref(), op)?;
    if target_value == previous_value {
        return Ok(NotePropertyEdit {
            key,
            content: input.to_string(),
            changed: false,
            previous_value,
            new_value: target_value,
            line_description: None,
            read_only_body_tags,
            target: Some(PropertyTarget::Frontmatter),
        });
    }

    let content = apply_edit(input, bounds, existing_entry, &key, target_value.as_ref())?;
    Ok(NotePropertyEdit {
        key,
        content,
        changed: true,
        previous_value,
        new_value: target_value,
        line_description: None,
        read_only_body_tags,
        target: Some(PropertyTarget::Frontmatter),
    })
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

/// Mutate one property of one row. File rows delegate to the frontmatter
/// mutator; task rows rewrite the single checkbox line through the
/// canonical `basalt-task` serializer, preserving every signifier the
/// edit does not name.
pub fn mutate_row_property(
    input: &str,
    row_id: &str,
    property: &str,
    op: &PropertyMutationOp,
) -> Result<NotePropertyEdit, MutatorError> {
    mutate_row_property_guarded(input, row_id, property, op, None)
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
    mutate_row_property_guarded_with_target(input, row_id, property, op, expected_line, None)
}

/// [`mutate_row_property_guarded`] with an optional target hint from undo/redo.
pub fn mutate_row_property_guarded_with_target(
    input: &str,
    row_id: &str,
    property: &str,
    op: &PropertyMutationOp,
    expected_line: Option<&str>,
    target: Option<PropertyTarget>,
) -> Result<NotePropertyEdit, MutatorError> {
    let (_path, line) = parse_row_id(row_id);
    match line {
        None => mutate_file_row_property(input, property, op, target),
        Some(line) => mutate_task_row_property(input, line, property, op, expected_line, target),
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
    let inline_matches = inline_occurrences(input, &key);
    let frontmatter_has_key = frontmatter_contains_exact_key(input, &key);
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
        PropertyTarget::InlineBody => {
            mutate_inline_field_occurrences(input, inline_matches, &key, op, InlineSurface::File)
        }
        PropertyTarget::InlineTask => unreachable!("file rows never resolve to a task-line target"),
    }
}

fn frontmatter_contains_exact_key(input: &str, key: &str) -> bool {
    parse_frontmatter(input)
        .entries
        .iter()
        .any(|entry| entry.key == key)
}

fn filter_inline_occurrences(all: Vec<InlineFieldMatch>, key: &str) -> Vec<InlineFieldMatch> {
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

fn inline_occurrences(input: &str, key: &str) -> Vec<InlineFieldMatch> {
    filter_inline_occurrences(locate_inline_fields(input), key)
}

#[derive(Clone, Copy)]
enum InlineSurface {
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

fn split_line_ending(raw: &str) -> (&str, &str) {
    match raw.strip_suffix("\r\n") {
        Some(text) => (text, "\r\n"),
        None => match raw.strip_suffix('\n') {
            Some(text) => (text, "\n"),
            None => (raw, ""),
        },
    }
}

fn task_line_inline_occurrences(input: &str, line_no: u32) -> Option<Vec<InlineFieldMatch>> {
    let lines: Vec<&str> = input.split_inclusive('\n').collect();
    let index = line_no.checked_sub(1)? as usize;
    let raw = *lines.get(index)?;
    let line_start: usize = lines[..index].iter().map(|line| line.len()).sum();
    let (line_text, _) = split_line_ending(raw);
    let checkbox = recognize_task_line(line_text)?;
    let slice_start = line_start + checkbox.content_start;
    let slice_end = line_start + line_text.len();
    if slice_start > slice_end || slice_end > input.len() {
        return Some(Vec::new());
    }
    let mut occurrences = locate_inline_fields(&input[slice_start..slice_end]);
    for occurrence in &mut occurrences {
        occurrence.value_range = (occurrence.value_range.start + slice_start)
            ..(occurrence.value_range.end + slice_start);
        occurrence.token_range = (occurrence.token_range.start + slice_start)
            ..(occurrence.token_range.end + slice_start);
        occurrence.line_range = line_start..(line_start + raw.len());
    }
    Some(occurrences)
}

fn task_line_description_after(input: &str, line_no: u32) -> Option<String> {
    let lines: Vec<&str> = input.split_inclusive('\n').collect();
    let index = line_no.checked_sub(1)? as usize;
    let raw = *lines.get(index)?;
    let (line_text, _) = split_line_ending(raw);
    parse_task_line(line_text).map(|parsed| parsed.description)
}

fn inline_projected_value(occurrences: &[InlineFieldMatch]) -> Option<TypedValue> {
    match occurrences {
        [] => None,
        [only] => Some(inline_str_to_typed(&only.value)),
        many => Some(TypedValue::List {
            items: many
                .iter()
                .map(|occurrence| inline_str_to_typed(&occurrence.value))
                .collect(),
        }),
    }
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
            let content = line
                .strip_suffix("\r\n")
                .or_else(|| line.strip_suffix('\n'))
                .unwrap_or(line);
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

fn append_bare_inline_field(input: &str, key: &str, token: &str) -> Result<String, MutatorError> {
    validate_inline_key_for_write(key)?;
    let line = format!("{key}:: {token}");
    let nl = detect_newline(input);
    if input.is_empty() {
        Ok(line)
    } else if input.ends_with('\n') {
        Ok(format!("{input}{line}{nl}"))
    } else {
        Ok(format!("{input}{nl}{line}"))
    }
}

fn append_after_line_edit(
    input: &str,
    occurrence: &InlineFieldMatch,
    token: &str,
) -> (Range<usize>, String) {
    let line = &input[occurrence.line_range.clone()];
    let nl = if line.ends_with("\r\n") {
        "\r\n"
    } else if line.ends_with('\n') {
        "\n"
    } else {
        detect_newline(input)
    };
    let trimmed = line.trim_start_matches([' ', '\t']);
    let indent = &line[..line.len() - trimmed.len()];
    let new_line = format!("{indent}{}:: {token}", occurrence.raw_key);
    if line.ends_with('\n') {
        (
            occurrence.line_range.end..occurrence.line_range.end,
            format!("{new_line}{nl}"),
        )
    } else {
        (
            occurrence.line_range.end..occurrence.line_range.end,
            format!("{nl}{new_line}"),
        )
    }
}

fn append_inline_field_to_task_line(
    input: &str,
    line_no: u32,
    key: &str,
    token: &str,
) -> Result<String, MutatorError> {
    validate_inline_key_for_write(key)?;
    let lines: Vec<&str> = input.split_inclusive('\n').collect();
    let index = (line_no - 1) as usize;
    let raw = lines.get(index).copied().ok_or_else(|| {
        MutatorError::StaleRow(format!("task row line {line_no} is out of range"))
    })?;
    let (line_text, ending) = split_line_ending(raw);
    let checkbox = recognize_task_line(line_text).ok_or_else(|| {
        MutatorError::StaleRow(format!(
            "line {line_no} is not a task line; the row is stale"
        ))
    })?;
    let content = &line_text[checkbox.content_start..];
    let new_line = if content.trim().is_empty() {
        format!("{} {key}:: {token}", &line_text[..checkbox.content_start])
    } else {
        let separator = if content.chars().last().is_some_and(char::is_whitespace) {
            ""
        } else {
            " "
        };
        format!("{line_text}{separator}[{key}:: {token}]")
    };
    let mut out = String::with_capacity(input.len() + new_line.len());
    for (position, part) in lines.iter().enumerate() {
        if position == index {
            out.push_str(&new_line);
            out.push_str(ending);
        } else {
            out.push_str(part);
        }
    }
    Ok(out)
}

fn append_task_line_inline_edit(
    input: &str,
    occurrence: &InlineFieldMatch,
    token: &str,
) -> Result<(Range<usize>, String), MutatorError> {
    validate_inline_key_for_write(&occurrence.raw_key)?;
    let line = &input[occurrence.line_range.clone()];
    let (line_text, _) = split_line_ending(line);
    let separator = if line_text.chars().last().is_some_and(char::is_whitespace) {
        ""
    } else {
        " "
    };
    let field = match occurrence.form {
        InlineFieldForm::Bracket => format!("[{}:: {token}]", occurrence.raw_key),
        InlineFieldForm::Parenthesis => format!("({}:: {token})", occurrence.raw_key),
        InlineFieldForm::Bare => {
            return Err(MutatorError::InvalidValue(
                "bare task inline fields cannot be listed on the same task line".to_string(),
            ))
        }
    };
    let position = occurrence.line_range.start + line_text.len();
    Ok((position..position, format!("{separator}{field}")))
}

fn finish_inline_edit(
    input: &str,
    updated: String,
    key: &str,
    previous_value: Option<TypedValue>,
    surface: InlineSurface,
) -> Result<NotePropertyEdit, MutatorError> {
    let changed = updated != input;
    let new_value = if changed {
        match surface {
            InlineSurface::File => inline_projected_value(&inline_occurrences(&updated, key)),
            InlineSurface::Task { line_no } => task_line_inline_occurrences(&updated, line_no)
                .map(|occurrences| {
                    inline_projected_value(&filter_inline_occurrences(occurrences, key))
                })
                .unwrap_or(None),
        }
    } else {
        previous_value.clone()
    };
    let line_description = match surface {
        InlineSurface::File => None,
        InlineSurface::Task { line_no } => task_line_description_after(&updated, line_no),
    };
    Ok(NotePropertyEdit {
        key: key.to_string(),
        content: updated,
        changed,
        previous_value,
        new_value,
        line_description,
        read_only_body_tags: Vec::new(),
        target: Some(surface.target()),
    })
}

fn mutate_inline_field_occurrences(
    input: &str,
    occurrences: Vec<InlineFieldMatch>,
    key: &str,
    op: &PropertyMutationOp,
    surface: InlineSurface,
) -> Result<NotePropertyEdit, MutatorError> {
    let previous_value = inline_projected_value(&occurrences);
    let mut edits: Vec<(Range<usize>, String)> = Vec::new();
    match op {
        PropertyMutationOp::Set { value } => match normalize_inline_scalar(value, true)? {
            None => {
                for occurrence in &occurrences {
                    edits.push(removal_edit_for(input, occurrence));
                }
            }
            Some(normalized) => {
                let token = format_inline_token(&normalized)?;
                if occurrences.is_empty() {
                    let updated = match surface {
                        InlineSurface::File => append_bare_inline_field(input, key, &token)?,
                        InlineSurface::Task { line_no } => {
                            append_inline_field_to_task_line(input, line_no, key, &token)?
                        }
                    };
                    return finish_inline_edit(input, updated, key, previous_value, surface);
                }
                edits.push((occurrences[0].value_range.clone(), token));
                for occurrence in occurrences.iter().skip(1) {
                    edits.push(removal_edit_for(input, occurrence));
                }
            }
        },
        PropertyMutationOp::Clear => {
            for occurrence in &occurrences {
                edits.push(removal_edit_for(input, occurrence));
            }
        }
        PropertyMutationOp::ListAdd { item } => {
            let Some(normalized) = normalize_inline_scalar(item, false)? else {
                return finish_inline_edit(input, input.to_string(), key, previous_value, surface);
            };
            let token = format_inline_token(&normalized)?;
            let token_value = inline_str_to_typed(&token);
            if occurrences.iter().any(|occurrence| {
                occurrence.value == token || inline_str_to_typed(&occurrence.value) == token_value
            }) {
                return finish_inline_edit(input, input.to_string(), key, previous_value, surface);
            }
            if let Some(last) = occurrences.last() {
                match surface {
                    InlineSurface::File => edits.push(append_after_line_edit(input, last, &token)),
                    InlineSurface::Task { .. } if last.form == InlineFieldForm::Bare => {
                        edits.push(append_after_line_edit(input, last, &token));
                    }
                    InlineSurface::Task { .. } => {
                        edits.push(append_task_line_inline_edit(input, last, &token)?);
                    }
                }
            } else {
                let updated = match surface {
                    InlineSurface::File => append_bare_inline_field(input, key, &token)?,
                    InlineSurface::Task { line_no } => {
                        append_inline_field_to_task_line(input, line_no, key, &token)?
                    }
                };
                return finish_inline_edit(input, updated, key, previous_value, surface);
            }
        }
        PropertyMutationOp::ListRemove { item } => {
            let Some(normalized) = normalize_inline_scalar(item, false)? else {
                return finish_inline_edit(input, input.to_string(), key, previous_value, surface);
            };
            let token = format_inline_token(&normalized)?;
            for occurrence in &occurrences {
                if occurrence.value == token || inline_str_to_typed(&occurrence.value) == normalized
                {
                    edits.push(removal_edit_for(input, occurrence));
                }
            }
        }
    }
    let updated = if edits.is_empty() {
        input.to_string()
    } else {
        apply_text_edits(input, edits)
    };
    finish_inline_edit(input, updated, key, previous_value, surface)
}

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

fn reject_control_chars(text: &str, what: &str) -> Result<(), MutatorError> {
    if text.chars().any(|c| c.is_control()) {
        return Err(MutatorError::InvalidValue(format!(
            "{what} cannot contain control characters"
        )));
    }
    Ok(())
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

fn mutate_task_row_property(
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
    let lines: Vec<&str> = input.split_inclusive('\n').collect();
    let index = (line_no - 1) as usize;
    let raw = lines.get(index).copied().ok_or_else(|| {
        MutatorError::StaleRow(format!("task row line {line_no} is out of range"))
    })?;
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
    let inline_matches = filter_inline_occurrences(
        task_line_inline_occurrences(input, line_no).unwrap_or_default(),
        &key,
    );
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
    for (position, part) in lines.iter().enumerate() {
        if position == index {
            content.push_str(&new_line);
            content.push_str(ending);
        } else {
            content.push_str(part);
        }
    }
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

fn is_empty_value(value: &TypedValue) -> bool {
    match value {
        TypedValue::Null => true,
        TypedValue::Text { value } => value.is_empty(),
        TypedValue::List { items } => items.is_empty(),
        _ => false,
    }
}

fn normalize_item(key: &str, value: TypedValue) -> Result<TypedValue, MutatorError> {
    match value {
        TypedValue::Number { value: n } if !n.is_finite() => {
            Err(MutatorError::InvalidValue("non-finite number".to_string()))
        }
        TypedValue::Text { value: s } if key == "tags" => {
            let clean = s.strip_prefix('#').unwrap_or(&s).to_string();
            Ok(TypedValue::Text { value: clean })
        }
        TypedValue::List { items } => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                let norm = normalize_item(key, item)?;
                if !is_empty_value(&norm) {
                    out.push(norm);
                }
            }
            Ok(TypedValue::List { items: out })
        }
        TypedValue::Duration { .. } | TypedValue::Object { .. } => Err(MutatorError::InvalidValue(
            "unsupported property value type".to_string(),
        )),
        other => Ok(other),
    }
}

fn compute_target_value(
    key: &str,
    previous: Option<&TypedValue>,
    op: &PropertyMutationOp,
) -> Result<Option<TypedValue>, MutatorError> {
    match op {
        PropertyMutationOp::Clear => Ok(None),
        PropertyMutationOp::Set { value } => {
            let normalized = normalize_item(key, value.clone())?;
            if is_empty_value(&normalized) {
                Ok(None)
            } else {
                Ok(Some(normalized))
            }
        }
        PropertyMutationOp::ListAdd { item } => {
            let normalized = normalize_item(key, item.clone())?;
            if is_empty_value(&normalized) {
                return Ok(previous.cloned());
            }
            let mut items = match previous {
                Some(TypedValue::List { items }) => items.clone(),
                Some(other) => vec![other.clone()],
                None => Vec::new(),
            };
            if !items.contains(&normalized) {
                items.push(normalized);
            }
            Ok(Some(TypedValue::List { items }))
        }
        PropertyMutationOp::ListRemove { item } => {
            let normalized = normalize_item(key, item.clone())?;
            match previous {
                None => Ok(None),
                Some(TypedValue::List { items }) => {
                    let filtered: Vec<TypedValue> = items
                        .iter()
                        .filter(|x| *x != &normalized)
                        .cloned()
                        .collect();
                    if filtered.is_empty() {
                        Ok(None)
                    } else {
                        Ok(Some(TypedValue::List { items: filtered }))
                    }
                }
                Some(other) => {
                    if other == &normalized {
                        Ok(None)
                    } else {
                        Ok(Some(other.clone()))
                    }
                }
            }
        }
    }
}

fn utf16_to_byte(input: &str, utf16_offset: usize) -> usize {
    let mut u16_count = 0;
    for (byte_idx, ch) in input.char_indices() {
        if u16_count >= utf16_offset {
            return byte_idx;
        }
        u16_count += ch.len_utf16();
    }
    input.len()
}

fn detect_newline(input: &str) -> &'static str {
    if input.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

fn detect_list_indent(existing_span_text: &str) -> &str {
    for line in existing_span_text.lines().skip(1) {
        let trimmed = line.trim_start();
        if trimmed.starts_with("- ") {
            let indent_len = line.len() - trimmed.len();
            return &line[..indent_len];
        }
    }
    "  "
}

fn apply_edit(
    input: &str,
    bounds: Option<basalt_types::FrontmatterBounds>,
    existing_entry: Option<&basalt_types::FrontmatterEntry>,
    key: &str,
    target_value: Option<&TypedValue>,
) -> Result<String, MutatorError> {
    let nl = detect_newline(input);
    match (bounds, existing_entry, target_value) {
        (None, _, None) => Ok(input.to_string()),
        (None, _, Some(val)) => {
            let formatted = format_entry(key, val, "  ", nl)?;
            let bom = if input.starts_with('\u{feff}') {
                "\u{feff}"
            } else {
                ""
            };
            let rest = &input[bom.len()..];
            let mut out = String::with_capacity(input.len() + formatted.len() + 12);
            out.push_str(bom);
            out.push_str("---");
            out.push_str(nl);
            out.push_str(&formatted);
            out.push_str(nl);
            out.push_str("---");
            if !rest.is_empty() {
                out.push_str(nl);
                out.push_str(rest);
            }
            Ok(out)
        }
        (Some(_), Some(entry), Some(val)) => {
            let start = utf16_to_byte(input, entry.key_span.start);
            let end = utf16_to_byte(input, entry.value_span.end);
            let indent = detect_list_indent(&input[start..end]);
            let formatted = format_entry(key, val, indent, nl)?;
            let mut out = String::with_capacity(input.len() + formatted.len());
            out.push_str(&input[..start]);
            out.push_str(&formatted);
            out.push_str(&input[end..]);
            Ok(out)
        }
        (Some(b), Some(entry), None) => {
            let start = utf16_to_byte(input, entry.key_span.start);
            let mut end = utf16_to_byte(input, entry.value_span.end);
            let bytes = input.as_bytes();
            if end < b.close_start && bytes.get(end) == Some(&b'\r') {
                end += 1;
            }
            if end < b.close_start && bytes.get(end) == Some(&b'\n') {
                end += 1;
            }
            let mut out = String::with_capacity(input.len());
            out.push_str(&input[..start]);
            out.push_str(&input[end..]);
            Ok(out)
        }
        (Some(b), None, Some(val)) => {
            let formatted = format_entry(key, val, "  ", nl)?;
            let mut out = String::with_capacity(input.len() + formatted.len() + nl.len());
            out.push_str(&input[..b.close_start]);
            out.push_str(&formatted);
            out.push_str(nl);
            out.push_str(&input[b.close_start..]);
            Ok(out)
        }
        (Some(_), None, None) => Ok(input.to_string()),
    }
}

fn format_entry(
    key: &str,
    value: &TypedValue,
    list_indent: &str,
    nl: &str,
) -> Result<String, MutatorError> {
    match value {
        TypedValue::List { items } => {
            let mut out = format!("{key}:");
            for item in items {
                let scalar = format_scalar(item)?;
                out.push_str(nl);
                out.push_str(list_indent);
                out.push_str("- ");
                out.push_str(&scalar);
            }
            Ok(out)
        }
        other => {
            let scalar = format_scalar(other)?;
            Ok(format!("{key}: {scalar}"))
        }
    }
}

fn format_scalar(value: &TypedValue) -> Result<String, MutatorError> {
    match value {
        TypedValue::Text { value } => Ok(format_yaml_string(value)),
        TypedValue::Number { value } => {
            if !value.is_finite() {
                return Err(MutatorError::InvalidValue("non-finite number".to_string()));
            }
            if value.fract() == 0.0 && *value >= i64::MIN as f64 && *value <= i64::MAX as f64 {
                Ok(format!("{}", *value as i64))
            } else {
                Ok(format!("{value}"))
            }
        }
        TypedValue::Checkbox { value } => Ok(if *value { "true" } else { "false" }.to_string()),
        TypedValue::Date { value } | TypedValue::DateTime { value } => {
            Ok(format_yaml_temporal(value))
        }
        TypedValue::Link { name, path } => {
            let target = if name.is_empty() || name == path {
                format!("[[{path}]]")
            } else {
                format!("[[{path}|{name}]]")
            };
            Ok(quote_yaml_double(&target))
        }
        TypedValue::Null => Ok("null".to_string()),
        TypedValue::List { .. } | TypedValue::Duration { .. } | TypedValue::Object { .. } => Err(
            MutatorError::InvalidValue("nested lists or objects are not supported".to_string()),
        ),
    }
}

fn format_yaml_temporal(s: &str) -> String {
    if s.contains('\n') || s.contains('\r') || s.contains('#') || s.contains(':') && !is_iso_like(s)
    {
        quote_yaml_double(s)
    } else {
        s.to_string()
    }
}

fn is_iso_like(s: &str) -> bool {
    s.bytes()
        .all(|b| b.is_ascii_digit() || matches!(b, b'-' | b':' | b'T' | b'Z' | b'+' | b'.'))
}

fn format_yaml_string(s: &str) -> String {
    if needs_yaml_quotes(s) {
        quote_yaml_double(s)
    } else {
        s.to_string()
    }
}

fn needs_yaml_quotes(s: &str) -> bool {
    if s.is_empty()
        || s.starts_with(' ')
        || s.ends_with(' ')
        || s.starts_with('\t')
        || s.ends_with('\t')
    {
        return true;
    }
    if matches!(
        s.to_ascii_lowercase().as_str(),
        "true" | "false" | "null" | "yes" | "no" | "on" | "off" | "~"
    ) {
        return true;
    }
    if s.parse::<f64>().is_ok() {
        return true;
    }
    if s.starts_with("[[") && s.ends_with("]]") {
        return true;
    }
    if basalt_types::parse_date_ts(s).is_some() || basalt_types::parse_datetime_ts(s).is_some() {
        return true;
    }
    let first = s.chars().next().unwrap_or(' ');
    if matches!(
        first,
        '-' | '?'
            | ':'
            | ','
            | '['
            | ']'
            | '{'
            | '}'
            | '#'
            | '&'
            | '*'
            | '!'
            | '|'
            | '>'
            | '\''
            | '"'
            | '%'
            | '@'
            | '`'
    ) {
        return true;
    }
    s.contains(": ") || s.contains(" #") || s.contains('\n') || s.contains('\r')
}

fn quote_yaml_double(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sets_text_property_preserving_comments_and_unrelated_keys() {
        let input = "---\n# keep this comment\ntitle: Alpha\nstatus: todo\ntags:\n  - work\n  - urgent\n---\n# Body\n";
        let edit = mutate_frontmatter_property(
            input,
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        )
        .unwrap();

        assert!(edit.changed);
        assert_eq!(edit.key, "status");
        assert_eq!(
            edit.previous_value,
            Some(TypedValue::Text {
                value: "todo".to_string()
            })
        );
        assert_eq!(
            edit.new_value,
            Some(TypedValue::Text {
                value: "done".to_string()
            })
        );
        assert_eq!(
            edit.content,
            "---\n# keep this comment\ntitle: Alpha\nstatus: done\ntags:\n  - work\n  - urgent\n---\n# Body\n"
        );
    }

    #[test]
    fn supports_all_seven_property_types_and_roundtrips_through_parser() {
        let mut content = "---\ntitle: Init\n---\nBody\n".to_string();
        let cases = vec![
            (
                "text_prop",
                TypedValue::Text {
                    value: "hello: world".to_string(),
                },
            ),
            ("num_prop", TypedValue::Number { value: 42.5 }),
            ("int_prop", TypedValue::Number { value: 7.0 }),
            ("check_prop", TypedValue::Checkbox { value: true }),
            (
                "date_prop",
                TypedValue::Date {
                    value: "2026-12-07".to_string(),
                },
            ),
            (
                "dt_prop",
                TypedValue::DateTime {
                    value: "2026-12-07T14:30:00".to_string(),
                },
            ),
            (
                "link_prop",
                TypedValue::Link {
                    name: "Project Alpha".to_string(),
                    path: "Project Alpha".to_string(),
                },
            ),
            (
                "list_prop",
                TypedValue::List {
                    items: vec![
                        TypedValue::Text {
                            value: "one".to_string(),
                        },
                        TypedValue::Text {
                            value: "two".to_string(),
                        },
                    ],
                },
            ),
        ];

        for (key, val) in &cases {
            let edit = mutate_frontmatter_property(
                &content,
                key,
                &PropertyMutationOp::Set { value: val.clone() },
            )
            .unwrap();
            content = edit.content;
        }

        let parsed = parse_frontmatter(&content);
        assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
        for (key, expected) in &cases {
            let entry = parsed
                .entries
                .iter()
                .find(|e| e.key == *key)
                .unwrap_or_else(|| panic!("missing {key} in:\n{content}"));
            assert_eq!(&entry.value, expected, "mismatch for {key}");
        }
    }

    #[test]
    fn maps_file_tags_to_frontmatter_tags_and_reports_body_tags_read_only() {
        let input = "---\ntitle: Note\ntags:\n    - existing\n---\nBody with #inline-tag\n";
        let edit = mutate_frontmatter_property(
            input,
            "file.tags",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "#new-tag".to_string(),
                },
            },
        )
        .unwrap();

        assert_eq!(edit.key, "tags");
        assert!(!edit.content.contains("file.tags:"));
        // Preserves 4-space indentation of the existing list.
        assert_eq!(
            edit.content,
            "---\ntitle: Note\ntags:\n    - existing\n    - new-tag\n---\nBody with #inline-tag\n"
        );
        assert_eq!(edit.read_only_body_tags, vec!["inline-tag".to_string()]);
    }

    #[test]
    fn rejects_other_file_and_formula_properties() {
        let input = "---\ntitle: Note\n---\n";
        for ro in ["file.name", "file.path", "file.backlinks", "formula.score"] {
            let err = mutate_frontmatter_property(
                input,
                ro,
                &PropertyMutationOp::Set {
                    value: TypedValue::Text {
                        value: "x".to_string(),
                    },
                },
            )
            .unwrap_err();
            assert_eq!(err, MutatorError::ReadOnlyProperty(ro.to_string()));
        }
    }

    #[test]
    fn key_scoped_undo_preserves_concurrent_unrelated_edits() {
        let initial = "---\nstatus: todo\npriority: 1\n---\n# Note\n";
        let edit = mutate_frontmatter_property(
            initial,
            "note.status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        )
        .unwrap();

        // Simulate a concurrent edit to an unrelated key (`priority`) and note body.
        let concurrently_edited = edit
            .content
            .replace("priority: 1", "priority: 5")
            .replace("# Note\n", "# Note\nAdded paragraph.\n");

        // Apply key-scoped undo using `edit.previous_value`.
        let undo_op = match edit.previous_value {
            Some(value) => PropertyMutationOp::Set { value },
            None => PropertyMutationOp::Clear,
        };
        let undone =
            mutate_frontmatter_property(&concurrently_edited, &edit.key, &undo_op).unwrap();
        assert_eq!(
            undone.content,
            "---\nstatus: todo\npriority: 5\n---\n# Note\nAdded paragraph.\n"
        );
    }

    #[test]
    fn creates_frontmatter_when_missing_and_removes_key_on_empty_or_last_list_remove() {
        let no_fm = "# Just a heading\n";
        let created = mutate_frontmatter_property(
            no_fm,
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "open".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(
            created.content,
            "---\nstatus: open\n---\n# Just a heading\n"
        );
        assert_eq!(created.previous_value, None);

        // Removing via empty string deletes the key.
        let cleared = mutate_frontmatter_property(
            &created.content,
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: String::new(),
                },
            },
        )
        .unwrap();
        assert_eq!(cleared.content, "---\n---\n# Just a heading\n");
        assert_eq!(cleared.new_value, None);

        // ListRemove of the last item removes the key.
        let with_list = "---\ntags:\n  - solo\nother: 1\n---\n";
        let removed = mutate_frontmatter_property(
            with_list,
            "tags",
            &PropertyMutationOp::ListRemove {
                item: TypedValue::Text {
                    value: "solo".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(removed.content, "---\nother: 1\n---\n");
    }

    #[test]
    fn rejects_invalid_yaml_frontmatter() {
        let broken = "---\ntitle: [unclosed\n---\nBody\n";
        let err = mutate_frontmatter_property(
            broken,
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "ok".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(err, MutatorError::InvalidFrontmatter(_)));
    }

    #[test]
    fn parse_row_id_splits_only_trailing_line_numbers() {
        assert_eq!(
            parse_row_id("notes/a.md#12"),
            ("notes/a.md".to_string(), Some(12))
        );
        assert_eq!(
            parse_row_id("notes/a#b.md"),
            ("notes/a#b.md".to_string(), None)
        );
        assert_eq!(parse_row_id("notes/a.md"), ("notes/a.md".to_string(), None));
        assert_eq!(
            parse_row_id("notes/a.md#0"),
            ("notes/a.md#0".to_string(), None)
        );
    }

    #[test]
    fn file_row_id_delegates_to_frontmatter() {
        let input = "---\nstatus: todo\n---\n- [ ] One\n";
        let edit = mutate_row_property(
            input,
            "notes/a.md",
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(edit.content, "---\nstatus: done\n---\n- [ ] One\n");
    }

    #[test]
    fn task_status_set_rewrites_only_that_line() {
        let input = "---\ntitle: T\n---\n- [ ] One\n- [ ] Two\n";
        let edit = mutate_row_property(
            input,
            "notes/a.md#4",
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        )
        .unwrap();
        assert!(edit.changed);
        assert_eq!(edit.content, "---\ntitle: T\n---\n- [x] One\n- [ ] Two\n");
        assert_eq!(
            edit.previous_value,
            Some(TypedValue::Text {
                value: "todo".to_string()
            })
        );
        assert_eq!(
            edit.new_value,
            Some(TypedValue::Text {
                value: "done".to_string()
            })
        );
    }

    #[test]
    fn task_due_set_preserves_other_signifiers() {
        let input = "- [ ] One ⏫ 📅2026-01-01 🆔abc123\n";
        let edit = mutate_row_property(
            input,
            "a.md#1",
            "due",
            &PropertyMutationOp::Set {
                value: TypedValue::Date {
                    value: "2026-02-03".to_string(),
                },
            },
        )
        .unwrap();
        assert!(edit.content.contains("📅2026-02-03"));
        assert!(!edit.content.contains("2026-01-01"));
        assert!(edit.content.contains("⏫"));
        assert!(edit.content.contains("🆔abc123"));
    }

    #[test]
    fn task_description_and_priority_clear() {
        let input = "- [ ] Old text ⏫ 📅2026-01-01\n";
        let renamed = mutate_row_property(
            input,
            "a.md#1",
            "description",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "New text".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(renamed.content, "- [ ] New text ⏫ 📅2026-01-01\n");

        let cleared =
            mutate_row_property(input, "a.md#1", "priority", &PropertyMutationOp::Clear).unwrap();
        assert_eq!(cleared.content, "- [ ] Old text 📅2026-01-01\n");
    }

    #[test]
    fn task_tags_list_add_and_remove() {
        let input = "- [ ] One #work\n";
        let added = mutate_row_property(
            input,
            "a.md#1",
            "tags",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "home".to_string(),
                },
            },
        )
        .unwrap();
        assert!(added.content.contains("#work"));
        assert!(added.content.contains("#home"));

        let removed = mutate_row_property(
            &added.content,
            "a.md#1",
            "tags",
            &PropertyMutationOp::ListRemove {
                item: TypedValue::Text {
                    value: "#work".to_string(),
                },
            },
        )
        .unwrap();
        assert!(!removed.content.contains("#work"));
        assert!(removed.content.contains("#home"));
    }

    #[test]
    fn stale_task_row_and_readonly_property_error() {
        let input = "prose\n- [ ] One\n";
        let stale = mutate_row_property(
            input,
            "a.md#1",
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(stale, MutatorError::StaleRow(_)));

        let out_of_range = mutate_row_property(
            input,
            "a.md#99",
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "done".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(out_of_range, MutatorError::StaleRow(_)));

        let readonly = mutate_row_property(
            input,
            "a.md#2",
            "path",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "elsewhere.md".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(readonly, MutatorError::ReadOnlyProperty(_)));
    }

    #[test]
    fn invalid_task_date_and_status_error() {
        let input = "- [ ] One\n";
        let bad_date = mutate_row_property(
            input,
            "a.md#1",
            "due",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "2026-02-30".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(bad_date, MutatorError::InvalidValue(_)));

        let bad_status = mutate_row_property(
            input,
            "a.md#1",
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "bogus".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(bad_status, MutatorError::InvalidValue(_)));
    }

    #[test]
    fn stale_guard_refuses_shifted_task_line() {
        // Prose inserted above the row: line 2 now holds a different task.
        let input = "inserted prose\n- [ ] Other\n- [ ] One\n";
        let stale = mutate_row_property_guarded(
            input,
            "a.md#2",
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "done".to_string(),
                },
            },
            Some("One"),
        )
        .unwrap_err();
        assert!(matches!(stale, MutatorError::StaleRow(_)));

        let guarded = mutate_row_property_guarded(
            input,
            "a.md#2",
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "done".to_string(),
                },
            },
            Some("Other"),
        )
        .unwrap();
        assert_eq!(guarded.content, "inserted prose\n- [x] Other\n- [ ] One\n");
        assert_eq!(guarded.line_description.as_deref(), Some("Other"));
    }

    #[test]
    fn task_edits_reject_newline_injection_and_bad_tags() {
        let input = "- [ ] One\n";
        let injected = mutate_row_property(
            input,
            "a.md#1",
            "description",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "One\n- [x] Pwned".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(injected, MutatorError::InvalidValue(_)));

        let bad_tag_item = mutate_row_property(
            input,
            "a.md#1",
            "tags",
            &PropertyMutationOp::Set {
                value: TypedValue::List {
                    items: vec![TypedValue::Number { value: 3.0 }],
                },
            },
        )
        .unwrap_err();
        assert!(matches!(bad_tag_item, MutatorError::InvalidValue(_)));

        let empty_tag = mutate_row_property(
            input,
            "a.md#1",
            "tags",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "#".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(empty_tag, MutatorError::InvalidValue(_)));

        let unknown_symbol = mutate_row_property(
            input,
            "a.md#1",
            "status",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "z".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(unknown_symbol, MutatorError::InvalidValue(_)));

        let control_char = mutate_row_property(
            input,
            "a.md#1",
            "description",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "One\u{1}Two".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(control_char, MutatorError::InvalidValue(_)));

        let spaced_tag = mutate_row_property(
            input,
            "a.md#1",
            "tags",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "a b".to_string(),
                },
            },
        )
        .unwrap_err();
        assert!(matches!(spaced_tag, MutatorError::InvalidValue(_)));
    }

    #[test]
    fn checked_edit_records_exact_prior_status() {
        let input = "- [/] One\n";
        let edit = mutate_row_property(
            input,
            "a.md#1",
            "checked",
            &PropertyMutationOp::Set {
                value: TypedValue::Checkbox { value: false },
            },
        )
        .unwrap();
        assert_eq!(edit.content, "- [ ] One\n");
        assert_eq!(
            edit.previous_value,
            Some(TypedValue::Text {
                value: "in_progress".to_string()
            })
        );

        // Undo replays the exact status name through the checked key.
        let undone = mutate_row_property(
            &edit.content,
            "a.md#1",
            "checked",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "in_progress".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(undone.content, "- [/] One\n");
    }

    #[test]
    fn parent_frontmatter_key_delegates_and_internal_key_is_read_only() {
        let input = "---\nproject: old\n---\n- [ ] One\n";
        let edit = mutate_row_property(
            input,
            "a.md#4",
            "project",
            &PropertyMutationOp::Set {
                value: TypedValue::Text {
                    value: "new".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(edit.content, "---\nproject: new\n---\n- [ ] One\n");
        assert_eq!(edit.line_description, None);

        let internal = mutate_row_property(
            input,
            "a.md#4",
            "line",
            &PropertyMutationOp::Set {
                value: TypedValue::Number { value: 9.0 },
            },
        )
        .unwrap_err();
        assert!(matches!(internal, MutatorError::ReadOnlyProperty(_)));
    }

    #[test]
    fn mutator_error_codes_are_stable_machine_readable_strings() {
        assert_eq!(
            MutatorError::ReadOnlyProperty("file.name".to_string()).code(),
            "readOnlyProperty"
        );
        assert_eq!(
            MutatorError::StaleRow("gone".to_string()).code(),
            "staleRow"
        );
        assert_eq!(
            MutatorError::InvalidValue("bad".to_string()).code(),
            "invalidValue"
        );
        assert_eq!(
            MutatorError::InvalidFrontmatter("bad yaml".to_string()).code(),
            "invalidFrontmatter"
        );
        assert_eq!(MutatorError::EmptyProperty.code(), "emptyProperty");
        // Stale messages keep their pre-StaleRow wording.
        assert_eq!(
            MutatorError::StaleRow("task row line 2 is out of range".to_string()).to_string(),
            "task row line 2 is out of range"
        );
    }

    fn set_op(value: TypedValue) -> PropertyMutationOp {
        PropertyMutationOp::Set { value }
    }

    #[test]
    fn inline_fields_edit_all_forms_and_preserve_non_target_bytes() {
        let input = "Intro\r\nRating:: 3\r\nA [genre:: sci-fi] here and (mood:: calm).\r\nAuthor Name:: Ada\r\n";
        let bare = mutate_row_property(
            input,
            "a.md",
            "Rating",
            &set_op(TypedValue::Number { value: 5.0 }),
        )
        .unwrap();
        assert_eq!(
            bare.content,
            "Intro\r\nRating:: 5\r\nA [genre:: sci-fi] here and (mood:: calm).\r\nAuthor Name:: Ada\r\n"
        );
        assert_eq!(bare.previous_value, Some(TypedValue::Number { value: 3.0 }));
        assert_eq!(bare.new_value, Some(TypedValue::Number { value: 5.0 }));
        assert_eq!(bare.target, Some(PropertyTarget::InlineBody));

        let bracket = mutate_row_property(
            &bare.content,
            "a.md",
            "genre",
            &set_op(TypedValue::Text {
                value: "fantasy".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            bracket.content,
            "Intro\r\nRating:: 5\r\nA [genre:: fantasy] here and (mood:: calm).\r\nAuthor Name:: Ada\r\n"
        );

        let paren = mutate_row_property(
            &bracket.content,
            "a.md",
            "mood",
            &set_op(TypedValue::Text {
                value: "focused".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            paren.content,
            "Intro\r\nRating:: 5\r\nA [genre:: fantasy] here and (mood:: focused).\r\nAuthor Name:: Ada\r\n"
        );

        // Canonical alias edits the raw field without rewriting its key spelling.
        let canonical = mutate_row_property(
            &paren.content,
            "a.md",
            "author-name",
            &set_op(TypedValue::Text {
                value: "Grace".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            canonical.content,
            "Intro\r\nRating:: 5\r\nA [genre:: fantasy] here and (mood:: focused).\r\nAuthor Name:: Grace\r\n"
        );
        assert_eq!(
            canonical.new_value,
            Some(TypedValue::Text {
                value: "Grace".to_string()
            })
        );
    }

    #[test]
    fn inline_field_clears_preserve_prose_and_task_checkbox_lines() {
        let input = "Sentence with (mood:: calm).\nLink [rating:: 5] here\n- [ ] Priority:: High\nKeep prose\n";
        let mood = mutate_row_property(input, "a.md", "mood", &PropertyMutationOp::Clear).unwrap();
        assert_eq!(
            mood.content,
            "Sentence with.\nLink [rating:: 5] here\n- [ ] Priority:: High\nKeep prose\n"
        );

        let rating =
            mutate_row_property(&mood.content, "a.md", "rating", &PropertyMutationOp::Clear)
                .unwrap();
        assert_eq!(
            rating.content,
            "Sentence with.\nLink here\n- [ ] Priority:: High\nKeep prose\n"
        );

        let task = mutate_row_property(
            &rating.content,
            "a.md",
            "Priority",
            &PropertyMutationOp::Clear,
        )
        .unwrap();
        assert_eq!(
            task.content,
            "Sentence with.\nLink here\n- [ ]\nKeep prose\n"
        );
        assert_eq!(
            task.previous_value,
            Some(TypedValue::Text {
                value: "High".to_string()
            })
        );
        assert_eq!(task.new_value, None);

        let bare = mutate_row_property(
            "Title:: Old\nBody\n",
            "a.md",
            "Title",
            &PropertyMutationOp::Clear,
        )
        .unwrap();
        assert_eq!(bare.content, "Body\n");
        assert_eq!(
            bare.previous_value,
            Some(TypedValue::Text {
                value: "Old".to_string()
            })
        );
    }

    #[test]
    fn inline_field_operations_ignore_code_fences_and_inline_code() {
        let input = "Real:: old\n`Ignored:: code`\n```\nFenced:: code\n```\n";
        let edit = mutate_row_property(
            input,
            "a.md",
            "Real",
            &set_op(TypedValue::Text {
                value: "new".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            edit.content,
            "Real:: new\n`Ignored:: code`\n```\nFenced:: code\n```\n"
        );

        let fallback = mutate_row_property(
            input,
            "a.md",
            "Ignored",
            &set_op(TypedValue::Text {
                value: "new".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            fallback.content,
            "---\nIgnored: new\n---\nReal:: old\n`Ignored:: code`\n```\nFenced:: code\n```\n"
        );
    }

    #[test]
    fn inline_field_repeated_keys_collapse_append_and_remove() {
        let input = "Tag:: one\n  Tag:: two\nTail\n";
        let added = mutate_row_property(
            input,
            "a.md",
            "Tag",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "three".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(
            added.content,
            "Tag:: one\n  Tag:: two\n  Tag:: three\nTail\n"
        );
        assert_eq!(
            added.previous_value,
            Some(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "one".to_string()
                    },
                    TypedValue::Text {
                        value: "two".to_string()
                    },
                ]
            })
        );
        assert_eq!(
            added.new_value,
            Some(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "one".to_string()
                    },
                    TypedValue::Text {
                        value: "two".to_string()
                    },
                    TypedValue::Text {
                        value: "three".to_string()
                    },
                ]
            })
        );

        let duplicate = mutate_row_property(
            &added.content,
            "a.md",
            "Tag",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "two".to_string(),
                },
            },
        )
        .unwrap();
        assert!(!duplicate.changed);
        assert_eq!(duplicate.content, added.content);

        let removed = mutate_row_property(
            &added.content,
            "a.md",
            "Tag",
            &PropertyMutationOp::ListRemove {
                item: TypedValue::Text {
                    value: "two".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(removed.content, "Tag:: one\n  Tag:: three\nTail\n");
        assert_eq!(
            removed.new_value,
            Some(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "one".to_string()
                    },
                    TypedValue::Text {
                        value: "three".to_string()
                    },
                ]
            })
        );

        let collapsed = mutate_row_property(
            input,
            "a.md",
            "Tag",
            &set_op(TypedValue::Text {
                value: "solo".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(collapsed.content, "Tag:: solo\nTail\n");
        assert_eq!(
            collapsed.new_value,
            Some(TypedValue::Text {
                value: "solo".to_string()
            })
        );

        let empty_set = mutate_row_property(
            input,
            "a.md",
            "Tag",
            &set_op(TypedValue::Text {
                value: String::new(),
            }),
        )
        .unwrap();
        assert_eq!(empty_set.content, "Tail\n");
        assert_eq!(empty_set.new_value, None);

        let refused = mutate_row_property(
            input,
            "a.md",
            "Tag",
            &set_op(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "a".to_string(),
                    },
                    TypedValue::Text {
                        value: "b".to_string(),
                    },
                ],
            }),
        )
        .unwrap_err();
        assert!(matches!(refused, MutatorError::InvalidValue(_)));
    }

    #[test]
    fn inline_field_list_operations_work_on_delimited_occurrences() {
        let input = "See [tags:: a] in prose\n";
        let added = mutate_row_property(
            input,
            "a.md",
            "tags",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "b".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(added.content, "See [tags:: a] in prose\ntags:: b\n");
        assert_eq!(
            added.new_value,
            Some(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "a".to_string()
                    },
                    TypedValue::Text {
                        value: "b".to_string()
                    },
                ]
            })
        );

        let removed = mutate_row_property(
            input,
            "a.md",
            "tags",
            &PropertyMutationOp::ListRemove {
                item: TypedValue::Text {
                    value: "a".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(removed.content, "See in prose\n");
        assert_eq!(removed.new_value, None);
    }

    #[test]
    fn inline_field_precedence_shadow_reveal_unknown_create_and_target_hints() {
        let note = "---\nrating: 10\n---\n# Note\nrating:: 5\n";
        let frontmatter = mutate_row_property(
            note,
            "a.md",
            "rating",
            &set_op(TypedValue::Number { value: 7.0 }),
        )
        .unwrap();
        assert_eq!(
            frontmatter.content,
            "---\nrating: 7\n---\n# Note\nrating:: 5\n"
        );
        assert_eq!(frontmatter.target, Some(PropertyTarget::Frontmatter));

        let cleared = mutate_row_property(
            &frontmatter.content,
            "a.md",
            "rating",
            &PropertyMutationOp::Clear,
        )
        .unwrap();
        assert_eq!(cleared.content, "---\n---\n# Note\nrating:: 5\n");
        assert_eq!(
            cleared.previous_value,
            Some(TypedValue::Number { value: 7.0 })
        );
        assert_eq!(cleared.target, Some(PropertyTarget::Frontmatter));

        let restored = mutate_row_property_guarded_with_target(
            &cleared.content,
            "a.md",
            "rating",
            &set_op(TypedValue::Number { value: 10.0 }),
            None,
            Some(PropertyTarget::Frontmatter),
        )
        .unwrap();
        assert_eq!(
            restored.content,
            "---\nrating: 10\n---\n# Note\nrating:: 5\n"
        );
        assert_eq!(restored.target, Some(PropertyTarget::Frontmatter));

        let cleared_inline =
            mutate_row_property("rating:: 5\n", "a.md", "rating", &PropertyMutationOp::Clear)
                .unwrap();
        assert_eq!(cleared_inline.content, "");
        assert_eq!(cleared_inline.target, Some(PropertyTarget::InlineBody));
        let restored_inline = mutate_row_property_guarded_with_target(
            &cleared_inline.content,
            "a.md",
            "rating",
            &set_op(TypedValue::Number { value: 5.0 }),
            None,
            Some(PropertyTarget::InlineBody),
        )
        .unwrap();
        assert_eq!(restored_inline.content, "rating:: 5");
        assert_eq!(restored_inline.target, Some(PropertyTarget::InlineBody));
        assert_eq!(
            restored_inline.new_value,
            Some(TypedValue::Number { value: 5.0 })
        );

        // A hint only wins while its surface still matches; frontmatter wins
        // over an inline-body replay hint once the key exists there.
        let fallback = mutate_row_property_guarded_with_target(
            "---\nrating: 1\n---\n",
            "a.md",
            "rating",
            &set_op(TypedValue::Number { value: 5.0 }),
            None,
            Some(PropertyTarget::InlineBody),
        )
        .unwrap();
        assert_eq!(fallback.content, "---\nrating: 5\n---\n");
        assert_eq!(fallback.target, Some(PropertyTarget::Frontmatter));

        let unknown = mutate_row_property(
            "# Note\n",
            "a.md",
            "newProp",
            &set_op(TypedValue::Text {
                value: "v".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(unknown.content, "---\nnewProp: v\n---\n# Note\n");

        let created = mutate_row_property_guarded_with_target(
            "",
            "a.md",
            "newProp",
            &set_op(TypedValue::Text {
                value: "v".to_string(),
            }),
            None,
            Some(PropertyTarget::InlineBody),
        )
        .unwrap();
        assert_eq!(created.content, "newProp:: v");
        assert_eq!(created.target, Some(PropertyTarget::InlineBody));
    }

    #[test]
    fn inline_field_values_render_as_plain_reparse_tokens() {
        let input = "Key:: old\n";
        let text_number = mutate_row_property(
            input,
            "a.md",
            "Key",
            &set_op(TypedValue::Text {
                value: "123".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(text_number.content, "Key:: 123\n");
        assert_eq!(
            text_number.new_value,
            Some(TypedValue::Number { value: 123.0 })
        );

        let number = mutate_row_property(
            input,
            "a.md",
            "Key",
            &set_op(TypedValue::Number { value: 5.0 }),
        )
        .unwrap();
        assert_eq!(number.content, "Key:: 5\n");

        let boolean = mutate_row_property(
            input,
            "a.md",
            "Key",
            &set_op(TypedValue::Checkbox { value: true }),
        )
        .unwrap();
        assert_eq!(boolean.content, "Key:: true\n");
        assert_eq!(
            boolean.new_value,
            Some(TypedValue::Checkbox { value: true })
        );

        let date = mutate_row_property(
            input,
            "a.md",
            "Key",
            &set_op(TypedValue::Date {
                value: "2026-12-20".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(date.content, "Key:: 2026-12-20\n");
        assert_eq!(
            date.new_value,
            Some(TypedValue::Date {
                value: "2026-12-20".to_string()
            })
        );

        let link = mutate_row_property(
            input,
            "a.md",
            "Key",
            &set_op(TypedValue::Link {
                name: "Home".to_string(),
                path: "Home".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(link.content, "Key:: [[Home]]\n");
        assert_eq!(
            link.new_value,
            Some(TypedValue::Link {
                name: "Home".to_string(),
                path: "Home".to_string()
            })
        );

        for bad in ["bad\nvalue", "bad\tvalue"] {
            let rejected = mutate_row_property(
                input,
                "a.md",
                "Key",
                &set_op(TypedValue::Text {
                    value: bad.to_string(),
                }),
            )
            .unwrap_err();
            assert!(matches!(rejected, MutatorError::InvalidValue(_)), "{bad:?}");
        }
    }

    #[test]
    fn inline_fields_preserve_multibyte_prose_and_literal_tag_values() {
        let input = "Café [note:: naïve] – 日本語\n";
        let edit = mutate_row_property(
            input,
            "a.md",
            "note",
            &set_op(TypedValue::Text {
                value: "souhaité".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(edit.content, "Café [note:: souhaité] – 日本語\n");
        assert_eq!(
            edit.previous_value,
            Some(TypedValue::Text {
                value: "naïve".to_string()
            })
        );
        assert_eq!(
            edit.new_value,
            Some(TypedValue::Text {
                value: "souhaité".to_string()
            })
        );

        let tags = mutate_row_property(
            "Tags:: #work\nKey:: x\n",
            "a.md",
            "Tags",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "#home".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(tags.content, "Tags:: #work\nTags:: #home\nKey:: x\n");
        assert_eq!(
            tags.new_value,
            Some(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "#work".to_string()
                    },
                    TypedValue::Text {
                        value: "#home".to_string()
                    },
                ]
            })
        );
    }

    #[test]
    fn task_inline_fields_edit_forms_and_preserve_prose_and_crlf() {
        let input = "- [ ] Write [p:: old] and (q:: one) prose\r\n- [ ] Second\r\n";
        let bracket = mutate_row_property(
            input,
            "a.md#1",
            "p",
            &set_op(TypedValue::Text {
                value: "new".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            bracket.content,
            "- [ ] Write [p:: new] and (q:: one) prose\r\n- [ ] Second\r\n"
        );
        assert_eq!(
            bracket.previous_value,
            Some(TypedValue::Text {
                value: "old".to_string()
            })
        );
        assert_eq!(
            bracket.new_value,
            Some(TypedValue::Text {
                value: "new".to_string()
            })
        );
        assert_eq!(bracket.target, Some(PropertyTarget::InlineTask));
        assert!(bracket.line_description.is_some());

        let paren = mutate_row_property(
            &bracket.content,
            "a.md#1",
            "q",
            &set_op(TypedValue::Number { value: 2.0 }),
        )
        .unwrap();
        assert_eq!(
            paren.content,
            "- [ ] Write [p:: new] and (q:: 2) prose\r\n- [ ] Second\r\n"
        );
        assert_eq!(paren.target, Some(PropertyTarget::InlineTask));

        let bare_input = "- [ ] Priority:: High\r\n- [ ] Other\r\n";
        let bare = mutate_row_property(
            bare_input,
            "a.md#1",
            "Priority",
            &set_op(TypedValue::Text {
                value: "Low".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(bare.content, "- [ ] Priority:: Low\r\n- [ ] Other\r\n");
        assert_eq!(bare.target, Some(PropertyTarget::InlineTask));

        let author = mutate_row_property(
            "- [ ] Write [Author Name:: Ada]\n",
            "a.md#1",
            "author-name",
            &set_op(TypedValue::Text {
                value: "Grace".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(author.content, "- [ ] Write [Author Name:: Grace]\n");
        assert_eq!(
            author.new_value,
            Some(TypedValue::Text {
                value: "Grace".to_string()
            })
        );
    }

    #[test]
    fn task_inline_clears_preserve_checkbox_and_surrounding_prose() {
        let bare = mutate_row_property(
            "- [x] Priority:: High\r\n- [ ] Keep\n",
            "a.md#1",
            "Priority",
            &PropertyMutationOp::Clear,
        )
        .unwrap();
        assert_eq!(bare.content, "- [x]\r\n- [ ] Keep\n");
        assert_eq!(bare.target, Some(PropertyTarget::InlineTask));
        assert_eq!(
            bare.previous_value,
            Some(TypedValue::Text {
                value: "High".to_string()
            })
        );
        assert_eq!(bare.new_value, None);

        let delimited = mutate_row_property(
            "- [ ] Write [p:: old] next\n",
            "a.md#1",
            "p",
            &PropertyMutationOp::Clear,
        )
        .unwrap();
        assert_eq!(delimited.content, "- [ ] Write next\n");
        let dotted = mutate_row_property(
            "- [ ] Write (p:: old).\n",
            "a.md#1",
            "p",
            &PropertyMutationOp::Clear,
        )
        .unwrap();
        assert_eq!(dotted.content, "- [ ] Write.\n");
    }

    #[test]
    fn task_inline_precedence_grammar_fallback_and_readonly_matrix() {
        let input = "---\nproject: page\n---\n- [ ] Pay invoice 📅 2026-01-01 [due:: 2026-12-25] [project:: task]\n";
        let due = mutate_row_property(
            input,
            "a.md#4",
            "due",
            &set_op(TypedValue::Date {
                value: "2026-12-26".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            due.content,
            "---\nproject: page\n---\n- [ ] Pay invoice 📅 2026-01-01 [due:: 2026-12-26] [project:: task]\n"
        );
        assert_eq!(
            due.previous_value,
            Some(TypedValue::Date {
                value: "2026-12-25".to_string()
            })
        );
        assert_eq!(
            due.new_value,
            Some(TypedValue::Date {
                value: "2026-12-26".to_string()
            })
        );
        assert_eq!(due.target, Some(PropertyTarget::InlineTask));

        let project = mutate_row_property(
            &due.content,
            "a.md#4",
            "project",
            &set_op(TypedValue::Text {
                value: "updated".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            project.content,
            "---\nproject: page\n---\n- [ ] Pay invoice 📅 2026-01-01 [due:: 2026-12-26] [project:: updated]\n"
        );
        assert_eq!(project.target, Some(PropertyTarget::InlineTask));

        let status = mutate_row_property(
            &project.content,
            "a.md#4",
            "status",
            &set_op(TypedValue::Text {
                value: "done".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            status.content,
            "---\nproject: page\n---\n- [x] Pay invoice [due:: 2026-12-26] [project:: updated] 📅2026-01-01\n"
        );
        assert_eq!(status.target, None);

        let area = mutate_row_property(
            &status.content,
            "a.md#4",
            "area",
            &set_op(TypedValue::Text {
                value: "work".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(
            area.content,
            "---\nproject: page\narea: work\n---\n- [x] Pay invoice [due:: 2026-12-26] [project:: updated] 📅2026-01-01\n"
        );
        assert_eq!(area.target, Some(PropertyTarget::Frontmatter));

        for property in [
            "line",
            "path",
            "task",
            "annotated",
            "outlinks",
            "section",
            "id",
            "dependsOn",
            "fullyCompleted",
            "file.name",
            "formula.score",
            "tasks.total",
            "tasks.done",
            "tasks.open",
        ] {
            let refused = mutate_row_property(
                input,
                "a.md#4",
                property,
                &set_op(TypedValue::Text {
                    value: "nope".to_string(),
                }),
            )
            .unwrap_err();
            assert!(
                matches!(refused, MutatorError::ReadOnlyProperty(_)),
                "{property}: {refused:?}"
            );
        }
    }

    #[test]
    fn task_inline_list_operations_target_hint_undo_and_stale_guard() {
        let input = "- [ ] Task [tag:: a] [tag:: b]\n";
        let collapsed = mutate_row_property(
            input,
            "a.md#1",
            "tag",
            &set_op(TypedValue::Text {
                value: "solo".to_string(),
            }),
        )
        .unwrap();
        assert_eq!(collapsed.content, "- [ ] Task [tag:: solo]\n");
        assert_eq!(
            collapsed.previous_value,
            Some(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "a".to_string()
                    },
                    TypedValue::Text {
                        value: "b".to_string()
                    },
                ]
            })
        );
        assert_eq!(
            collapsed.new_value,
            Some(TypedValue::Text {
                value: "solo".to_string()
            })
        );

        let added = mutate_row_property(
            input,
            "a.md#1",
            "tag",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "c".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(added.content, "- [ ] Task [tag:: a] [tag:: b] [tag:: c]\n");
        assert_eq!(
            added.new_value,
            Some(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "a".to_string()
                    },
                    TypedValue::Text {
                        value: "b".to_string()
                    },
                    TypedValue::Text {
                        value: "c".to_string()
                    },
                ]
            })
        );
        let duplicate = mutate_row_property(
            &added.content,
            "a.md#1",
            "tag",
            &PropertyMutationOp::ListAdd {
                item: TypedValue::Text {
                    value: "b".to_string(),
                },
            },
        )
        .unwrap();
        assert!(!duplicate.changed);
        assert_eq!(duplicate.content, added.content);

        let removed = mutate_row_property(
            input,
            "a.md#1",
            "tag",
            &PropertyMutationOp::ListRemove {
                item: TypedValue::Text {
                    value: "a".to_string(),
                },
            },
        )
        .unwrap();
        assert_eq!(removed.content, "- [ ] Task [tag:: b]\n");
        assert_eq!(
            removed.new_value,
            Some(TypedValue::Text {
                value: "b".to_string()
            })
        );

        let cleared = mutate_row_property(
            input,
            "a.md#1",
            "tag",
            &set_op(TypedValue::Text {
                value: String::new(),
            }),
        )
        .unwrap();
        assert_eq!(cleared.content, "- [ ] Task\n");
        assert_eq!(cleared.new_value, None);

        let refused = mutate_row_property(
            input,
            "a.md#1",
            "tag",
            &set_op(TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "x".to_string(),
                    },
                    TypedValue::Text {
                        value: "y".to_string(),
                    },
                ],
            }),
        )
        .unwrap_err();
        assert!(matches!(refused, MutatorError::InvalidValue(_)));

        let stale = mutate_row_property_guarded(
            input,
            "a.md#1",
            "tag",
            &set_op(TypedValue::Text {
                value: "new".to_string(),
            }),
            Some("Wrong description"),
        )
        .unwrap_err();
        assert!(matches!(stale, MutatorError::StaleRow(_)));

        let cleared_bare = mutate_row_property(
            "- [ ] Priority:: High\n",
            "a.md#1",
            "Priority",
            &PropertyMutationOp::Clear,
        )
        .unwrap();
        assert_eq!(cleared_bare.content, "- [ ]\n");
        assert_eq!(cleared_bare.line_description.as_deref(), Some(""));
        let undo_bare = mutate_row_property_guarded_with_target(
            &cleared_bare.content,
            "a.md#1",
            "Priority",
            &set_op(TypedValue::Text {
                value: "High".to_string(),
            }),
            cleared_bare.line_description.as_deref(),
            Some(PropertyTarget::InlineTask),
        )
        .unwrap();
        assert_eq!(undo_bare.content, "- [ ] Priority:: High\n");
        assert_eq!(undo_bare.target, Some(PropertyTarget::InlineTask));
        assert_eq!(
            undo_bare.new_value,
            Some(TypedValue::Text {
                value: "High".to_string()
            })
        );

        let cleared_delimited = mutate_row_property(
            "- [ ] Write [p:: old]\n",
            "a.md#1",
            "p",
            &PropertyMutationOp::Clear,
        )
        .unwrap();
        assert_eq!(cleared_delimited.content, "- [ ] Write\n");
        let undo_delimited = mutate_row_property_guarded_with_target(
            &cleared_delimited.content,
            "a.md#1",
            "p",
            &set_op(TypedValue::Text {
                value: "old".to_string(),
            }),
            cleared_delimited.line_description.as_deref(),
            Some(PropertyTarget::InlineTask),
        )
        .unwrap();
        assert_eq!(undo_delimited.content, "- [ ] Write [p:: old]\n");
        assert_eq!(undo_delimited.target, Some(PropertyTarget::InlineTask));
    }
}
