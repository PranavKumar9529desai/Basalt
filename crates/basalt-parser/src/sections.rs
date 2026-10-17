//! Section extraction for hierarchical search indexing and document chunking.
//!
//! Slices a Markdown document into heading-bounded sections, maintaining the
//! document's heading hierarchy stack (`H1 › H2 › H3`) and computing exact 1-based
//! line bounds for deep-linking.

use crate::frontmatter::frontmatter_body_offset;
use crate::metadata::extract_metadata;

/// A sliced section within a Markdown document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SectionSlice<'a> {
    /// Heading text of this section (`None` for preambles / notes without headings).
    pub heading: Option<String>,
    /// Heading level (1 for H1, 2 for H2, 3 for H3, etc., or `None`).
    pub heading_level: Option<u8>,
    /// Breadcrumb hierarchy path from root to this section (e.g. `["Architecture", "The Restaurant Analogy"]`).
    pub hierarchy: Vec<String>,
    /// Zero-copy text slice of the content in this section.
    pub content: &'a str,
    /// 1-based line number in the source file where this section begins.
    pub start_line: u32,
    /// 1-based line number in the source file where this section ends.
    pub end_line: u32,
}

/// Extract all heading-bounded sections from a Markdown document.
///
/// Handles:
/// - Preambles (introductory text before the first heading)
/// - Notes with no headings (emitted as a single headless section)
/// - Nested heading hierarchy tracking (`H1 › H2 › H3`)
/// - Zero-copy string slicing over the input buffer
pub fn extract_sections<'a>(input: &'a str) -> Vec<SectionSlice<'a>> {
    let body_offset = frontmatter_body_offset(input);
    let bytes = input.as_bytes();

    let meta = extract_metadata(input);
    let headings = &meta.headings;

    if headings.is_empty() {
        let body_str = if body_offset < input.len() {
            &input[body_offset..]
        } else {
            ""
        };
        if body_str.trim().is_empty() {
            return Vec::new();
        }

        let start_line = if body_offset == 0 {
            1
        } else {
            memchr::memchr_iter(b'\n', &bytes[..body_offset]).count() as u32 + 1
        };
        let end_line = start_line + memchr::memchr_iter(b'\n', body_str.as_bytes()).count() as u32;

        return vec![SectionSlice {
            heading: None,
            heading_level: None,
            hierarchy: Vec::new(),
            content: body_str,
            start_line,
            end_line,
        }];
    }

    let mut sections = Vec::with_capacity(headings.len() + 1);

    // 1. Preamble: text between frontmatter and the first heading (if non-empty)
    let first_heading_start = headings[0].2.start;
    if first_heading_start > body_offset {
        let preamble_content = &input[body_offset..first_heading_start];
        if !preamble_content.trim().is_empty() {
            let start_line = if body_offset == 0 {
                1
            } else {
                memchr::memchr_iter(b'\n', &bytes[..body_offset]).count() as u32 + 1
            };
            let end_line = start_line
                + memchr::memchr_iter(b'\n', preamble_content.as_bytes()).count() as u32;

            sections.push(SectionSlice {
                heading: None,
                heading_level: None,
                hierarchy: Vec::new(),
                content: preamble_content,
                start_line,
                end_line,
            });
        }
    }

    // 2. Sections for each heading
    let mut hierarchy_stack: Vec<(u8, String)> = Vec::new();

    for (i, (level, title, span)) in headings.iter().enumerate() {
        let section_start = span.start;
        let section_end = if i + 1 < headings.len() {
            headings[i + 1].2.start
        } else {
            input.len()
        };

        // Maintain hierarchy stack: pop any headings at or below the current level
        while let Some((last_level, _)) = hierarchy_stack.last() {
            if *last_level >= *level {
                hierarchy_stack.pop();
            } else {
                break;
            }
        }
        hierarchy_stack.push((*level, title.clone()));

        let hierarchy: Vec<String> = hierarchy_stack.iter().map(|(_, t)| t.clone()).collect();
        let content = &input[section_start..section_end];

        let start_line = memchr::memchr_iter(b'\n', &bytes[..section_start]).count() as u32 + 1;
        let line_count = memchr::memchr_iter(b'\n', content.as_bytes()).count() as u32;
        let end_line = start_line + line_count;

        sections.push(SectionSlice {
            heading: Some(title.clone()),
            heading_level: Some(*level),
            hierarchy,
            content,
            start_line,
            end_line,
        });
    }

    sections
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_sections_nested_hierarchy() {
        let doc = r#"---
title: Sample Note
tags: [test]
---
Introductory preamble text.

# Architecture
High level system overview.

## Server
Server setup and config.

### ASGI
ASGI adapter details.

## Database
Database connection info.
"#;

        let sections = extract_sections(doc);
        assert_eq!(sections.len(), 5);

        // Preamble
        assert_eq!(sections[0].heading, None);
        assert!(sections[0].content.contains("Introductory preamble text."));

        // H1 Architecture
        assert_eq!(sections[1].heading.as_deref(), Some("Architecture"));
        assert_eq!(sections[1].heading_level, Some(1));
        assert_eq!(sections[1].hierarchy, vec!["Architecture"]);
        assert!(sections[1].content.contains("High level system overview."));

        // H2 Server
        assert_eq!(sections[2].heading.as_deref(), Some("Server"));
        assert_eq!(sections[2].heading_level, Some(2));
        assert_eq!(sections[2].hierarchy, vec!["Architecture", "Server"]);
        assert!(sections[2].content.contains("Server setup and config."));

        // H3 ASGI
        assert_eq!(sections[3].heading.as_deref(), Some("ASGI"));
        assert_eq!(sections[3].heading_level, Some(3));
        assert_eq!(sections[3].hierarchy, vec!["Architecture", "Server", "ASGI"]);
        assert!(sections[3].content.contains("ASGI adapter details."));

        // H2 Database (should pop H3 ASGI and H2 Server)
        assert_eq!(sections[4].heading.as_deref(), Some("Database"));
        assert_eq!(sections[4].heading_level, Some(2));
        assert_eq!(sections[4].hierarchy, vec!["Architecture", "Database"]);
        assert!(sections[4].content.contains("Database connection info."));
    }

    #[test]
    fn test_extract_sections_no_headings() {
        let doc = "Just a short atomic note with no headings at all.";
        let sections = extract_sections(doc);
        assert_eq!(sections.len(), 1);
        assert_eq!(sections[0].heading, None);
        assert_eq!(sections[0].content, doc);
        assert_eq!(sections[0].start_line, 1);
    }
}
