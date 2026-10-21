use std::borrow::Cow;
use std::collections::HashSet;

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

/// Extract non-empty text from active nodes and edges in a JSON Canvas v1.0 payload.
///
/// Collects:
/// - `TextNode.text` — the main text content of text cards
/// - `GroupNode.label` — optional label for group/frame nodes
/// - `CanvasEdge.label` — optional label on edges
///
/// Deleted nodes are skipped (future-proofing for potential spec extension).
/// Deduplicates identical lines while preserving order of first appearance.
pub fn extract_text_from_json(data_json: &str) -> Vec<String> {
    let Ok(probe) = serde_json::from_str::<CanvasProbe>(data_json) else {
        return Vec::new();
    };

    let mut result = Vec::new();
    let mut seen = HashSet::new();

    // Extract from nodes
    if let Some(nodes) = probe.nodes {
        for node in nodes {
            if node.is_deleted {
                continue;
            }

            // TextNode.text
            if let Some(text) = node.text {
                for line in text.lines() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() && !seen.contains(trimmed) {
                        let s = trimmed.to_string();
                        seen.insert(s.clone());
                        result.push(s);
                    }
                }
            }

            // GroupNode.label
            if let Some(label) = node.label {
                let trimmed = label.trim();
                if !trimmed.is_empty() && !seen.contains(trimmed) {
                    let s = trimmed.to_string();
                    seen.insert(s.clone());
                    result.push(s);
                }
            }

            // FileNode.file and optional subpath
            if let Some(file) = node.file {
                let trimmed = file.trim();
                if !trimmed.is_empty() && !seen.contains(trimmed) {
                    let s = trimmed.to_string();
                    seen.insert(s.clone());
                    result.push(s);
                }
            }
            if let Some(subpath) = node.subpath {
                let trimmed = subpath.trim();
                if !trimmed.is_empty() && !seen.contains(trimmed) {
                    let s = trimmed.to_string();
                    seen.insert(s.clone());
                    result.push(s);
                }
            }

            // LinkNode.url
            if let Some(url) = node.url {
                let trimmed = url.trim();
                if !trimmed.is_empty() && !seen.contains(trimmed) {
                    let s = trimmed.to_string();
                    seen.insert(s.clone());
                    result.push(s);
                }
            }
        }
    }

    // Extract from edges
    if let Some(edges) = probe.edges {
        for edge in edges {
            if let Some(label) = edge.label {
                let trimmed = label.trim();
                if !trimmed.is_empty() && !seen.contains(trimmed) {
                    let s = trimmed.to_string();
                    seen.insert(s.clone());
                    result.push(s);
                }
            }
        }
    }

    result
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
