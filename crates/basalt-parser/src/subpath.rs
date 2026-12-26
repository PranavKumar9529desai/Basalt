//! The one wikilink subpath recognizer and note outline scanner (ADR-0145).
//!
//! A wikilink subpath (`[[Note#Heading]]`, `[[Note#Parent#Child]]`,
//! `[[Note#^block]]`, `[[Note#[^footnote]]]`) resolves to a byte range in the
//! target note here, so navigation, embed slicing, the outgoing-links panel and
//! the link-completion outline cannot disagree about what a subpath means.
//!
//! Matching rules (Obsidian-compatible):
//! - the subpath splits on `#`, dropping empty components;
//! - headings compare after punctuation-forgiving, case-insensitive
//!   normalization that keeps hyphens, underscores and apostrophes significant;
//! - a nested chain requires strictly increasing heading levels;
//! - a heading range runs from the deepest matched heading to the next heading
//!   whose level is `<=` it (or EOF), so subheadings stay inside the section;
//! - the first matching chain wins on duplicates;
//! - block ids match `[A-Za-z0-9-]` case-insensitively; a list-item block
//!   expands over contiguous same-parent items and their nested children,
//!   de-indented for display, with the `^id` marker excluded;
//! - footnote subpaths resolve to the definition body with its prefix stripped;
//! - setext headings count as headings.

use basalt_types::frontmatter_bounds;

use crate::metadata::fence_ranges;
use crate::task_scan::atx_heading;

/// What a subpath selected in the target note.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SubpathKind {
    Heading,
    Block,
    Footnote,
}

/// A resolved subpath: the kind, the selected byte range and what to render.
///
/// `from..to` is the embedded-section content: the heading (and its section)
/// for a heading, the block without its `^id` marker, the footnote body
/// without its `[^id]:` prefix.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SubpathMatch {
    pub kind: SubpathKind,
    pub from: usize,
    pub to: usize,
    /// Heading text as written, block id, or footnote id.
    pub label: String,
    /// Leading spaces to strip per line when rendering a list block or a
    /// footnote definition's continuation lines.
    pub dedent: usize,
    /// Inline `^id` marker inside `from..to` that rendering must drop.
    pub marker: Option<(usize, usize)>,
}

/// One heading in a note's outline.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutlineHeading {
    pub text: String,
    pub level: u32,
    /// 1-based line number.
    pub line: u32,
}

/// Link-completion outline: heading texts plus `^block` ids, in order.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct NoteOutline {
    pub headings: Vec<OutlineHeading>,
    pub blocks: Vec<String>,
}

/// What a [`DocumentItem`] is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum DocumentItemKind {
    Heading,
}

impl DocumentItemKind {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Heading => "heading",
        }
    }
}

/// One heading item in a note, in document order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentItem {
    pub kind: DocumentItemKind,
    /// Plain inline display label projected uniformly for every kind.
    pub label: String,
    /// Heading level.
    pub depth: u32,
    /// 1-based line number.
    pub line: u32,
}

#[derive(Debug, Clone, Copy)]
struct Line<'a> {
    start: usize,
    end: usize,
    text: &'a str,
}

impl Line<'_> {
    fn is_blank(&self) -> bool {
        self.text.trim().is_empty()
    }
}

fn lines(content: &str) -> Vec<Line<'_>> {
    let mut out = Vec::new();
    let mut start = 0;
    for part in content.split_inclusive('\n') {
        let end = start + part.trim_end_matches(['\r', '\n']).len();
        out.push(Line {
            start,
            end,
            text: &content[start..end],
        });
        start += part.len();
    }
    out
}

fn body_start(content: &str) -> usize {
    frontmatter_bounds(content).map_or(0, |bounds| bounds.body_start)
}

fn body_fences(content: &str) -> Vec<(usize, usize)> {
    let start = body_start(content);
    let mut ranges = fence_ranges(&content[start..]);
    for range in &mut ranges {
        range.0 += start;
        range.1 += start;
    }
    ranges
}

fn in_fence(offset: usize, fences: &[(usize, usize)]) -> bool {
    let index = fences.partition_point(|&(start, _)| start <= offset);
    index > 0 && offset < fences[index - 1].1
}

