use basalt_types::{CompactString, ThinVec};

/// `(key, value)` inline-field pairs, compactly stored.
pub(crate) type InlineFields = ThinVec<(CompactString, CompactString)>;

pub(crate) fn scan_inline_fields(input: &str) -> InlineFields {
    if memchr::memmem::find(input.as_bytes(), b"::").is_none() {
        return InlineFields::new();
    }
    let mut fields = InlineFields::new();
    let mut in_fence = false;
    for line in input.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence || !trimmed.contains("::") {
            continue;
        }
        scan_line(trimmed, &mut fields);
    }
    fields
}

fn scan_line(line: &str, fields: &mut InlineFields) {
    let bytes = line.as_bytes();
    let mut pos = 0;
    while let Some(rel) = find_double_colon(&bytes[pos..]) {
        let colon = pos + rel;
        let backticks_before = bytes[..colon].iter().filter(|&&b| b == b'`').count();
        if backticks_before % 2 == 1 && bytes[colon + 2..].contains(&b'`') {
            pos = colon + 2;
            continue;
        }

        let (key_start, close) = field_bounds(bytes, colon);
        if key_start == 0 && close.is_none() && pos > 0 {
            break;
        }
        let key = clean_key(&line[key_start..colon], close.is_none());
        if key.is_empty() {
            pos = colon + 2;
            continue;
        }

        let value_start = colon + 2;
        let value_end = close.unwrap_or(bytes.len());
        let value = line[value_start..value_end].trim();
        if !value.is_empty() {
            fields.push((CompactString::from(key), CompactString::from(value)));
        }

        match close {
            Some(end) => pos = end + 1,
            None => break,
        }
    }
}

fn field_bounds(bytes: &[u8], colon: usize) -> (usize, Option<usize>) {
    let open = bytes[..colon]
        .iter()
        .rposition(|b| matches!(*b, b'[' | b'('));
    if let Some(open) = open {
        let close_byte = if bytes[open] == b'[' { b']' } else { b')' };
        if !bytes[open + 1..colon].contains(&close_byte) {
            if let Some(idx) = bytes[colon + 2..].iter().position(|b| *b == close_byte) {
                return (open + 1, Some(colon + 2 + idx));
            }
        }
    }
    (0, None)
}

fn strip_list_prefix(s: &str) -> &str {
    let s = s.trim_start();
    let rest = if let Some(r) = s
        .strip_prefix("- ")
        .or_else(|| s.strip_prefix("* "))
        .or_else(|| s.strip_prefix("+ "))
    {
        r
    } else {
        let digit_len = s.bytes().take_while(|b| b.is_ascii_digit()).count();
        if digit_len > 0 && s[digit_len..].starts_with(". ") {
            &s[digit_len + 2..]
        } else {
            s
        }
    };
    let rest = rest.trim_start();
    rest.strip_prefix("[ ] ")
        .or_else(|| rest.strip_prefix("[x] "))
        .or_else(|| rest.strip_prefix("[X] "))
        .unwrap_or(rest)
}

fn clean_key(raw: &str, is_bare: bool) -> String {
    let s = if is_bare { strip_list_prefix(raw) } else { raw };
    let cleaned = s
        .trim()
        .trim_matches('*')
        .trim_matches('_')
        .trim_matches('`')
        .trim();
    if cleaned.is_empty()
        || !cleaned.chars().any(|c| c.is_alphanumeric())
        || !cleaned
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '_' | '-'))
    {
        return String::new();
    }
    cleaned.to_string()
}

fn find_double_colon(bytes: &[u8]) -> Option<usize> {
    memchr::memmem::find(bytes, b"::")
}
#[cfg(test)]
mod tests {
    use super::{scan_inline_fields, InlineFields};

    /// Flatten the compact fields into plain `(String, String)` for assertions.
    fn plain(fields: InlineFields) -> Vec<(String, String)> {
        fields
            .into_iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn scans_dataview_inline_field_forms() {
        let fields = plain(scan_inline_fields(
            "Basic Field:: Value\n**Bold Field**:: Nice!\nYou can write [rating:: 5]; and hide (status:: done).",
        ));
        assert_eq!(
            fields,
            vec![
                ("Basic Field".to_string(), "Value".to_string()),
                ("Bold Field".to_string(), "Nice!".to_string()),
                ("rating".to_string(), "5".to_string()),
                ("status".to_string(), "done".to_string()),
            ]
        );
    }

    #[test]
    fn skips_code_fences_and_inline_code_and_strips_list_markers() {
        let md = "\
- Rating:: 5
1. Author Name:: Frank Herbert
- [ ] Priority:: High
Ignore `Inline:: Code` here.
```rust
let Ignored::Field = 1;
```
";
        let fields = plain(scan_inline_fields(md));
        assert_eq!(
            fields,
            vec![
                ("Rating".to_string(), "5".to_string()),
                ("Author Name".to_string(), "Frank Herbert".to_string()),
                ("Priority".to_string(), "High".to_string()),
            ]
        );
    }
}
