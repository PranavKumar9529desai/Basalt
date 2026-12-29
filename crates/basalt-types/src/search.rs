use serde::{Deserialize, Serialize};

use crate::DocumentKind;

/// Open leaf classification for search indexing, extraction, and reveal targets.
/// Unlike [`DocumentKind`], this includes `Pdf`, `Office`, and plugin-defined `Custom` leaves.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, ts_rs::TS)]
#[serde(tag = "kind", content = "id", rename_all = "camelCase")]
pub enum LeafType {
    Markdown,
    Drawing,
    Canvas,
    Kanban,
    Calendar,
    Pdf,
    Office,
    Custom(String),
}

impl From<DocumentKind> for LeafType {
    fn from(kind: DocumentKind) -> Self {
        match kind {
            DocumentKind::Markdown => Self::Markdown,
            DocumentKind::Drawing => Self::Drawing,
            DocumentKind::Canvas => Self::Canvas,
            DocumentKind::Kanban => Self::Kanban,
            DocumentKind::Calendar => Self::Calendar,
        }
    }
}

/// Typed, leaf-native address of a search hit (ADR-0127).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SearchAnchor {
    Title,
    Property { key: String },
    Line { line: u32 },
    Page { page: u32, line: u32 },
    Node { id: String },
    Edge { id: String },
    Element { id: String },
    Card { id: String },
    Lane { id: String },
    Custom { leaf: Box<String>, id: Box<String> },
}

/// A highlighted range within a line's text.
/// `start`/`end` are **UTF-16 code-unit offsets** into `LineMatch::text`,
/// matching JavaScript `String.prototype.slice` and CodeMirror positions.
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
pub struct Highlight {
    pub start: usize,
    pub end: usize,
}

/// One line of context shown around a match in the preview pane.
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct ContextLine {
    /// 1-based line number within the source file.
    pub line_number: usize,
    /// Full text of the line.
    pub text: String,
}

/// A single line that contains one or more query-term matches.
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct LineMatch {
    /// 1-based line number within the source file.
    pub line_number: usize,
    /// Full text of the matched line.
    pub text: String,
    /// Character ranges within `text` that match the query terms.
    pub highlights: Vec<Highlight>,
    /// Up to N lines preceding the match, closest first.
    pub context_before: Vec<ContextLine>,
    /// Up to N lines following the match, closest first.
    pub context_after: Vec<ContextLine>,
    /// Enclosing markdown section heading if any (e.g. "The Restaurant Analogy").
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heading: Option<String>,
    /// Typed, leaf-native address of this hit (ADR-0127).
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor: Option<SearchAnchor>,
}

/// One file with at least one matching line (LazyVim-style grep grouping).
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct FileMatch {
    /// Canonical vault-relative path using forward slashes.
    pub path: String,
    /// Filename stem (e.g. `"borrow-checker"` from `rust/borrow-checker.md`).
    pub title: String,
    /// Document kind (markdown, canvas, drawing, kanban, calendar), or `None`
    /// for non-document files such as PDFs and images.
    #[serde(default)]
    pub leaf_kind: Option<DocumentKind>,
    /// BM25 relevance score (higher = better).
    pub score: f32,
    /// Matching lines, in document order.
    pub matches: Vec<LineMatch>,
}
/// Query-time search flags from the search bar toggles (`Aa`, whole-word,
/// regex). All default off: prefix + typo-tolerant + case-insensitive.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SearchOptions {
    /// Exact-term match instead of prefix + typo-tolerant fuzzy.
    #[serde(default)]
    pub whole_word: bool,
    /// Match exact case (post-filtered on the stored body — the index itself
    /// is lowercased, so this narrows rather than re-queries).
    #[serde(default)]
    pub case_sensitive: bool,
    /// Treat the whole query as one regex (tantivy `RegexQuery` per field).
    #[serde(default)]
    pub regex: bool,
}
/// Top-level result of `search_content`.
///
/// `total_hits` is the total number of matching documents, returned instantly by
/// tantivy's `Count` collector (independent of vault size). `files` is the subset
/// returned for display (top `limit`).
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SearchContentResult {
    /// Total number of matching documents (instant, from the `Count` collector).
    pub total_hits: u32,
    /// Files returned for display, in relevance order.
    pub files: Vec<FileMatch>,
}

/// One result from `search_files` (nucleo fuzzy file switcher).
#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct FileResult {
    /// Canonical vault-relative path using forward slashes.
    pub path: String,
    /// Filename stem (e.g. `"borrow-checker"` from `rust/borrow-checker.md`).
    pub title: String,
    /// Nucleo alignment score (higher = better match).
    pub score: u32,
    /// Optimal Smith-Waterman alignment positions (nucleo `Pattern::indices`,
    /// sorted + deduped) as UTF-8 byte offsets into `title`. Empty for empty
    /// queries (unranked rows). Drives exact hit highlighting.
    #[serde(default)]
    pub indices: Vec<u32>,
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_search_content_result_serializes_camel_case() {
        let result = SearchContentResult {
            total_hits: 42,
            files: vec![],
        };
        let json = serde_json::to_string(&result).expect("json serialize");
        assert!(json.contains("\"totalHits\":42"));
        assert!(!json.contains("total_hits"));
    }

    #[test]
    fn test_file_match_serializes_camel_case() {
        let match_item = FileMatch {
            path: "notes/diagram.excalidraw".to_string(),
            title: "diagram".to_string(),
            leaf_kind: Some(DocumentKind::Drawing),
            score: 1.5,
            matches: vec![],
        };
        let json = serde_json::to_string(&match_item).expect("json serialize");
        assert!(json.contains("\"leafKind\":\"drawing\""));
        assert!(!json.contains("leaf_kind"));
    }

    #[test]
    fn search_anchor_stays_within_compact_budget() {
        assert!(
            std::mem::size_of::<SearchAnchor>() <= 32,
            "SearchAnchor is {} bytes",
            std::mem::size_of::<SearchAnchor>()
        );
    }

    #[test]
    fn custom_search_anchor_keeps_wire_shape() {
        let anchor = SearchAnchor::Custom {
            leaf: Box::new("plugin".to_string()),
            id: Box::new("item-1".to_string()),
        };
        assert_eq!(
            serde_json::to_string(&anchor).unwrap(),
            r#"{"kind":"custom","leaf":"plugin","id":"item-1"}"#
        );
        let line = SearchAnchor::Line { line: 7 };
        assert_eq!(
            serde_json::to_string(&line).unwrap(),
            r#"{"kind":"line","line":7}"#
        );
    }
}
