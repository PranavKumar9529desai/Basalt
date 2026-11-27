//! Line-walker parser for the Obsidian Kanban plugin board grammar (ADR-042
//! §2.1). A dedicated parser owns board structure: the fused `task_scan`
//! extracts checkbox lines only and has no heading/lane concept.
//!
//! Lossless by construction: every captured element (frontmatter block,
//! heading line, thematic break, settings block, stray/blank lines) is stored
//! verbatim in position, so [`crate::serialize::serialize_kanban`] on the
//! result reproduces the input bytes exactly.

mod error;
mod line_recognizers;
mod metadata;

pub use error::{KanbanError, KanbanResult};

use basalt_types::{frontmatter_bounds, has_frontmatter_opener};

use crate::types::{Archive, Card, KanbanBoard, Lane, LaneEntry};
use line_recognizers::*;
use metadata::*;

/// Parse board markdown into the typed model. Never fails on weird *content*
/// — unmatched lines become verbatim raw entries — only on structure that
/// would make a byte-exact rewrite impossible.
pub fn parse_kanban(content: &str) -> KanbanResult<KanbanBoard> {
    let mut board = KanbanBoard::default();

    // ── Frontmatter ───────────────────────────────────────────────────────
    // Absolute byte bounds keep the captured block verbatim (BOM, CRLF and a
    // `...` closer included) and leave the body starting exactly where the
    // strict rule says it does. A strict opener with no close is still an
    // unterminated block; anything else has no frontmatter at all.
    let (fm_end, body) = match frontmatter_bounds(content) {
        Some(bounds) => (bounds.body_start, &content[bounds.body_start..]),
        None if has_frontmatter_opener(content) => {
            return Err(KanbanError::UnterminatedFrontmatter)
        }
        None => (0, content),
    };
    if fm_end > 0 {
        board.frontmatter = Some(content[..fm_end].to_string());
    }

    // Lines keep their trailing '\n' so serialization is a pure verbatim
    // concatenation. The final line of the file may lack one.
    let raw_lines: Vec<String> = body.split_inclusive('\n').map(str::to_string).collect();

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
        let line = &raw_lines[i];
        let trimmed = line.trim_end();
        // ── Settings codeblock ────────────────────────────────────────────
        if let Some(buf) = &mut settings_buf {
            buf.push(line.clone());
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
            settings_buf = Some(vec![line.clone()]);
            i += 1;
            continue;
        }

        // ── Thematic break ────────────────────────────────────────────────
        if is_thematic_break(trimmed) {
            raw_pending.push(line.clone());
            pending_break = true;
            i += 1;
            continue;
        }

        // ── Heading (lane or archive) ─────────────────────────────────────
        if let Some(heading_text) = heading_text(trimmed) {
            let mut prelude: Vec<String> = std::mem::take(&mut raw_pending);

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
                    heading: line.clone(),
                    entries: Vec::new(),
                });
            } else {
                let (title, wip_limit) = parse_lane_title(heading_text);
                board.lanes.push(Lane {
                    heading: line.clone(),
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
        if let Some((prefix, check_char)) = parse_card_prefix(line) {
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
                    raw_pending.push(line.clone());
                }
            }
            i += 1;
            continue;
        }

        // ── Multiline continuation (indented line following a card) ───────
        if line.starts_with(' ') || line.starts_with('\t') {
            let has_non_blank_pending = raw_pending.iter().any(|l| !l.trim().is_empty());
            if !has_non_blank_pending {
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
                    card.lines.append(&mut raw_pending);
                    card.lines.push(line.clone());
                    i += 1;
                    continue;
                }
            }
        }

        // ── Benign raw line ───────────────────────────────────────────────
        raw_pending.push(line.clone());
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
    let flushed: Vec<String> = std::mem::take(raw);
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

fn card_of_entry_mut(entry: &mut LaneEntry) -> Option<&mut Card> {
    match entry {
        LaneEntry::Card(card) => Some(card),
        LaneEntry::Raw(_) => None,
    }
}

#[cfg(test)]
mod tests;
