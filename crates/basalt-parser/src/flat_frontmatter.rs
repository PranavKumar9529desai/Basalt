//! Single-pass, zero-DOM fast path for standard flat `key: value` frontmatter.
//!
//! Covers the overwhelmingly common vault shape: a flat mapping of scalar
//! values, optional `key:` + bullet-list values, comments, and blank lines.
//! Anything with flow collections, anchors/aliases, block scalars, nested
//! mappings, duplicate keys, or non-standard scalar syntax returns `None` so
//! the caller falls back to `serde_yaml_ng` with byte-identical results.

use std::borrow::Cow;

use basalt_types::value::{is_iso_date_string, is_iso_datetime_string};
use basalt_types::{wikilink_target_owned, CompactString, StringList, TypedValue};

use crate::scan_wikilinks;

pub(crate) struct FlatFrontmatter {
    pub pairs: Vec<(String, TypedValue)>,
    pub links: StringList,
    pub tags: StringList,
    pub aliases: StringList,
}

#[derive(Clone, Copy)]
enum ListKind {
    Other,
    Tags,
    Aliases,
}

enum PlainKind {
    Value(TypedValue),
    String,
    Fallback,
}

/// Parse `frontmatter` (the YAML between the fences) with no YAML DOM.
/// Returns `None` when any line falls outside the fast grammar; the caller
/// then runs `serde_yaml_ng` so typed output and error semantics stay identical.
pub(crate) fn parse_flat_frontmatter(frontmatter: &str) -> Option<FlatFrontmatter> {
    let mut pairs: Vec<(String, TypedValue)> = Vec::new();
    let mut links = StringList::new();
    let mut tags = StringList::new();
    let mut aliases = StringList::new();
    // (pair index, how string values feed tags/aliases, expected indentation in bytes)
    let mut pending_list: Option<(usize, ListKind, Option<usize>)> = None;

    for raw_line in frontmatter.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        if let Some((idx, kind, list_indent)) = pending_list {
            if let Some((indent, item)) = list_item_text(line) {
                if let Some(expected) = list_indent {
                    if indent != expected {
                        return None;
                    }
                }
                let (tag_out, alias_out) = match kind {
                    ListKind::Tags => (Some(&mut tags), None),
                    ListKind::Aliases => (None, Some(&mut aliases)),
                    ListKind::Other => (None, None),
                };
                let value = parse_scalar(item, &mut links, tag_out, alias_out)?;
                match &mut pairs[idx].1 {
                    TypedValue::List { items } => items.push(value),
                    TypedValue::Null => {
                        pairs[idx].1 = TypedValue::List { items: vec![value] };
                    }
                    _ => return None,
                }
                pending_list = Some((idx, kind, Some(indent)));
                continue;
            }
            pending_list = None;
        }

        // Indented non-list lines are continuation/nested mappings: fall back.
        if line.starts_with(' ') || line.starts_with('\t') {
            return None;
        }

        let (key, value_text) = parse_top_level_line(line)?;
        if pairs.iter().any(|(existing, _)| existing == key) {
            return None;
        }
        let (tag_out, alias_out, list_kind) = match key {
            "tags" => (Some(&mut tags), None, ListKind::Tags),
            "aliases" => (None, Some(&mut aliases), ListKind::Aliases),
            _ => (None, None, ListKind::Other),
        };
        let value = parse_scalar(value_text, &mut links, tag_out, alias_out)?;
        let is_empty = value_text.trim().is_empty();
        let idx = pairs.len();
        pairs.push((key.to_string(), value));
        if is_empty {
            pending_list = Some((idx, list_kind, None));
        }
    }

    Some(FlatFrontmatter {
        pairs,
        links,
        tags,
        aliases,
    })
}

/// `Some((indent, item))` for a `- item` / `  - item` line (spaces only).
fn list_item_text(line: &str) -> Option<(usize, &str)> {
    let indent = line.bytes().take_while(|&b| b == b' ').count();
    let trimmed = &line[indent..];
    if trimmed.starts_with('\t') {
        return None;
    }
    if trimmed == "-" {
        return Some((indent, ""));
    }
    trimmed.strip_prefix("- ").map(|item| (indent, item))
}

