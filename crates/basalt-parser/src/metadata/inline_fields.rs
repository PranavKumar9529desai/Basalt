use std::ops::Range;

use basalt_types::{CompactString, InlineFields};

/// Canonical Dataview lookup key: lowercase with whitespace runs collapsed to `-`.
#[must_use]
pub fn canonical_inline_key(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_dash = false;
    for c in raw.trim().chars() {
        if c.is_whitespace() {
            if !prev_dash && !out.is_empty() {
                out.push('-');
                prev_dash = true;
            }
        } else {
            for lc in c.to_lowercase() {
                out.push(lc);
            }
            prev_dash = c == '-';
        }
    }
    out
}

/// Syntax shape of one scanned inline field.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InlineFieldForm {
    Bare,
    Bracket,
    Parenthesis,
}

/// One inline-field occurrence located in the original note bytes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InlineFieldMatch {
    /// Cleaned key as written (wrapper/list/checkbox syntax stripped).
    pub raw_key: String,
    /// Canonical Dataview lookup key for `raw_key`.
    pub canonical_key: String,
    /// Trimmed value text between `::` and the closing delimiter / end of line.
    pub value: String,
    /// Byte range of the trimmed value inside the note.
    pub value_range: Range<usize>,
    /// Delimited token `[key:: value]` / `(key:: value)`; for bare fields the
    /// whole line content (without its line terminator).
    pub token_range: Range<usize>,
    /// Byte range of the containing line, including its line terminator when present.
    pub line_range: Range<usize>,
    pub form: InlineFieldForm,
}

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

pub(crate) fn scan_line(line: &str, fields: &mut InlineFields) {
    visit_line_fields(line, |field| {
        fields.push((
            CompactString::from(field.raw_key),
            CompactString::from(field.value),
        ));
    });
}

/// Locate every inline field the metadata scanner recognizes, with byte
/// ranges into `input`. Shares the scanner's fence, inline-code, delimiter,
/// list-prefix, checkbox, and key-cleaning rules.
#[must_use]
pub fn locate_inline_fields(input: &str) -> Vec<InlineFieldMatch> {
    if memchr::memmem::find(input.as_bytes(), b"::").is_none() {
        return Vec::new();
    }
    let mut matches = Vec::new();
    let mut in_fence = false;
    let bytes = input.as_bytes();
    let mut line_start = 0usize;
    while line_start < bytes.len() {
        let line_end = memchr::memchr(b'\n', &bytes[line_start..])
            .map_or(bytes.len(), |rel| line_start + rel + 1);
        let mut content_end = line_end;
        if content_end > line_start && bytes[content_end - 1] == b'\n' {
            content_end -= 1;
            if content_end > line_start && bytes[content_end - 1] == b'\r' {
                content_end -= 1;
            }
        }
        let line = &input[line_start..content_end];
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            line_start = line_end;
            continue;
        }
        if !in_fence && trimmed.contains("::") {
            let trimmed_start = line_start + (line.len() - trimmed.len());
            visit_line_fields(trimmed, |field| {
                let raw_value = &trimmed[field.value_start..field.value_end];
                let leading = raw_value.len() - raw_value.trim_start().len();
                let trailing = raw_value.len() - raw_value.trim_end().len();
                let value_range = (trimmed_start + field.value_start + leading)
                    ..(trimmed_start + field.value_end - trailing);
                let token_range = match field.close {
                    Some(close) => {
                        (trimmed_start + field.key_start - 1)..(trimmed_start + close + 1)
                    }
                    None => line_start..content_end,
                };
                let canonical_key = canonical_inline_key(&field.raw_key);
                matches.push(InlineFieldMatch {
                    raw_key: field.raw_key,
                    canonical_key,
                    value: field.value.to_string(),
                    value_range,
                    token_range,
                    line_range: line_start..line_end,
                    form: field.form,
                });
            });
        }
        line_start = line_end;
    }
    matches
}

struct LineField<'a> {
    raw_key: String,
    value: &'a str,
    value_start: usize,
    value_end: usize,
    key_start: usize,
    close: Option<usize>,
    form: InlineFieldForm,
}

fn visit_line_fields<'a>(line: &'a str, mut visit: impl FnMut(LineField<'a>)) {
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
        let raw_key = clean_key(&line[key_start..colon], close.is_none());
        if raw_key.is_empty() {
            pos = colon + 2;
            continue;
        }

        let value_start = colon + 2;
        let value_end = close.unwrap_or(bytes.len());
        let value = line[value_start..value_end].trim();
        if !value.is_empty() {
            let form = match close {
                Some(_) if key_start > 0 && bytes[key_start - 1] == b'[' => {
                    InlineFieldForm::Bracket
                }
                Some(_) => InlineFieldForm::Parenthesis,
                None => InlineFieldForm::Bare,
            };
            visit(LineField {
                raw_key,
                value,
                value_start,
                value_end,
                key_start,
                close,
                form,
            });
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
    use super::{locate_inline_fields, scan_inline_fields, InlineFieldForm};
    use basalt_types::InlineFields;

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

    #[test]
    fn locator_reports_matching_keys_values_forms_and_byte_ranges() {
        let input = "Intro\r\nRating:: 5\r\nA [genre:: sci-fi] here and (mood:: epic).\r\n";
        let located = locate_inline_fields(input);
        let summary: Vec<(&str, &str, InlineFieldForm)> = located
            .iter()
            .map(|m| (m.raw_key.as_str(), m.value.as_str(), m.form))
            .collect();
        assert_eq!(
            summary,
            vec![
                ("Rating", "5", InlineFieldForm::Bare),
                ("genre", "sci-fi", InlineFieldForm::Bracket),
                ("mood", "epic", InlineFieldForm::Parenthesis),
            ]
        );
        for located in &located {
            assert_eq!(&input[located.value_range.clone()], located.value);
            assert!(
                input[located.line_range.clone()].ends_with("\r\n")
                    || located.line_range.end == input.len()
            );
        }
        assert_eq!(&input[located[1].token_range.clone()], "[genre:: sci-fi]");
        assert_eq!(&input[located[2].token_range.clone()], "(mood:: epic)");
    }

    #[test]
    fn locator_matches_scanner_values() {
        let input = "Plain:: one\n- [ ] Priority:: High\n`Inline:: Code`\n[tag:: a] (state:: b)\n";
        let scanned = plain(scan_inline_fields(input));
        let located: Vec<(String, String)> = locate_inline_fields(input)
            .into_iter()
            .map(|m| (m.raw_key, m.value))
            .collect();
        assert_eq!(located, scanned);
    }
}
