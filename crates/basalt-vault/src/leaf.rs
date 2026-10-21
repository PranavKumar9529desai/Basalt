//! Single document-surface classification authority (ADR-044).
//!
//! The extension is a fast path; for `.md`-suffixed files the content marker
//! is the judge — a renamed drawing/board still classifies correctly, and a
//! plain note named `foo.excalidraw.md` is markdown, not a drawing.
//!
//! Returns `None` for any path that has no document surface (images, PDFs,
//! JSON, binaries, ...). Nothing defaults to markdown: a non-note path is never
//! a document.

use basalt_calendar::is_calendar_content;
use basalt_drawing::is_drawing_content;
use basalt_kanban::is_kanban_content;
use basalt_types::{
    is_calendar_path, is_canvas_path, is_drawing_path, is_kanban_path, is_md_path, DocumentKind,
};
use std::path::Path;

/// Classify the document surface a path opens as, or `None` if it has none.
///
/// - `.md`-suffixed path with content: content markers decide (drawing, then
///   kanban, then calendar, else markdown). No content (unindexed / fast scan):
///   extension patterns decide (`.excalidraw.md` / `.drawing.md` -> drawing,
///   `.kanban.md` -> kanban, `.calendar.md` -> calendar, otherwise markdown).
/// - `.canvas` -> canvas, `.excalidraw` -> drawing, `.kanban` -> kanban.
/// - Anything else -> `None`.
pub fn classify_document(path: &Path, content: Option<&str>) -> Option<DocumentKind> {
    if is_md_path(path) {
        return Some(match content {
            Some(c) => {
                if is_drawing_content(c) {
                    DocumentKind::Drawing
                } else if is_kanban_content(c) {
                    DocumentKind::Kanban
                } else if is_calendar_content(c) {
                    DocumentKind::Calendar
                } else {
                    DocumentKind::Markdown
                }
            }
            None => {
                if is_drawing_path(path) {
                    DocumentKind::Drawing
                } else if is_kanban_path(path) {
                    DocumentKind::Kanban
                } else if is_calendar_path(path) {
                    DocumentKind::Calendar
                } else {
                    DocumentKind::Markdown
                }
            }
        });
    }
    if is_canvas_path(path) {
        Some(DocumentKind::Canvas)
    } else if is_drawing_path(path) {
        Some(DocumentKind::Drawing)
    } else if is_kanban_path(path) {
        Some(DocumentKind::Kanban)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLAIN_MD: &str = "# Heading\n\nSome prose.\n";
    const KANBAN_MD: &str = "---\nkanban-plugin: board\n---\n\n## To Do (0)\n";
    const EXCALIDRAW_MD: &str = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n";
    const RAW_DRAWING_JSON: &str = "{\"type\":\"excalidraw\",\"elements\":[{\"id\":\"a\"}]}";

    fn md(path: &str, content: Option<&str>) -> Option<DocumentKind> {
        classify_document(Path::new(path), content)
    }

    #[test]
    fn plain_md_is_markdown() {
        assert_eq!(md("notes.md", Some(PLAIN_MD)), Some(DocumentKind::Markdown));
    }

    #[test]
    fn renamed_drawing_md_is_drawing() {
        assert_eq!(
            md("carfleet.md", Some(EXCALIDRAW_MD)),
            Some(DocumentKind::Drawing)
        );
        assert_eq!(
            md("carfleet.md", Some(RAW_DRAWING_JSON)),
            Some(DocumentKind::Drawing)
        );
    }

    #[test]
    fn renamed_kanban_md_is_kanban() {
        assert_eq!(md("board.md", Some(KANBAN_MD)), Some(DocumentKind::Kanban));
    }

    #[test]
    fn excalidraw_md_without_markers_is_markdown() {
        // A plain note named `foo.excalidraw.md` must classify as markdown by content.
        assert_eq!(
            md("foo.excalidraw.md", Some(PLAIN_MD)),
            Some(DocumentKind::Markdown)
        );
    }

    #[test]
    fn canvas_and_raw_drawing_are_extension_truth() {
        assert_eq!(
            classify_document(Path::new("board.canvas"), Some("plain text")),
            Some(DocumentKind::Canvas)
        );
        assert_eq!(
            classify_document(Path::new("sketch.excalidraw"), Some("plain text")),
            Some(DocumentKind::Drawing)
        );
    }

    #[test]
    fn unindexed_md_uses_extension_hints() {
        assert_eq!(md("notes.md", None), Some(DocumentKind::Markdown));
        assert_eq!(md("foo.excalidraw.md", None), Some(DocumentKind::Drawing));
        assert_eq!(md("foo.drawing.md", None), Some(DocumentKind::Drawing));
        assert_eq!(md("board.kanban.md", None), Some(DocumentKind::Kanban));
        assert_eq!(md("events.calendar.md", None), Some(DocumentKind::Calendar));
    }

    #[test]
    fn marker_calendar_md_is_calendar() {
        let cal = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n```\n";
        assert_eq!(md("events.md", Some(cal)), Some(DocumentKind::Calendar));
        // Marker without a parseable block soft-fails to markdown.
        let broken = "---\ncalendar-plugin: calendar\n---\n\nNo block here\n";
        assert_eq!(md("events.md", Some(broken)), Some(DocumentKind::Markdown));
    }

    #[test]
    fn non_document_paths_have_no_surface() {
        assert_eq!(md("photo.png", Some("binary")), None);
        assert_eq!(md("report.pdf", None), None);
        assert_eq!(md("data.json", Some("{}")), None);
        assert_eq!(md("team.ics", Some("BEGIN:VCALENDAR")), None);
    }
}
