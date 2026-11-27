//! Typed model for an Obsidian Kanban plugin board (ADR-042).
//!
//! The model mirrors the plugin's `Board`/`Lane`/`ItemData` (see
//! `src/parsers/formats/list.ts` + `src/parsers/helpers/parser.ts`):
//!
//! - `KanbanBoard` = frontmatter + ordered lanes + optional archive + the
//!   trailing `%% kanban:settings` codeblock.
//! - `Lane.title_raw`-style fidelity: card `title_raw` is **authoritative**
//!   and kept verbatim (dates `@`, times `@@`, tags, `[[links]]`, inline
//!   `key::` fields, and the ` ^blockid` all stay in the raw text). The
//!   parsed `metadata` is display data only.
//! - Every structural element (frontmatter block, heading line, thematic
//!   break, settings block) is stored verbatim so
//!   parse → serialize is byte-identical. Stray/blank lines ("benign nodes")
//!   are preserved in position as [`LaneEntry::Raw`].

use serde::{Deserialize, Serialize};

/// A parsed kanban board. All fields are emitted on serialize in declaration
/// order, so any body text not captured by a typed element survives.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
pub struct KanbanBoard {
    /// Verbatim YAML frontmatter block, open and close fences included
    /// (`"---\nkanban-plugin: board\n---\n"`). `None` when the file has no
    /// frontmatter.
    pub frontmatter: Option<String>,
    /// Raw lines between the frontmatter fence and the first lane heading
    /// (typically a single blank line).
    pub prelude: Vec<String>,
    /// Ordered lanes.
    pub lanes: Vec<Lane>,
    /// The `***` + `## Archive` section, when present.
    pub archive: Option<Archive>,
    /// Verbatim `%% kanban:settings … %%` codeblock, when present. Read-only
    /// in v1: captured and emitted byte-identical, never mutated.
    pub settings: Option<String>,
    /// Raw lines after the settings block (rare; preserved in position).
    pub trailing_raw: Vec<String>,
    /// True when the original file ended with a newline. Serialization
    /// reproduces this on the final emitted line (cards synthesize their
    /// trailing newline; raw lines carry theirs).
    #[serde(default = "default_true")]
    pub trailing_newline: bool,
}

fn default_true() -> bool {
    true
}

impl KanbanBoard {
    /// True when the frontmatter carries the kanban-plugin marker with a
    /// board-like value (`board`, `list`, or `table` — the plugin treats
    /// `basic` by rewriting it to `board` on save, so it never appears on
    /// disk). This is the marker-authoritative classification used by
    /// [`crate::is_kanban_content`].
    pub fn has_kanban_marker(&self) -> bool {
        let Some(fm) = &self.frontmatter else {
            return false;
        };
        fm.lines().any(|line| {
            let line = line.trim();
            let Some(value) = line.strip_prefix("kanban-plugin:") else {
                return false;
            };
            matches!(value.trim(), "board" | "list" | "table")
        })
    }
}

/// One lane: a `## ` heading (verbatim) plus its ordered card/raw entries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
pub struct Lane {
    /// Verbatim heading line, e.g. `"## To Do (5)\n"`.
    pub heading: String,
    /// Parsed display title (`"To Do"`), WIP `(n)` suffix stripped.
    pub title: String,
    /// WIP limit parsed from the `(n)` heading suffix.
    pub wip_limit: Option<u32>,
    /// True when a `**Complete**` marker line follows the heading (the
    /// plugin's `shouldMarkItemsComplete`). The marker text stays in
    /// `entries` as a raw line so it round-trips.
    pub should_mark_complete: bool,
    /// UI collapse state. v1 display-only: the plugin persists this in the
    /// read-only settings block (`list-collapse`), so it is never written.
    pub collapsed: bool,
    /// Raw lines between the previous element and this heading (blank
    /// separators, stray prose).
    pub prelude: Vec<String>,
    /// Ordered entries: cards interleaved with verbatim raw lines.
    pub entries: Vec<LaneEntry>,
}

/// A lane entry: a typed card, or a verbatim raw line (blank, prose, code)
/// that must survive the round-trip in position. Serialized untagged —
/// cards are objects, raw lines are plain strings — keeping the IPC payload
/// small and unambiguous.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(untagged)]
pub enum LaneEntry {
    Card(Card),
    Raw(String),
}

/// The `***` + `## Archive` tail section of a board.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
pub struct Archive {
    /// Verbatim thematic-break line, e.g. `"***\n"`.
    pub marker: String,
    /// Raw lines between the marker and the heading (typically one blank).
    pub prelude: Vec<String>,
    /// Verbatim heading line, e.g. `"## Archive\n"`.
    pub heading: String,
    /// Ordered archive entries (cards + raw lines), same shape as lanes.
    pub entries: Vec<LaneEntry>,
}

/// One card: a checkbox list item, verbatim.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
pub struct Card {
    /// Verbatim prefix through the checkbox and one optional separator
    /// space — `"- [ ] "`, `"* [x] "`, `"- [ ]"` (bare empty card). The
    /// width of the separator matters: the plugin writes `- [c] ` always,
    /// hand-edited files may not, and byte-identity requires the original.
    pub prefix: String,
    /// The character inside the brackets (`' '`, `'x'`, `'/'`, `'-'`, …).
    /// UI checkbox state.
    pub check_char: char,
    /// Verbatim remainder of the first line after `prefix`, block id and all
    /// (`"Buy milk  @2026-01-07  #errand  ^abc123"`). **Source of truth** for
    /// serialization.
    pub title_raw: String,
    /// Block id parsed from a trailing ` ^id` (`"abc123"`), when present.
    /// New cards get a generated id appended here and to `title_raw`.
    pub block_id: Option<String>,
    /// Display-only metadata parsed from `title_raw` (ADR-042 §2.6: dates
    /// render in the board leaf; serialization writes `title_raw` unchanged).
    pub metadata: CardMetadata,
    /// Verbatim indented continuation lines (multiline cards). The plugin's
    /// `addBlockId` rule keeps continuation lines on lines > 0; emitted
    /// verbatim after the first line.
    pub lines: Vec<String>,
}

/// Display-only card metadata (dates/tags render in the card footer). Never
/// written back — `title_raw` carries the authoritative text.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
pub struct CardMetadata {
    /// `"2026-01-07"` from a classic `@YYYY-MM-DD` trigger.
    pub date: Option<String>,
    /// `"14:30"` from a classic `@@HH:MM` trigger.
    pub time: Option<String>,
    /// `"#errand"` hashtags.
    pub tags: Vec<String>,
}

#[cfg(test)]
mod tests {

    #[test]
    fn marker_detection_is_board_like() {
        let with_fence = "\
---
kanban-plugin: board
---

## To Do
";
        let board = crate::parse::parse_kanban(with_fence).unwrap();
        assert!(board.has_kanban_marker());

        let list = "\
---
kanban-plugin: list
---
";
        let board = crate::parse::parse_kanban(list).unwrap();
        assert!(board.has_kanban_marker());

        let plain = "\
---
cssclass: note
---
";
        let board = crate::parse::parse_kanban(plain).unwrap();
        assert!(!board.has_kanban_marker());

        // No frontmatter at all → not a board.
        let bare = "# Just a heading\n";
        let board = crate::parse::parse_kanban(bare).unwrap();
        assert!(!board.has_kanban_marker());
    }
}
