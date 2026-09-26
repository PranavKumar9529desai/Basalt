//! Single leaf-kind classification authority (ADR-052).
//!
//! The extension is a fast path; for `.md`-suffixed files the content marker
//! is the judge — a renamed drawing/board still classifies correctly, and a
//! plain note named `foo.excalidraw.md` is markdown, not a drawing.

use basalt_calendar::is_calendar_content;
use basalt_drawing::is_drawing_content;
use basalt_kanban::is_kanban_content;
use basalt_types::{is_canvas_path, is_drawing_path, is_md_path, LeafKind};
use std::path::Path;
/// Classify the document leaf a path opens as.
///
/// - `.md`-suffixed path with content: content markers decide (drawing, then
///   kanban, else markdown). No content (unindexed file): the `.excalidraw.md`
///   suffix is a provisional drawing hint, otherwise markdown — consumers must
///   reconcile with indexed truth when it lands.
/// - `.canvas` → canvas, `.excalidraw` → drawing: their formats are their
///   extensions; no marker ambiguity class exists.
/// - Anything else → markdown (attachments have no document leaf).
pub fn classify_leaf(path: &Path, content: Option<&str>) -> LeafKind {
    if is_md_path(path) {
        match content {
            Some(c) => {
                if is_drawing_content(c) {
                    LeafKind::Drawing
                } else if is_kanban_content(c) {
                    LeafKind::Kanban
                } else if is_calendar_content(c) {
                    LeafKind::Calendar
                } else {
                    LeafKind::Markdown
                }
            }
            None => {
                if is_drawing_path(path) {
                    LeafKind::Drawing
                } else {
                    LeafKind::Markdown
                }
            }
        }
    } else if is_canvas_path(path) {
        LeafKind::Canvas
    } else if is_drawing_path(path) {
        LeafKind::Drawing
    } else {
        LeafKind::Markdown
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    const PLAIN_MD: &str = "# Heading\n\nSome prose.\n";
    const KANBAN_MD: &str = "---\nkanban-plugin: board\n---\n\n## To Do (0)\n";
    const EXCALIDRAW_MD: &str = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n";
    const RAW_DRAWING_JSON: &str = "{\"type\":\"excalidraw\",\"elements\":[{\"id\":\"a\"}]}";

    #[test]
    fn plain_md_is_markdown() {
        assert_eq!(
            classify_leaf(Path::new("notes.md"), Some(PLAIN_MD)),
            LeafKind::Markdown
        );
    }

    #[test]
    fn renamed_drawing_md_is_drawing() {
        assert_eq!(
            classify_leaf(Path::new("carfleet.md"), Some(EXCALIDRAW_MD)),
            LeafKind::Drawing
        );
        assert_eq!(
            classify_leaf(Path::new("carfleet.md"), Some(RAW_DRAWING_JSON)),
            LeafKind::Drawing
        );
    }

    #[test]
    fn renamed_kanban_md_is_kanban() {
        assert_eq!(
            classify_leaf(Path::new("board.md"), Some(KANBAN_MD)),
            LeafKind::Kanban
        );
    }

    #[test]
    fn excalidraw_md_without_markers_is_markdown() {
        // The FE data-loss divergence (ADR-052 §1.1): a plain note named
        // `foo.excalidraw.md` must classify as markdown by content.
        assert_eq!(
            classify_leaf(Path::new("foo.excalidraw.md"), Some(PLAIN_MD)),
            LeafKind::Markdown
        );
    }

    #[test]
    fn canvas_and_raw_drawing_are_extension_truth() {
        assert_eq!(
            classify_leaf(Path::new("board.canvas"), Some("plain text")),
            LeafKind::Canvas
        );
        assert_eq!(
            classify_leaf(Path::new("sketch.excalidraw"), Some("plain text")),
            LeafKind::Drawing
        );
    }

    #[test]
    fn unindexed_md_defaults_to_markdown() {
        assert_eq!(
            classify_leaf(Path::new("notes.md"), None),
            LeafKind::Markdown
        );
        // Provisional hint: excalidraw.md suffix says drawing until content arrives.
        assert_eq!(
            classify_leaf(Path::new("foo.excalidraw.md"), None),
            LeafKind::Drawing
        );
    }
    #[test]
    fn marker_calendar_md_is_calendar() {
        let cal = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n```\n";
        assert_eq!(
            classify_leaf(Path::new("events.md"), Some(cal)),
            LeafKind::Calendar
        );
        // Marker without a parseable block soft-fails to markdown.
        let broken = "---\ncalendar-plugin: calendar\n---\n\nNo block here\n";
        assert_eq!(
            classify_leaf(Path::new("events.md"), Some(broken)),
            LeafKind::Markdown
        );
        // `.ics` files are plain assets again.
        assert_eq!(
            classify_leaf(Path::new("team.ics"), Some("BEGIN:VCALENDAR")),
            LeafKind::Markdown
        );
    }
}
