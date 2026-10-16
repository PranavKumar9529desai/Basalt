use std::collections::HashSet;

use serde_json::Value;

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
    let Ok(val) = serde_json::from_str::<Value>(data_json) else {
        return Vec::new();
    };

    let mut result = Vec::new();
    let mut seen = HashSet::new();

    // Extract from nodes
    if let Some(nodes) = val.get("nodes").and_then(|n| n.as_array()) {
        for node in nodes {
            // Skip deleted nodes if the field exists
            let is_deleted = node
                .get("isDeleted")
                .and_then(|d| d.as_bool())
                .unwrap_or(false);
            if is_deleted {
                continue;
            }

            // TextNode.text
            if let Some(text) = node.get("text").and_then(|t| t.as_str()) {
                for line in text.lines() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                        result.push(trimmed.to_string());
                    }
                }
            }

            // GroupNode.label
            if let Some(label) = node.get("label").and_then(|l| l.as_str()) {
                let trimmed = label.trim();
                if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                    result.push(trimmed.to_string());
                }
            }

            // FileNode.file and optional subpath
            if let Some(file) = node.get("file").and_then(|f| f.as_str()) {
                let trimmed = file.trim();
                if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                    result.push(trimmed.to_string());
                }
            }
            if let Some(subpath) = node.get("subpath").and_then(|s| s.as_str()) {
                let trimmed = subpath.trim();
                if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                    result.push(trimmed.to_string());
                }
            }

            // LinkNode.url
            if let Some(url) = node.get("url").and_then(|u| u.as_str()) {
                let trimmed = url.trim();
                if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                    result.push(trimmed.to_string());
                }
            }
        }
    }

    // Extract from edges
    if let Some(edges) = val.get("edges").and_then(|e| e.as_array()) {
        for edge in edges {
            if let Some(label) = edge.get("label").and_then(|l| l.as_str()) {
                let trimmed = label.trim();
                if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                    result.push(trimmed.to_string());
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
