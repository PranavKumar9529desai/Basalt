//! Frontmatter parsing: typed, span-annotated property model for CodeMirror.

use basalt_types::frontmatter::FrontmatterMarkers;
use basalt_types::{
    frontmatter_bounds, yaml_to_typed, yaml_to_typed_pairs, FrontmatterDiagnostic,
    FrontmatterDiagnosticKind, FrontmatterEntry, FrontmatterModel, FrontmatterValue, Span,
    TypedValue,
};
use serde_yaml_ng::Value;

use crate::utf16::SpanCursor;
mod walk;

pub(crate) use walk::collect_frontmatter_refs;

/// Parse a note's YAML frontmatter into a typed, span-annotated model.
///
/// Returns an empty model when there is no frontmatter. Spans are UTF-16
/// code-unit offsets (CodeMirror coordinates) so the editor can map them
/// directly to document positions for surgical edits (ADR-015 rule 4).
pub fn parse_frontmatter(input: &str) -> FrontmatterModel {
    let mut model = FrontmatterModel::default();

    let (open, close_start) = match fm_bounds(input) {
        Some(x) => x,
        None => return model,
    };

    // Validity is decided by the same parser the indexer uses, so the panel
    // never offers structured editing for a block `FileMetadata` cannot read.
    // A block that fails here is shown as raw YAML (see `frontmatter.wasm`).
    let yaml_value = match serde_yaml_ng::from_str::<Value>(&input[open..close_start]) {
        Ok(v) => v,
        Err(_) => {
            model.block_span = Some(Span {
                start: 0,
                end: input[..close_start].encode_utf16().count(),
            });
            model.diagnostics.push(FrontmatterDiagnostic {
                kind: FrontmatterDiagnosticKind::InvalidYaml,
                message: "Frontmatter is not valid YAML".to_string(),
                span: model.block_span.clone().expect("block span set above"),
            });
            return model;
        }
    };
    let typed_by_key: std::collections::HashMap<String, TypedValue> =
        yaml_to_typed_pairs(&yaml_value).into_iter().collect();

    let is_ascii = input.is_ascii();
    let mut cursor = SpanCursor::new();
    let bytes = input.as_bytes();
    let mut to_u16 = |b: usize| {
        if is_ascii {
            b
        } else {
            cursor.advance_to(b, input);
            cursor.utf16_idx
        }
    };

    let mut line_start = open;

    while line_start < close_start {
        // Locate end of this line.
        let mut line_end = line_start;
        while line_end < close_start && bytes[line_end] != b'\n' {
            line_end += 1;
        }
        let mut content_end = line_end;
        if content_end > line_start && bytes[content_end - 1] == b'\r' {
            content_end -= 1;
        }
        let line = &input[line_start..content_end];

        // Only top-level keys (no leading whitespace) are frontmatter entries.
        if !line.starts_with(' ') && !line.starts_with('\t') {
            if let Some((key, value_text, val_col)) = parse_key_line(line) {
                let key_byte_start = line_start;
                let key_byte_end = line_start + key.len();
                let val_byte_start = line_start + val_col;
                let mut val_byte_end = content_end;

                // Collect `- item` continuation lines into a list value.
                let mut list_items: Vec<FrontmatterValue> = Vec::new();
                let mut consumed_until = line_end + 1;
                if value_text.trim().is_empty() {
                    let mut k = line_end + 1;
                    while k < close_start {
                        let mut le = k;
                        while le < close_start && bytes[le] != b'\n' {
                            le += 1;
                        }
                        let mut ce = le;
                        if ce > k && bytes[ce - 1] == b'\r' {
                            ce -= 1;
                        }
                        let ll = &input[k..ce];
                        let trimmed = ll.trim_start();
                        if let Some(stripped) = trimmed.strip_prefix("- ") {
                            list_items.push(coerce_scalar(stripped).0);
                            val_byte_end = ce;
                            consumed_until = le + 1;
                            k = le + 1;
                        } else if ll.trim().is_empty() {
                            k = le + 1;
                        } else {
                            break;
                        }
                    }
                }

                let is_list = !list_items.is_empty();
                let (value, malformed) = if is_list {
                    (TypedValue::List { items: list_items }, None)
                } else if let Some(typed) = typed_by_key.get(&key) {
                    (typed.clone(), None)
                } else {
                    coerce_scalar(value_text)
                };

                let key_span = Span {
                    start: to_u16(key_byte_start),
                    end: to_u16(key_byte_end),
                };
                let value_span = Span {
                    start: to_u16(val_byte_start),
                    end: to_u16(val_byte_end),
                };

                if malformed.is_some() {
                    model.diagnostics.push(FrontmatterDiagnostic {
                        kind: FrontmatterDiagnosticKind::MalformedValue,
                        message: format!("Could not parse value for '{key}'"),
                        span: value_span.clone(),
                    });
                }

                model.entries.push(FrontmatterEntry {
                    key,
                    value,
                    key_span,
                    value_span,
                });

                line_start = if is_list {
                    consumed_until
                } else {
                    line_end + 1
                };
                continue;
            }
        }

        line_start = line_end + 1;
    }

    model.block_span = Some(Span {
        start: 0,
        end: to_u16(close_start),
    });
    model
}

