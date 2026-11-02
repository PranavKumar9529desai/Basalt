//! basalt-kanban — the Obsidian Kanban plugin board format engine (ADR-042).
//!
//! A dedicated crate mirroring the house layout (`basalt-task`,
//! `basalt-graph`, `basalt-drawing`). It is the board's "StateManager":
//! parse the board markdown into a typed model ([`types`]), serialize the
//! model back with round-trip fidelity ([`serialize`]).
//!
//! Self-contained: no host runtime, no business state, no vault access. Field
//! parsing is line-based by design — the fused `task_scan` has no
//! heading/lane concept, so a dedicated parser owns board structure and
//! `task_scan` output is reused only where applicable (card status/tags
//! appear in ` ```tasks ```` ` via the write contract's `index_upsert`).

pub mod parse;
pub mod serialize;
pub mod types;
pub use parse::{parse_kanban, KanbanError, KanbanResult};
pub use serialize::{create_untitled_board, serialize_kanban};
pub use types::{Archive, Card, CardMetadata, KanbanBoard, Lane, LaneEntry};

/// Marker-authoritative classification: true when the content is a
/// `kanban-plugin: board|list|table` note that parses structurally with
/// confidence. Anything else (plain note, malformed frontmatter, lanes after
/// the archive) fails soft → the router opens it as markdown (ADR-042 §2.7).
pub fn is_kanban_content(content: &str) -> bool {
    // A marker is necessary, but structural parsing remains authoritative.
    if !content.contains("kanban-plugin:") {
        return false;
    }
    match parse_kanban(content) {
        Ok(board) => board.has_kanban_marker(),
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classification() {
        let board = "\
---
kanban-plugin: board
---

## To Do

- [ ] a
";
        assert!(is_kanban_content(board));

        let table = "\
---
kanban-plugin: table
---
";
        assert!(is_kanban_content(table));

        let plain = "\
---
cssclass: note
---

# A note

Some prose.
";
        assert!(!is_kanban_content(plain));

        // Structurally broken board → soft-fail to markdown.
        let broken = "---\nkanban-plugin: board\n";
        assert!(!is_kanban_content(broken));

        // No frontmatter → plain markdown even with card-shaped lines.
        let bare = "- [ ] not a board\n";
        assert!(!is_kanban_content(bare));
    }

    #[test]
    fn markerless_note_is_not_kanban() {
        assert!(!is_kanban_content("# Note\n\nplain body\n"));
    }

    #[test]
    fn marker_outside_frontmatter_is_not_kanban() {
        assert!(!is_kanban_content(
            "---\ntitle: x\n---\n# Note\n\nkanban-plugin: board\n"
        ));
    }
}
