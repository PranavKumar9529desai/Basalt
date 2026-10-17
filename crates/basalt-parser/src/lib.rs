pub mod frontmatter;
pub mod link_rewrite;
pub mod markdown_links;
pub mod metadata;
pub mod query;
pub mod sections;
pub mod task_scan;
pub mod utf16;

pub use sections::{extract_sections, SectionSlice};
pub use frontmatter::parse_frontmatter;
pub use link_rewrite::{
    normalize_target, rewrite_wikilinks, rewrite_wikilinks_path, scan_wikilinks, NoteRename,
    PathRename, WikilinkSpec,
};
pub use markdown_links::{markdown_note_target, scan_markdown_link, MarkdownLinkSpec};
pub use metadata::extract_metadata;
pub use query::{parse_query, ParseError};
pub use utf16::{SpanCursor, TextDocument};
