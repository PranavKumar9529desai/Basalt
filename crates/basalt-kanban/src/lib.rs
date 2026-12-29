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

use basalt_types::{frontmatter_bounds, FrontmatterBounds};

/// True when a frontmatter slice carries a board-like `kanban-plugin` marker
/// (`board`, `list`, or `table`). Borrows the slice — no heap copy.
pub fn frontmatter_has_kanban_marker(frontmatter: &str) -> bool {
    frontmatter.lines().any(|line| {
        let line = line.trim();
        let Some(value) = line.strip_prefix("kanban-plugin:") else {
            return false;
        };
        matches!(value.trim(), "board" | "list" | "table")
    })
}

/// Marker-authoritative classification: true when the content is a
/// `kanban-plugin: board|list|table` note that parses structurally with
/// confidence. Anything else (plain note, malformed frontmatter, lanes after
/// the archive) fails soft → the router opens it as markdown (ADR-042 §2.7).
pub fn is_kanban_content(content: &str) -> bool {
    is_kanban_content_with_bounds(content, frontmatter_bounds(content))
}

/// Fast classification reusing an existing frontmatter-bounds pass: checks the
/// marker on the frontmatter slice and validates only the body structure
/// (no full model allocation/copy).
pub fn is_kanban_content_with_bounds(content: &str, bounds: Option<FrontmatterBounds>) -> bool {
    let Some(bounds) = bounds else {
        return false;
    };
    if !frontmatter_has_kanban_marker(&content[..bounds.body_start]) {
        return false;
    }
    !has_content_after_archive(&content[bounds.body_start..])
}

/// Marker-only helper for callers that already extracted a frontmatter slice.
pub fn is_kanban_content_with_frontmatter(content: &str, frontmatter: Option<&str>) -> bool {
    if !frontmatter.is_some_and(frontmatter_has_kanban_marker) {
        return false;
    }
    is_kanban_content_with_bounds(content, frontmatter_bounds(content))
}

fn has_content_after_archive(body: &str) -> bool {
    let mut pending_break = false;
    let mut archive = false;
    let mut in_settings = false;
    for line in body.split_inclusive('\n') {
        let trimmed = line.trim_end();
        if in_settings {
            if trimmed == "%%" {
                in_settings = false;
            }
            continue;
        }
        if trimmed == "%% kanban:settings" {
            pending_break = false;
            in_settings = true;
            continue;
        }
        if is_thematic_break_line(trimmed) {
            pending_break = true;
            continue;
        }
        if let Some(heading) = heading_text_line(trimmed) {
            if archive {
                return true;
            }
            if pending_break && heading == "Archive" {
                archive = true;
            }
            pending_break = false;
            continue;
        }
        if is_card_line(line) {
            pending_break = false;
        }
    }
    false
}

fn is_thematic_break_line(trimmed: &str) -> bool {
    let mut marker = None;
    let mut count = 0;
    for b in trimmed.bytes() {
        if b == b' ' {
            continue;
        }
        if b != b'*' && b != b'-' && b != b'_' {
            return false;
        }
        match marker {
            None => marker = Some(b),
            Some(m) if m == b => {}
            _ => return false,
        }
        count += 1;
    }
    count >= 3
}

fn heading_text_line(trimmed: &str) -> Option<&str> {
    let trimmed = trimmed.trim_end_matches(['\n', '\r']);
    let hashes = trimmed.len() - trimmed.trim_start_matches('#').len();
    if hashes == 0 || hashes == trimmed.len() {
        return None;
    }
    if !trimmed[hashes..].starts_with(' ') {
        return None;
    }
    let text = trimmed[hashes..].trim();
    (!text.is_empty()).then_some(text)
}

fn is_card_line(line: &str) -> bool {
    let mut chars = line.char_indices();
    let Some((_, first)) = chars.next() else {
        return false;
    };
    if !matches!(first, '-' | '*' | '+') {
        return false;
    }
    matches!(chars.next(), Some((_, ' ')))
        && matches!(chars.next(), Some((_, '[')))
        && matches!(chars.next(), Some((_, _)))
        && matches!(chars.next(), Some((_, ']')))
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
