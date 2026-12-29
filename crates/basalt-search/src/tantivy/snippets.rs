use aho_corasick::AhoCorasick;

use basalt_types::{ContextLine, Highlight, LineMatch};

/// Default snippet context lines (compact payloads: 0 unless requested).
pub const DEFAULT_CONTEXT_LINES: usize = 0;

/// Context lines requested when the caller expands the preview.
pub const EXPANDED_CONTEXT_LINES: usize = 4;

/// A case-insensitive multi-term matcher, built once per query and reused
/// across every document so the automaton isn't rebuilt per doc (ADR-023 §2.5).
#[derive(Clone)]
pub struct TermMatcher {
    ac: AhoCorasick,
    multi_term: bool,
}

impl TermMatcher {
    /// Build with explicit case handling. `case_sensitive` matches exact
    /// case — used by the `Aa` search toggle; default stays insensitive.
    pub fn new_case(query_terms: &[&str], case_sensitive: bool) -> Option<TermMatcher> {
        if query_terms.is_empty() {
            return None;
        }
        let multi_term = query_terms.len() > 1;
        AhoCorasick::builder()
            .ascii_case_insensitive(!case_sensitive)
            .match_kind(aho_corasick::MatchKind::LeftmostLongest)
            .build(query_terms)
            .ok()
            .map(|ac| TermMatcher { ac, multi_term })
    }
}

/// Extract heading text from a line if it begins with `# ` through `###### `.
#[inline]
fn parse_heading_line(line: &str) -> Option<&str> {
    let trimmed = line.trim_start();
    if trimmed.starts_with('#') {
        let hashes = trimmed.bytes().take_while(|&b| b == b'#').count();
        if (1..=6).contains(&hashes) && trimmed[hashes..].starts_with(' ') {
            return Some(trimmed[hashes..].trim());
        }
    }
    None
}

#[inline]
fn utf16_len(text: &str) -> usize {
    if text.is_ascii() {
        text.len()
    } else {
        text.encode_utf16().count()
    }
}

#[inline]
fn utf16_offset(text: &str, byte_offset: usize) -> usize {
    if text.is_ascii() {
        byte_offset
    } else {
        text[..byte_offset].encode_utf16().count()
    }
}

/// Find `(byte_index, utf16_units)` for a UTF-16 unit target, rounding a
/// mid-surrogate target down to the preceding character or up past the
/// following character so slicing never panics on non-BMP text.
fn byte_at_utf16(text: &str, target: usize, round_up: bool) -> (usize, usize) {
    if text.is_ascii() {
        let offset = target.min(text.len());
        return (offset, offset);
    }
    let mut units = 0;
    for (byte, ch) in text.char_indices() {
        if units >= target {
            return (byte, units);
        }
        let next = units + ch.len_utf16();
        if next > target {
            return if round_up {
                (byte + ch.len_utf8(), next)
            } else {
                (byte, units)
            };
        }
        units = next;
    }
    (text.len(), units)
}

/// Every line containing a term becomes a [`LineMatch`] with the term positions
/// marked in `highlights` (UTF-16 code-unit offsets within the line) and up to
/// `context_lines` surrounding lines captured in `context_before` / `context_after`.
/// This is the data the LazyVim-style preview pane needs: the matched line plus
/// the text around it, so the reader sees the term in context without opening the file.
///
/// When `context_lines == 0` the body is never collected into a line vector and
/// no context lines are cloned.
pub fn extract_file_matches(
    body: &str,
    matcher: &TermMatcher,
    max_matches: usize,
    context_lines: usize,
) -> Vec<LineMatch> {
    if body.is_empty() {
        return vec![];
    }
    if context_lines == 0 {
        let lines = body
            .split('\n')
            .enumerate()
            .map(|(idx, line)| (idx, line.strip_suffix('\r').unwrap_or(line)));
        extract_term_lines(lines, None, matcher, max_matches, 0)
    } else {
        let lines: Vec<&str> = body
            .split('\n')
            .map(|line| line.strip_suffix('\r').unwrap_or(line))
            .collect();
        let iter = lines.iter().enumerate().map(|(idx, line)| (idx, *line));
        extract_term_lines(iter, Some(&lines), matcher, max_matches, context_lines)
    }
}

