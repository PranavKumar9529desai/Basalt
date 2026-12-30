//! Single-pass, zero-AST fast path for standard flat `key: value` frontmatter.
//!
//! Covers the overwhelmingly common vault shape: a flat mapping of scalar
//! values, optional `key:` + bullet-list values, comments, and blank lines.
//! Values stream directly into the caller's [`FrontmatterSink`]; anything with
//! flow collections, anchors/aliases, block scalars, nested mappings, duplicate
//! keys, or non-standard scalar syntax returns `None` so the caller falls back
//! to `serde_yaml_ng` feeding the same sink with byte-identical results.

use std::borrow::Cow;

use basalt_types::frontmatter::{FrontmatterMarkers, FrontmatterSink};
use basalt_types::value::{is_iso_date_string, is_iso_datetime_string};
use basalt_types::{wikilink_target, CompactString, StringList};

use crate::frontmatter::apply_marker_line;
use crate::scan_wikilinks;

#[derive(Clone, Copy)]
enum ListKind {
    Other,
    Tags,
    Aliases,
}

impl ListKind {
    #[inline]
    fn targets<'a>(
        self,
        tags: &'a mut StringList,
        aliases: &'a mut StringList,
    ) -> (Option<&'a mut StringList>, Option<&'a mut StringList>) {
        match self {
            Self::Tags => (Some(tags), None),
            Self::Aliases => (None, Some(aliases)),
            Self::Other => (None, None),
        }
    }
}

enum Pending<'a> {
    None,
    Empty {
        key: &'a str,
        kind: ListKind,
    },
    List {
        kind: ListKind,
        indent: Option<usize>,
    },
}

enum Scalar<'a> {
    Null,
    Checkbox(bool),
    Number(f64),
    Text(Cow<'a, str>),
}

enum PlainKind {
    Null,
    Checkbox(bool),
    Number(f64),
    String,
    Fallback,
}

/// Inline-first set for duplicate top-level key rejection (almost all notes
/// have well under 16 keys; overflow avoids a per-note allocation on exotic
/// notes while keeping the common path allocation-free).
struct SeenKeys<'a> {
    inline: [&'a str; 16],
    inline_len: usize,
    extra: Vec<&'a str>,
}

impl<'a> SeenKeys<'a> {
    fn new() -> Self {
        Self {
            inline: [""; 16],
            inline_len: 0,
            extra: Vec::new(),
        }
    }

    /// Returns true when `key` was already seen; inserts it otherwise.
    fn seen_or_insert(&mut self, key: &'a str) -> bool {
        if self.inline[..self.inline_len].contains(&key) || self.extra.contains(&key) {
            return true;
        }
        if self.inline_len < self.inline.len() {
            self.inline[self.inline_len] = key;
            self.inline_len += 1;
        } else {
            self.extra.push(key);
        }
        false
    }
}

