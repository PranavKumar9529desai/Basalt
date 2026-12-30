mod flat_frontmatter;
pub mod frontmatter;
pub(crate) mod inline_text;
pub mod link_rewrite;
pub mod markdown_links;
pub mod metadata;
pub mod query;
pub mod subpath;
pub mod task_scan;
mod utf16;

pub use frontmatter::{frontmatter_markers, parse_frontmatter};
pub use link_rewrite::{
    rewrite_markdown_links, rewrite_wikilinks, rewrite_wikilinks_path, scan_wikilinks, NoteRename,
    PathRename, WikilinkSpec,
};
pub use markdown_links::{markdown_note_target, scan_markdown_link, MarkdownLinkSpec};
pub use metadata::{
    canonical_inline_key, extract_metadata, extract_metadata_with_frontmatter,
    extract_metadata_with_frontmatter_bounds, extract_metadata_with_sink, locate_inline_fields,
    InlineFieldForm, InlineFieldMatch, MetadataExtraction,
};
pub use query::{parse_query, ParseError};
pub use subpath::{
    heading_link_text, line_of_offset, normalize_heading, resolve_subpath, scan_document_items,
    scan_outline, subpath_components, subpath_text, DocumentItem, NoteOutline, OutlineHeading,
    SubpathKind, SubpathMatch,
};
pub use task_scan::{recognize_task_line, TaskCheckbox};
pub use utf16::SpanCursor;
