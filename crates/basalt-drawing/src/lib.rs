//! Drawing file format — parse and serialize `.excalidraw.md` and raw
//! `.excalidraw` files in the Obsidian Excalidraw plugin's shell.
//!
//! Implements:
//! - **Obsidian Excalidraw plugin** (`.excalidraw.md`): `# Excalidraw Data`
//!   with a `## Drawing` scene block — plain `json` or LZString
//!   `compressed-json`. Basalt always writes plain `json`.
//! - **Raw Excalidraw JSON** (`.excalidraw`): direct JSON scene file.
//!
//! The crate is self-contained: no host runtime, no business state.

pub mod obsidian;
pub mod payload;
pub mod text;

pub use obsidian::create_drawing_file;
pub use obsidian::serialize_obsidian_markdown;
pub use payload::{DrawingPayload, EMPTY_DRAWING_JSON};
pub use text::extract_text_elements_from_json;

use basalt_types::parse_frontmatter_timestamps;

/// Parse a drawing file's string content (Obsidian Excalidraw plugin shell
/// `.excalidraw.md`, or raw `.excalidraw` JSON).
pub fn parse_drawing_content(content: &str) -> DrawingPayload {
    let trimmed_start = content.trim_start();
    if trimmed_start.starts_with('{') {
        // Pure Excalidraw JSON file (.excalidraw)
        let text_elements = extract_text_elements_from_json(content);
        return DrawingPayload {
            data_json: content.to_string(),
            text_elements,
            raw_markdown: content.to_string(),
            created: None,
            updated: None,
        };
    }

    let (created, updated, _) = parse_frontmatter_timestamps(content);

    // Obsidian Excalidraw plugin hybrid (`.excalidraw.md`): `# Excalidraw Data` +
    // fenced `## Drawing` scene block (plain or LZString-compressed).
    if obsidian::is_obsidian_excalidraw_format(content) {
        let parsed = obsidian::parse_obsidian_excalidraw(content);
        let data_json = parsed
            .data_json
            .unwrap_or_else(|| EMPTY_DRAWING_JSON.to_string());
        let mut text_elements = parsed.text_elements;
        let json_elements = extract_text_elements_from_json(&data_json);
        let mut seen: std::collections::HashSet<String> = text_elements.iter().cloned().collect();
        for el in json_elements {
            if seen.insert(el.clone()) {
                text_elements.push(el);
            }
        }
        return DrawingPayload {
            data_json,
            text_elements,
            raw_markdown: content.to_string(),
            created,
            updated,
        };
    }

    DrawingPayload {
        data_json: EMPTY_DRAWING_JSON.to_string(),
        text_elements: Vec::new(),
        raw_markdown: content.to_string(),
        created,
        updated,
    }
}

/// True when `content` is a drawing by any of the supported surfaces:
/// - Obsidian Excalidraw plugin shell (marker, `# Excalidraw Data`, or a
///   compressed scene block)
/// - raw Excalidraw JSON (`{...}`)
///
/// This is the **classification authority** used by the command layer: the
/// extension remains a fast path, the marker is the judge (a drawing renamed
/// to `carfleet.md` still carries `excalidraw-plugin: parsed` inside).
pub fn is_drawing_content(content: &str) -> bool {
    let trimmed = content.trim_start();
    if trimmed.starts_with('{') {
        return serde_json::from_str::<serde_json::Value>(trimmed).is_ok()
            && trimmed.contains("\"elements\"");
    }
    obsidian::is_obsidian_excalidraw_format(content)
}

/// True when a frontmatter slice carries the Obsidian Excalidraw plugin
/// marker. Borrows the slice — no heap copy and no full-body scan.
pub fn frontmatter_has_excalidraw_marker(frontmatter: &str) -> bool {
    frontmatter.lines().any(|line| {
        let line = line.trim();
        line.strip_prefix("excalidraw-plugin:")
            .is_some_and(|value| value.trim() == "parsed")
    })
}

/// Fast classification reusing the caller's frontmatter-bounds pass:
/// - raw `.md` JSON scene (`{...}`) still classifies by JSON shape;
/// - frontmatter marker decides Obsidian-shell drawings;
/// - when no frontmatter exists, fall back to the content markers (no-frontmatter
///   Obsidian shells) so behavior is preserved.
pub fn is_drawing_content_with_frontmatter(content: &str, frontmatter: Option<&str>) -> bool {
    let trimmed = content.trim_start();
    if trimmed.starts_with('{') {
        return serde_json::from_str::<serde_json::Value>(trimmed).is_ok()
            && trimmed.contains("\"elements\"");
    }
    match frontmatter {
        Some(frontmatter) => frontmatter_has_excalidraw_marker(frontmatter),
        None => obsidian::is_obsidian_excalidraw_format(content),
    }
}

