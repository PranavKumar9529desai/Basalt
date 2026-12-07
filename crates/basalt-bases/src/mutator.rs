//! Canonical Base property mutator built on [`basalt_parser::parse_frontmatter`]
//! and [`basalt_types::frontmatter_bounds`].
//!
//! Performs surgical byte-range edits on YAML frontmatter so unrelated keys,
//! comments, multi-line list indentation, and markdown body content are
//! preserved byte-for-byte, and returns key-scoped undo/redo payloads.

use basalt_parser::{extract_metadata, parse_frontmatter};
use basalt_types::{frontmatter_bounds, FrontmatterDiagnosticKind, TypedValue};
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

/// Key-scoped inverse/forward payload for undo and redo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct PropertyUndoPayload {
    pub path: String,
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
    /// Inline `#tags` found in the markdown body when mutating `tags`/`file.tags`.
    /// Body `#tags` are never modified by the mutator and remain read-only.
    pub read_only_body_tags: Vec<String>,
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
}

/// Normalize a Base property identifier into the canonical frontmatter key.
///
/// - `note.<prop>` -> `<prop>`
/// - `file.tags` -> `tags`
/// - Any other `file.*` or `formula.*` -> `MutatorError::ReadOnlyProperty`
pub fn resolve_mutable_property_key(property: &str) -> Result<String, MutatorError> {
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
    let key = de_canonicalize(trimmed);
    if key.is_empty() {
        return Err(MutatorError::EmptyProperty);
    }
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
            read_only_body_tags,
        });
    }

    let content = apply_edit(input, bounds, existing_entry, &key, target_value.as_ref())?;
    Ok(NotePropertyEdit {
        key,
        content,
        changed: true,
        previous_value,
        new_value: target_value,
        read_only_body_tags,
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
                    let filtered: Vec<TypedValue> =
                        items.iter().filter(|x| *x != &normalized).cloned().collect();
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
        '-' | '?' | ':' | ',' | '[' | ']' | '{' | '}' | '#' | '&' | '*' | '!' | '|' | '>' | '\''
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
        let undone = mutate_frontmatter_property(&concurrently_edited, &edit.key, &undo_op).unwrap();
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
        assert_eq!(created.content, "---\nstatus: open\n---\n# Just a heading\n");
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
}
