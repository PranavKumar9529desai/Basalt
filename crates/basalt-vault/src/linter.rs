//! Deterministic save-time note linting: whitespace trimming, blank line
//! collapse, heading spacing, list marker normalization, and YAML key sort.
//! Pure string operations with no disk I/O.
use std::borrow::Cow;

use basalt_types::frontmatter_bounds;

/// Per-rule toggles for save-time linting.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LintOptions {
    /// Strip trailing spaces/tabs. Lines ending in 2+ spaces are preserved:
    /// that is a Markdown hard line break, and removing it changes rendering.
    pub trailing_whitespace: bool,
    /// Collapse runs of blank lines to a single blank; trailing blank lines
    /// collapse to one final newline.
    pub collapse_blank_lines: bool,
    /// Ensure one blank line before/after every ATX heading (outside code).
    pub heading_spacing: bool,
    /// Normalize `*`/`+` bullets to `-` (top-level items only, no blockquotes).
    pub list_markers: bool,
    /// Sort top-level YAML frontmatter keys (byte order, stable).
    pub yaml_sort: bool,
}

impl Default for LintOptions {
    fn default() -> Self {
        Self {
            trailing_whitespace: true,
            collapse_blank_lines: true,
            heading_spacing: true,
            list_markers: false,
            yaml_sort: false,
        }
    }
}

impl LintOptions {
    /// Every rule off — `lint_note` is a guaranteed no-op.
    pub fn disabled() -> Self {
        Self {
            trailing_whitespace: false,
            collapse_blank_lines: false,
            heading_spacing: false,
            list_markers: false,
            yaml_sort: false,
        }
    }

    pub fn any_enabled(&self) -> bool {
        self.trailing_whitespace
            || self.collapse_blank_lines
            || self.heading_spacing
            || self.list_markers
            || self.yaml_sort
    }
}

/// Apply the enabled rules. Returns [`Cow::Borrowed`] when nothing changed.
/// Idempotent: `lint(lint(x)) == lint(x)` for every input.
pub fn lint_note<'a>(content: &'a str, opts: &'a LintOptions) -> Cow<'a, str> {
    if content.is_empty() || !opts.any_enabled() {
        return Cow::Borrowed(content);
    }
    let sorted;
    let text = if opts.yaml_sort {
        sorted = sort_frontmatter(content);
        sorted.as_str()
    } else {
        content
    };
    let out = run_line_rules(text, opts);
    if out == content {
        Cow::Borrowed(content)
    } else {
        Cow::Owned(out)
    }
}
/// One physical line plus a frozen flag: fenced-code lines pass through
/// byte-exact and no blank-collapse or spacing rule may cross them.
struct Line {
    text: String,
    frozen: bool,
}

fn run_line_rules(text: &str, opts: &LintOptions) -> String {
    let lines = normalize_lines(text, opts);
    let lines = space_headings(lines, opts);
    collapse_blanks(lines, opts, text.ends_with('\n'))
}

