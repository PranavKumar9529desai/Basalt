//! Zero-AST metadata scanner: frontmatter, links, embeds, tags, and tasks.
//!
//! Single byte-offset pass. The scanners no longer record CodeMirror UTF-16
//! spans — those fields were write-only (no consumer read them), so the old
//! ASCII/Unicode tier split is gone. The tag charset already accepts
//! non-ASCII bytes, so one loop covers both tiers.

use crate::flat_frontmatter::parse_flat_frontmatter_into;
use crate::frontmatter::{collect_frontmatter_refs, frontmatter_markers};
use crate::markdown_links::{markdown_note_target, scan_markdown_link};
use crate::task_scan::{atx_heading, is_task_checkbox, scan_task_line};
use basalt_types::frontmatter::{FrontmatterMarkers, FrontmatterSink};
use basalt_types::value::{is_iso_date_string, is_iso_datetime_string};
use basalt_types::{
    frontmatter_bounds, wikilink_target, CompactString, FileMetadata, FrontmatterBounds,
    StringList, TypedValue,
};

mod inline_fields;
mod links;

/// Extraction result for callers that stream frontmatter into their own sink.
#[derive(Debug, Clone, PartialEq)]
pub struct MetadataExtraction {
    pub meta: FileMetadata,
    pub bounds: Option<FrontmatterBounds>,
    pub markers: FrontmatterMarkers,
    /// True when the note carries a valid frontmatter block (including an
    /// empty block), i.e. the sink received a finished document.
    pub has_frontmatter: bool,
}

/// Metadata, frontmatter pairs, and strict bounds from one extraction pass.
pub type MetadataWithFrontmatterBounds = (
    FileMetadata,
    Option<Vec<(String, TypedValue)>>,
    Option<FrontmatterBounds>,
);
mod tags;
#[cfg(test)]
mod tests;

pub(crate) use inline_fields::scan_inline_fields;
pub use inline_fields::{
    canonical_inline_key, locate_inline_fields, InlineFieldForm, InlineFieldMatch,
};
use links::scan_wikilink_or_embed;
use tags::scan_tag;

/// No-op sink for metadata-only callers that never keep frontmatter bytes.
#[derive(Default)]
struct DiscardSink;

impl FrontmatterSink for DiscardSink {
    fn start(&mut self) {}
    fn abort(&mut self) {}
    fn finish(&mut self) {}
    fn begin_property(&mut self, _key: &str) {}
    fn value_null(&mut self) {}
    fn value_checkbox(&mut self, _value: bool) {}
    fn value_number(&mut self, _value: f64) {}
    fn value_text(&mut self, _value: &str) {}
    fn value_date(&mut self, _value: &str) {}
    fn value_datetime(&mut self, _value: &str) {}
    fn value_link(&mut self, _name: &str, _path: &str) {}
    fn begin_list(&mut self) {}
    fn end_list(&mut self) {}
}

/// Collector that reconstructs the legacy `Vec<(String, TypedValue)>` shape
/// through the streaming sink (used by the public compatibility APIs/tests).
#[derive(Default)]
pub(crate) struct PairCollector {
    pairs: Vec<(String, TypedValue)>,
    lists: Vec<Vec<TypedValue>>,
}

impl PairCollector {
    pub(crate) fn into_pairs(self) -> Vec<(String, TypedValue)> {
        self.pairs
    }

    fn emit_value(&mut self, value: TypedValue) {
        if let Some(list) = self.lists.last_mut() {
            list.push(value);
        } else if let Some((_, slot)) = self.pairs.last_mut() {
            *slot = value;
        }
    }
}

impl FrontmatterSink for PairCollector {
    fn start(&mut self) {
        self.pairs.clear();
        self.lists.clear();
    }

    fn abort(&mut self) {
        self.pairs.clear();
        self.lists.clear();
    }

    fn finish(&mut self) {}

    fn begin_property(&mut self, key: &str) {
        self.pairs.push((key.to_string(), TypedValue::Null));
    }

    fn value_null(&mut self) {
        self.emit_value(TypedValue::Null);
    }

    fn value_checkbox(&mut self, value: bool) {
        self.emit_value(TypedValue::Checkbox { value });
    }

    fn value_number(&mut self, value: f64) {
        self.emit_value(TypedValue::Number { value });
    }

    fn value_text(&mut self, value: &str) {
        self.emit_value(TypedValue::Text {
            value: value.to_string(),
        });
    }

    fn value_date(&mut self, value: &str) {
        self.emit_value(TypedValue::Date {
            value: value.to_string(),
        });
    }

    fn value_datetime(&mut self, value: &str) {
        self.emit_value(TypedValue::DateTime {
            value: value.to_string(),
        });
    }

    fn value_link(&mut self, name: &str, path: &str) {
        self.emit_value(TypedValue::Link {
            name: Box::new(name.to_string()),
            path: Box::new(path.to_string()),
        });
    }

