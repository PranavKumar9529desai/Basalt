//! Single document-surface classification authority (ADR-044).
//!
//! For `.md`-suffixed files the content marker is the judge — a renamed
//! drawing/board still classifies correctly, and a plain note named
//! `foo.excalidraw.md` is markdown, not a drawing. Without content the kind is
//! unknown (ADR-044 §2.3): a `.md` path never gets a provisional markdown guess.
//!
//! Returns `None` for any path that has no document surface (images, PDFs,
//! JSON, binaries, ...). Nothing defaults to markdown: a non-note path is never
//! a document.

use basalt_calendar::parse::is_calendar_content_with_bounds;
use basalt_drawing::is_drawing_content_with_frontmatter;
use basalt_kanban::is_kanban_content_with_bounds;
use basalt_types::frontmatter::FrontmatterMarkers;
use basalt_types::{
    frontmatter_bounds, is_canvas_path, is_drawing_path, is_kanban_path, is_md_path, DocumentKind,
    FrontmatterBounds,
};
use std::path::Path;

/// Classify the document surface a path opens as, or `None` if it has none.
///
/// - `.md`-suffixed path with content: content markers decide (drawing, then
///   kanban, then calendar, else markdown). Without content (unindexed / fast
///   scan) the kind is `None` until indexed metadata supplies the content; a
///   filename suffix is never used as a markdown/drawing guess for `.md`.
/// - `.canvas` -> canvas, `.excalidraw` -> drawing, `.kanban` -> kanban.
/// - Anything else -> `None`.
pub fn classify_document(path: &Path, content: Option<&str>) -> Option<DocumentKind> {
    if is_md_path(path) {
        let content = content?;
        let bounds = frontmatter_bounds(content);
        let markers = bounds
            .map(|b| basalt_parser::frontmatter_markers(&content[b.open_end..b.close_start]))
            .unwrap_or_else(FrontmatterMarkers::empty);
        return Some(classify_md_with_bounds(content, bounds, markers));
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

/// Same as [`classify_document`], reusing the frontmatter bounds and format
/// markers already collected during the single `basalt_parser` frontmatter
/// parse so the cold indexer never rescans the YAML header per format.
pub fn classify_document_with_bounds(
    path: &Path,
    content: Option<&str>,
    bounds: Option<FrontmatterBounds>,
    markers: FrontmatterMarkers,
) -> Option<DocumentKind> {
    if is_md_path(path) {
        let content = content?;
        return Some(classify_md_with_bounds(content, bounds, markers));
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

fn classify_md_with_bounds(
    content: &str,
    bounds: Option<FrontmatterBounds>,
    markers: FrontmatterMarkers,
) -> DocumentKind {
    let bounds = bounds.or_else(|| frontmatter_bounds(content));
    let frontmatter = bounds.map(|b| &content[..b.body_start]);
    let drawing = if content.trim_start().starts_with('{') {
        // Raw Excalidraw JSON is shape-checked on the body itself.
        is_drawing_content_with_frontmatter(content, frontmatter)
    } else if frontmatter.is_some() {
        markers.contains(FrontmatterMarkers::EXCALIDRAW)
    } else {
        is_drawing_content_with_frontmatter(content, None)
    };
    if drawing {
        return DocumentKind::Drawing;
    }
    if markers.contains(FrontmatterMarkers::KANBAN)
        && is_kanban_content_with_bounds(content, bounds)
    {
        return DocumentKind::Kanban;
    }
    if markers.contains(FrontmatterMarkers::CALENDAR)
        && is_calendar_content_with_bounds(content, bounds)
    {
        return DocumentKind::Calendar;
    }
    DocumentKind::Markdown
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
    fn unindexed_md_has_no_leaf_kind() {
        assert_eq!(md("notes.md", None), None);
        assert_eq!(md("foo.excalidraw.md", None), None);
        assert_eq!(md("foo.drawing.md", None), None);
        assert_eq!(md("board.kanban.md", None), None);
        assert_eq!(md("events.calendar.md", None), None);
    }

    #[test]
    fn deterministic_non_md_extensions_keep_their_leaf_kind() {
        assert_eq!(md("board.canvas", None), Some(DocumentKind::Canvas));
        assert_eq!(md("sketch.excalidraw", None), Some(DocumentKind::Drawing));
        assert_eq!(md("board.kanban", None), Some(DocumentKind::Kanban));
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
    fn bounds_reuse_matches_full_classification() {
        let samples = [
            PLAIN_MD,
            KANBAN_MD,
            EXCALIDRAW_MD,
            RAW_DRAWING_JSON,
            "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n```\n",
            "---\ntitle: x\n---\n\nkanban-plugin: board\n",
        ];
        for content in samples {
            let bounds = frontmatter_bounds(content);
            let markers = bounds
                .map(|b| basalt_parser::frontmatter_markers(&content[b.open_end..b.close_start]))
                .unwrap_or_else(FrontmatterMarkers::empty);
            let path = Path::new("doc.md");
            assert_eq!(
                classify_document_with_bounds(path, Some(content), bounds, markers),
                classify_document(path, Some(content)),
                "bounds classification must match for {content:?}"
            );
        }
    }

    #[test]
    fn collected_markers_match_format_crate_rules_and_malformed_yaml_classifies_like_full_scan() {
        let kanban_body = "\n## To Do\n\n- [ ] Card\n";
        let calendar = "```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n```\n";
        let samples = [
            PLAIN_MD.to_string(),
            KANBAN_MD.to_string(),
            EXCALIDRAW_MD.to_string(),
            RAW_DRAWING_JSON.to_string(),
            format!("---\ncalendar-plugin: calendar\n---\n\n{calendar}"),
            "---\nkanban-plugin: board\n---\n\n## To Do\n".to_string(),
            "---\nkanban-plugin: list\n---\n\n## Archive\n".to_string(),
            "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n".to_string(),
            "---\ncalendar-plugin: board\n---\n\nNo block\n".to_string(),
            "---\ntldraw-file: true\n---\n\n```json\n{\"raw\":{\"records\":[]}}\n```\n".to_string(),
            // Malformed YAML with valid marker lines: classification must still
            // match a full frontmatter slice scan.
            format!("---\nbad: [unclosed\nkanban-plugin: board\n---\n{kanban_body}"),
            format!("---\nbad: [unclosed\ncalendar-plugin: calendar\n---\n\n{calendar}"),
            "---\nbad: [unclosed\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n"
                .to_string(),
            "---\nbad: [unclosed\n---\n\nplain body\n".to_string(),
        ];
        for content in &samples {
            let bounds = frontmatter_bounds(content);
            let markers = bounds
                .map(|b| basalt_parser::frontmatter_markers(&content[b.open_end..b.close_start]))
                .unwrap_or_else(FrontmatterMarkers::empty);
            if let Some(b) = bounds {
                let fm = &content[..b.body_start];
                assert_eq!(
                    markers.contains(FrontmatterMarkers::EXCALIDRAW),
                    basalt_drawing::frontmatter_has_excalidraw_marker(fm),
                    "excalidraw marker parity for {content:?}"
                );
                assert_eq!(
                    markers.contains(FrontmatterMarkers::KANBAN),
                    basalt_kanban::frontmatter_has_kanban_marker(fm),
                    "kanban marker parity for {content:?}"
                );
                assert_eq!(
                    markers.contains(FrontmatterMarkers::CALENDAR),
                    basalt_calendar::frontmatter_has_calendar_marker(fm),
                    "calendar marker parity for {content:?}"
                );
                let tldraw = fm.lines().any(|line| {
                    let line = line.trim();
                    line.strip_prefix("tldraw-file:")
                        .is_some_and(|value| value.trim() == "true")
                });
                assert_eq!(
                    markers.contains(FrontmatterMarkers::TLDRAW),
                    tldraw,
                    "tldraw marker parity for {content:?}"
                );
            }
            let path = Path::new("doc.md");
            assert_eq!(
                classify_document_with_bounds(path, Some(content), bounds, markers),
                classify_document(path, Some(content)),
                "marker classification must match full classification for {content:?}"
            );
        }
    }

    #[test]
    fn parser_extraction_markers_match_scan_for_all_four_formats() {
        use basalt_parser::extract_metadata_with_sink;
        use basalt_types::frontmatter::FrontmatterSink;

        struct NullSink;
        impl FrontmatterSink for NullSink {
            fn start(&mut self) {}
            fn abort(&mut self) {}
            fn finish(&mut self) {}
            fn begin_property(&mut self, _: &str) {}
            fn value_null(&mut self) {}
            fn value_checkbox(&mut self, _: bool) {}
            fn value_number(&mut self, _: f64) {}
            fn value_text(&mut self, _: &str) {}
            fn value_date(&mut self, _: &str) {}
            fn value_datetime(&mut self, _: &str) {}
            fn value_link(&mut self, _: &str, _: &str) {}
            fn begin_list(&mut self) {}
            fn end_list(&mut self) {}
        }

        let samples = [
            "---\nexcalidraw-plugin: parsed\n---\nbody",
            "---\nkanban-plugin: board\n---\nbody",
            "---\ncalendar-plugin: calendar\n---\nbody",
            "---\ntldraw-file: true\n---\nbody",
            "---\nbad: [unclosed\nkanban-plugin: board\ntldraw-file: true\n---\nbody",
            "---\ntitle: plain\n---\nbody",
            PLAIN_MD,
        ];
        for content in samples {
            let mut sink = NullSink;
            let extracted = extract_metadata_with_sink(content, &mut sink);
            let expected = match extracted.bounds {
                Some(b) => basalt_parser::frontmatter_markers(&content[b.open_end..b.close_start]),
                None => FrontmatterMarkers::empty(),
            };
            assert_eq!(extracted.markers, expected, "markers for {content:?}");
        }
    }

    #[test]
    fn non_document_paths_have_no_surface() {
        assert_eq!(md("photo.png", Some("binary")), None);
        assert_eq!(md("report.pdf", None), None);
        assert_eq!(md("data.json", Some("{}")), None);
        assert_eq!(md("team.ics", Some("BEGIN:VCALENDAR")), None);
    }
}
