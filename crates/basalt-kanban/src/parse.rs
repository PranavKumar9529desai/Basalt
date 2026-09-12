//! Line-walker parser for the Obsidian Kanban plugin board grammar (ADR-050
//! §2.1). A dedicated parser owns board structure: the fused `task_scan`
//! extracts checkbox lines only and has no heading/lane concept.
//!
//! Lossless by construction: every captured element (frontmatter block,
//! heading line, thematic break, settings block, stray/blank lines) is stored
//! verbatim in position, so [`crate::serialize::serialize_kanban`] on the
//! result reproduces the input bytes exactly.

use crate::types::{Archive, Card, CardMetadata, KanbanBoard, Lane, LaneEntry};

/// A structural-parse failure. Callers decide soft-fail policy: the routing
/// layer treats any error as "not a confident board" and opens the note as
/// markdown (ADR-050 §2.7).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KanbanError {
    /// File starts with `---` but never closes it.
    UnterminatedFrontmatter,
    /// A lane heading appears after the `## Archive` section — the board
    /// layout is not the plugin's canonical order, so we refuse to guess and
    /// hand the note back as markdown.
    ContentAfterArchive,
}

pub type KanbanResult<T> = Result<T, KanbanError>;

/// Parse board markdown into the typed model. Never fails on weird *content*
/// — unmatched lines become verbatim raw entries — only on structure that
/// would make a byte-exact rewrite impossible.
pub fn parse_kanban(content: &str) -> KanbanResult<KanbanBoard> {
    let mut board = KanbanBoard::default();

    // Lines keep their trailing '\n' so serialization is a pure verbatim
    // concatenation. The final line of the file may lack one.
    let mut raw_lines: Vec<String> = content.split_inclusive('\n').map(str::to_string).collect();

    // ── Frontmatter (must be the very first thing) ────────────────────────
    if matches!(raw_lines.first().map(|s| s.trim_end()), Some("---")) {
        let mut close_idx = None;
        for (idx, line) in raw_lines.iter().enumerate() {
            if idx > 0 && line.trim_end() == "---" {
                close_idx = Some(idx);
                break;
            }
        }
        match close_idx {
            Some(idx) => {
                board.frontmatter = Some(raw_lines[..=idx].concat());
                raw_lines.drain(..=idx);
            }
            None => return Err(KanbanError::UnterminatedFrontmatter),
        }
    }

    // ── Body walk ─────────────────────────────────────────────────────────
    // `raw_pending` accumulates stray/blank lines until the next structural
    // element claims them: a heading drains them into its prelude; the first
    // card (or settings) flushes them into the current container's entries so
    // lines between the heading and its first card (`**Complete**`, blanks)
    // keep their position.
    let mut raw_pending: Vec<String> = Vec::new();
    // True after a thematic break until a heading consumes it as the archive
    // marker, or a card/settings starts (blanks never clear it — mdast drops
    // blank siblings, so `***\n\n## Archive` is still archive-eligible).
    let mut pending_break = false;
    let mut settings_buf: Option<Vec<String>> = None;
    let mut i = 0;

    while i < raw_lines.len() {
        let line = raw_lines[i].clone();
        let trimmed: String = line.trim_end().to_string();
        // ── Settings codeblock ────────────────────────────────────────────
        if let Some(buf) = &mut settings_buf {
            buf.push(line);
            if trimmed == "%%" {
                board.settings = Some(buf.concat());
                settings_buf = None;
            }
            i += 1;
            continue;
        }
        if trimmed == "%% kanban:settings" {
            flush_raw_to_tail(&mut board, &mut raw_pending);
            pending_break = false;
            settings_buf = Some(vec![line]);
            i += 1;
            continue;
        }

        // ── Thematic break ────────────────────────────────────────────────
        if is_thematic_break(&trimmed) {
            raw_pending.push(line);
            pending_break = true;
            i += 1;
            continue;
        }

        // ── Heading (lane or archive) ─────────────────────────────────────
        if let Some(heading_text) = heading_text(&trimmed) {
            let mut prelude: Vec<String> = raw_pending.drain(..).collect();

            if board.archive.is_some() {
                return Err(KanbanError::ContentAfterArchive);
            }

            if pending_break && heading_text == "Archive" {
                // The last thematic-break line is the `***` marker. Lines
                // before it (blanks, stray prose) belong to the previous
                // container's tail — they come *before* the marker in the
                // file — so they rejoin the last lane's entries (or the
                // board prelude when no lane exists yet). Lines after the
                // marker are the archive's own prelude, in order.
                let marker_idx = prelude
                    .iter()
                    .rposition(|l| is_thematic_break(l.trim_end()))
                    .expect("pending_break implies a marker line in prelude");
                let marker = prelude.remove(marker_idx);
                let sep = prelude.split_off(marker_idx);
                if let Some(lane) = board.lanes.last_mut() {
                    lane.entries.extend(prelude.into_iter().map(LaneEntry::Raw));
                } else {
                    board.prelude.extend(prelude);
                }
                board.archive = Some(Archive {
                    marker,
                    prelude: sep,
                    heading: line,
                    entries: Vec::new(),
                });
            } else {
                let (title, wip_limit) = parse_lane_title(heading_text);
                board.lanes.push(Lane {
                    heading: line,
                    title,
                    wip_limit,
                    should_mark_complete: false,
                    collapsed: false,
                    prelude,
                    entries: Vec::new(),
                });
            }
            pending_break = false;
            i += 1;
            continue;
        }

        // ── Card ──────────────────────────────────────────────────────────
        if let Some((prefix, check_char)) = parse_card_prefix(&line) {
            pending_break = false;
            let title_raw = line[prefix.len()..].trim_end_matches('\n').to_string();
            let card = Card {
                prefix: prefix.to_string(),
                check_char,
                title_raw: title_raw.clone(),
                block_id: extract_block_id(&title_raw),
                metadata: extract_metadata(&title_raw),
                lines: Vec::new(),
            };

            if board.archive.is_some() {
                flush_raw_to_tail(&mut board, &mut raw_pending);
                board
                    .archive
                    .as_mut()
                    .unwrap()
                    .entries
                    .push(LaneEntry::Card(card));
            } else {
                // A `**Complete**` marker between the heading and the first
                // card sets the lane flag; the text stays in place.
                let is_complete = raw_pending
                    .iter()
                    .find(|l| !l.trim().is_empty())
                    .is_some_and(|l| l.trim() == "**Complete**");
                flush_raw_to_tail(&mut board, &mut raw_pending);
                if let Some(lane) = board.lanes.last_mut() {
                    if is_complete {
                        lane.should_mark_complete = true;
                    }
                    lane.entries.push(LaneEntry::Card(card));
                } else {
                    // Cards before any lane heading are structurally
                    // uncertain — keep them as raw lines so nothing is lost.
                    raw_pending.push(line);
                }
            }
            i += 1;
            continue;
        }

        // ── Multiline continuation (indented line following a card) ───────
        if line.starts_with(' ') || line.starts_with('\t') {
            let target = if let Some(archive) = &mut board.archive {
                archive.entries.last_mut().and_then(card_of_entry_mut)
            } else {
                board
                    .lanes
                    .last_mut()
                    .and_then(|lane| lane.entries.last_mut())
                    .and_then(card_of_entry_mut)
            };
            if let Some(card) = target {
                card.lines.push(line);
                i += 1;
                continue;
            }
        }

        // ── Benign raw line ───────────────────────────────────────────────
        raw_pending.push(line);
        i += 1;
    }
    // ── Tail ──────────────────────────────────────────────────────────────
    if let Some(buf) = settings_buf {
        // Unterminated settings block: not confident — rewind into raw lines
        // that stay in position (before any trailing content, i.e. EOF).
        flush_raw_to_tail(&mut board, &mut raw_pending);
        board.trailing_raw.extend(buf);
    } else {
        flush_raw_to_tail(&mut board, &mut raw_pending);
    }

    board.trailing_newline = content.ends_with('\n');

    Ok(board)
}