/// Pass A: per-line trim/marker normalization with fence and frontmatter tracking.
fn normalize_lines(text: &str, opts: &LintOptions) -> Vec<Line> {
    let all_lines: Vec<&str> = text.split('\n').collect();
    let fm_close = frontmatter_close_line(text);
    let mut out = Vec::with_capacity(all_lines.len());
    let mut fence: Option<(u8, usize)> = None;
    for (idx, &raw) in all_lines.iter().enumerate() {
        if fm_close.is_some_and(|close| idx <= close) {
            out.push(Line {
                text: raw.to_string(),
                frozen: true,
            });
            continue;
        }

        if let Some((fch, flen)) = fence {
            out.push(Line {
                text: raw.to_string(),
                frozen: true,
            });
            if let Some((ch, len)) = fence_marker(raw) {
                let rest = &raw[rest_of_marker(raw, len)..];
                if ch == fch && len >= flen && rest.trim().is_empty() {
                    fence = None;
                }
            }
            continue;
        }
        if let Some((ch, len)) = fence_marker(raw) {
            let rest = &raw[rest_of_marker(raw, len)..];
            let info_ok = ch != b'`' || !rest.contains('`');
            if info_ok {
                fence = Some((ch, len));
                out.push(Line {
                    text: raw.to_string(),
                    frozen: true,
                });
                continue;
            }
        }

        let had_cr = raw.ends_with('\r');
        let mut l = if had_cr { &raw[..raw.len() - 1] } else { raw };
        // 2+ trailing spaces on a content line are a Markdown hard line
        // break — removing them changes rendering, so the line is left alone.
        let hard_break = !l.trim().is_empty() && l.ends_with("  ");
        if opts.trailing_whitespace && !hard_break {
            l = l.trim_end_matches([' ', '\t']);
        }
        let l = if opts.list_markers {
            normalize_marker(l)
        } else {
            Cow::Borrowed(l)
        };
        let text = if had_cr {
            format!("{l}\r")
        } else {
            l.into_owned()
        };
        out.push(Line {
            text,
            frozen: false,
        });
    }
    out
}

/// `(byte, length)` of a 3+ backtick/tilde fence marker at ≤3-space indent.
fn fence_marker(line: &str) -> Option<(u8, usize)> {
    let trimmed = line.trim_start_matches(' ');
    if line.len() - trimmed.len() > 3 {
        return None;
    }
    let bytes = trimmed.as_bytes();
    let ch = *bytes.first()?;
    if ch != b'`' && ch != b'~' {
        return None;
    }
    let len = bytes.iter().take_while(|&&b| b == ch).count();
    (len >= 3).then_some((ch, len))
}

/// Byte offset of the first char after the marker — everything after it.
fn rest_of_marker(line: &str, len: usize) -> usize {
    let indent = line.len() - line.trim_start_matches(' ').len();
    indent + len
}

/// `* x` / `+ x` (indent ≤3, marker followed by a space) → `- x`.
fn normalize_marker(line: &str) -> Cow<'_, str> {
    let indent = line.len() - line.trim_start_matches(' ').len();
    let rest = &line[indent..];
    let marker = rest.as_bytes().first().copied();
    let body = rest.get(1..).unwrap_or("");
    if matches!(marker, Some(b'*' | b'+')) && body.starts_with([' ', '\t']) {
        let prefix = &line[..indent];
        Cow::Owned(format!("{prefix}-{body}"))
    } else {
        Cow::Borrowed(line)
    }
}

/// Pass B: insert a blank line around every ATX heading whose neighbour is
/// non-blank. Purely adjacency-based, so consecutive headings gain one blank.
fn space_headings(lines: Vec<Line>, opts: &LintOptions) -> Vec<Line> {
    if !opts.heading_spacing {
        return lines;
    }
    // Match the document's dominant line ending for inserted lines.
    let blank_text = if lines.iter().any(|l| l.text.ends_with('\r')) {
        "\r"
    } else {
        ""
    };
    let count = lines.len();
    let mut out: Vec<Line> = Vec::with_capacity(count + 4);
    for (i, line) in lines.iter().enumerate() {
        let heading = !line.frozen && is_atx_heading(&line.text);
        let prev_blank = out.last().map(|p| is_blank(&p.text)).unwrap_or(true);
        if heading && i > 0 && !prev_blank {
            out.push(Line {
                text: blank_text.to_string(),
                frozen: false,
            });
        }
        out.push(Line {
            text: line.text.clone(),
            frozen: line.frozen,
        });
        if heading && i + 1 < count && !is_blank(&lines[i + 1].text) {
            out.push(Line {
                text: blank_text.to_string(),
                frozen: false,
            });
        }
    }
    out
}