/// Parse a top-level `key: value` line; reject non-standard key/value shapes.
fn parse_top_level_line(line: &str) -> Option<(&str, &str)> {
    let colon = line.find(':')?;
    let key = &line[..colon];
    if key.is_empty() || key.starts_with('-') || key.ends_with([' ', '\t']) {
        return None;
    }
    if !key
        .chars()
        .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | ' ' | '\t'))
    {
        return None;
    }
    // Non-string YAML keys (`123`, `true`, `false`, `null`, `3.14`, etc.)
    // parse as non-strings in `serde_yaml_ng` and are dropped by
    // `yaml_to_typed_pairs`; fall back so fast and serde paths stay identical.
    if !matches!(plain_non_string(key), PlainKind::String) {
        return None;
    }
    let after = line.as_bytes().get(colon + 1).copied();
    if !matches!(after, None | Some(b' ') | Some(b'\t')) {
        return None;
    }
    let value = if colon + 1 >= line.len() {
        ""
    } else {
        line[colon + 1..].trim_start_matches([' ', '\t'])
    };
    Some((key, value))
}

fn parse_scalar(
    raw: &str,
    links: &mut StringList,
    tags: Option<&mut StringList>,
    aliases: Option<&mut StringList>,
) -> Option<TypedValue> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Some(TypedValue::Null);
    }
    let first = trimmed.as_bytes()[0];

    // Flow collections, anchors, aliases, tags, block scalars, directives:
    // serde owns these forms.
    if matches!(
        first,
        b'[' | b'{'
            | b']'
            | b'}'
            | b'&'
            | b'*'
            | b'!'
            | b'|'
            | b'>'
            | b'%'
            | b'@'
            | b'`'
            | b','
            | b'?'
    ) {
        return None;
    }

    let text: Cow<'_, str> = if first == b'"' {
        let inner = trimmed.strip_prefix('"')?.strip_suffix('"')?;
        if inner.contains('\\') || inner.contains('"') {
            return None;
        }
        Cow::Owned(inner.to_string())
    } else if first == b'\'' {
        let inner = trimmed.strip_prefix('\'')?.strip_suffix('\'')?;
        if inner.contains('\'') {
            // YAML single-quote escaping is `''`; handle it directly.
            let mut out = String::with_capacity(inner.len());
            let mut chars = inner.chars().peekable();
            while let Some(c) = chars.next() {
                if c == '\'' {
                    if chars.peek() != Some(&'\'') {
                        return None;
                    }
                    chars.next();
                }
                out.push(c);
            }
            Cow::Owned(out)
        } else {
            Cow::Borrowed(inner)
        }
    } else {
        if trimmed.contains('#')
            || trimmed.contains(": ")
            || trimmed.ends_with(':')
            || trimmed.contains('\t')
            || trimmed.contains(['[', ']', '{', '}'])
            || (trimmed.starts_with('-')
                && !trimmed
                    .get(1..)
                    .is_some_and(|r| r.starts_with(|c: char| c.is_ascii_digit() || c == '.')))
        {
            return None;
        }
        match plain_non_string(trimmed) {
            PlainKind::Value(value) => return Some(value),
            PlainKind::Fallback => return None,
            PlainKind::String => {}
        }
        Cow::Borrowed(trimmed)
    };

    for spec in scan_wikilinks(&text) {
        links.push(CompactString::from(&text[spec.target_from..spec.target_to]));
    }
    if let Some(out) = tags {
        let tag = text.trim_start_matches('#');
        if !tag.is_empty() {
            out.push(CompactString::from(tag));
        }
    }
    if let Some(out) = aliases {
        out.push(CompactString::from(text.as_ref()));
    }
    Some(string_to_typed(&text))
}

fn plain_non_string(raw: &str) -> PlainKind {
    match raw {
        "null" | "Null" | "NULL" | "~" => return PlainKind::Value(TypedValue::Null),
        "true" | "True" | "TRUE" => return PlainKind::Value(TypedValue::Checkbox { value: true }),
        "false" | "False" | "FALSE" => {
            return PlainKind::Value(TypedValue::Checkbox { value: false })
        }
        _ => {}
    }
    if raw.eq_ignore_ascii_case("true")
        || raw.eq_ignore_ascii_case("false")
        || raw.eq_ignore_ascii_case("null")
    {
        return PlainKind::Fallback;
    }
    if is_iso_date_string(raw) || is_iso_datetime_string(raw) {
        return PlainKind::String;
    }
    if raw.starts_with([
        '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '+', '.',
    ]) {
        return match parse_plain_number(raw) {
            Some(n) => PlainKind::Value(TypedValue::Number { value: n }),
            None => PlainKind::Fallback,
        };
    }
    PlainKind::String
}