/// Attach pending raw lines to the current container's tail (last lane's
/// entries, or the archive's) — or the board prelude when no container exists
/// yet.
fn flush_raw_to_tail(board: &mut KanbanBoard, raw: &mut Vec<String>) {
    if raw.is_empty() {
        return;
    }
    let flushed: Vec<String> = raw.drain(..).collect();
    if let Some(archive) = &mut board.archive {
        archive
            .entries
            .extend(flushed.into_iter().map(LaneEntry::Raw));
    } else if let Some(lane) = board.lanes.last_mut() {
        lane.entries.extend(flushed.into_iter().map(LaneEntry::Raw));
    } else {
        board.prelude.extend(flushed);
    }
}

/// Parse a lane heading's display title and (optional) WIP limit. Mirrors the
/// plugin's `parseLaneTitle`: a trailing `(n)` of digits — after any
/// whitespace — is a WIP limit; anything else (including mid-title parens)
/// stays in the title.
fn parse_lane_title(heading_text: &str) -> (String, Option<u32>) {
    let trimmed = heading_text.trim();
    let Some(open) = trimmed.rfind('(') else {
        return (trimmed.to_string(), None);
    };
    let close = trimmed.len();
    if !trimmed.ends_with(')') {
        return (trimmed.to_string(), None);
    }
    // `(digits)` must run to the end of the line.
    let inner = &trimmed[open + 1..close - 1];
    if !inner.bytes().all(|b| b.is_ascii_digit()) || inner.is_empty() {
        return (trimmed.to_string(), None);
    }
    let rest = trimmed[..open].trim_end();
    let Some(wip) = inner.parse::<u32>().ok() else {
        return (trimmed.to_string(), None);
    };
    (rest.to_string(), Some(wip))
}