fn leading_ws(text: &str) -> usize {
    text.len() - text.trim_start_matches([' ', '\t']).len()
}

/// Indent of a list item line (`-`, `*`, `+`, `1.`, `1)`), `None` otherwise.
fn list_item_indent(text: &str) -> Option<usize> {
    let indent = leading_ws(text);
    let rest = &text[indent..];
    let marker = if let Some(rest) = rest
        .strip_prefix(['-', '*', '+'])
        .filter(|r| r.starts_with([' ', '\t']))
    {
        rest
    } else {
        let digits = rest.chars().take_while(char::is_ascii_digit).count();
        if digits == 0 {
            return None;
        }
        let after = &rest[digits..];
        let tail = after.strip_prefix(['.', ')'])?;
        if !tail.starts_with([' ', '\t']) {
            return None;
        }
        tail
    };
    debug_assert!(marker.starts_with([' ', '\t']));
    Some(indent)
}

/// Level for a setext underline: at most 3 spaces of indent, then only `=` or
/// only `-`, trailing whitespace ignored. A line holding exactly `==` is the
/// highlight delimiter, not an underline.
fn setext_underline_level(line: &str) -> Option<u32> {
    let trimmed_start = line.trim_start();
    if line.len() - trimmed_start.len() > 3 {
        return None;
    }
    let core = trimmed_start.trim_end();
    if core.is_empty() || core == "==" {
        return None;
    }
    if core.chars().all(|c| c == '=') {
        Some(1)
    } else if core.chars().all(|c| c == '-') {
        Some(2)
    } else {
        None
    }
}

#[derive(Debug, Clone)]
struct Heading {
    text: String,
    level: u32,
    line_start: usize,
}

fn collect_headings(content: &str, fences: &[(usize, usize)]) -> Vec<Heading> {
    let start = body_start(content);
    let lines = lines(content);
    let mut out = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let line = &lines[i];
        if line.start < start || in_fence(line.start, fences) {
            i += 1;
            continue;
        }
        let trimmed = line.text.trim_start();
        if leading_ws(line.text) <= 3 {
            if let Some(text) = atx_heading(trimmed) {
                out.push(Heading {
                    text: text.trim().to_string(),
                    level: trimmed.chars().take_while(|c| *c == '#').count() as u32,
                    line_start: line.start,
                });
                i += 1;
                continue;
            }
            if !line.is_blank() {
                if let Some(next) = lines.get(i + 1) {
                    if next.start >= start && !in_fence(next.start, fences) {
                        if let Some(level) = setext_underline_level(next.text) {
                            out.push(Heading {
                                text: trimmed.trim().to_string(),
                                level,
                                line_start: line.start,
                            });
                            i += 2;
                            continue;
                        }
                    }
                }
            }
        }
        i += 1;
    }
    out
}

/// Obsidian-compatible heading identity: NFC-normalized (NBSP folded to a
/// plain space, as in link targets), case-insensitive, punctuation dropped,
/// whitespace collapsed. Hyphens, underscores and apostrophes stay
/// significant because authors use them to distinguish headings.
#[must_use]
pub fn normalize_heading(text: &str) -> String {
    let canonical = basalt_types::link_key::canonical_link_text(text);
    let mut out = String::with_capacity(canonical.len());
    let mut pending_space = false;
    for ch in canonical.chars() {
        if ch.is_whitespace() {
            pending_space = !out.is_empty();
        } else if ch.is_alphanumeric() || matches!(ch, '-' | '_' | '\'') {
            if pending_space {
                out.push(' ');
                pending_space = false;
            }
            out.extend(ch.to_lowercase());
        }
    }
    out
}

/// Split a subpath into its non-empty `#` components, trimmed.
#[must_use]
pub fn subpath_components(subpath: &str) -> Vec<&str> {
    subpath
        .split('#')
        .map(str::trim)
        .filter(|component| !component.is_empty())
        .collect()
}

