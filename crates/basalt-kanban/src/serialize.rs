//! Board → markdown serialization (ADR-042 §2.1).
//!
//! Serialization is a pure verbatim concatenation of the pieces the parser
//! captured (frontmatter block, lane headings, raw lines, settings block)
//! plus synthesized card lines (`prefix + title_raw + lines`), so
//! `serialize_kanban(parse_kanban(x)) == x` byte-for-byte. `title_raw` is the
//! source of truth for card text; the parsed metadata is never written back.

use crate::types::{Card, KanbanBoard, LaneEntry};

/// Serialize a board back to markdown. Byte-identical to the input that
/// produced the model via [`crate::parse::parse_kanban`].
pub fn serialize_kanban(board: &KanbanBoard) -> String {
    let mut out = String::new();

    if let Some(fm) = &board.frontmatter {
        out.push_str(fm);
    }
    for line in &board.prelude {
        out.push_str(line);
    }

    // Drop the placeholder default so a freshly constructed board with no
    // frontmatter emits nothing before its lanes.
    for lane in &board.lanes {
        for line in &lane.prelude {
            out.push_str(line);
        }
        out.push_str(&lane.heading);
        for entry in &lane.entries {
            write_entry(&mut out, entry);
        }
    }

    if let Some(archive) = &board.archive {
        out.push_str(&archive.marker);
        for line in &archive.prelude {
            out.push_str(line);
        }
        out.push_str(&archive.heading);
        for entry in &archive.entries {
            write_entry(&mut out, entry);
        }
    }

    if let Some(settings) = &board.settings {
        out.push_str(settings);
    }
    for line in &board.trailing_raw {
        out.push_str(line);
    }

    // Cards synthesize a trailing newline after their title line; a file that
    // ended without one (last line = a card title or a newline-less raw line)
    // must come back that way.
    if !board.trailing_newline && out.ends_with('\n') {
        out.pop();
    }

    out
}

fn write_entry(out: &mut String, entry: &LaneEntry) {
    match entry {
        LaneEntry::Card(card) => write_card(out, card),
        LaneEntry::Raw(line) => out.push_str(line),
    }
}

fn write_card(out: &mut String, card: &Card) {
    out.push_str(&card.prefix);
    out.push_str(&card.title_raw);
    out.push('\n');
    for line in &card.lines {
        out.push_str(line);
    }
}

/// The Obsidian-default new-board shell (ADR-042 §2.3): three empty lanes
/// with `(0)` WIP limits, `kanban-plugin: board` frontmatter.
pub fn create_untitled_board() -> String {
    "\
---
kanban-plugin: board
---

## To Do (0)

## In Progress (0)

## Done (0)
"
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::parse_kanban;

    #[test]
    fn empty_board_serializes() {
        let board = KanbanBoard::default();
        assert_eq!(serialize_kanban(&board), "");
    }

    #[test]
    fn new_board_shell_round_trips() {
        let content = create_untitled_board();
        let board = parse_kanban(&content).unwrap();
        assert!(board.has_kanban_marker());
        assert_eq!(board.lanes.len(), 3);
        assert_eq!(board.lanes[0].title, "To Do");
        assert_eq!(board.lanes[0].wip_limit, Some(0));
        assert_eq!(serialize_kanban(&board), content);
    }

    #[test]
    fn no_trailing_newline_preserved() {
        let content = "---\nkanban-plugin: board\n---\n\n## To Do\n\n- [ ] a";
        let board = parse_kanban(content).unwrap();
        assert_eq!(serialize_kanban(&board), content);
    }
}
