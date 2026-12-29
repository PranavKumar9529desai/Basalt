//! Unified Text Extractor (`project(path, source) -> Extraction`, ADR-0127).
//!
//! Every searchable leaf type projects into verbatim `(SearchAnchor, String)`
//! units through this single seam, used identically by boot and watcher indexing.

use std::path::Path;

use basalt_types::{
    is_canvas_path, is_drawing_path, is_office_doc_path, is_pdf_path, DocumentKind, LeafType,
    SearchAnchor,
};

use crate::{extract, ExtractOutcome, SkipReason};

/// Input source for [`project`].
#[derive(Debug, Clone, Copy)]
pub enum Source<'a> {
    Text(&'a str),
    Bytes(&'a [u8]),
}

/// One verbatim text unit paired with its typed [`SearchAnchor`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextUnit {
    pub anchor: SearchAnchor,
    pub text: String,
}

/// Result of projecting a document into searchable units.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Extraction {
    pub kind: LeafType,
    pub units: Vec<TextUnit>,
    pub skip: Option<(SkipReason, String)>,
}

/// Project any supported built-in leaf into verbatim `(SearchAnchor, text)` units.
pub fn project(path: &Path, source: Source<'_>) -> Extraction {
    project_with_kind(path, source, None)
}

/// Project with a pre-classified [`DocumentKind`]. When `kind` is `Some`, the
/// body is not rescanned for drawing/kanban/calendar content markers; `None`
/// preserves the legacy path + marker sniffing used by [`project`].
pub fn project_with_kind(
    path: &Path,
    source: Source<'_>,
    kind: impl Into<Option<DocumentKind>>,
) -> Extraction {
    let kind = kind.into();
    if is_pdf_path(path) || is_office_doc_path(path) {
        let kind = if is_pdf_path(path) {
            LeafType::Pdf
        } else {
            LeafType::Office
        };
        let bytes = match source {
            Source::Bytes(b) => b,
            Source::Text(t) => t.as_bytes(),
        };
        return match extract(path, bytes) {
            ExtractOutcome::Extracted(doc) => {
                let mut units = Vec::new();
                for (page_idx, page_text) in doc.pages.into_iter().enumerate() {
                    let page = (page_idx + 1) as u32;
                    for (line_idx, line) in page_text.lines().enumerate() {
                        units.push(TextUnit {
                            anchor: SearchAnchor::Page {
                                page,
                                line: (line_idx + 1) as u32,
                            },
                            text: line.to_string(),
                        });
                    }
                }
                Extraction {
                    kind,
                    units,
                    skip: None,
                }
            }
            ExtractOutcome::Skipped { reason, detail } => Extraction {
                kind,
                units: Vec::new(),
                skip: Some((reason, detail)),
            },
            ExtractOutcome::Unsupported => Extraction {
                kind,
                units: Vec::new(),
                skip: None,
            },
        };
    }

    let text = match source {
        Source::Text(t) => t,
        Source::Bytes(b) => std::str::from_utf8(b).unwrap_or(""),
    };

    if is_canvas_path(path) || kind == Some(DocumentKind::Canvas) {
        let anchors = basalt_canvas::extract_text_with_anchors(text);
        let units = anchors
            .into_iter()
            .enumerate()
            .map(|(i, a)| TextUnit {
                anchor: match a.node_id {
                    Some(id) => SearchAnchor::Node { id: id.to_string() },
                    None => SearchAnchor::Edge {
                        id: format!("edge-{}", i + 1),
                    },
                },
                text: a.line,
            })
            .collect();
        return Extraction {
            kind: LeafType::Canvas,
            units,
            skip: None,
        };
    }

    let is_drawing = match kind {
        Some(kind) => kind == DocumentKind::Drawing,
        None => {
            is_drawing_path(path)
                || text.contains("excalidraw-plugin: parsed")
                || text.contains("tldraw-file: true")
        }
    };
    if is_drawing {
        let payload = basalt_drawing::parse_drawing_content(text);
        let units = payload
            .text_elements
            .into_iter()
            .enumerate()
            .map(|(i, el)| TextUnit {
                anchor: SearchAnchor::Element {
                    id: format!("el-{}", i + 1),
                },
                text: el,
            })
            .collect();
        return Extraction {
            kind: LeafType::Drawing,
            units,
            skip: None,
        };
    }

    let is_kanban = match kind {
        Some(kind) => kind == DocumentKind::Kanban,
        None => {
            path.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.ends_with(".kanban.md"))
                || text.contains("kanban-plugin: board")
        }
    };
    if is_kanban {
        if let Ok(board) = basalt_kanban::parse_kanban(text) {
            let mut units = Vec::new();
            for (lane_idx, lane) in board.lanes.iter().enumerate() {
                let lane_id = format!("lane-{}", lane_idx + 1);
                if !lane.title.is_empty() {
                    units.push(TextUnit {
                        anchor: SearchAnchor::Lane { id: lane_id },
                        text: lane.title.clone(),
                    });
                }
                for (entry_idx, entry) in lane.entries.iter().enumerate() {
                    if let basalt_kanban::LaneEntry::Card(card) = entry {
                        let card_id = format!("card-{}-{}", lane_idx + 1, entry_idx + 1);
                        units.push(TextUnit {
                            anchor: SearchAnchor::Card {
                                id: card_id.clone(),
                            },
                            text: card.title_raw.clone(),
                        });
                        for line in &card.lines {
                            units.push(TextUnit {
                                anchor: SearchAnchor::Card {
                                    id: card_id.clone(),
                                },
                                text: line.clone(),
                            });
                        }
                    }
                }
            }
            return Extraction {
                kind: LeafType::Kanban,
                units,
                skip: None,
            };
        }
    }

    // Default: Markdown / Calendar — verbatim source lines.
    let units = text
        .split('\n')
        .enumerate()
        .map(|(i, line)| TextUnit {
            anchor: SearchAnchor::Line {
                line: (i + 1) as u32,
            },
            text: line.strip_suffix('\r').unwrap_or(line).to_string(),
        })
        .collect();

    Extraction {
        kind: match kind {
            Some(DocumentKind::Calendar) => LeafType::Calendar,
            _ => LeafType::Markdown,
        },
        units,
        skip: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_markdown_lines_verbatim() {
        let res = project(
            Path::new("note.md"),
            Source::Text("# Heading\r\nBody line"),
        );
        assert_eq!(res.kind, LeafType::Markdown);
        assert_eq!(res.units.len(), 2);
        assert_eq!(res.units[0].anchor, SearchAnchor::Line { line: 1 });
        assert_eq!(res.units[0].text, "# Heading");
        assert_eq!(res.units[1].anchor, SearchAnchor::Line { line: 2 });
        assert_eq!(res.units[1].text, "Body line");
    }

    #[test]
    fn projects_canvas_with_node_anchors() {
        let json = r#"{"nodes":[{"id":"n1","type":"text","x":0,"y":0,"width":10,"height":10,"text":"Card A"}],"edges":[]}"#;
        let res = project(Path::new("board.canvas"), Source::Text(json));
        assert_eq!(res.kind, LeafType::Canvas);
        assert_eq!(res.units.len(), 1);
        assert_eq!(
            res.units[0].anchor,
            SearchAnchor::Node {
                id: "n1".to_string()
            }
        );
        assert_eq!(res.units[0].text, "Card A");
    }

    #[test]
    fn projects_preclassified_kind_without_rescanning_body_markers() {
        let text = "---\nkanban-plugin: board\n---\n\nplain body line\n";
        // Without a preclassified kind the body marker still wins.
        let sniffed = project(Path::new("note.md"), Source::Text(text));
        assert_eq!(sniffed.kind, LeafType::Kanban);
        // With Markdown supplied, the full-body marker scan is skipped and
        // the preclassified kind is honored verbatim.
        let classified = project_with_kind(
            Path::new("note.md"),
            Source::Text(text),
            Some(DocumentKind::Markdown),
        );
        assert_eq!(classified.kind, LeafType::Markdown);
        assert!(classified
            .units
            .iter()
            .any(|u| u.text.contains("plain body line")));
        let calendar = project_with_kind(
            Path::new("events.md"),
            Source::Text("calendar line\n"),
            Some(DocumentKind::Calendar),
        );
        assert_eq!(calendar.kind, LeafType::Calendar);
    }

    #[test]
    fn projects_kanban_with_lane_and_card_anchors() {
        let md = "---\nkanban-plugin: board\n---\n\n## Todo\n\n- [ ] Ship spec\n";
        let res = project(Path::new("tasks.kanban.md"), Source::Text(md));
        assert_eq!(res.kind, LeafType::Kanban);
        assert!(res
            .units
            .iter()
            .any(|u| matches!(u.anchor, SearchAnchor::Lane { .. }) && u.text == "Todo"));
        assert!(res
            .units
            .iter()
            .any(|u| matches!(u.anchor, SearchAnchor::Card { .. }) && u.text == "Ship spec"));
    }
}