/// Serialize a scene into the Obsidian Excalidraw shell, choosing the writer
/// by what exists on disk:
/// - no existing file → a brand-new shell file ([create_drawing_file])
/// - existing Obsidian-shell file → surgical in-place update
///   ([serialize_obsidian_markdown]: only the `## Drawing` block changes)
pub fn serialize_drawing_content(data_json: &str, existing_markdown: Option<&str>) -> String {
    match existing_markdown {
        None => obsidian::create_drawing_file(data_json),
        Some(existing) if obsidian::is_obsidian_excalidraw_format(existing) => {
            obsidian::serialize_obsidian_markdown(data_json, existing)
        }
        Some(_) => obsidian::create_drawing_file(data_json),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_text_elements() {
        let json = r#"{
            "type": "excalidraw",
            "version": 2,
            "elements": [
                {"type": "rectangle", "id": "1", "isDeleted": false},
                {"type": "text", "id": "2", "text": "[[System Architecture]]", "isDeleted": false},
                {"type": "text", "id": "3", "text": "Load Balancer\nWorker Pool", "isDeleted": false},
                {"type": "text", "id": "4", "text": "Old Deleted Text", "isDeleted": true}
            ]
        }"#;

        let texts = extract_text_elements_from_json(json);
        assert_eq!(
            texts,
            vec![
                "[[System Architecture]]".to_string(),
                "Load Balancer".to_string(),
                "Worker Pool".to_string()
            ]
        );
    }

    #[test]
    fn test_round_trip_create_parse_shell() {
        let json = r##"{"type":"excalidraw","version":2,"source":"basalt","elements":[{"type":"text","id":"t1","text":"[[Node]]","isDeleted":false}],"appState":{"viewBackgroundColor":"transparent"},"files":{}}"##;

        let serialized = create_drawing_file(json);
        assert!(serialized.contains("excalidraw-plugin: parsed"));
        assert!(serialized.contains("tags: [excalidraw]"));
        assert!(serialized.contains("basalt:"));
        assert!(serialized.contains("# Excalidraw Data"));
        assert!(serialized.contains("## Text Elements"));
        assert!(serialized.contains("[[Node]] ^t1"));
        assert!(serialized.contains("## Drawing"));
        assert!(serialized.contains("```json"));

        let parsed = parse_drawing_content(&serialized);
        assert_eq!(parsed.data_json.trim(), json.trim());
        assert_eq!(parsed.text_elements, vec!["[[Node]]".to_string()]);
        assert!(parsed.created.is_some());
        assert!(parsed.updated.is_some());
    }

    #[test]
    fn test_missing_file_creates_fresh_shell() {
        let json = r##"{"type":"excalidraw","version":2,"elements":[],"appState":{},"files":{}}"##;
        let out = serialize_drawing_content(json, None);
        assert!(out.starts_with("---\nexcalidraw-plugin: parsed\n"));
        assert!(out.contains("## Drawing\n```json\n"));
    }

    #[test]
    fn test_is_drawing_content_classification() {
        // Marker is the authority: renamed drawings classify as drawings.
        let renamed = "---\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n---\n# Excalidraw Data\n## Drawing\n";
        assert!(is_drawing_content(renamed));
        // Plain markdown is not a drawing, even with a Drawing-ish heading.
        let note = "## Drawing\n```json\n{\"x\":1}\n```\n";
        assert!(!is_drawing_content(note));
        // Raw Excalidraw JSON classifies via shape.
        assert!(is_drawing_content(
            "{\"type\":\"excalidraw\",\"version\":2,\"elements\":[]}"
        ));
        // An ordinary JSON blob is not an Excalidraw scene.
        assert!(!is_drawing_content("{\"a\":1}"));
    }

    #[test]
    fn test_raw_excalidraw_json_parsing() {
        let json = r#"{"type":"excalidraw","version":2,"elements":[{"type":"text","text":"Hello World","isDeleted":false}]}"#;
        let parsed = parse_drawing_content(json);
        assert_eq!(parsed.data_json, json);
        assert_eq!(parsed.text_elements, vec!["Hello World".to_string()]);
    }

    #[test]
    fn test_hybrid_drawing_merges_markdown_and_json_text_elements() {
        let md = "\
---
excalidraw-plugin: parsed
---
# Excalidraw Data
## Text Elements
From Markdown ^abc
## Drawing
```json
{\"type\":\"excalidraw\",\"elements\":[{\"type\":\"text\",\"text\":\"From JSON\",\"isDeleted\":false},{\"type\":\"text\",\"text\":\"From Markdown\",\"isDeleted\":false}]}
```
";
        let parsed = parse_drawing_content(md);
        assert_eq!(
            parsed.text_elements,
            vec!["From Markdown".to_string(), "From JSON".to_string()]
        );
    }
}