    fn begin_list(&mut self) {
        self.lists.push(Vec::new());
    }

    fn end_list(&mut self) {
        let items = self.lists.pop().unwrap_or_default();
        self.emit_value(TypedValue::List { items });
    }
}

fn emit_typed_text<S: FrontmatterSink>(text: &str, sink: &mut S) {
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

fn first_wikilink_target(text: &str) -> Option<&str> {
    let open = text.find("[[")?;
    let rest = &text[open + 2..];
    let close = rest.find("]]")?;
    let target = wikilink_target(&rest[..close]);
    (!target.is_empty()).then_some(target)
}

fn emit_yaml_value<S: FrontmatterSink>(value: &serde_yaml_ng::Value, sink: &mut S) {
    match value {
        serde_yaml_ng::Value::Null => sink.value_null(),
        serde_yaml_ng::Value::Bool(value) => sink.value_checkbox(*value),
        serde_yaml_ng::Value::Number(number) => {
            sink.value_number(number.as_f64().unwrap_or(0.0));
        }
        serde_yaml_ng::Value::String(text) => emit_typed_text(text, sink),
        serde_yaml_ng::Value::Sequence(sequence) => {
            sink.begin_list();
            for item in sequence {
                emit_yaml_value(item, sink);
            }
            sink.end_list();
        }
        serde_yaml_ng::Value::Mapping(_) | serde_yaml_ng::Value::Tagged(_) => {
            let serialized = serde_yaml_ng::to_string(value).unwrap_or_default();
            sink.value_text(&serialized);
        }
    }
}

fn emit_yaml_pairs<S: FrontmatterSink>(yaml: &serde_yaml_ng::Value, sink: &mut S) {
    if let serde_yaml_ng::Value::Mapping(map) = yaml {
        for (key, value) in map {
            if let Some(key) = key.as_str() {
                sink.begin_property(key);
                emit_yaml_value(value, sink);
            }
        }
    }
}

/// Consume YAML frontmatter between `---` fences, streaming properties into
/// `sink` and extracting its graph/backlink refs. Returns the body byte offset
/// (past the closing fence) or 0 when no frontmatter is present, the strict
/// bounds, markers, and whether a valid frontmatter block existed.
fn consume_frontmatter<S: FrontmatterSink>(
    input: &str,
    meta: &mut FileMetadata,
    sink: &mut S,
) -> (usize, Option<FrontmatterBounds>, FrontmatterMarkers, bool) {
    let Some(bounds) = frontmatter_bounds(input) else {
        return (0, None, FrontmatterMarkers::empty(), false);
    };
    let frontmatter_str = &input[bounds.open_end..bounds.close_start];
    let mut fm_links = StringList::new();
    let mut fm_tags = StringList::new();
    let mut fm_aliases = StringList::new();

    sink.start();
    let (markers, has_frontmatter) = if let Some(markers) = parse_flat_frontmatter_into(
        frontmatter_str,
        sink,
        &mut fm_links,
        &mut fm_tags,
        &mut fm_aliases,
    ) {
        sink.finish();
        (markers, true)
    } else {
        sink.abort();
        fm_links.clear();
        fm_tags.clear();
        fm_aliases.clear();
        let markers = frontmatter_markers(frontmatter_str);
        let yaml = match serde_yaml_ng::from_str::<serde_yaml_ng::Value>(frontmatter_str) {
            Ok(yaml) => yaml,
            // Malformed YAML is still frontmatter: skip the block so the body
            // scan cannot re-read property text as tags/links. No properties/refs.
            Err(_) => {
                meta.links.extend(fm_links);
                meta.tags.extend(fm_tags);
                meta.aliases.extend(fm_aliases);
                return (bounds.body_start, Some(bounds), markers, false);
            }
        };
        // Make frontmatter properties first-class: extract wikilinks,
        // tags, and aliases so they reach graph, backlinks and search.
        collect_frontmatter_refs(&yaml, &mut fm_links, &mut fm_tags, &mut fm_aliases);
        sink.start();
        emit_yaml_pairs(&yaml, sink);
        sink.finish();
        (markers, true)
    };

    meta.links.extend(fm_links);
    meta.tags.extend(fm_tags);
    meta.aliases.extend(fm_aliases);

    (bounds.body_start, Some(bounds), markers, has_frontmatter)
}

/// Byte ranges `(start, end)` of fenced code blocks (```` ``` ```` or `~~~`,
/// the same toggle `inline_fields` uses). Example text inside a fence is not
/// metadata: without this, a `- [ ] from docs` line in a snippet becomes a
/// real task and `[[Fake]]` in a code sample becomes a backlink.
///
/// `shortcut:` single-line code spans (`` `#tag` ``) are still scanned; only
/// whole fences are skipped. Upgrade if inline code starts producing phantom
/// tags or links.
pub fn fence_ranges(input: &str) -> Vec<(usize, usize)> {
    let bytes = input.as_bytes();
    // Cheap guard: only a triple-backtick/tilde can open a fence. Plain inline
    // backticks (`code`) must not trigger the line walk.
    if memchr::memmem::find(bytes, b"```").is_none()
        && memchr::memmem::find(bytes, b"~~~").is_none()
    {
        return Vec::new();
    }
    let mut ranges = Vec::new();
    let mut open: Option<usize> = None;
    let mut offset = 0;
    for line in input.split_inclusive('\n') {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            match open.take() {
                Some(start) => ranges.push((start, offset + line.len())),
                None => open = Some(offset),
            }
        }
        offset += line.len();
    }
    if let Some(start) = open {
        ranges.push((start, input.len()));
    }
    ranges
}