fn resolve_heading(content: &str, headings: &[Heading], wanted: &[&str]) -> Option<SubpathMatch> {
    let wanted: Vec<String> = wanted.iter().map(|part| normalize_heading(part)).collect();
    for start in 0..headings.len() {
        if normalize_heading(&headings[start].text) != wanted[0] {
            continue;
        }
        let mut matched = vec![start];
        for component in &wanted[1..] {
            let previous = *matched.last()?;
            // The parent section ends at the next heading of the same or a
            // higher level: a nested component never matches a sibling
            // section's child.
            let next = (previous + 1..headings.len())
                .take_while(|&candidate| headings[candidate].level > headings[previous].level)
                .find(|&candidate| normalize_heading(&headings[candidate].text) == *component);
            match next {
                Some(candidate) => matched.push(candidate),
                None => break,
            }
        }
        if matched.len() == wanted.len() {
            let deepest = &headings[*matched.last()?];
            let to = headings
                .iter()
                .skip(matched.last()? + 1)
                .find(|heading| heading.level <= deepest.level)
                .map_or(content.len(), |heading| heading.line_start);
            return Some(SubpathMatch {
                kind: SubpathKind::Heading,
                from: deepest.line_start,
                to,
                label: deepest.text.clone(),
                dedent: 0,
                marker: None,
            });
        }
    }
    None
}

fn resolve_block(content: &str, subpath: &str, fences: &[(usize, usize)]) -> Option<SubpathMatch> {
    let wanted = subpath.strip_prefix('^').unwrap_or(subpath).trim();
    if wanted.is_empty()
        || !wanted
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return None;
    }
    let start = body_start(content);
    let lines = lines(content);
    for (index, line) in lines.iter().enumerate() {
        if line.start < start || in_fence(line.start, fences) {
            continue;
        }
        let Some((caret, marker_end, id)) = block_marker(line.text) else {
            continue;
        };
        if !id.eq_ignore_ascii_case(wanted) {
            continue;
        }
        return block_match(content, &lines, index, caret, marker_end, start);
    }
    None
}

/// Trailing `^id` marker: `(caret, end, id)` in `line`, requiring whitespace or
/// line start before the caret and `[A-Za-z0-9-]` in the id.
fn block_marker(line: &str) -> Option<(usize, usize, &str)> {
    let end = line.trim_end().len();
    let caret = line[..end].rfind('^')?;
    if caret != 0 && !line[..caret].ends_with(char::is_whitespace) {
        return None;
    }
    let id = &line[caret + 1..end];
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    Some((caret, end, id))
}

