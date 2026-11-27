use serde::{Deserialize, Serialize};

/// Structured payload returned by [`parse_drawing_content`].
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ts_rs::TS)]
pub struct DrawingPayload {
    /// Raw JSON scene string — either the hybrid file's embedded scene or the
    /// direct `.excalidraw` JSON (decompressed when the source was compressed).
    pub data_json: String,
    /// Extracted plain-text lines from the drawing elements for markdown search/graph indexing.
    pub text_elements: Vec<String>,
    /// Full raw markdown content of the file.
    pub raw_markdown: String,
    /// ISO-8601 created timestamp from frontmatter if present.
    pub created: Option<String>,
    /// ISO-8601 updated timestamp from frontmatter if present.
    pub updated: Option<String>,
}

/// Fallback empty Excalidraw scene JSON. The canvas is transparent so the
/// editor surface colour shows through (see apps/desktop renderer drawing lib/scene.ts).
pub const EMPTY_DRAWING_JSON: &str = r##"{"type":"excalidraw","version":2,"source":"basalt","elements":[],"appState":{"viewBackgroundColor":"transparent","gridSize":20},"files":{}}"##;