fn extract_term_lines<'a>(
    lines_iter: impl Iterator<Item = (usize, &'a str)>,
    lines: Option<&[&'a str]>,
    matcher: &TermMatcher,
    max_matches: usize,
    context_lines: usize,
) -> Vec<LineMatch> {
    let ac = &matcher.ac;
    let mut out = Vec::new();
    let mut current_heading: Option<&'a str> = None;
    for (idx, line) in lines_iter {
        if let Some(h) = parse_heading_line(line) {
            current_heading = Some(h);
        }
        if out.len() >= max_matches {
            break;
        }
        // SIMD fast filter: skips non-matching lines with zero allocations.
        if !ac.is_match(line) {
            continue;
        }

        let is_ascii = line.is_ascii();
        let multi_term = matcher.multi_term;
        let raw_highlights: Vec<Highlight> = ac
            .find_iter(line)
            .filter(|m| {
                !multi_term
                    || m.start() == 0
                    || line[..m.start()]
                        .chars()
                        .next_back()
                        .is_none_or(|c| !is_word_char(c))
            })
            .map(|m| {
                if is_ascii {
                    Highlight {
                        start: m.start(),
                        end: m.end(),
                    }
                } else {
                    Highlight {
                        start: utf16_offset(line, m.start()),
                        end: utf16_offset(line, m.end()),
                    }
                }
            })
            .collect();

        if raw_highlights.is_empty() {
            continue;
        }
        let merged = merge_highlights(raw_highlights);
        out.push(build_line_match(
            lines,
            idx,
            line,
            merged,
            context_lines,
            current_heading,
        ));
    }
    out
}

/// Merge overlapping/adjacent highlight intervals, sorted by start.
fn merge_highlights(mut raw: Vec<Highlight>) -> Vec<Highlight> {
    raw.sort_unstable_by_key(|h| h.start);
    let mut merged: Vec<Highlight> = Vec::with_capacity(raw.len());
    for h in raw {
        if let Some(last) = merged.last_mut() {
            if h.start <= last.end {
                last.end = last.end.max(h.end);
                continue;
            }
        }
        merged.push(h);
    }
    merged
}

/// Shared line-window builder: mega-line clamping + context lines + LineMatch.
/// Both the term-automaton and regex paths funnel through here so the shape
/// never drifts between modes.
fn build_line_match(
    lines: Option<&[&str]>,
    idx: usize,
    line: &str,
    merged: Vec<Highlight>,
    context_lines: usize,
    heading: Option<&str>,
) -> LineMatch {
    // Edge-Case 2: Mega-Line Preview Clamping. All highlight ranges and clamp
    // windows are UTF-16 code units; slice char boundaries are rounded safely.
    let total_units = utf16_len(line);
    let (text, highlights) = if total_units <= 250 {
        (line.to_string(), merged)
    } else {
        let first_start = merged[0].start;
        let last_end = merged.last().map_or(first_start, |h| h.end);

        let start_units = first_start.saturating_sub(100);
        let mut end_units = (last_end + 150).min(total_units);
        if end_units.saturating_sub(start_units) > 250 {
            end_units = (first_start + 150).min(total_units);
        }

        let (start_byte, actual_start) = byte_at_utf16(line, start_units, false);
        let (end_byte, actual_end) = byte_at_utf16(line, end_units, true);
        let prefix = if actual_start > 0 { "..." } else { "" };
        let suffix = if actual_end < total_units { "..." } else { "" };
        let clamped_text = format!("{prefix}{}{suffix}", &line[start_byte..end_byte]);
        let shift = utf16_len(prefix);

        let shifted_highlights: Vec<Highlight> = merged
            .into_iter()
            .filter(|h| h.start >= actual_start && h.end <= actual_end)
            .map(|h| Highlight {
                start: (h.start - actual_start) + shift,
                end: (h.end - actual_start) + shift,
            })
            .collect();
        (clamped_text, shifted_highlights)
    };

    let line_no = idx + 1;
    let mut context_before = Vec::new();
    let mut context_after = Vec::new();
    if context_lines > 0 {
        if let Some(lines) = lines {
            let start = idx.saturating_sub(context_lines);
            context_before = (start..idx).map(|i| context_line(lines[i], i)).collect();
            let end = (idx + 1 + context_lines).min(lines.len());
            context_after = ((idx + 1)..end)
                .map(|i| context_line(lines[i], i))
                .collect();
        }
    }

    LineMatch {
        line_number: line_no,
        text,
        highlights,
        context_before,
        context_after,
        heading: heading.map(str::to_string),
        anchor: Some(basalt_types::SearchAnchor::Line {
            line: line_no as u32,
        }),
    }
}

fn context_line(line: &str, index: usize) -> ContextLine {
    let ctx_text = if line.chars().count() > 250 {
        let mut truncated: String = line.chars().take(250).collect();
        truncated.push_str("...");
        truncated
    } else {
        line.to_string()
    };
    ContextLine {
        line_number: index + 1,
        text: ctx_text,
    }
}

const MAX_MATCHES_PER_LINE: usize = 30;

/// Regex snippet extraction: same line-window shape as [`extract_file_matches`],
/// with highlights from `re` find-matches instead of the term automaton.
/// Zero-width matches are skipped (they would loop forever as empty ranges).
pub fn extract_regex_matches(
    body: &str,
    re: &regex::Regex,
    max_matches: usize,
    context_lines: usize,
) -> Vec<LineMatch> {
    if body.is_empty() {
        return vec![];
    }
    if context_lines == 0 {
        let lines = body
            .split('\n')
            .enumerate()
            .map(|(idx, line)| (idx, line.strip_suffix('\r').unwrap_or(line)));
        extract_regex_lines(lines, None, re, max_matches, 0)
    } else {
        let lines: Vec<&str> = body
            .split('\n')
            .map(|line| line.strip_suffix('\r').unwrap_or(line))
            .collect();
        let iter = lines.iter().enumerate().map(|(idx, line)| (idx, *line));
        extract_regex_lines(iter, Some(&lines), re, max_matches, context_lines)
    }
}

fn extract_regex_lines<'a>(
    lines_iter: impl Iterator<Item = (usize, &'a str)>,
    lines: Option<&[&'a str]>,
    re: &regex::Regex,
    max_matches: usize,
    context_lines: usize,
) -> Vec<LineMatch> {
    let mut out = Vec::new();
    let mut current_heading: Option<&'a str> = None;
    for (idx, line) in lines_iter {
        if let Some(h) = parse_heading_line(line) {
            current_heading = Some(h);
        }
        if out.len() >= max_matches {
            break;
        }
        let is_ascii = line.is_ascii();
        let raw: Vec<Highlight> = re
            .find_iter(line)
            .filter(|m| !m.is_empty())
            .take(MAX_MATCHES_PER_LINE)
            .map(|m| {
                if is_ascii {
                    Highlight {
                        start: m.start(),
                        end: m.end(),
                    }
                } else {
                    Highlight {
                        start: utf16_offset(line, m.start()),
                        end: utf16_offset(line, m.end()),
                    }
                }
            })
            .collect();
        if raw.is_empty() {
            continue;
        }
        let merged = merge_highlights(raw);
        out.push(build_line_match(
            lines,
            idx,
            line,
            merged,
            context_lines,
            current_heading,
        ));
    }
    out
}

/// Whole-word mode: keep only highlights bounded by non-word characters
/// (or the line edges), then drop LineMatches left with none.
pub fn retain_whole_word_highlights(matches: &mut Vec<LineMatch>) {
    for m in matches.iter_mut() {
        let mut utf16_to_char = Vec::new();
        let chars: Vec<char> = m.text.chars().collect();
        for (ci, ch) in chars.iter().enumerate() {
            for _ in 0..ch.len_utf16() {
                utf16_to_char.push(ci);
            }
        }
        m.highlights.retain(|h| {
            let before_ok = h.start == 0
                || utf16_to_char
                    .get(h.start.saturating_sub(1))
                    .and_then(|&ci| chars.get(ci))
                    .is_none_or(|&c| !is_word_char(c));
            let after_ok = utf16_to_char
                .get(h.end)
                .and_then(|&ci| chars.get(ci))
                .is_none_or(|&c| !is_word_char(c));
            before_ok && after_ok
        });
    }
    matches.retain(|m| !m.highlights.is_empty());
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Slice `s` by UTF-16 code units — the contract `highlights` use and what
    /// JavaScript `String.prototype.slice` does.
    fn utf16_sub(s: &str, start: usize, end: usize) -> String {
        let units: Vec<u16> = s.encode_utf16().collect();
        String::from_utf16_lossy(&units[start..end])
    }

    #[test]
    fn test_single_term_one_match() {
        let body = "The quick brown fox jumps over the lazy dog. Rust is fast.";
        let m = TermMatcher::new_case(&["rust"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 2);
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].line_number, 1);
        assert_eq!(matches[0].highlights.len(), 1);
        let h = &matches[0].highlights[0];
        assert_eq!(utf16_sub(&matches[0].text, h.start, h.end), "Rust");
    }

    #[test]
    fn test_two_terms_in_one_line_two_highlights() {
        let body = "We need to install some packages on this machine.";
        let m = TermMatcher::new_case(&["some", "pack"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 2);
        assert_eq!(matches.len(), 1, "both terms share one line → one match");
        assert_eq!(matches[0].highlights.len(), 2, "both terms highlighted");
    }

    #[test]
    fn test_context_lines_captured() {
        let body = "a\nb\nTARGET\nc\nd\ne";
        let m = TermMatcher::new_case(&["target"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 2);
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].line_number, 3);
        assert_eq!(matches[0].context_before.len(), 2);
        assert_eq!(matches[0].context_before[0].line_number, 1);
        assert_eq!(matches[0].context_before[1].text, "b");
        assert_eq!(matches[0].context_after.len(), 2);
        assert_eq!(matches[0].context_after[0].text, "c");
        assert_eq!(matches[0].context_after[1].line_number, 5);
    }

    #[test]
    fn test_context_zero_omits_context_lines() {
        let body = "a\nb\nTARGET\nc\nd\ne";
        let m = TermMatcher::new_case(&["target"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 0);
        assert_eq!(matches.len(), 1);
        assert!(matches[0].context_before.is_empty());
        assert!(matches[0].context_after.is_empty());
        let re = regex::Regex::new("TARGET").unwrap();
        let regex_matches = extract_regex_matches(body, &re, 5, 0);
        assert!(regex_matches[0].context_before.is_empty());
        assert!(regex_matches[0].context_after.is_empty());
    }

    #[test]
    fn test_max_matches_respected() {
        let body = "a x a x a x a x a x";
        let m = TermMatcher::new_case(&["x"], false).unwrap();
        let matches = extract_file_matches(body, &m, 2, 1);
        assert!(matches.len() <= 2);
    }

    #[test]
    fn test_empty_inputs() {
        let m = TermMatcher::new_case(&["rust"], false).unwrap();
        assert!(extract_file_matches("", &m, 5, 2).is_empty());
        assert!(extract_file_matches("hello world", &m, 5, 2).is_empty());
        assert!(TermMatcher::new_case(&[], false).is_none());
    }

    #[test]
    fn test_multi_byte_highlight_offsets_are_utf16_based() {
        let body = "café Rust";
        let m = TermMatcher::new_case(&["rust"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 0);
        assert_eq!(matches.len(), 1);
        let h = &matches[0].highlights[0];
        assert_eq!(utf16_sub(&matches[0].text, h.start, h.end), "Rust");
    }

    #[test]
    fn test_emoji_and_cjk_highlight_offsets_are_utf16_based() {
        let body = "🎉 café 日本語 needle";
        let m = TermMatcher::new_case(&["needle"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 0);
        let h = &matches[0].highlights[0];
        assert_eq!(utf16_sub(&matches[0].text, h.start, h.end), "needle");
        let expected = "🎉 café 日本語 ".encode_utf16().count();
        assert_eq!(h.start, expected);

        let re = regex::Regex::new("needle").unwrap();
        let regex_matches = extract_regex_matches(body, &re, 5, 0);
        let rh = &regex_matches[0].highlights[0];
        assert_eq!(
            utf16_sub(&regex_matches[0].text, rh.start, rh.end),
            "needle"
        );
        assert_eq!(rh.start, expected);
    }

    #[test]
    fn test_overlapping_highlights_merged() {
        let body = "The car carpet is red.";
        let m = TermMatcher::new_case(&["car", "carpet"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 0);
        assert_eq!(matches.len(), 1);
        let carpets: Vec<_> = matches[0]
            .highlights
            .iter()
            .map(|h| utf16_sub(&matches[0].text, h.start, h.end))
            .collect();
        assert_eq!(carpets, vec!["car", "carpet"]);
    }

    #[test]
    fn test_overlapping_prefix_substring_merged() {
        let body = "carpet";
        let m = TermMatcher::new_case(&["car", "carpet"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 0);
        assert_eq!(matches.len(), 1);
        assert_eq!(
            matches[0].highlights.len(),
            1,
            "overlapping 'car' and 'carpet' must merge into one"
        );
        let h = &matches[0].highlights[0];
        assert_eq!(utf16_sub(&matches[0].text, h.start, h.end), "carpet");
    }

    #[test]
    fn test_mega_line_clamping() {
        let prefix_fill = "a".repeat(300);
        let suffix_fill = "b".repeat(300);
        let body = format!("{prefix_fill}TARGET{suffix_fill}");
        let m = TermMatcher::new_case(&["target"], false).unwrap();
        let matches = extract_file_matches(&body, &m, 5, 0);
        assert_eq!(matches.len(), 1);
        let match_item = &matches[0];
        assert!(match_item.text.starts_with("..."));
        assert!(match_item.text.ends_with("..."));
        assert!(match_item.text.len() <= 260);
        assert_eq!(match_item.highlights.len(), 1);
        let h = &match_item.highlights[0];
        assert_eq!(utf16_sub(&match_item.text, h.start, h.end), "TARGET");
    }

    #[test]
    fn test_mega_line_clamping_unicode_offsets_are_utf16_safe() {
        let prefix_fill = "🎉日".repeat(150); // 450 UTF-16 units
        let suffix_fill = "😀漢".repeat(150);
        let body = format!("{prefix_fill}TARGET{suffix_fill}");
        let m = TermMatcher::new_case(&["target"], false).unwrap();
        let matches = extract_file_matches(&body, &m, 5, 0);
        let match_item = &matches[0];
        let h = &match_item.highlights[0];
        assert_eq!(utf16_sub(&match_item.text, h.start, h.end), "TARGET");
        assert!(match_item.text.starts_with("..."));
        assert!(match_item.text.ends_with("..."));

        let re = regex::Regex::new("TARGET").unwrap();
        let regex_matches = extract_regex_matches(&body, &re, 5, 0);
        let rh = &regex_matches[0].highlights[0];
        assert_eq!(
            utf16_sub(&regex_matches[0].text, rh.start, rh.end),
            "TARGET"
        );
    }

    #[test]
    fn test_regex_utf16_offsets_ascii_cjk_emoji() {
        let re = regex::Regex::new("needle").unwrap();
        for body in [
            "prefix needle suffix",
            "前缀 日本語 needle 后缀",
            "🎉😀 needle 🚀",
        ] {
            let matches = extract_regex_matches(body, &re, 5, 0);
            assert_eq!(matches.len(), 1);
            let h = &matches[0].highlights[0];
            assert_eq!(utf16_sub(&matches[0].text, h.start, h.end), "needle");
        }
    }

    #[test]
    fn test_simd_fast_filter_skips_lines() {
        let mut lines = Vec::new();
        for i in 0..500 {
            lines.push(format!("This is regular line {i} without the query."));
        }
        lines.push("This line has the special keyword NEEDLE in it.".to_string());
        for i in 501..1000 {
            lines.push(format!("This is trailing line {i} without anything."));
        }
        let body = lines.join("\n");
        let m = TermMatcher::new_case(&["needle"], false).unwrap();
        let matches = extract_file_matches(&body, &m, 5, 1);
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].line_number, 501);
        let h = &matches[0].highlights[0];
        assert_eq!(utf16_sub(&matches[0].text, h.start, h.end), "NEEDLE");
    }

    #[test]
    fn test_multi_term_skips_mid_word_noise() {
        let body = "title: How does the FastApi run\nUse x to see what other are doing";
        let m = TermMatcher::new_case(&["how", "does", "the"], false).unwrap();
        let matches = extract_file_matches(body, &m, 5, 0);
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].line_number, 1);
        let words: Vec<String> = matches[0]
            .highlights
            .iter()
            .map(|h| utf16_sub(&matches[0].text, h.start, h.end))
            .collect();
        assert_eq!(words, vec!["How", "does", "the"]);
    }
}