/// ATX heading: ≤3-space indent, 1–6 `#`, then space/tab or end of line.
fn is_atx_heading(line: &str) -> bool {
    let trimmed = line.trim_start_matches(' ');
    if line.len() - trimmed.len() > 3 {
        return false;
    }
    let hashes = trimmed
        .as_bytes()
        .iter()
        .take_while(|&&b| b == b'#')
        .count();
    if hashes == 0 || hashes > 6 {
        return false;
    }
    let rest = &trimmed[hashes..];
    rest.is_empty() || rest.starts_with(' ') || rest.starts_with('\t')
}

/// Pass C: collapse blank runs — the first blank of a run survives (keeping
/// its own `\r` so CRLF documents stay CRLF), the rest drop.
fn collapse_blanks(lines: Vec<Line>, opts: &LintOptions, ends_with_newline: bool) -> String {
    let mut items: Vec<&str> = Vec::with_capacity(lines.len());
    let mut pending: Option<&str> = None;
    for line in &lines {
        let blank = !line.frozen && is_blank(&line.text);
        if !opts.collapse_blank_lines || line.frozen {
            if let Some(b) = pending.take() {
                items.push(b);
            }
            items.push(&line.text);
        } else if blank {
            if pending.is_none() {
                pending = Some(&line.text);
            }
        } else {
            if let Some(b) = pending.take() {
                items.push(b);
            }
            items.push(&line.text);
        }
    }
    if let Some(b) = pending {
        if ends_with_newline {
            items.push(b);
        }
    }
    let mut result = items.join("\n");
    if !ends_with_newline && result.ends_with('\n') {
        result.pop();
    }
    result
}

fn is_blank(line: &str) -> bool {
    line.trim().is_empty()
}
/// Sort top-level keys of a leading strict frontmatter block. Each key's
/// continuation lines and any blank separator directly above it travel with
/// the key, so multi-line values and spacing style survive intact. Returns
/// `content` unchanged when there is no closed frontmatter or fewer than two
/// keys.
fn sort_frontmatter(content: &str) -> String {
    let lines: Vec<&str> = content.split('\n').collect();
    let Some(close) = frontmatter_close_line(content) else {
        return content.to_string();
    };
    let inner = &lines[1..close];
    let (prefix, mut blocks) = parse_fm_blocks(inner);
    if blocks.len() < 2 {
        return content.to_string();
    }
    blocks.sort_by(|a, b| a.key.cmp(&b.key)); // stable: duplicate keys keep order

    let mut out: Vec<&str> = Vec::with_capacity(content.len() / 16 + 8);
    out.push(lines[0]);
    out.extend(prefix.iter().copied());
    for block in &blocks {
        out.extend(block.lines.iter().copied());
    }
    out.push(lines[close]);
    out.extend(&lines[close + 1..]);
    out.join("\n")
}

/// Index of the strict closing-fence line in `text.split('\n')`. The body
/// boundary is `close + 1`, so lines `0..=close` are frontmatter.
fn frontmatter_close_line(text: &str) -> Option<usize> {
    let bounds = frontmatter_bounds(text)?;
    let body_line = text[..bounds.body_start]
        .bytes()
        .filter(|&b| b == b'\n')
        .count();
    Some(body_line - 1)
}

struct FmBlock<'a> {
    key: String,
    lines: Vec<&'a str>,
}

/// Split frontmatter body into untouched prefix lines plus key blocks.
/// Blank lines above a key travel with that key; blanks inside a multi-line
/// value stay with the value's block.
fn parse_fm_blocks<'a>(inner: &[&'a str]) -> (Vec<&'a str>, Vec<FmBlock<'a>>) {
    let mut prefix: Vec<&str> = Vec::new();
    let mut blocks: Vec<FmBlock<'a>> = Vec::new();
    let mut blanks: Vec<&str> = Vec::new();
    for &line in inner {
        if is_blank(line) {
            blanks.push(line);
            continue;
        }
        match top_level_key(line) {
            Some(key) if !blocks.is_empty() => {
                blocks.push(FmBlock {
                    key: key.to_string(),
                    lines: std::mem::take(&mut blanks)
                        .into_iter()
                        .chain([line])
                        .collect(),
                });
            }
            Some(key) => {
                // First key: blanks before it stay put, never travel.
                prefix.append(&mut blanks);
                blocks.push(FmBlock {
                    key: key.to_string(),
                    lines: vec![line],
                });
            }
            None => {
                if let Some(block) = blocks.last_mut() {
                    block.lines.append(&mut blanks);
                    block.lines.push(line);
                } else {
                    prefix.push(line);
                }
            }
        }
    }
    if let Some(block) = blocks.last_mut() {
        block.lines.extend(blanks);
    }
    (prefix, blocks)
}