/// Scan the markdown body for links, embeds, tags, and task lines,
/// populating `meta` in place.
///
/// Threads a monotonic 1-based `line_no` counter (ADR-012 hot loop): every
/// `\n` that `i` advances past is counted exactly once, so task line numbers
/// cost O(1) amortized instead of the previous per-task prefix rescan
/// (O(T × L) per file for T task lines).
fn scan_body_tokens(input: &str, start: usize, meta: &mut FileMetadata) {
    let bytes = input.as_bytes();
    // Fences are body constructs; frontmatter example fences must not mask body tokens.
    let fences = {
        let mut ranges = fence_ranges(&input[start..]);
        for range in &mut ranges {
            range.0 += start;
            range.1 += start;
        }
        ranges
    };
    let mut fence_idx = 0;
    let mut current_heading: Option<CompactString> = None;
    let mut wikilinks_exhausted = false;
    let mut i = start;
    // 1-based line of the current byte; seeded from any frontmatter lines
    // before the body start. Invariant: equals the number of `\n` before
    // `i` plus one, maintained by counting in every range `i` advances
    // through (memchr2 skip regions + token-consumed ranges).
    let mut line_no: u32 = memchr::memchr_iter(b'\n', &bytes[..start]).count() as u32 + 1;

    let mut pos = start;
    let mut line_start = start;
    let mut inline_fence_idx = 0usize;
    let has_colon = memchr::memmem::find(&bytes[start..], b"::").is_some();

    // Completed lines feed file-scope inline fields in this same visit.
    macro_rules! complete_line {
        ($s:expr, $e:expr) => {{
            if has_colon {
                let s = $s;
                while inline_fence_idx < fences.len() && fences[inline_fence_idx].1 <= s {
                    inline_fence_idx += 1;
                }
                let in_fence = inline_fence_idx < fences.len() && fences[inline_fence_idx].0 <= s;
                if !in_fence {
                    let line_text = &input[s..$e];
                    if memchr::memmem::find(line_text.as_bytes(), b"::").is_some() {
                        inline_fields::scan_line(line_text.trim_start(), &mut meta.inline_fields);
                    }
                }
            }
        }};
    }
    macro_rules! advance_to {
        ($to:expr) => {{
            let to = $to;
            let base = pos;
            for rel in memchr::memchr_iter(b'\n', &bytes[base..to]) {
                let nl = base + rel;
                complete_line!(line_start, nl);
                line_start = nl + 1;
                line_no += 1;
            }
            pos = to;
        }};
    }

    while i < bytes.len() {
        let rel = match memchr::memchr2(b'[', b'#', &bytes[i..]) {
            Some(r) => r,
            None => break,
        };
        advance_to!(i + rel);
        i += rel;

        // Fenced code blocks are examples, not metadata. Checked after the
        // jump because the token search can land past a fence opener.
        let mut skipped_fence = false;
        while let Some(&(open, close)) = fences.get(fence_idx) {
            if i < open {
                break;
            }
            if i < close {
                advance_to!(close);
                i = close;
                skipped_fence = true;
            }
            fence_idx += 1;
        }
        // `i` now sits just past a fence, which is not necessarily a token.
        if skipped_fence || i >= bytes.len() {
            continue;
        }

        match bytes[i] {
            b'[' => {
                // Checkbox list item (`- [ ]`, `* [ ]`, `1. [ ]`; indented or
                // behind `>` prefixes). Checked before wikilinks so a task
                // line is consumed whole: the checkbox bracket is not a link,
                // and inner [[wikilinks]] stay part of the task description.
                if is_task_checkbox(bytes, i) {
                    if let Some(next_i) = scan_task_line(input, bytes, i, line_no, meta) {
                        if let Some(task) = meta.tasks.last_mut() {
                            task.extra_mut().section = current_heading.clone();
                        }
                        advance_to!(next_i);
                        i = next_i;
                        continue;
                    }
                }
                if let Some(spec) = scan_markdown_link(input, i) {
                    if let Some(target) =
                        markdown_note_target(&input[spec.target_from..spec.target_to])
                    {
                        meta.links.push(CompactString::from(target));
                        advance_to!(spec.link_to);
                        i = spec.link_to;
                        continue;
                    }
                }
                if !wikilinks_exhausted && bytes.get(i + 1) == Some(&b'[') {
                    if let Some(next_i) = scan_wikilink_or_embed(input, bytes, i, meta) {
                        advance_to!(next_i);
                        i = next_i;
                        continue;
                    }
                    wikilinks_exhausted = true;
                }
            }
            b'#' => {
                // Heading at line start opens the section for later tasks.
                let mut k = i;
                while k > start && (bytes[k - 1] == b' ' || bytes[k - 1] == b'\t') {
                    k -= 1;
                }
                if k == start || bytes[k - 1] == b'\n' {
                    let end = memchr::memchr(b'\n', &bytes[i..]).map_or(bytes.len(), |p| i + p);
                    if let Some(heading) = atx_heading(&input[i..end]) {
                        current_heading = Some(CompactString::from(heading));
                    }
                }
                if let Some(next_i) = scan_tag(input, bytes, i, meta) {
                    advance_to!(next_i);
                    i = next_i;
                    continue;
                }
            }
            _ => unreachable!(),
        }
        advance_to!(i + 1);
        i += 1;
    }
    // Final segment: only flush remaining complete lines for inline fields;
    // `line_no` and `pos` are not read after this point.
    let base = pos;
    for rel in memchr::memchr_iter(b'\n', &bytes[base..]) {
        let nl = base + rel;
        complete_line!(line_start, nl);
        line_start = nl + 1;
    }
    if line_start < bytes.len() {
        complete_line!(line_start, bytes.len());
    }
}