fn block_match(
    content: &str,
    lines: &[Line<'_>],
    marker_line: usize,
    caret: usize,
    marker_end: usize,
    body_start: usize,
) -> Option<SubpathMatch> {
    let marker = &lines[marker_line];
    let standalone = marker.text[..caret].trim().is_empty();
    let owner = if standalone {
        (0..marker_line).rev().find(|&i| !lines[i].is_blank())?
    } else {
        marker_line
    };
    if lines[owner].start < body_start {
        return None;
    }

    let (from, to, dedent) = if list_item_indent(lines[owner].text).is_some() {
        let base = list_item_indent(lines[owner].text)?;
        let mut first = owner;
        while first > 0 {
            let previous = &lines[first - 1];
            if previous.is_blank() || previous.start < body_start {
                break;
            }
            let indent = leading_ws(previous.text);
            let same_parent = list_item_indent(previous.text).is_some_and(|i| i >= base);
            if same_parent || indent > base {
                first -= 1;
            } else {
                break;
            }
        }
        let mut last = owner;
        while last + 1 < lines.len() {
            let next = &lines[last + 1];
            if next.is_blank() {
                break;
            }
            let indent = leading_ws(next.text);
            let same_parent = list_item_indent(next.text).is_some_and(|i| i == base);
            if same_parent || indent > base {
                last += 1;
            } else {
                break;
            }
        }
        (lines[first].start, lines[last].end, base)
    } else {
        let mut first = owner;
        while first > 0 {
            let previous = &lines[first - 1];
            if previous.is_blank()
                || previous.start < body_start
                || atx_heading(previous.text.trim_start()).is_some()
                || list_item_indent(previous.text).is_some()
            {
                break;
            }
            first -= 1;
        }
        let mut last = owner;
        while !standalone && last + 1 < lines.len() {
            let next = &lines[last + 1];
            if next.is_blank()
                || atx_heading(next.text.trim_start()).is_some()
                || list_item_indent(next.text).is_some()
            {
                break;
            }
            last += 1;
        }
        (lines[first].start, lines[last].end, 0)
    };

    let mut to = to;
    let mut inline_marker = None;
    if !standalone {
        let from_marker_line = lines[marker_line].start;
        let absolute = (from_marker_line + caret, from_marker_line + marker_end);
        if absolute.1 >= to {
            to = absolute.0;
            while to > from && content.as_bytes()[to - 1] == b' ' {
                to -= 1;
            }
        } else {
            inline_marker = Some(absolute);
        }
    }
    Some(SubpathMatch {
        kind: SubpathKind::Block,
        from,
        to,
        label: block_marker(lines[marker_line].text)
            .map(|(_, _, id)| id.to_string())
            .unwrap_or_default(),
        dedent,
        marker: inline_marker,
    })
}

fn resolve_footnote(
    content: &str,
    wanted: &str,
    fences: &[(usize, usize)],
) -> Option<SubpathMatch> {
    let id = wanted
        .strip_prefix("[^")
        .and_then(|rest| rest.strip_suffix(']'))
        .unwrap_or(wanted)
        .trim();
    if id.is_empty() {
        return None;
    }
    let start = body_start(content);
    let lines = lines(content);
    for (index, line) in lines.iter().enumerate() {
        if line.start < start || in_fence(line.start, fences) {
            continue;
        }
        let trimmed = line.text.trim_start();
        if leading_ws(line.text) > 3 {
            continue;
        }
        let Some(rest) = trimmed.strip_prefix("[^") else {
            continue;
        };
        let Some(close) = rest.find("]:") else {
            continue;
        };
        if !rest[..close].eq_ignore_ascii_case(id) {
            continue;
        }
        let prefix_end = line.start + (line.text.len() - trimmed.len()) + 2 + close + 2;
        // One optional space after `]:` is part of the definition prefix.
        let from = if content[prefix_end..].starts_with(' ') {
            prefix_end + 1
        } else {
            prefix_end
        };
        let mut last = index;
        let mut lookahead = index + 1;
        while lookahead < lines.len() {
            let next = &lines[lookahead];
            if next.is_blank() {
                // A blank line continues the definition only when an
                // indented line follows it.
                let continues = lines
                    .get(lookahead + 1)
                    .is_some_and(|after| !after.is_blank() && leading_ws(after.text) >= 4);
                if continues {
                    last = lookahead;
                    lookahead += 1;
                    continue;
                }
                break;
            }
            if leading_ws(next.text) >= 4 || next.text.starts_with('\t') {
                last = lookahead;
                lookahead += 1;
            } else {
                break;
            }
        }
        return Some(SubpathMatch {
            kind: SubpathKind::Footnote,
            from,
            to: lines[last].end,
            label: id.to_string(),
            // Continuation lines are indented four spaces (or a tab) by the
            // definition syntax; rendering them at that indent turns prose
            // into code blocks.
            dedent: 4,
            marker: None,
        });
    }
    None
}

/// Resolve a wikilink subpath (with or without a leading `#`) against `content`.
///
/// Returns `None` when the subpath selects nothing; callers then open the note
/// at the top (navigation) or render their missing-section fallback (embeds).
#[must_use]
pub fn resolve_subpath(content: &str, subpath: &str) -> Option<SubpathMatch> {
    let components = subpath_components(subpath);
    let first = *components.first()?;
    if first.starts_with('^') {
        return resolve_block(content, first, &body_fences(content));
    }
    if first.starts_with("[^") {
        return resolve_footnote(content, first, &body_fences(content));
    }
    let headings = collect_headings(content, &body_fences(content));
    resolve_heading(content, &headings, &components)
}

/// Scan a note for headings (ATX and setext, frontmatter and fenced code
/// excluded) and trailing `^block` ids, in document order.
#[must_use]
pub fn scan_outline(content: &str) -> NoteOutline {
    let fences = body_fences(content);
    let headings = collect_headings(content, &fences);
    let start = body_start(content);
    let mut blocks = Vec::new();
    for line in &lines(content) {
        if line.start < start || in_fence(line.start, &fences) {
            continue;
        }
        if let Some((_, _, id)) = block_marker(line.text) {
            blocks.push(id.to_string());
        }
    }
    NoteOutline {
        headings: headings
            .into_iter()
            .map(|heading| OutlineHeading {
                text: heading.text,
                level: heading.level,
                line: (content[..heading.line_start].matches('\n').count() + 1) as u32,
            })
            .collect(),
        blocks,
    }
}

/// Scan a note for heading items, in document order.
///
/// Headings reuse the outline scan (ATX and setext, frontmatter and fenced
/// code excluded) and get the shared plain inline display-label projection.
/// Items whose label is empty are dropped. Frontmatter and fenced code are
/// ignored.
#[must_use]
pub fn scan_document_items(content: &str) -> Vec<DocumentItem> {
    let start = body_start(content);
    let mut fences = fence_ranges(&content[start..]);
    for range in &mut fences {
        range.0 += start;
        range.1 += start;
    }
    let mut out = Vec::new();
    let mut line_no = content[..start].matches('\n').count() as u32 + 1;
    let mut offset = start;
    let mut lines = content[start..].split_inclusive('\n').peekable();
    while let Some(part) = lines.next() {
        let line_start = offset;
        offset += part.len();
        let current_line = line_no;
        line_no += 1;
        if in_fence(line_start, &fences) {
            continue;
        }
        let text = part.trim_end_matches(['\r', '\n']);
        let trimmed = text.trim_start();
        if leading_ws(text) > 3 {
            continue;
        }
        if let Some(raw) = atx_heading(trimmed) {
            let label = crate::inline_text::plain_inline_text(raw);
            if !label.is_empty() {
                out.push(DocumentItem {
                    kind: DocumentItemKind::Heading,
                    label,
                    depth: trimmed.chars().take_while(|c| *c == '#').count() as u32,
                    line: current_line,
                });
            }
            continue;
        }
        if text.trim().is_empty() {
            continue;
        }
        let Some(next_part) = lines.peek() else {
            continue;
        };
        if in_fence(offset, &fences) {
            continue;
        }
        let next_text = next_part.trim_end_matches(['\r', '\n']);
        let Some(depth) = setext_underline_level(next_text) else {
            continue;
        };
        let label = crate::inline_text::plain_inline_text(trimmed.trim());
        if !label.is_empty() {
            out.push(DocumentItem {
                kind: DocumentItemKind::Heading,
                label,
                depth,
                line: current_line,
            });
        }
        if let Some(skipped) = lines.next() {
            offset += skipped.len();
            line_no += 1;
        }
    }
    out
}

/// 1-based line containing `offset`.
#[must_use]
pub fn line_of_offset(content: &str, offset: usize) -> u32 {
    let offset = offset.min(content.len());
    (content[..offset].matches('\n').count() + 1) as u32
}

/// Render a resolved subpath: slice, drop the inline block marker and
/// de-indent list blocks.
#[must_use]
pub fn subpath_text(content: &str, matched: &SubpathMatch) -> String {
    let mut out = String::new();
    let mut offset = matched.from;
    for part in content[matched.from..matched.to].split_inclusive('\n') {
        let line_start = offset;
        let line_end = offset + part.len();
        offset = line_end;
        let mut text = part.trim_end_matches(['\r', '\n']).to_string();
        if let Some((marker_from, marker_to)) = matched.marker {
            if marker_from >= line_start && marker_to <= line_end {
                let from = marker_from - line_start;
                let to = marker_to - line_start;
                text.replace_range(from..to, "");
                while text.ends_with(' ') {
                    text.pop();
                }
            }
        }
        let strip = matched.dedent.min(text.len()).min(leading_ws(&text));
        let text = text[strip..].trim_end();
        if !out.is_empty() || !text.is_empty() {
            if !out.is_empty() {
                out.push('\n');
            }
            out.push_str(text);
        }
    }
    out.trim_end().to_string()
}

/// Heading text ready to be written inside `[[#...]]`: strip the characters
/// that would break the link, then collapse whitespace.
#[must_use]
pub fn heading_link_text(raw: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(ch) = rest.chars().next() {
        rest = &rest[ch.len_utf8()..];
        match ch {
            '\r' | '\n' => cleaned.push(' '),
            ':' | '#' | '|' | '^' | '\\' => {}
            '%' if rest.starts_with('%') => {
                rest = &rest[1..];
            }
            '[' if rest.starts_with('[') => {
                rest = &rest[1..];
            }
            ']' if rest.starts_with(']') => {
                rest = &rest[1..];
            }
            _ => cleaned.push(ch),
        }
    }
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn resolved(doc: &str, subpath: &str) -> SubpathMatch {
        resolve_subpath(doc, subpath)
            .unwrap_or_else(|| panic!("{subpath:?} did not resolve in {doc:?}"))
    }

    #[test]
    fn subpath_splits_on_hash_and_drops_empty_components() {
        assert_eq!(subpath_components("#A##B#"), ["A", "B"]);
        assert_eq!(subpath_components("  "), Vec::<&str>::new());
        assert_eq!(subpath_components("^block"), ["^block"]);
    }

    #[test]
    fn heading_match_is_case_and_punctuation_forgiving() {
        let doc = "# IMS vs. DB2\n\nbody\n";
        let matched = resolved(doc, "ims vs db2");
        assert_eq!(matched.kind, SubpathKind::Heading);
        assert_eq!(matched.from, 0);
        assert_eq!(matched.label, "IMS vs. DB2");
        assert_eq!(matched.to, doc.len());
        // Markdown emphasis noise is ignored too.
        let doc = "## **Bold** *title*\n";
        assert!(resolve_subpath(doc, "bold title").is_some());
    }

    #[test]
    fn hyphens_underscores_and_apostrophes_stay_significant() {
        let doc = "# well-known_author's take\n";
        assert!(resolve_subpath(doc, "well-known_author's take").is_some());
        assert!(resolve_subpath(doc, "well known authors take").is_none());
    }

    #[test]
    fn heading_match_normalizes_nfc_and_nbsp() {
        // A heading written NFD (or with a non-breaking space) matches an NFC
        // link, and the reverse.
        let doc = "# Cafe\u{301} au\u{a0}lait\n";
        assert!(resolve_subpath(doc, "Caf\u{e9} au lait").is_some());
        let doc = "# Caf\u{e9} au lait\n";
        assert!(resolve_subpath(doc, "Cafe\u{301} au\u{a0}lait").is_some());
    }

    #[test]
    fn nested_chain_requires_strictly_increasing_levels() {
        let doc = "# A\n## B\n### C\n## B2\n# A2\n";
        let matched = resolved(doc, "#A#B");
        assert_eq!(matched.from, doc.find("## B").unwrap());
        assert_eq!(matched.to, doc.find("## B2").unwrap());
        assert!(resolve_subpath(doc, "#B#B2").is_none(), "same level");
        assert!(resolve_subpath(doc, "#C#B").is_none(), "decreasing level");
        assert!(
            resolve_subpath(doc, "#A#C").is_some(),
            "skipping levels is allowed"
        );
    }

    #[test]
    fn nested_chain_never_matches_a_sibling_section() {
        // C sits under B, not under A: the parent section ends at B.
        let doc = "# A\n# B\n## C\n";
        assert!(resolve_subpath(doc, "#A#C").is_none());

        // Duplicate parent headings each own their section: the first A has
        // no C, so the chain resolves under the second A.
        let doc = "# A\n## X\n# A\n## C\n";
        let matched = resolved(doc, "#A#C");
        assert_eq!(matched.from, doc.rfind("## C").unwrap());

        // A nested match must not leak past a same-level heading into a
        // later section that happens to carry the component.
        let doc = "# A\n## B\n## C\n";
        assert_eq!(resolved(doc, "#A#C").from, doc.find("## C").unwrap());
        let doc = "# A\n## B\n# Other\n## C\n";
        assert!(resolve_subpath(doc, "#A#C").is_none());
    }

    #[test]
    fn heading_range_keeps_subheadings_until_same_or_higher_level() {
        let doc = "# Top\n## Sub\n### Deep\n## Sub2\n# Next\n";
        let matched = resolved(doc, "Top");
        assert_eq!(matched.from, 0);
        assert_eq!(matched.to, doc.find("# Next").unwrap());

        let sub = resolved(doc, "Sub");
        assert_eq!(sub.to, doc.find("## Sub2").unwrap());
    }

    #[test]
    fn first_matching_chain_wins_on_duplicates() {
        let doc = "# Dup\n## Child\n# Dup\n## Child2\n";
        let first = resolved(doc, "#Dup#Child");
        assert_eq!(first.from, doc.find("## Child").unwrap());
        let second = resolved(doc, "#Dup#Child2");
        assert_eq!(second.from, doc.find("## Child2").unwrap());
    }

    #[test]
    fn setext_headings_count() {
        let doc = "Alpha\n=====\n\nBeta\n-----\n\ntext\n";
        assert_eq!(resolved(doc, "alpha").from, 0);
        let beta = resolved(doc, "beta");
        assert_eq!(beta.from, doc.find("Beta").unwrap());
        assert_eq!(beta.to, doc.len());
    }

    #[test]
    fn frontmatter_and_fenced_code_are_not_headings() {
        let doc = "---\n# fake: title\n---\n```\n# fenced\n```\n# Real\n";
        let matched = resolved(doc, "Real");
        assert_eq!(matched.from, doc.find("# Real").unwrap());
        assert!(resolve_subpath(doc, "fenced").is_none());
        assert!(resolve_subpath(doc, "fake").is_none());
    }

    #[test]
    fn block_ids_match_case_insensitively_and_validate_charset() {
        let doc = "A paragraph ^Block-1\n\nAnother ^bad_id\n";
        let matched = resolved(doc, "#^block-1");
        assert_eq!(matched.kind, SubpathKind::Block);
        assert_eq!(matched.label, "Block-1");
        assert!(resolve_subpath(doc, "#^bad_id").is_none());
        assert!(resolve_subpath(doc, "#^").is_none());
    }

    #[test]
    fn inline_block_marker_is_excluded_and_paragraph_expands() {
        let doc = "first line\nsecond line ^id\n\nnext\n";
        let matched = resolved(doc, "#^id");
        assert_eq!(&doc[matched.from..matched.to], "first line\nsecond line");
        assert_eq!(subpath_text(doc, &matched), "first line\nsecond line");
    }

    #[test]
    fn standalone_block_marker_attaches_to_the_block_above_and_is_excluded() {
        let doc = "Para\nmore\n^id\nafter\n";
        let matched = resolved(doc, "#^id");
        assert_eq!(&doc[matched.from..matched.to], "Para\nmore");
        assert_eq!(matched.marker, None);
    }

    #[test]
    fn list_block_expands_same_parent_items_and_children_with_dedent() {
        let doc = "- a\n  - b\n  - c ^id\n- d\n";
        let matched = resolved(doc, "#^id");
        assert_eq!(matched.dedent, 2);
        assert_eq!(subpath_text(doc, &matched), "- b\n- c");
    }

    #[test]
    fn list_block_marker_in_the_middle_is_stripped_from_rendered_text() {
        let doc = "- a ^id\n  - b\n- d\n";
        let matched = resolved(doc, "#^id");
        assert_eq!(&doc[matched.from..matched.to], "- a ^id\n  - b\n- d");
        assert_eq!(subpath_text(doc, &matched), "- a\n  - b\n- d");
    }

    #[test]
    fn block_after_a_heading_resolves() {
        let doc = "---\ntitle: Sample\n---\n# Overview\n## Architecture\n### Storage Details\nAcid redb cache ^storage-block\n\n## Future Work\n";
        let matched = resolve_subpath(doc, "^storage-block").expect("block");
        assert_eq!(subpath_text(doc, &matched), "Acid redb cache");
    }

    #[test]
    fn footnote_resolves_to_definition_body_with_prefix_stripped() {
        let doc = "Text[^1].\n\n[^1]: Footnote body\n    continued\n\nAfter\n";
        let matched = resolved(doc, "#[^1]");
        assert_eq!(matched.kind, SubpathKind::Footnote);
        assert_eq!(matched.label, "1");
        assert_eq!(
            &doc[matched.from..matched.to],
            "Footnote body\n    continued"
        );
    }

    #[test]
    fn footnote_continuation_renders_without_the_definition_indent() {
        let doc = "Text[^1].\n\n[^1]: Footnote body\n    continued\n        nested\n";
        let matched = resolved(doc, "#[^1]");
        assert_eq!(
            subpath_text(doc, &matched),
            "Footnote body\ncontinued\n    nested"
        );
    }

    #[test]
    fn outline_collects_headings_and_blocks_in_order() {
        let doc = "---\n# fake\n---\n# Real\n\nSetext\n------\n\nPara ^blk-1\n```\n# fenced ^nope\n```\n^standalone\n";
        let outline = scan_outline(doc);
        let texts: Vec<&str> = outline.headings.iter().map(|h| h.text.as_str()).collect();
        assert_eq!(texts, ["Real", "Setext"]);
        assert_eq!(outline.headings[0].line, 4);
        assert_eq!(outline.headings[0].level, 1);
        assert_eq!(outline.headings[1].level, 2);
        assert_eq!(outline.blocks, ["blk-1", "standalone"]);
    }

    #[test]
    fn outline_ignores_highlight_only_setext_underline() {
        let doc = ["==word==", "==", "", "Real", "===="].join("\n");
        let outline = scan_outline(&doc);
        let texts: Vec<&str> = outline.headings.iter().map(|h| h.text.as_str()).collect();
        assert_eq!(texts, ["Real"]);
        assert_eq!(outline.headings[0].level, 1);
    }

    #[test]
    fn outline_requires_at_most_three_spaces_before_setext_underline() {
        let doc = "Four\n    ---\n\nThree\n   ---\n";
        let outline = scan_outline(doc);
        let texts: Vec<&str> = outline.headings.iter().map(|h| h.text.as_str()).collect();
        assert_eq!(texts, ["Three"]);
    }

    #[test]
    fn document_items_include_atx_and_setext_headings_with_levels_and_lines() {
        let doc = "# ATX\n\nSetext\n------\n\n## Deeper\n";
        let items = scan_document_items(doc);
        assert_eq!(items.len(), 3);
        assert_eq!(items[0].kind, DocumentItemKind::Heading);
        assert_eq!(items[0].label, "ATX");
        assert_eq!(items[0].depth, 1);
        assert_eq!(items[0].line, 1);
        assert_eq!(items[1].label, "Setext");
        assert_eq!(items[1].depth, 2);
        assert_eq!(items[1].line, 3);
        assert_eq!(items[2].label, "Deeper");
        assert_eq!(items[2].depth, 2);
        assert_eq!(items[2].line, 6);
    }

    #[test]
    fn document_items_project_inline_marks_and_skip_empty_labels() {
        let doc = "# **Bold** and `code`\n\n# **\n\n# 2.5 The `DD` Statement & **`DISP`**\n";
        let items = scan_document_items(doc);
        let labels: Vec<&str> = items.iter().map(|item| item.label.as_str()).collect();
        assert_eq!(labels, ["Bold and code", "2.5 The DD Statement & DISP"]);
    }

    #[test]
    fn document_items_exclude_frontmatter_fences_and_non_headings() {
        let doc = "---\ntitle: x\n# not heading\n---\n# Real\n```\n# fake\n```\nplain paragraph\n";
        let items = scan_document_items(doc);
        let labels: Vec<&str> = items.iter().map(|item| item.label.as_str()).collect();
        assert_eq!(labels, ["Real"]);
    }

    #[test]
    fn document_items_handle_crlf_and_keep_one_based_source_lines() {
        let doc = "# Head\r\n\r\n## Next\r\n";
        let items = scan_document_items(doc);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].label, "Head");
        assert_eq!(items[0].line, 1);
        assert_eq!(items[1].label, "Next");
        assert_eq!(items[1].line, 3);
    }

    #[test]
    fn heading_link_text_strips_link_breaking_characters() {
        assert_eq!(
            heading_link_text("A: B # C | D ^ E \\ F %% G [[H]] I"),
            "A B C D E F G H I"
        );
        assert_eq!(
            heading_link_text("  multi\r\nline\t title  "),
            "multi line title"
        );
        assert_eq!(heading_link_text("don't"), "don't");
    }

    #[test]
    fn line_of_offset_is_one_based() {
        let doc = "a\nb\nc";
        assert_eq!(line_of_offset(doc, 0), 1);
        assert_eq!(line_of_offset(doc, 2), 2);
        assert_eq!(line_of_offset(doc, 4), 3);
    }
}
