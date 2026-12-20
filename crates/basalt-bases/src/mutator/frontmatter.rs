//! Frontmatter property mutation: surgical byte-range YAML edits with
//! key-scoped undo metadata.

use basalt_parser::{canonical_inline_key, extract_metadata, parse_frontmatter};
use basalt_types::{frontmatter_bounds, FrontmatterDiagnosticKind, TypedValue};

use super::{
    resolve_mutable_property_key, MutatorError, NotePropertyEdit, PropertyMutationOp,
    PropertyTarget,
};

/// Whether a frontmatter entry blocks/carries `key` under the same collision
/// rule as row projection (`property.key == key || canonical(property.key) == key`).
fn frontmatter_key_matches(existing_key: &str, key: &str) -> bool {
    existing_key == key || canonical_inline_key(existing_key) == key
}

/// True when YAML frontmatter currently holds the projected winner for `key`.
pub(super) fn frontmatter_contains_projected_key(input: &str, key: &str) -> bool {
    parse_frontmatter(input)
        .entries
        .iter()
        .any(|entry| frontmatter_key_matches(&entry.key, key))
}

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

    let existing_entry = model.entries.iter().find(|e| e.key == key).or_else(|| {
        model
            .entries
            .iter()
            .find(|e| frontmatter_key_matches(&e.key, &key))
    });
    let stored_key = existing_entry
        .map(|entry| entry.key.clone())
        .unwrap_or_else(|| key.clone());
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

    let content = apply_edit(
        input,
        bounds,
        existing_entry,
        &stored_key,
        target_value.as_ref(),
    )?;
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

pub(super) fn detect_newline(input: &str) -> &'static str {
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
