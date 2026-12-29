//! Frontmatter YAML entry formatting (byte-for-byte parity with the Bases mutator).

use basalt_types::TypedValue;

use crate::types::MutatorError;

pub(crate) fn detect_newline(input: &str) -> &'static str {
    if input.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

pub(crate) fn detect_list_indent(existing_span_text: &str) -> String {
    for line in existing_span_text.lines().skip(1) {
        let trimmed = line.trim_start();
        if trimmed.starts_with("- ") {
            let indent_len = line.len() - trimmed.len();
            return line[..indent_len].to_string();
        }
    }
    "  ".to_string()
}

/// Convert a UTF-16 code-unit offset from `parse_frontmatter` spans into a
/// UTF-8 byte offset.
pub(crate) fn utf16_to_byte(input: &str, utf16_offset: usize) -> usize {
    if input.is_ascii() {
        return utf16_offset.min(input.len());
    }
    let mut u16_count = 0;
    for (byte_idx, ch) in input.char_indices() {
        if u16_count >= utf16_offset {
            return byte_idx;
        }
        u16_count += ch.len_utf16();
    }
    input.len()
}

pub(crate) fn format_entry(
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