fn parse_plain_number(raw: &str) -> Option<f64> {
    let bytes = raw.as_bytes();
    let mut i = 0;
    if bytes.first() == Some(&b'-') {
        i = 1;
    }
    if i >= bytes.len() {
        return None;
    }
    // Leading zeros/underscores/signs have YAML edge semantics; let serde decide.
    if bytes[i] == b'0' && i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit() {
        return None;
    }
    let int_start = i;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    let mut has_digits = i > int_start;
    if i < bytes.len() && bytes[i] == b'.' {
        i += 1;
        let frac_start = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        has_digits |= i > frac_start;
    }
    if !has_digits {
        return None;
    }
    if i < bytes.len() && matches!(bytes[i], b'e' | b'E') {
        i += 1;
        if i < bytes.len() && matches!(bytes[i], b'+' | b'-') {
            i += 1;
        }
        let exp_start = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        if i == exp_start {
            return None;
        }
    }
    if i != bytes.len() {
        return None;
    }
    raw.parse::<f64>().ok().filter(|n| n.is_finite())
}

fn string_to_typed(s: &str) -> TypedValue {
    if let Some(target) = wikilink_target_owned(s) {
        TypedValue::Link {
            name: Box::new(target.clone()),
            path: Box::new(target),
        }
    } else if is_iso_datetime_string(s) {
        TypedValue::DateTime {
            value: s.to_string(),
        }
    } else if is_iso_date_string(s) {
        TypedValue::Date {
            value: s.to_string(),
        }
    } else {
        TypedValue::Text {
            value: s.to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frontmatter::collect_frontmatter_refs;
    use basalt_types::{encode_typed_pairs, yaml_to_typed_pairs, FrontmatterPool};
    use proptest::prelude::*;

    type ExpectedSerdeFacts =
        Option<(Vec<(String, TypedValue)>, StringList, StringList, StringList)>;

    fn expected_from_serde(frontmatter: &str) -> ExpectedSerdeFacts {
        let yaml = serde_yaml_ng::from_str::<serde_yaml_ng::Value>(frontmatter).ok()?;
        let pairs = yaml_to_typed_pairs(&yaml);
        let mut links = StringList::new();
        let mut tags = StringList::new();
        let mut aliases = StringList::new();
        collect_frontmatter_refs(&yaml, &mut links, &mut tags, &mut aliases);
        Some((pairs, links, tags, aliases))
    }

    fn assert_matches_serde(frontmatter: &str) {
        let expected = expected_from_serde(frontmatter);
        match parse_flat_frontmatter(frontmatter) {
            Some(parsed) => {
                let (pairs, links, tags, aliases) =
                    expected.expect("fast path accepted malformed YAML");
                assert_eq!(parsed.pairs, pairs, "pairs mismatch for {frontmatter:?}");
                assert_eq!(parsed.links, links, "links mismatch for {frontmatter:?}");
                assert_eq!(parsed.tags, tags, "tags mismatch for {frontmatter:?}");
                assert_eq!(
                    parsed.aliases, aliases,
                    "aliases mismatch for {frontmatter:?}"
                );
            }
            None => {
                // Fallback: the serde path is authoritative and must be valid YAML.
                assert!(
                    expected.is_some(),
                    "fast path rejected valid-looking doc {frontmatter:?}"
                );
            }
        }
    }

    #[test]
    fn parses_flat_scalars_and_lists_identically_to_serde() {
        let doc = "\
title: Hello
rating: 5
published: true
due: 2026-12-29
updated: 2026-12-29T10:00:00
empty:
tags:
  - \"alpha\"
  - beta
aliases:
  - Alias One
  - 'Alias ''Two'''
related: \"[[Other Note]]\"
";
        assert_matches_serde(doc);
        let parsed = parse_flat_frontmatter(doc).unwrap();
        assert_eq!(parsed.tags, vec!["alpha", "beta"]);
        assert_eq!(parsed.aliases, vec!["Alias One", "Alias 'Two'"]);
        assert_eq!(parsed.links, vec!["Other Note"]);
    }

    #[test]
    fn falls_back_on_flow_anchors_block_scalars_and_nested_maps() {
        for doc in [
            "tags: [apple, banana]\n",
            "related: &a \"[[X]]\"\ncopy: *a\n",
            "note: |\n  hello\n  world\n",
            "meta:\n  a: 1\n",
            "bad: [unclosed\n",
            "title: A\ntitle: B\n",
            "title: x\ntags:[\"mainframe\"]\n",
        ] {
            assert!(
                parse_flat_frontmatter(doc).is_none(),
                "expected fallback for {doc:?}"
            );
        }
    }

    fn word() -> impl Strategy<Value = String> {
        (97u8..123, prop::collection::vec(97u8..123, 0..8usize))
            .prop_map(|(first, rest)| std::iter::once(first).chain(rest).map(char::from).collect())
    }

    fn scalar_line() -> impl Strategy<Value = String> {
        prop_oneof![
            word().prop_map(|w| format!("x{w}")),
            word().prop_map(|w| format!("\"x{w}\"")),
            (-10_000i32..10_000).prop_map(|n| n.to_string()),
            any::<bool>().prop_map(|b| b.to_string()),
            (2000u32..2031, 1u32..13, 1u32..29)
                .prop_map(|(y, m, d)| format!("{y:04}-{m:02}-{d:02}")),
            Just(String::new()),
        ]
    }

    proptest! {
        #[test]
        fn generated_flat_docs_match_serde_pairs_and_refs(
            entries in prop::collection::vec((word(), scalar_line()), 0..6usize),
            tag_lists in prop::collection::vec(prop::collection::vec(word(), 1..4usize), 0..3usize),
        ) {
            let mut doc = String::new();
            for (i, (key, raw)) in entries.iter().enumerate() {
                if raw.is_empty() {
                    doc.push_str(&format!("k{i}{key}:\n"));
                } else {
                    doc.push_str(&format!("k{i}{key}: {raw}\n"));
                }
            }
            for (i, items) in tag_lists.iter().enumerate() {
                let key = if i == 0 { "tags".to_string() } else { format!("list{i}") };
                doc.push_str(&format!("{key}:\n"));
                for item in items {
                    doc.push_str(&format!("  - \"x{item}\"\n"));
                }
            }
            let expected = expected_from_serde(&doc);
            let parsed = parse_flat_frontmatter(&doc);
            prop_assert!(expected.is_some());
            if let Some(parsed) = parsed {
                let (pairs, links, tags, aliases) = expected.unwrap();
                prop_assert_eq!(parsed.pairs, pairs);
                prop_assert_eq!(parsed.links, links);
                prop_assert_eq!(parsed.tags, tags);
                prop_assert_eq!(parsed.aliases, aliases);
            }
        }
    }

    #[test]
    fn pool_encoding_is_byte_identical_between_fast_and_serde_paths() {
        let doc = "---\ntitle: Note\ncreated: 2026-12-29\nscore: 4.5\ntags:\n  - \"work\"\n  - home\naliases: Alias\n---\nbody";
        let (_, fast_pairs) = crate::extract_metadata_with_frontmatter(doc);
        let mut pool_fast = FrontmatterPool::new();
        let fast_blob = encode_typed_pairs(&fast_pairs.unwrap(), &mut pool_fast);
        let yaml =
            serde_yaml_ng::from_str::<serde_yaml_ng::Value>(&doc[4..doc.rfind("---\n").unwrap()])
                .unwrap();
        let serde_pairs = yaml_to_typed_pairs(&yaml);
        let mut pool_serde = FrontmatterPool::new();
        let serde_blob = encode_typed_pairs(&serde_pairs, &mut pool_serde);
        assert_eq!(fast_blob, serde_blob);
        assert_eq!(pool_fast, pool_serde);
    }

    #[test]
    fn nested_list_indentation_dash_keys_and_explicit_question_keys_fall_back_to_serde() {
        for yaml in [
            "items:\n  - outer\n    - nested\n",
            "- item: value\n",
            "key: ? explicit\n",
            "123: numeric_key\n",
            "true: bool_key\n",
            "false: bool_key\n",
            "null: null_key\n",
            "3.14: float_key\n",
        ] {
            assert!(
                parse_flat_frontmatter(yaml).is_none(),
                "must fall back to serde_yaml_ng for: {yaml:?}"
            );
        }
    }
}