/// Parse `frontmatter` (the YAML between the fences) and stream every property
/// into `sink`. Returns the format markers observed while scanning, or `None`
/// when any line falls outside the fast grammar (the caller then aborts the
/// sink and runs `serde_yaml_ng`).
pub(crate) fn parse_flat_frontmatter_into<S: FrontmatterSink>(
    frontmatter: &str,
    sink: &mut S,
    links: &mut StringList,
    tags: &mut StringList,
    aliases: &mut StringList,
) -> Option<FrontmatterMarkers> {
    let mut markers = FrontmatterMarkers::empty();
    let mut seen = SeenKeys::new();
    let mut pending = Pending::None;
    let mut scratch = String::new();

    for raw_line in frontmatter.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        let trimmed = line.trim();
        apply_marker_line(trimmed, &mut markers);
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        match pending {
            Pending::List { kind, indent } => {
                if let Some((item_indent, item)) = list_item_text(line) {
                    if let Some(expected) = indent {
                        if item_indent != expected {
                            return None;
                        }
                    }
                    let (tag_out, alias_out) = kind.targets(tags, aliases);
                    emit_scalar(item, sink, links, tag_out, alias_out, &mut scratch)?;
                    pending = Pending::List {
                        kind,
                        indent: Some(item_indent),
                    };
                    continue;
                }
                sink.end_list();
                pending = Pending::None;
            }
            Pending::Empty { key, kind } => {
                if let Some((item_indent, item)) = list_item_text(line) {
                    sink.begin_property(key);
                    sink.begin_list();
                    pending = Pending::List {
                        kind,
                        indent: Some(item_indent),
                    };
                    let (tag_out, alias_out) = kind.targets(tags, aliases);
                    emit_scalar(item, sink, links, tag_out, alias_out, &mut scratch)?;
                    continue;
                }
                sink.begin_property(key);
                sink.value_null();
                pending = Pending::None;
            }
            Pending::None => {}
        }

        // Indented non-list lines are continuation/nested mappings: fall back.
        if line.starts_with(' ') || line.starts_with('\t') {
            return None;
        }

        let (key, value_text) = parse_top_level_line(line)?;
        if seen.seen_or_insert(key) {
            return None;
        }
        let kind = match key {
            "tags" => ListKind::Tags,
            "aliases" => ListKind::Aliases,
            _ => ListKind::Other,
        };
        if value_text.trim().is_empty() {
            pending = Pending::Empty { key, kind };
            continue;
        }
        sink.begin_property(key);
        let (tag_out, alias_out) = kind.targets(tags, aliases);
        emit_scalar(value_text, sink, links, tag_out, alias_out, &mut scratch)?;
    }

    match pending {
        Pending::Empty { key, .. } => {
            sink.begin_property(key);
            sink.value_null();
        }
        Pending::List { .. } => sink.end_list(),
        Pending::None => {}
    }
    Some(markers)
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

fn emit_scalar<S: FrontmatterSink>(
    raw: &str,
    sink: &mut S,
    links: &mut StringList,
    tags: Option<&mut StringList>,
    aliases: Option<&mut StringList>,
    scratch: &mut String,
) -> Option<()> {
    let scalar = parse_scalar(raw, scratch)?;
    match scalar {
        Scalar::Null => sink.value_null(),
        Scalar::Checkbox(value) => sink.value_checkbox(value),
        Scalar::Number(value) => sink.value_number(value),
        Scalar::Text(text) => emit_text_value(text.as_ref(), sink, links, tags, aliases),
    }
    Some(())
}

fn emit_text_value<S: FrontmatterSink>(
    text: &str,
    sink: &mut S,
    links: &mut StringList,
    tags: Option<&mut StringList>,
    aliases: Option<&mut StringList>,
) {
    for spec in scan_wikilinks(text) {
        links.push(CompactString::from(&text[spec.target_from..spec.target_to]));
    }
    if let Some(out) = tags {
        let tag = text.trim_start_matches('#');
        if !tag.is_empty() {
            out.push(CompactString::from(tag));
        }
    }
    if let Some(out) = aliases {
        out.push(CompactString::from(text));
    }
    if let Some(target) = first_wikilink_target(text) {
        sink.value_link(target, target);
    } else if is_iso_datetime_string(text) {
        sink.value_datetime(text);
    } else if is_iso_date_string(text) {
        sink.value_date(text);
    } else {
        sink.value_text(text);
    }
}

/// Borrowing twin of `wikilink_target_owned`: find the first `[[…]]` pair and
/// delegate target splitting to the canonical [`wikilink_target`] rule.
fn first_wikilink_target(text: &str) -> Option<&str> {
    let open = text.find("[[")?;
    let rest = &text[open + 2..];
    let close = rest.find("]]")?;
    let target = wikilink_target(&rest[..close]);
    (!target.is_empty()).then_some(target)
}

fn parse_scalar<'a>(raw: &'a str, scratch: &'a mut String) -> Option<Scalar<'a>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Some(Scalar::Null);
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
        Cow::Borrowed(inner)
    } else if first == b'\'' {
        let inner = trimmed.strip_prefix('\'')?.strip_suffix('\'')?;
        if inner.contains('\'') {
            // YAML single-quote escaping is `''`; handle it directly into a
            // caller-owned scratch buffer so no per-pair String is allocated.
            scratch.clear();
            let mut chars = inner.chars().peekable();
            while let Some(c) = chars.next() {
                if c == '\'' {
                    if chars.peek() != Some(&'\'') {
                        return None;
                    }
                    chars.next();
                }
                scratch.push(c);
            }
            Cow::Borrowed(scratch.as_str())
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
            PlainKind::Null => return Some(Scalar::Null),
            PlainKind::Checkbox(value) => return Some(Scalar::Checkbox(value)),
            PlainKind::Number(value) => return Some(Scalar::Number(value)),
            PlainKind::Fallback => return None,
            PlainKind::String => {}
        }
        Cow::Borrowed(trimmed)
    };

    Some(Scalar::Text(text))
}

