use std::borrow::Cow;
use std::collections::HashSet;
use std::sync::Arc;

use serde::Deserialize;

#[derive(Deserialize)]
struct CanvasProbe<'a> {
    #[serde(borrow)]
    nodes: Option<Vec<NodeProbe<'a>>>,
    #[serde(borrow)]
    edges: Option<Vec<EdgeProbe<'a>>>,
}

#[derive(Deserialize)]
struct NodeProbe<'a> {
    #[serde(borrow)]
    id: Option<Cow<'a, str>>,
    #[serde(borrow)]
    text: Option<Cow<'a, str>>,
    #[serde(borrow)]
    label: Option<Cow<'a, str>>,
    #[serde(borrow)]
    file: Option<Cow<'a, str>>,
    #[serde(borrow)]
    subpath: Option<Cow<'a, str>>,
    #[serde(borrow)]
    url: Option<Cow<'a, str>>,
    #[serde(default)]
    #[serde(rename = "isDeleted")]
    is_deleted: bool,
}

#[derive(Deserialize)]
struct EdgeProbe<'a> {
    #[serde(borrow)]
    label: Option<Cow<'a, str>>,
}

/// One flattened body line and the entity that produced it.
///
/// The search index stores the flattened body; `line` is the position a search
/// hit reports, and `node_id` is what a surface needs to reveal that hit. Both
/// sides share this one derivation, so a hit's line number addresses the same
/// node everywhere.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CanvasTextAnchor {
    pub line: String,
    /// Owning node. `None` for edge labels, which have no card to reveal.
    /// Shared so a card with many lines allocates its id once, not per line.
    pub node_id: Option<Arc<str>>,
}

fn push_line(
    out: &mut Vec<CanvasTextAnchor>,
    seen: &mut HashSet<String>,
    raw: &str,
    node_id: &Option<Arc<str>>,
) {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return;
    }
    // First occurrence wins: a duplicate keeps the node that introduced it.
    let owned = trimmed.to_string();
    if seen.insert(owned.clone()) {
        out.push(CanvasTextAnchor {
            line: owned,
            node_id: node_id.clone(),
        });
    }
}

/// Extract active node/edge text together with the node each line belongs to.
///
/// Collects `TextNode.text`, `GroupNode.label`, `FileNode.file`/`subpath`,
/// `LinkNode.url`, and `CanvasEdge.label`, in that order per node. Deleted nodes
/// are skipped. Deduplicates identical lines, keeping the first occurrence.
pub fn extract_text_with_anchors(data_json: &str) -> Vec<CanvasTextAnchor> {
    let Ok(probe) = serde_json::from_str::<CanvasProbe>(data_json) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    let mut seen = HashSet::new();

    if let Some(nodes) = probe.nodes {
        for node in nodes {
            if node.is_deleted {
                continue;
            }
            let id: Option<Arc<str>> = node.id.as_deref().map(Arc::from);

            if let Some(text) = node.text {
                for line in text.lines() {
                    push_line(&mut out, &mut seen, line, &id);
                }
            }
            if let Some(label) = node.label {
                push_line(&mut out, &mut seen, &label, &id);
            }
            if let Some(file) = node.file {
                push_line(&mut out, &mut seen, &file, &id);
            }
            if let Some(subpath) = node.subpath {
                push_line(&mut out, &mut seen, &subpath, &id);
            }
            if let Some(url) = node.url {
                push_line(&mut out, &mut seen, &url, &id);
            }
        }
    }

    if let Some(edges) = probe.edges {
        for edge in edges {
            if let Some(label) = edge.label {
                push_line(&mut out, &mut seen, &label, &None);
            }
        }
    }

    out
}