/// True when the line is a markdown thematic break (`***`, `---`, `___`,
/// spaces allowed between markers).
fn is_thematic_break(trimmed: &str) -> bool {
    let chars: Vec<char> = trimmed.trim().chars().filter(|c| *c != ' ').collect();
    if chars.len() < 3 {
        return false;
    }
    let marker = chars[0];
    if marker != '*' && marker != '-' && marker != '_' {
        return false;
    }
    chars.iter().all(|&c| c == marker)
}

/// `Some(text)` when the line is an ATX heading (`#…` followed by a space).
fn heading_text(trimmed: &str) -> Option<&str> {
    let trimmed = trimmed.trim_end_matches(['\n', '\r']);
    let hashes_end = trimmed.len() - trimmed.trim_start_matches('#').len();
    if hashes_end == 0 || hashes_end == trimmed.len() {
        return None;
    }
    if !trimmed[hashes_end..].starts_with(' ') {
        return None;
    }
    let text = trimmed[hashes_end..].trim();
    if text.is_empty() {
        return None;
    }
    Some(text)
}

/// Recognize a checkbox list item. Returns the verbatim prefix (marker,
/// `[c]`, and one optional separator space) and the check character.
fn parse_card_prefix(line: &str) -> Option<(String, char)> {
    let mut chars = line.chars();
    let first = chars.next()?;
    if first != '-' && first != '*' && first != '+' {
        return None;
    }
    if chars.next()? != ' ' {
        return None;
    }
    if chars.next()? != '[' {
        return None;
    }
    let check_char = chars.next()?;
    if chars.next()? != ']' {
        return None;
    }
    let mut prefix = format!("{first} [{check_char}]");
    if line.as_bytes().get(prefix.len()) == Some(&b' ') {
        prefix.push(' ');
    }
    Some((prefix, check_char))
}

fn card_of_entry_mut(entry: &mut LaneEntry) -> Option<&mut Card> {
    match entry {
        LaneEntry::Card(card) => Some(card),
        LaneEntry::Raw(_) => None,
    }
}

/// Extract a trailing `^blockid` (plugin's `removeBlockId`:
/// `\s+\^([a-zA-Z0-9-]+)$` on the first line).
fn extract_block_id(title_raw: &str) -> Option<String> {
    let first = title_raw.lines().next().unwrap_or(title_raw);
    let trimmed = first.trim_end();
    let space = trimmed.rfind(' ')?;
    let id = &trimmed[space + 1..];
    if space > 0
        && id.starts_with('^')
        && id.len() > 1
        && id[1..]
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        Some(id[1..].to_string())
    } else {
        None
    }
}