/// Returns `(open_end, close_start)` byte offsets for the frontmatter block,
/// where `open_end` is the first byte of the first frontmatter line and
/// `close_start` is the byte where the closing `---`/`...` begins.
pub(crate) fn fm_bounds(input: &str) -> Option<(usize, usize)> {
    frontmatter_bounds(input).map(|bounds| (bounds.open_end, bounds.close_start))
}

/// Record the format marker carried by one trimmed frontmatter line.
/// Mirrors the format crates' line rules exactly; the parser runs this while
/// scanning frontmatter so classification never rescans the YAML header.
#[inline]
pub(crate) fn apply_marker_line(line: &str, markers: &mut FrontmatterMarkers) {
    let line = line.trim();
    if let Some(value) = line.strip_prefix("excalidraw-plugin:") {
        if value.trim() == "parsed" {
            markers.insert(FrontmatterMarkers::EXCALIDRAW);
        }
    } else if let Some(value) = line.strip_prefix("kanban-plugin:") {
        if matches!(value.trim(), "board" | "list" | "table") {
            markers.insert(FrontmatterMarkers::KANBAN);
        }
    } else if let Some(value) = line.strip_prefix("calendar-plugin:") {
        if value.trim() == "calendar" {
            markers.insert(FrontmatterMarkers::CALENDAR);
        }
    } else if let Some(value) = line.strip_prefix("tldraw-file:") {
        if value.trim() == "true" {
            markers.insert(FrontmatterMarkers::TLDRAW);
        }
    }
}

/// Scan a frontmatter slice once for the compact format-marker bitflag.
/// Callers that already ran metadata extraction should use the markers from
/// that parse instead.
#[must_use]
pub fn frontmatter_markers(frontmatter: &str) -> FrontmatterMarkers {
    let mut markers = FrontmatterMarkers::empty();
    for line in frontmatter.lines() {
        apply_marker_line(line, &mut markers);
    }
    markers
}

/// Parse a top-level `key: value` line. Returns the key, the (untrimmed)
/// value text, and the byte column where the value begins.
fn parse_key_line(line: &str) -> Option<(String, &str, usize)> {
    let mut colon: Option<usize> = None;
    for (i, c) in line.char_indices() {
        if c == ':' {
            colon = Some(i);
            break;
        }
    }
    let colon = colon?;
    let key = &line[..colon];
    if key.is_empty() || key.starts_with([' ', '\t']) || key.ends_with([' ', '\t']) {
        return None;
    }
    let first = key.chars().next().unwrap();
    if !first.is_alphanumeric() && first != '_' && first != '-' {
        return None;
    }
    // YAML plain keys may contain internal spaces (e.g. `Author Name: Ada`);
    // the same key spelling is what inline-field collision checks use.
    if !key
        .chars()
        .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | ' ' | '\t'))
    {
        return None;
    }

    let after = colon + 1;
    let mut vstart = after;
    if vstart < line.len() && (line.as_bytes()[vstart] == b' ' || line.as_bytes()[vstart] == b'\t')
    {
        vstart += 1;
    }
    let value_text = &line[vstart..];
    Some((key.to_string(), value_text, vstart))
}