/// Zero-AST metadata extractor: frontmatter, tags, links, embeds, and tasks.
/// Used by `basalt-vault` to index thousands of files without building a full
/// AST.
///
/// Convenience for callers that only need the lists: frontmatter properties
/// stream into a no-op sink (zero intermediate pair allocations). Use
/// [`extract_metadata_with_sink`] to encode properties directly.
pub fn extract_metadata(input: &str) -> FileMetadata {
    let mut sink = DiscardSink;
    extract_metadata_with_sink(input, &mut sink).meta
}

/// Same extraction as [`extract_metadata`], streaming every frontmatter
/// property into `sink` from the single YAML parse. Returns metadata, strict
/// bounds, format markers, and whether a valid frontmatter block existed so
/// callers can encode directly into a [`FrontmatterPool`] or local staging
/// buffer without an intermediate `Vec<(String, TypedValue)>`.
pub fn extract_metadata_with_sink<S: FrontmatterSink>(
    input: &str,
    sink: &mut S,
) -> MetadataExtraction {
    let mut meta = FileMetadata::new();
    let (body_start, bounds, markers, has_frontmatter) =
        consume_frontmatter(input, &mut meta, sink);
    scan_body_tokens(input, body_start, &mut meta);
    crate::task_scan::finalize_tasks(&mut meta.tasks);
    meta.links.sort_unstable();
    meta.links.dedup();
    meta.tags.sort_unstable();
    meta.tags.dedup();
    meta.embeds.sort_unstable();
    meta.embeds.dedup();
    meta.aliases.sort_unstable();
    meta.aliases.dedup();
    MetadataExtraction {
        meta,
        bounds,
        markers,
        has_frontmatter,
    }
}

/// Zero-AST extractor plus the frontmatter `(key, TypedValue)` pairs, both from
/// the SAME single YAML parse. `None` pairs mean no frontmatter or malformed
/// YAML — the caller then leaves `meta.frontmatter` unset, exactly like a note
/// with no frontmatter at all.
///
/// Pair interning into `FrontmatterPool` is deliberately NOT done here: pool ids
/// are insertion-ordered, so the caller must intern in note order to keep
/// cache bytes deterministic.
pub fn extract_metadata_with_frontmatter(
    input: &str,
) -> (FileMetadata, Option<Vec<(String, TypedValue)>>) {
    let (meta, frontmatter, _) = extract_metadata_with_frontmatter_bounds(input);
    (meta, frontmatter)
}

/// Same extraction as [`extract_metadata_with_frontmatter`], plus the strict
/// frontmatter bounds so callers can classify document kinds from the
/// already-scanned frontmatter slice without a second bounds pass.
pub fn extract_metadata_with_frontmatter_bounds(input: &str) -> MetadataWithFrontmatterBounds {
    let mut collector = PairCollector::default();
    let extracted = extract_metadata_with_sink(input, &mut collector);
    let pairs = extracted.has_frontmatter.then(|| collector.into_pairs());
    (extracted.meta, pairs, extracted.bounds)
}