/// Display-only metadata: classic `@YYYY-MM-DD` dates, `@@HH:MM` times, and
/// `#tag` hashtags, scanned from the first line without a regex dependency.
fn extract_metadata(title_raw: &str) -> CardMetadata {
    let first = title_raw.lines().next().unwrap_or(title_raw);
    let mut meta = CardMetadata::default();

    let bytes = first.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'@' => {
                // `@@HH:MM` time trigger (longest match first).
                if i + 1 < bytes.len() && bytes[i + 1] == b'@' {
                    if let Some((end, time)) = scan_fixed(first, i + 2, b':', 2, 2) {
                        if meta.time.is_none() {
                            meta.time = Some(time);
                        }
                        i = end;
                        continue;
                    }
                    i += 2;
                    continue;
                }
                // `@YYYY-MM-DD` date trigger.
                if let Some((end, date)) = scan_date(first, i + 1) {
                    if meta.date.is_none() {
                        meta.date = Some(date);
                    }
                    i = end;
                    continue;
                }
                i += 1;
            }
            b'#' => {
                let start = i + 1;
                let mut j = start;
                while j < bytes.len() {
                    let c = bytes[j];
                    if c.is_ascii_alphanumeric() || c == b'/' || c == b'-' || c == b'_' {
                        j += 1;
                    } else {
                        break;
                    }
                }
                if j > start {
                    let tag = format!("#{}", &first[start..j]);
                    if !meta.tags.contains(&tag) {
                        meta.tags.push(tag);
                    }
                    i = j;
                    continue;
                }
                i += 1;
            }
            _ => i += 1,
        }
    }
    meta
}

/// Scan `d1` digits, a separator, `d2` digits starting at `start`; return the
/// consumed end index and the matched text.
fn scan_fixed(s: &str, start: usize, sep: u8, d1: usize, d2: usize) -> Option<(usize, String)> {
    let bytes = s.as_bytes();
    let end1 = start + d1;
    if end1 > bytes.len() {
        return None;
    }
    if !bytes[start..end1].iter().all(u8::is_ascii_digit) {
        return None;
    }
    if bytes.get(end1) != Some(&sep) {
        return None;
    }
    let end2 = end1 + 1 + d2;
    if end2 > bytes.len() {
        return None;
    }
    if !bytes[end1 + 1..end2].iter().all(u8::is_ascii_digit) {
        return None;
    }
    Some((end2, s[start..end2].to_string()))
}