/// Extract non-empty text from active nodes and edges in a JSON Canvas v1.0 payload.
///
/// The flattened body the search index stores. See [`extract_text_with_anchors`]
/// for the same list paired with the node each line came from.
pub fn extract_text_from_json(data_json: &str) -> Vec<String> {
    extract_text_with_anchors(data_json)
        .into_iter()
        .map(|anchor| anchor.line)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_text_from_text_nodes() {
        let json = r#"{
            "nodes": [
                {"id": "1", "type": "text", "x": 0, "y": 0, "width": 100, "height": 100, "text": "Hello\nWorld"},
                {"id": "2", "type": "text", "x": 200, "y": 0, "width": 100, "height": 100, "text": "Another card"}
            ],
            "edges": []
        }"#;
        let texts = extract_text_from_json(json);
        assert_eq!(texts, vec!["Hello", "World", "Another card"]);
    }

    #[test]
    fn extracts_group_labels() {
        let json = r#"{
            "nodes": [
                {"id": "1", "type": "group", "x": 0, "y": 0, "width": 300, "height": 200, "label": "Project Alpha"}
            ],
            "edges": []
        }"#;
        let texts = extract_text_from_json(json);
        assert_eq!(texts, vec!["Project Alpha"]);
    }

    #[test]
    fn extracts_edge_labels() {
        let json = r#"{
            "nodes": [
                {"id": "1", "type": "text", "x": 0, "y": 0, "width": 100, "height": 100, "text": "A"},
                {"id": "2", "type": "text", "x": 200, "y": 0, "width": 100, "height": 100, "text": "B"}
            ],
            "edges": [
                {"id": "e1", "fromNode": "1", "toNode": "2", "label": "leads to"}
            ]
        }"#;
        let texts = extract_text_from_json(json);
        assert_eq!(texts, vec!["A", "B", "leads to"]);
    }

    #[test]
    fn skips_deleted_nodes() {
        let json = r#"{
            "nodes": [
                {"id": "1", "type": "text", "x": 0, "y": 0, "width": 100, "height": 100, "text": "Visible"},
                {"id": "2", "type": "text", "x": 200, "y": 0, "width": 100, "height": 100, "text": "Hidden", "isDeleted": true}
            ],
            "edges": []
        }"#;
        let texts = extract_text_from_json(json);
        assert_eq!(texts, vec!["Visible"]);
    }

    #[test]
    fn handles_malformed_json() {
        assert!(extract_text_from_json("not json").is_empty());
    }

    #[test]
    fn handles_empty_canvas() {
        let json = r#"{}"#;
        assert!(extract_text_from_json(json).is_empty());

        let json = r#"{"nodes": [], "edges": []}"#;
        assert!(extract_text_from_json(json).is_empty());
    }

    #[test]
    fn deduplicates_identical_lines() {
        let json = r#"{
            "nodes": [
                {"id": "1", "type": "text", "x": 0, "y": 0, "width": 100, "height": 100, "text": "Same"},
                {"id": "2", "type": "text", "x": 200, "y": 0, "width": 100, "height": 100, "text": "Same"},
                {"id": "3", "type": "group", "x": 0, "y": 200, "width": 100, "height": 100, "label": "Same"}
            ],
            "edges": []
        }"#;
        let texts = extract_text_from_json(json);
        assert_eq!(texts, vec!["Same"]);
    }

    #[test]
    fn anchors_each_line_to_its_node() {
        let json = r#"{
            "nodes": [
                {"id": "n1", "type": "text", "x": 0, "y": 0, "width": 100, "height": 100, "text": "Signup\nLog in"},
                {"id": "n2", "type": "file", "x": 200, "y": 0, "width": 100, "height": 100, "file": "Notes/Roadmap.md"}
            ],
            "edges": [
                {"id": "e1", "fromNode": "n1", "toNode": "n2", "label": "leads to"}
            ]
        }"#;
        let anchors = extract_text_with_anchors(json);
        assert_eq!(
            anchors,
            vec![
                CanvasTextAnchor {
                    line: "Signup".into(),
                    node_id: Some("n1".into())
                },
                CanvasTextAnchor {
                    line: "Log in".into(),
                    node_id: Some("n1".into())
                },
                CanvasTextAnchor {
                    line: "Notes/Roadmap.md".into(),
                    node_id: Some("n2".into())
                },
                CanvasTextAnchor {
                    line: "leads to".into(),
                    node_id: None
                },
            ]
        );
    }

    #[test]
    fn duplicate_lines_anchor_to_the_first_node() {
        let json = r#"{
            "nodes": [
                {"id": "a", "type": "text", "x": 0, "y": 0, "width": 10, "height": 10, "text": "Same"},
                {"id": "b", "type": "text", "x": 0, "y": 0, "width": 10, "height": 10, "text": "Same"}
            ],
            "edges": []
        }"#;
        let anchors = extract_text_with_anchors(json);
        assert_eq!(anchors.len(), 1);
        assert_eq!(anchors[0].node_id.as_deref(), Some("a"));
        // The body the index stores stays identical to the anchor list's lines.
        assert_eq!(extract_text_from_json(json), vec!["Same".to_string()]);
    }

    #[test]
    fn extracts_file_and_link_nodes() {
        let json = r##"{
            "nodes": [
                {"id": "1", "type": "file", "x": 0, "y": 0, "width": 200, "height": 200, "file": "Notes/Roadmap.md", "subpath": "#Q1"},
                {"id": "2", "type": "link", "x": 300, "y": 0, "width": 200, "height": 100, "url": "https://example.com/spec"}
            ],
            "edges": []
        }"##;
        let texts = extract_text_from_json(json);
        assert_eq!(
            texts,
            vec!["Notes/Roadmap.md", "#Q1", "https://example.com/spec"]
        );
    }
}