/// Coerce a raw value string into a typed value. Returns the value plus an
/// optional `MalformedValue` flag when YAML parsing fails.
fn coerce_scalar(text: &str) -> (FrontmatterValue, Option<FrontmatterDiagnosticKind>) {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return (TypedValue::Null, None);
    }
    match serde_yaml_ng::from_str::<Value>(trimmed) {
        Ok(v) => (yaml_to_typed(&v), None),
        Err(_) => (
            TypedValue::Text {
                value: trimmed.into(),
            },
            Some(FrontmatterDiagnosticKind::MalformedValue),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model(input: &str) -> FrontmatterModel {
        parse_frontmatter(input)
    }

    #[test]
    fn parses_scalar_types() {
        let m = model("---\ntitle: Hello\nrating: 5\npublished: true\ndate: 2024-01-01\n---\nbody");
        assert_eq!(m.entries.len(), 4);
        assert_eq!(
            m.entries[0].value,
            TypedValue::Text {
                value: "Hello".into()
            }
        );
        assert_eq!(m.entries[1].value, TypedValue::Number { value: 5.0 });
        assert_eq!(m.entries[2].value, TypedValue::Checkbox { value: true });
        assert_eq!(
            m.entries[3].value,
            TypedValue::Date {
                value: "2024-01-01".into()
            }
        );
        assert!(m.diagnostics.is_empty());
    }

    #[test]
    fn parses_list() {
        let m = model("---\ntags:\n  - a\n  - b\n---\nbody");
        assert_eq!(m.entries.len(), 1);
        assert_eq!(
            m.entries[0].value,
            TypedValue::List {
                items: vec![
                    TypedValue::Text { value: "a".into() },
                    TypedValue::Text { value: "b".into() }
                ]
            }
        );
    }

    #[test]
    fn link_value_is_typed_and_unquoted() {
        let m = model("---\nrelated: \"[[Other Note]]\"\n---\nbody");
        assert_eq!(
            m.entries[0].value,
            TypedValue::Link {
                name: Box::new("Other Note".to_string()),
                path: Box::new("Other Note".to_string()),
            }
        );
    }

    #[test]
    fn duplicate_keys_are_rejected_like_the_indexer_does() {
        let m = model("---\ntitle: A\ntitle: B\n---\nbody");
        assert!(m.entries.is_empty());
        assert!(matches!(
            m.diagnostics[0].kind,
            FrontmatterDiagnosticKind::InvalidYaml
        ));
    }

    #[test]
    fn invalid_yaml_falls_back_with_no_entries() {
        let m = model("---\nbad: [unclosed\n---\nbody");
        assert!(m.entries.is_empty());
        assert_eq!(m.diagnostics.len(), 1);
        assert!(matches!(
            m.diagnostics[0].kind,
            FrontmatterDiagnosticKind::InvalidYaml
        ));
        assert!(m.block_span.is_some());
    }

    #[test]
    fn missing_space_after_colon_is_invalid_yaml() {
        let m = model("---\ntitle: x\ntags:[\"mainframe\", \"mainframe/vsam\"]\n---\nbody");
        assert!(m.entries.is_empty());
        assert!(matches!(
            m.diagnostics[0].kind,
            FrontmatterDiagnosticKind::InvalidYaml
        ));
    }

    #[test]
    fn spans_are_utf16_and_valid() {
        let src = "---\ntitle: Héllo\n---\nbody";
        let m = model(src);
        let e = &m.entries[0];
        assert!(e.key_span.start < e.key_span.end);
        assert!(e.value_span.start < e.value_span.end);
        assert!(e.value_span.end > e.key_span.end);
    }

    #[test]
    fn no_frontmatter_returns_empty() {
        let m = model("just body text");
        assert!(m.entries.is_empty());
    }

    #[test]
    fn crlf_safe() {
        let m = model("---\r\ntitle: Hi\r\n---\r\nbody");
        assert_eq!(m.entries.len(), 1);
        assert_eq!(m.entries[0].value, TypedValue::Text { value: "Hi".into() });
    }
    #[test]
    fn bom_frontmatter_has_entries() {
        let m = model("\u{feff}---\na: 1\n---\nbody");
        assert_eq!(m.entries.len(), 1);
    }

    #[test]
    fn nested_mapping_value_matches_indexer_typed_pairs() {
        let m = model("---\nmeta:\n  a: 1\ntitle: Hi\n---\nbody");
        assert_eq!(m.entries.len(), 2);
        assert_eq!(m.entries[0].key, "meta");
        assert!(matches!(m.entries[0].value, TypedValue::Text { .. }));
        assert_eq!(m.entries[1].value, TypedValue::Text { value: "Hi".into() });
    }

    #[test]
    fn block_scalar_value_matches_indexer_typed_pairs() {
        let m = model("---\nnote: |\n  hello\n  world\n---\nbody");
        assert_eq!(m.entries.len(), 1);
        assert_eq!(
            m.entries[0].value,
            TypedValue::Text {
                value: "hello\nworld\n".into()
            }
        );
    }

    use proptest::prelude::*;

    fn word() -> impl Strategy<Value = String> {
        (97u8..123, prop::collection::vec(97u8..123, 0..8usize))
            .prop_map(|(first, rest)| std::iter::once(first).chain(rest).map(char::from).collect())
    }

    /// One generated scalar value as (YAML text, typed expectation). Text
    /// values carry an `x` prefix so YAML can never re-read them as a
    /// bool/null/number.
    fn scalar_value() -> impl Strategy<Value = (String, TypedValue)> {
        prop_oneof![
            word().prop_map(|w| {
                let value = format!("x{w}");
                (value.clone(), TypedValue::Text { value: value.into() })
            }),
            prop_oneof![
                Just("h\u{e9}llo"),
                Just("caf\u{e9}"),
                Just("\u{6771}\u{4eac}")
            ]
            .prop_map(|w| {
                let value = format!("x{w}");
                (value.clone(), TypedValue::Text { value: value.into() })
            }),
            (-10_000i32..10_000).prop_map(|n| (
                n.to_string(),
                TypedValue::Number {
                    value: f64::from(n)
                }
            )),
            any::<bool>().prop_map(|b| (b.to_string(), TypedValue::Checkbox { value: b })),
            (2000u32..2031, 1u32..13, 1u32..29).prop_map(|(y, m, d)| {
                let text = format!("{y:04}-{m:02}-{d:02}");
                (text.clone(), TypedValue::Date { value: text.into() })
            }),
            Just((String::new(), TypedValue::Null)),
        ]
    }

    fn utf16_slice(input: &str, span: &Span) -> String {
        let mut out = String::new();
        let mut idx = 0usize;
        for ch in input.chars() {
            let width = ch.len_utf16();
            if idx >= span.start && idx + width <= span.end {
                out.push(ch);
            }
            idx += width;
        }
        out
    }

    proptest! {
        #[test]
        fn generated_scalar_entries_parse_with_utf16_spans(
            entries in prop::collection::vec((word(), scalar_value()), 0..6usize)
        ) {
            let mut doc = String::from("---\n");
            let mut expected: Vec<(String, String, TypedValue)> = Vec::new();
            for (i, (suffix, (yaml, value))) in entries.iter().enumerate() {
                let key = format!("k{i}{suffix}");
                expected.push((key.clone(), yaml.clone(), value.clone()));
                if yaml.is_empty() {
                    doc.push_str(&format!("{key}:\n"));
                } else {
                    doc.push_str(&format!("{key}: {yaml}\n"));
                }
            }
            doc.push_str("---\nbody");

            let parsed = parse_frontmatter(&doc);
            prop_assert_eq!(parsed.entries.len(), expected.len());
            prop_assert!(parsed.diagnostics.is_empty(), "diagnostics: {:?}", parsed.diagnostics);
            for (entry, (key, yaml, value)) in parsed.entries.iter().zip(&expected) {
                prop_assert_eq!(&entry.key, key);
                prop_assert_eq!(&entry.value, value);
                prop_assert_eq!(&utf16_slice(&doc, &entry.key_span), key);
                prop_assert_eq!(&utf16_slice(&doc, &entry.value_span), yaml);
            }

            // CRLF line endings must not change keys or typed values.
            let crlf = parse_frontmatter(&doc.replace('\n', "\r\n"));
            let lf_pairs: Vec<(&String, &TypedValue)> =
                parsed.entries.iter().map(|e| (&e.key, &e.value)).collect();
            let crlf_pairs: Vec<(&String, &TypedValue)> =
                crlf.entries.iter().map(|e| (&e.key, &e.value)).collect();
            prop_assert_eq!(lf_pairs, crlf_pairs);
        }

        #[test]
        fn generated_list_entries_parse_as_lists(
            entries in prop::collection::vec((word(), prop::collection::vec(word(), 1..4usize)), 0..4usize)
        ) {
            let mut doc = String::from("---\n");
            let mut expected: Vec<(String, Vec<String>)> = Vec::new();
            for (i, (suffix, items)) in entries.iter().enumerate() {
                let key = format!("k{i}{suffix}");
                let items: Vec<String> = items.iter().map(|item| format!("x{item}")).collect();
                expected.push((key.clone(), items.clone()));
                doc.push_str(&format!("{key}:\n"));
                for item in items {
                    doc.push_str(&format!("  - {item}\n"));
                }
            }
            doc.push_str("---\nbody");

            let parsed = parse_frontmatter(&doc);
            prop_assert_eq!(parsed.entries.len(), expected.len());
            for (entry, (key, items)) in parsed.entries.iter().zip(&expected) {
                prop_assert_eq!(&entry.key, key);
                let expected_value = TypedValue::List {
                    items: items.iter().map(|item| TypedValue::Text { value: item.clone().into() }).collect(),
                };
                prop_assert_eq!(&entry.value, &expected_value);
            }
        }

        #[test]
        fn arbitrary_fenced_input_never_panics_and_keeps_spans_bounded(
            lines in prop::collection::vec(any::<String>(), 0..4usize),
            unfenced in any::<String>()
        ) {
            let safe: Vec<String> = lines
                .iter()
                .map(|line| line.chars().map(|c| if c == '\n' || c == '\r' { ' ' } else { c }).collect())
                .collect();
            let mut doc = String::from("---\n");
            for line in &safe {
                doc.push_str(line);
                doc.push('\n');
            }
            doc.push_str("---\nbody");

            let total = doc.encode_utf16().count();
            let parsed = parse_frontmatter(&doc);
            match &parsed.block_span {
                Some(block) => {
                    prop_assert_eq!(block.start, 0);
                    prop_assert!(block.end <= total);
                }
                None => prop_assert!(parsed.entries.is_empty() && parsed.diagnostics.is_empty()),
            }
            if parsed.diagnostics.iter().any(|d| matches!(d.kind, FrontmatterDiagnosticKind::InvalidYaml)) {
                prop_assert!(parsed.entries.is_empty());
            }
            for entry in &parsed.entries {
                prop_assert!(entry.key_span.start < entry.key_span.end);
                prop_assert!(entry.key_span.end <= entry.value_span.start);
                prop_assert!(entry.value_span.start <= entry.value_span.end);
                prop_assert!(entry.value_span.end <= total);
            }
            for diagnostic in &parsed.diagnostics {
                prop_assert!(diagnostic.span.start <= diagnostic.span.end);
                prop_assert!(diagnostic.span.end <= total);
            }

            // No opener at position 0 means no frontmatter, whatever follows.
            let bare = parse_frontmatter(&format!("x{unfenced}"));
            prop_assert!(bare.block_span.is_none());
            prop_assert!(bare.entries.is_empty());
            prop_assert!(bare.diagnostics.is_empty());
        }
    }
}

#[cfg(test)]
mod spaced_key_tests {
    use super::parse_frontmatter;
    use basalt_types::TypedValue;

    #[test]
    fn plain_key_with_internal_spaces_has_spans_and_value() {
        let input = "---\nAuthor Name: Ada\n---\nBody\n";
        let model = parse_frontmatter(input);
        assert!(model.diagnostics.is_empty(), "{:?}", model.diagnostics);
        assert_eq!(model.entries.len(), 1);
        assert_eq!(model.entries[0].key, "Author Name");
        assert_eq!(
            model.entries[0].value,
            TypedValue::Text {
                value: "Ada".into()
            }
        );
    }
}