/// Scan a full `YYYY-MM-DD` date starting at `start`; return the consumed
/// end index and the matched text.
fn scan_date(s: &str, start: usize) -> Option<(usize, String)> {
    let bytes = s.as_bytes();
    let mut i = start;
    let mut seg = 0usize; // digit count in the current segment
    let mut dashes = 0usize;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            seg += 1;
            if dashes == 0 && seg > 4 {
                return None;
            }
            i += 1;
        } else if bytes[i] == b'-' && (seg == 4 || seg == 2) {
            dashes += 1;
            seg = 0;
            i += 1;
        } else {
            break;
        }
    }
    if dashes == 2 && seg == 2 {
        Some((i, s[start..i].to_string()))
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lane_title_wip_parsing() {
        assert_eq!(parse_lane_title("To Do (5)"), ("To Do".into(), Some(5)));
        assert_eq!(parse_lane_title("To Do"), ("To Do".into(), None));
        assert_eq!(parse_lane_title("Done (0)"), ("Done".into(), Some(0)));
        // Parens mid-title are not a WIP suffix.
        assert_eq!(parse_lane_title("(inbox)"), ("(inbox)".into(), None));
        assert_eq!(
            parse_lane_title("Backlog (12/30)"),
            ("Backlog (12/30)".into(), None)
        );
    }

    #[test]
    fn card_prefix_variants() {
        assert_eq!(
            parse_card_prefix("- [ ] Buy milk\n"),
            Some(("- [ ] ".into(), ' '))
        );
        assert_eq!(
            parse_card_prefix("- [x] done\n"),
            Some(("- [x] ".into(), 'x'))
        );
        assert_eq!(
            parse_card_prefix("* [/] wip\n"),
            Some(("* [/] ".into(), '/'))
        );
        assert_eq!(parse_card_prefix("- [ ]"), Some(("- [ ]".into(), ' ')));
        assert_eq!(
            parse_card_prefix("- [ ]  two spaces\n"),
            Some(("- [ ] ".into(), ' '))
        );
        assert_eq!(parse_card_prefix("plain text\n"), None);
        assert_eq!(parse_card_prefix("- []\n"), None);
    }

    #[test]
    fn thematic_break_variants() {
        assert!(is_thematic_break("***"));
        assert!(is_thematic_break("---"));
        assert!(is_thematic_break("___"));
        assert!(is_thematic_break("* * *"));
        assert!(!is_thematic_break("**"));
        assert!(!is_thematic_break("* text"));
    }

    #[test]
    fn block_id_and_metadata() {
        assert_eq!(
            extract_block_id("Buy milk  @2026-01-07  ^abc123"),
            Some("abc123".into())
        );
        assert_eq!(extract_block_id("no id here"), None);
        assert_eq!(extract_block_id("ends with caret ^"), None);

        let meta = extract_metadata("Buy milk  @2026-01-07  @@14:30  #errand  #work/ops");
        assert_eq!(meta.date.as_deref(), Some("2026-01-07"));
        assert_eq!(meta.time.as_deref(), Some("14:30"));
        assert_eq!(meta.tags, vec!["#errand", "#work/ops"]);
    }

    #[test]
    fn blank_lines_between_marker_and_archive_heading() {
        // `***` + blank + `## Archive` must still be archive-eligible
        // (mdast drops blank siblings).
        let content = "\
---
kanban-plugin: board
---

## In Progress

- [ ] write

***

## Archive

- [ ] old
";
        let board = parse_kanban(content).unwrap();
        assert!(board.archive.is_some());
        assert_eq!(board.archive.as_ref().unwrap().entries.len(), 2); // blank + card
    }

    #[test]
    fn complete_marker_keeps_position() {
        let content = "\
---
kanban-plugin: board
---

## To Do

**Complete**

- [ ] a

- [ ] b

## Next

- [ ] c
";
        let board = parse_kanban(content).unwrap();
        let lane = &board.lanes[0];
        assert!(lane.should_mark_complete);
        // Marker + cards stay in the lane's entries in order.
        let texts: Vec<&str> = lane
            .entries
            .iter()
            .map(|e| match e {
                LaneEntry::Raw(s) => s.trim(),
                LaneEntry::Card(c) => c.title_raw.as_str(),
            })
            .collect();
        assert_eq!(texts, vec!["", "**Complete**", "", "a", "", "b"]);
        assert_eq!(board.lanes[1].entries.len(), 2); // blank + card
    }

    #[test]
    fn multiline_card_continuations() {
        let content = "\
---
kanban-plugin: board
---

## To Do

- [ ] first line
      second line
\tthird line

- [ ] single
";
        let board = parse_kanban(content).unwrap();
        let lane = &board.lanes[0];
        let cards: Vec<&Card> = lane
            .entries
            .iter()
            .filter_map(|e| match e {
                LaneEntry::Card(c) => Some(c),
                LaneEntry::Raw(_) => None,
            })
            .collect();
        assert_eq!(cards.len(), 2);
        assert_eq!(cards[0].lines.len(), 2);
        assert_eq!(cards[0].lines[0], "      second line\n");
        assert_eq!(cards[0].lines[1], "\tthird line\n");
        assert_eq!(cards[1].lines.len(), 0);
    }

    #[test]
    fn unterminated_frontmatter_fails_soft() {
        let content = "---\nkanban-plugin: board\n";
        assert_eq!(
            parse_kanban(content),
            Err(KanbanError::UnterminatedFrontmatter)
        );
    }

    #[test]
    fn lane_after_archive_fails_soft() {
        let content = "\
---
kanban-plugin: board
---

## One

- [ ] a

***

## Archive

- [ ] old

## Two

- [ ] b
";
        assert_eq!(parse_kanban(content), Err(KanbanError::ContentAfterArchive));
    }
}
