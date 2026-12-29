//! Zero-AST metadata scanner: frontmatter, links, embeds, tags, and tasks.
//!
//! Single byte-offset pass. The scanners no longer record CodeMirror UTF-16
//! spans — those fields were write-only (no consumer read them), so the old
//! ASCII/Unicode tier split is gone. The tag charset already accepts
//! non-ASCII bytes, so one loop covers both tiers.

use crate::flat_frontmatter::parse_flat_frontmatter;
use crate::frontmatter::collect_frontmatter_refs;
use crate::markdown_links::{markdown_note_target, scan_markdown_link};
use crate::task_scan::{atx_heading, is_task_checkbox, scan_task_line};
use basalt_types::{
    frontmatter_bounds, yaml_to_typed_pairs, CompactString, FileMetadata, FrontmatterBounds,
    StringList, TypedValue,
};

mod inline_fields;
mod links;

type ConsumedFrontmatter = (
    usize,
    Option<Vec<(String, TypedValue)>>,
    Option<FrontmatterBounds>,
);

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

/// Consume YAML frontmatter between `---` fences, extracting its properties
/// as first-class graph/backlink edges. Returns the body byte offset (past the
/// closing fence) or 0 when no frontmatter is present, plus the frontmatter
/// `(key, TypedValue)` pairs (`None` = no frontmatter, or malformed YAML).
///
/// The pairs are already typed here so the ONE YAML parse serves both the
/// backlink/tag refs and the property blob (CONVENTIONS §12.6). The caller
/// interns them into the vault pool later — interning must stay in note order.
fn consume_frontmatter(input: &str, meta: &mut FileMetadata) -> ConsumedFrontmatter {
    let Some(bounds) = frontmatter_bounds(input) else {
        return (0, None, None);
    };
    let frontmatter_str = &input[bounds.open_end..bounds.close_start];

    let (pairs, fm_links, fm_tags, fm_aliases) =
        if let Some(flat) = parse_flat_frontmatter(frontmatter_str) {
            (Some(flat.pairs), flat.links, flat.tags, flat.aliases)
        } else {
            let yaml = match serde_yaml_ng::from_str::<serde_yaml_ng::Value>(frontmatter_str) {
                Ok(v) => v,
                // Malformed YAML is still frontmatter: skip the block so the body
                // scan cannot re-read property text as tags/links. No pairs, no refs.
                Err(_) => return (bounds.body_start, None, Some(bounds)),
            };
            // Make frontmatter properties first-class: extract wikilinks,
            // tags, and aliases so they reach graph, backlinks and search.
            let mut links = StringList::new();
            let mut tags = StringList::new();
            let mut aliases = StringList::new();
            collect_frontmatter_refs(&yaml, &mut links, &mut tags, &mut aliases);
            (Some(yaml_to_typed_pairs(&yaml)), links, tags, aliases)
        };

    meta.links.extend(fm_links);
    meta.tags.extend(fm_tags);
    meta.aliases.extend(fm_aliases);

    (bounds.body_start, pairs, Some(bounds))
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
/// Convenience for callers that only need the lists: the frontmatter pairs are
/// dropped. Use [`extract_metadata_with_frontmatter`] to keep them.
pub fn extract_metadata(input: &str) -> FileMetadata {
    extract_metadata_with_frontmatter(input).0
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
    let mut meta = FileMetadata::new();
    let (body_start, frontmatter, bounds) = consume_frontmatter(input, &mut meta);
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
    (meta, frontmatter, bounds)
}