/// A top-level YAML key: no leading whitespace, `key:` with a conservative
/// identifier charset. Anything else (`- item`, `# note: x`) is not a key.
fn top_level_key(line: &str) -> Option<&str> {
    let l = line.strip_suffix('\r').unwrap_or(line);
    if l.is_empty() || l.starts_with([' ', '\t']) {
        return None;
    }
    let colon = l.find(':')?;
    let key = &l[..colon];
    if key.is_empty()
        || !key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
    {
        return None;
    }
    Some(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts() -> LintOptions {
        LintOptions::default()
    }

    fn lint(content: &str) -> String {
        lint_note(content, &opts()).into_owned()
    }

    #[test]
    fn trailing_whitespace_stripped_but_hard_break_kept() {
        assert_eq!(lint("word \n"), "word\n");
        assert_eq!(lint("word  \n"), "word  \n"); // 2+ spaces = hard line break
        assert_eq!(lint("hard  \nbreak\n"), "hard  \nbreak\n");
    }

    #[test]
    fn blank_runs_collapse_to_one() {
        assert_eq!(lint("a\n\n\n\nb\n"), "a\n\nb\n");
    }

    #[test]
    fn trailing_blank_lines_collapse_to_final_newline() {
        assert_eq!(lint("a\n\n\n"), "a\n");
        assert_eq!(lint("a\n"), "a\n");
    }

    #[test]
    fn fenced_code_is_byte_exact() {
        let src = "```\n# no heading here   \n\n\n\nbogus   \n```\ntext\n";
        let out = lint(src);
        assert_eq!(out, src);
    }

    #[test]
    fn heading_gets_blank_lines_around() {
        assert_eq!(lint("text\n# Head\ntext\n"), "text\n\n# Head\n\ntext\n");
        assert_eq!(lint("# Head\ntext\n"), "# Head\n\ntext\n");
        assert_eq!(lint("text\n\n# Head\n"), "text\n\n# Head\n"); // already spaced
        assert_eq!(lint("# a\n# b\n"), "# a\n\n# b\n");
    }

    #[test]
    fn heading_edge_cases() {
        assert_eq!(lint("#hashtag\n"), "#hashtag\n"); // no space -> not a heading
        assert_eq!(lint("####### seven\n"), "####### seven\n");
        assert_eq!(lint("    # indented code\n"), "    # indented code\n");
        assert_eq!(lint("#\n"), "#\n"); // empty heading, no double insert
    }

    #[test]
    fn list_markers_normalized_when_enabled() {
        let o = LintOptions {
            list_markers: true,
            ..LintOptions::default()
        };
        let out = lint_note("* a\n+ b\n- c\n", &o).into_owned();
        assert_eq!(out, "- a\n- b\n- c\n");
        assert_eq!(lint_note("    * deep\n", &o).into_owned(), "    - deep\n");
        assert_eq!(lint_note("> * q\n", &o).into_owned(), "> * q\n");
    }

    #[test]
    fn yaml_sort_moves_keys_and_preserves_values() {
        let o = LintOptions {
            yaml_sort: true,
            ..LintOptions::default()
        };
        let src = "---\nb: |\n  multi\n  line\na: 1\nc: [x, y]\n---\nbody\n";
        let out = lint_note(src, &o).into_owned();
        assert_eq!(
            out,
            "---\na: 1\nb: |\n  multi\n  line\nc: [x, y]\n---\nbody\n"
        );
    }

    #[test]
    fn yaml_sort_separators_travel_with_keys() {
        let o = LintOptions {
            yaml_sort: true,
            ..LintOptions::default()
        };
        let src = "---\nb: 2\n\na: 1\n---\n";
        let out = lint_note(src, &o).into_owned();
        // Keys travel with their leading blank, so 'a' moves in front of 'b'
        // carrying its blank line with it.
        assert_eq!(out, "---\n\na: 1\nb: 2\n---\n");
        assert_eq!(
            lint_note("---\na: 1\n\nb: 2\n---\n", &o).into_owned(),
            "---\na: 1\n\nb: 2\n---\n"
        );
    }

    #[test]
    fn yaml_sort_requires_closed_frontmatter() {
        let o = LintOptions {
            yaml_sort: true,
            ..LintOptions::default()
        };
        let src = "---\nb: 2\na: 1\n";
        assert_eq!(lint_note(src, &o).into_owned(), src);
        // Not frontmatter at all (thematic break pair) stays untouched.
        let src = "---\nparagraph\ntext\n---\n";
        assert_eq!(lint_note(src, &o).into_owned(), src);
    }

    #[test]
    fn dot_closed_frontmatter_is_frozen_and_sortable() {
        let full = LintOptions {
            yaml_sort: true,
            ..LintOptions::default()
        };
        let src = "---\ntitle: X \ncount: 1\n...\nbody\n";
        assert_eq!(lint(src), src);
        assert_eq!(
            lint_note(src, &full).into_owned(),
            "---\ncount: 1\ntitle: X \n...\nbody\n"
        );

        let crlf = "---\r\ntitle: X \r\ncount: 1\r\n...\r\nbody\r\n";
        assert_eq!(lint(crlf), crlf);
        assert_eq!(
            lint_note(crlf, &full).into_owned(),
            "---\r\ncount: 1\r\ntitle: X \r\n...\r\nbody\r\n"
        );
    }

    #[test]
    fn bom_opened_strict_block_is_frozen_and_sortable() {
        let full = LintOptions {
            yaml_sort: true,
            ..LintOptions::default()
        };
        let src = "\u{feff}---\ntitle: X \ncount: 1\n---\nbody\n";
        assert_eq!(lint(src), src);
        assert_eq!(
            lint_note(src, &full).into_owned(),
            "\u{feff}---\ncount: 1\ntitle: X \n---\nbody\n"
        );
    }

    #[test]
    fn eof_closer_is_not_frontmatter() {
        let full = LintOptions {
            yaml_sort: true,
            ..LintOptions::default()
        };
        let src = "---\ntitle: X \ncount: 1\n---";
        assert_eq!(lint(src), "---\ntitle: X\ncount: 1\n---");
        assert_eq!(
            lint_note(src, &full).into_owned(),
            "---\ntitle: X\ncount: 1\n---"
        );
        let dot = "---\ntitle: X \ncount: 1\n...";
        assert_eq!(lint(dot), "---\ntitle: X\ncount: 1\n...");
        assert_eq!(
            lint_note(dot, &full).into_owned(),
            "---\ntitle: X\ncount: 1\n..."
        );
    }

    #[test]
    fn padded_fences_stay_non_frontmatter() {
        let full = LintOptions {
            yaml_sort: true,
            ..LintOptions::default()
        };
        assert_eq!(
            lint_note(" ---\ntitle: X \ncount: 1\n---\nbody\n", &full).into_owned(),
            " ---\ntitle: X\ncount: 1\n---\nbody\n"
        );
        assert_eq!(
            lint_note("----\ntitle: X \ncount: 1\n----\nbody\n", &full).into_owned(),
            "----\ntitle: X\ncount: 1\n----\nbody\n"
        );
        assert_eq!(
            lint_note("---\ntitle: X \ncount: 1\n--- \nbody\n", &full).into_owned(),
            "---\ntitle: X\ncount: 1\n---\nbody\n"
        );
    }

    #[test]
    fn lint_is_idempotent_for_dot_closed_frontmatter() {
        let full = LintOptions {
            list_markers: true,
            yaml_sort: true,
            ..LintOptions::default()
        };
        let case = "---\ntitle: X \ncount: 1\n\n\n...\n\n\n# H\ntext \n* item\n";
        let once = lint_note(case, &full).into_owned();
        let twice = lint_note(&once, &full).into_owned();
        assert_eq!(once, twice, "not idempotent for {case:?}");
    }

    #[test]
    fn canonical_note_output_bytes_unchanged() {
        let src = "---\ncreated: 2024-01-01\ntitle: Note\n---\n\n# Heading\ntext \n+ item\n";
        let full = LintOptions {
            list_markers: true,
            yaml_sort: true,
            ..LintOptions::default()
        };
        assert_eq!(
            lint_note(src, &full).into_owned(),
            "---\ncreated: 2024-01-01\ntitle: Note\n---\n\n# Heading\n\ntext\n- item\n"
        );
        assert_eq!(
            lint_note(src, &opts()).into_owned(),
            "---\ncreated: 2024-01-01\ntitle: Note\n---\n\n# Heading\n\ntext\n+ item\n"
        );

        let clean = "---\ncreated: 2024-01-01\ntitle: Note\n---\n\n# Heading\n\nBody text.\n";
        assert!(matches!(lint_note(clean, &full), Cow::Borrowed(_)));
    }

    #[test]
    fn crlf_document_stays_crlf() {
        let src = "a  \r\nb\r\n\r\n\r\nc\r\n";
        let out = lint(src);
        assert_eq!(out, "a  \r\nb\r\n\r\nc\r\n");
    }

    #[test]
    fn disabled_options_are_noop() {
        let src = "a   \n\n\n\n# h\ntext\n";
        assert!(matches!(
            lint_note(src, &LintOptions::disabled()),
            Cow::Borrowed(_)
        ));
        assert_eq!(lint_note(src, &LintOptions::disabled()).as_ref(), src);
    }

    #[test]
    fn unchanged_input_returns_borrowed() {
        let src = "# Head\n\ntext\n";
        assert!(matches!(lint_note(src, &opts()), Cow::Borrowed(_)));
    }

    #[test]
    fn lint_is_idempotent() {
        let cases = [
            "word   \n\n\n\n# h\ntext\n",
            "```\ncode   \n\n\n\n```\n# out\n\ntext \n",
            "---\nb: 2\na: 1\n---\nbody   \n",
            "a  \nhard  \nbreak\n",
            "> quote\n* item\n\n\n* two\n",
            "    # code\n## h2\n",
        ];
        let full = LintOptions {
            list_markers: true,
            yaml_sort: true,
            ..LintOptions::default()
        };
        for case in cases {
            let once = lint_note(case, &full).into_owned();
            let twice = lint_note(&once, &full).into_owned();
            assert_eq!(once, twice, "not idempotent for {case:?}");
        }
    }

    #[test]
    fn sublist_markers_keep_indentation() {
        let o = LintOptions {
            list_markers: true,
            ..LintOptions::default()
        };
        let src = "  * subitem\n    + nested\n";
        let out = lint_note(src, &o).into_owned();
        assert_eq!(out, "  - subitem\n    - nested\n");
    }

    #[test]
    fn frontmatter_comments_not_treated_as_headings() {
        let src = "---\n# not a heading comment\ntitle: Note\n---\nbody\n";
        let out = lint(src);
        assert_eq!(out, src);
    }

    #[test]
    fn file_without_trailing_newline_preserved() {
        let src = "single line without newline";
        assert_eq!(lint(src), src);
    }
}