fn plain_non_string(raw: &str) -> PlainKind {
    match raw {
        "null" | "Null" | "NULL" | "~" => return PlainKind::Null,
        "true" | "True" | "TRUE" => return PlainKind::Checkbox(true),
        "false" | "False" | "FALSE" => return PlainKind::Checkbox(false),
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
            Some(n) => PlainKind::Number(n),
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frontmatter::collect_frontmatter_refs;
    use crate::metadata::PairCollector;
    use basalt_types::{encode_typed_pairs, yaml_to_typed_pairs, FrontmatterPool};
    use proptest::prelude::*;

    type Collected = (
        Vec<(String, basalt_types::TypedValue)>,
        StringList,
        StringList,
        StringList,
    );
    type ExpectedSerdeFacts = Option<Collected>;

    fn collect_flat(frontmatter: &str) -> Option<(Collected, FrontmatterMarkers)> {
        let mut sink = PairCollector::default();
        let mut links = StringList::new();
        let mut tags = StringList::new();
        let mut aliases = StringList::new();
        sink.start();
        let markers = parse_flat_frontmatter_into(
            frontmatter,
            &mut sink,
            &mut links,
            &mut tags,
            &mut aliases,
        )?;
        sink.finish();
        Some(((sink.into_pairs(), links, tags, aliases), markers))
    }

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
        match collect_flat(frontmatter) {
            Some((parsed, markers)) => {
                let (pairs, links, tags, aliases) =
                    expected.expect("fast path accepted malformed YAML");
                assert_eq!(parsed.0, pairs, "pairs mismatch for {frontmatter:?}");
                assert_eq!(parsed.1, links, "links mismatch for {frontmatter:?}");
                assert_eq!(parsed.2, tags, "tags mismatch for {frontmatter:?}");
                assert_eq!(parsed.3, aliases, "aliases mismatch for {frontmatter:?}");
                assert_eq!(
                    markers,
                    crate::frontmatter::frontmatter_markers(frontmatter)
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
        let (parsed, _) = collect_flat(doc).unwrap();
        assert_eq!(parsed.2, vec!["alpha", "beta"]);
        assert_eq!(parsed.3, vec!["Alias One", "Alias 'Two'"]);
        assert_eq!(parsed.1, vec!["Other Note"]);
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
            assert!(collect_flat(doc).is_none(), "expected fallback for {doc:?}");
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
            let parsed = collect_flat(&doc);
            prop_assert!(expected.is_some());
            if let Some((parsed, markers)) = parsed {
                let (pairs, links, tags, aliases) = expected.unwrap();
                prop_assert_eq!(parsed.0, pairs);
                prop_assert_eq!(parsed.1, links);
                prop_assert_eq!(parsed.2, tags);
                prop_assert_eq!(parsed.3, aliases);
                prop_assert_eq!(markers, crate::frontmatter::frontmatter_markers(&doc));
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
    fn streamed_encoder_matches_typed_pair_encoding() {
        use basalt_types::frontmatter::FrontmatterEncoder;
        let doc = "---\ntitle: Note\ncreated: 2026-12-29\nscore: 4.5\ntags:\n  - \"work\"\n  - home\naliases: Alias\nrelated: \"[[Other]]\"\n---\nbody";
        let (meta, _, _) = crate::extract_metadata_with_frontmatter_bounds(doc);
        let _ = meta;
        let yaml =
            serde_yaml_ng::from_str::<serde_yaml_ng::Value>(&doc[4..doc.rfind("---\n").unwrap()])
                .unwrap();
        let pairs = yaml_to_typed_pairs(&yaml);
        let mut pool_expected = FrontmatterPool::new();
        let expected = encode_typed_pairs(&pairs, &mut pool_expected);

        let fm = &doc[4..doc.rfind("---\n").unwrap()];
        let mut encoder = FrontmatterEncoder::new(FrontmatterPool::new());
        encoder.start();
        let mut links = StringList::new();
        let mut tags = StringList::new();
        let mut aliases = StringList::new();
        parse_flat_frontmatter_into(fm, &mut encoder, &mut links, &mut tags, &mut aliases)
            .expect("flat doc");
        encoder.finish();
        let (blob, pool_actual) = encoder.into_parts();
        assert_eq!(blob, expected);
        assert_eq!(pool_actual, pool_expected);
    }

    #[test]
    fn streaming_sink_is_byte_identical_on_flat_serde_fallback_and_malformed() {
        use basalt_types::frontmatter::FrontmatterEncoder;
        use basalt_types::{decode_frontmatter_pairs, FileMetadata};

        fn stream_doc(
            doc: &str,
        ) -> (
            FileMetadata,
            bool,
            Option<basalt_types::FrontmatterBlob>,
            FrontmatterPool,
        ) {
            let mut pool = FrontmatterPool::new();
            let mut encoder = FrontmatterEncoder::new(&mut pool);
            let extracted = crate::extract_metadata_with_sink(doc, &mut encoder);
            let has = extracted.has_frontmatter;
            let blob = if has {
                let (blob, _) = encoder.into_parts();
                Some(blob)
            } else {
                None
            };
            (extracted.meta, has, blob, pool)
        }

        let cases = [
            "---\ntitle: Note\ncreated: 2026-12-29\nupdated: 2026-12-29T10:00:00\nscore: 4.5\nchecked: true\nempty:\ntags:\n  - \"work\"\n  - home\naliases: Alias\nrelated: \"[[Other]]\"\n---\nbody",
            // Flat rejects flow sequences only after emitting earlier pairs:
            // the direct-pool sink must roll back cleanly before serde feeds it.
            "---\ntitle: Published\nscore: 2\ntags: [work, home]\nrelated: \"[[Other]]\"\n---\nbody",
            // Flat rejects nested mappings and block scalars.
            "---\nmeta:\n  a: 1\nnote: |\n  hello\n---\nbody",
        ];
        for doc in cases {
            let (meta, has, blob, pool) = stream_doc(doc);
            let fm = &doc[4..doc.rfind("---\n").unwrap()];
            let yaml = serde_yaml_ng::from_str::<serde_yaml_ng::Value>(fm).unwrap();
            let pairs = yaml_to_typed_pairs(&yaml);
            let mut expected_meta = crate::extract_metadata_with_frontmatter(doc).0;
            expected_meta.frontmatter = None;
            assert_eq!(meta, expected_meta, "metadata parity for {doc:?}");
            assert!(has);
            let mut expected_pool = FrontmatterPool::new();
            let expected_blob = encode_typed_pairs(&pairs, &mut expected_pool);
            let blob = blob.unwrap();
            assert_eq!(blob, expected_blob, "blob parity for {doc:?}");
            assert_eq!(pool, expected_pool, "pool parity for {doc:?}");
            let decoded = decode_frontmatter_pairs(blob.as_slice(), &pool).unwrap();
            assert_eq!(decoded, pairs, "decoded pairs for {doc:?}");
        }

        // Malformed YAML leaves no blob and rolls the pool fully back.
        let doc = "---\ntitle: Emitted Before Failure\nbad: [unclosed\n---\nbody";
        let (_, has, blob, pool) = stream_doc(doc);
        assert!(!has);
        assert!(blob.is_none());
        assert!(
            pool.is_empty(),
            "failed fast path must not leak pool strings"
        );
    }

    #[test]
    fn nested_list_indentation_dash_keys_and_explicit_question_keys_fall_back_to_serde() {
        for yaml in [
            "items:\n  - outer\n    - nested\n",
            "key: ? explicit\n",
            "123: numeric_key\n",
            "true: bool_key\n",
            "false: bool_key\n",
            "null: null_key\n",
            "3.14: float_key\n",
        ] {
            assert!(
                collect_flat(yaml).is_none(),
                "must fall back to serde_yaml_ng for: {yaml:?}"
            );
        }
    }
}
