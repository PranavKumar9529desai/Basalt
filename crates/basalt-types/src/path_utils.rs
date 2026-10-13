//! Cross-crate shared filesystem/path utilities.
//!
//! These live in `basalt-types` (the leaf crate) because they are used by
//! `basalt-vault`, `basalt-search`, and `basalt-tables`.  Per CONVENTIONS
//! §12.8, cross-crate shared helpers go in the leaf crate both callers
//! depend on.

use std::path::{Path, PathBuf};

pub use dunce::canonicalize;
pub use dunce::simplified;

/// Sanitize a path string for filesystem operations:
/// On Windows, strips extended-length `\\?\` verbatim prefixes if safe to avoid strict Win32 verbatim rules,
/// and normalizes forward slashes to backslashes when resolving against Windows file systems.
pub fn sanitize_path_for_fs(path: &str) -> PathBuf {
    #[cfg(windows)]
    {
        let stripped = path.strip_prefix(r"\\?\").unwrap_or(path);
        let normalized = stripped.replace('/', "\\");
        PathBuf::from(normalized)
    }
    #[cfg(not(windows))]
    {
        PathBuf::from(path)
    }
}

/// Extract the filename stem from a path string.
///
/// `"/vault/notes/borrow-checker.md"` → `Some("borrow-checker")`
/// `"/vault/canvases/board.canvas"` → `Some("board")`
/// `"/vault/diagrams/arch.excalidraw.md"` → `Some("arch")`
/// `"/vault/boards/sprint.kanban.md"` → `Some("sprint")`
#[inline]
pub fn stem_of(path: &str) -> Option<&str> {
    let stem = Path::new(path).file_stem()?.to_str()?;
    if let Some(stripped) = stem.strip_suffix(".excalidraw") {
        Some(stripped)
    } else if let Some(stripped) = stem.strip_suffix(".drawing") {
        Some(stripped)
    } else if let Some(stripped) = stem.strip_suffix(".kanban") {
        Some(stripped)
    } else if let Some(stripped) = stem.strip_suffix(".calendar") {
        Some(stripped)
    } else {
        Some(stem)
    }
}

/// Extract the filename stem, lowercased.
///
/// `"/vault/Notes/Borrow-Checker.md"` → `Some("borrow-checker")`
#[inline]
pub fn stem_lower(path: &str) -> Option<String> {
    stem_of(path).map(|s| s.to_lowercase())
}

/// Returns the modification time of `path` in seconds since UNIX epoch.
#[inline]
pub fn mtime_secs(path: &Path) -> Option<u64> {
    path.metadata()
        .ok()?
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs())
}

/// True when the path has a Markdown extension (`.md` or `.markdown`,
/// case-insensitive) — the same set the frontend leaf registry accepts.
///
/// FE seam flag: `apps/tauri/src/shared/resolveLeafType.ts` routes
/// non-markdown leaf types (drawing/canvas) by extension alone without
/// consulting Rust content classification (`resolve_note_kind` in
/// `commands/kanban.rs`). A plain-markdown file named `foo.excalidraw.md`
/// opens as a drawing there while the vault indexes it as markdown — the
/// remaining half of the classification alignment (Rust content markers
/// should stay authoritative for all paths).
#[inline]
pub fn is_md_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
}

/// True when the path has a `.canvas` extension (JSON Canvas).
#[inline]
pub fn is_canvas_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("canvas"))
}

/// True when the path is a drawing document (`.excalidraw.md`, `.drawing.md`, or `.excalidraw`).
#[inline]
pub fn is_drawing_path(path: &Path) -> bool {
    let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
    name.get(name.len().saturating_sub(14)..)
        .is_some_and(|s| s.eq_ignore_ascii_case(".excalidraw.md"))
        || name
            .get(name.len().saturating_sub(11)..)
            .is_some_and(|s| s.eq_ignore_ascii_case(".drawing.md"))
        || path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("excalidraw"))
}

/// True when the path is a kanban board (`.kanban.md` or `.kanban`).
#[inline]
pub fn is_kanban_path(path: &Path) -> bool {
    let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
    name.get(name.len().saturating_sub(10)..)
        .is_some_and(|s| s.eq_ignore_ascii_case(".kanban.md"))
        || path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("kanban"))
}

/// True when the path is a calendar document (`.calendar.md`).
#[inline]
pub fn is_calendar_path(path: &Path) -> bool {
    let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
    name.get(name.len().saturating_sub(12)..)
        .is_some_and(|s| s.eq_ignore_ascii_case(".calendar.md"))
}

/// True for document kinds the vault indexes and the tree shows:
/// Markdown notes, canvas, drawing, and kanban (`.ics` files are plain assets again).
#[inline]
pub fn is_note_path(path: &Path) -> bool {
    is_md_path(path) || is_canvas_path(path) || is_drawing_path(path) || is_kanban_path(path)
}

/// True when the path has a `.pdf` extension (case-insensitive).
#[inline]
pub fn is_pdf_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
}

/// True when the path has an Office/ODF document extension (`.docx`, `.pptx`, `.xlsx`, `.odt`).
#[inline]
pub fn is_office_doc_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            ext.eq_ignore_ascii_case("docx")
                || ext.eq_ignore_ascii_case("pptx")
                || ext.eq_ignore_ascii_case("xlsx")
                || ext.eq_ignore_ascii_case("odt")
        })
}

/// True for file types that receive full-text indexing in Tantivy.
/// Superset of `is_note_path` — adds PDFs and Office/ODF documents which are
/// indexed for full-text search but not "notes" in the vault graph.
#[inline]
pub fn is_searchable_path(path: &Path) -> bool {
    is_note_path(path) || is_pdf_path(path) || is_office_doc_path(path)
}

// ---------------------------------------------------------------------------
// Creation-path resolution (moved from basalt-vault, CONVENTIONS §12.8)
// ---------------------------------------------------------------------------

/// Errors produced while resolving a file/folder creation path.
#[derive(Debug, thiserror::Error, PartialEq)]
pub enum PathError {
    /// The submitted name was empty or whitespace-only.
    #[error("name cannot be empty")]
    EmptyName,
    /// The submitted name consisted only of path separators.
    #[error("name cannot be only separators")]
    OnlySeparators,
    /// The submitted name exceeded the maximum length.
    #[error("name exceeds maximum length of 255 bytes")]
    NameTooLong,
    /// The resolved path would escape the vault root.
    #[error("path escapes vault root")]
    EscapesRoot,
    /// The resolved path depth exceeds the maximum of 10.
    #[error("path depth exceeds maximum of 10")]
    DepthExceeded,
    /// The submitted name contained invalid characters.
    #[error("name contains invalid characters: {0}")]
    InvalidChars(String),
}

/// Resolves a file or folder creation path based on the user's input.
///
/// Handles VS Code style slash syntax (`folder/subfolder/file.md`), ensuring that:
/// - Nested paths are limited to a safe depth of 10.
/// - Folder/File names are under the standard 255-byte limit.
/// - Invalid OS path characters are rejected.
/// - Overall cross-platform safe lengths are respected.
pub fn resolve_creation_path(
    vault_path: &Path,
    parent: Option<&str>,
    name: &str,
    is_folder: bool,
) -> Result<(PathBuf, PathBuf, String), PathError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(PathError::EmptyName);
    }
    if name.chars().all(|c| c == '/' || c == '\\') {
        return Err(PathError::OnlySeparators);
    }
    if name.len() > 255 {
        return Err(PathError::NameTooLong);
    }
    // Reject characters invalid on Windows (also conservative for Unix).
    // Path separators are allowed: `folder/sub/file` creates nested folders.
    let invalid_chars: Vec<char> = name
        .chars()
        .filter(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        .collect();
    if !invalid_chars.is_empty() {
        return Err(PathError::InvalidChars(
            invalid_chars.iter().collect::<String>(),
        ));
    }

    let mut target_dir = vault_path.to_path_buf();
    if let Some(parent) = parent {
        let parent = parent.trim().trim_matches('/').trim_matches('\\');
        if !parent.is_empty() {
            for segment in parent.split(['/', '\\']) {
                if segment == ".." {
                    return Err(PathError::EscapesRoot);
                }
                target_dir.push(segment);
            }
        }
    }

    // The name may itself contain `/` or `\` segments (VS Code style + daily nested
    // formats like `2026/March/2026-Mar-08`): all but the last become
    // intermediate folders under the target dir.
    let mut segments: Vec<&str> = name.split(['/', '\\']).collect();
    let mut final_name = segments.pop().unwrap_or("").trim().to_string();
    if final_name.is_empty() {
        return Err(PathError::EmptyName);
    }
    for segment in &segments {
        if *segment == ".." {
            return Err(PathError::EscapesRoot);
        }
        if !segment.is_empty() {
            target_dir.push(segment);
        }
    }
    if !is_folder && !final_name.ends_with(".md") {
        final_name.push_str(".md");
    }

    let depth = target_dir
        .strip_prefix(vault_path)
        .map(|p| p.components().count())
        .unwrap_or(0)
        + 1; // the file itself counts toward the 10-level cap
    if depth > 10 {
        return Err(PathError::DepthExceeded);
    }
    let file_path = target_dir.join(&final_name);
    // Folders: first = parent dir (callers take the second as the new path).
    let out_dir = if is_folder {
        file_path.parent().map(|p| p.to_path_buf()).unwrap_or(target_dir)
    } else {
        target_dir
    };
    Ok((out_dir, file_path, final_name))
}

/// Parse YAML frontmatter for `created:`/`updated:` timestamps.
/// Returns `(created, updated, body_start)` where `body_start` is the byte offset
/// just past the closing frontmatter fence (0 when no frontmatter is present).
pub fn parse_frontmatter_timestamps(content: &str) -> (Option<String>, Option<String>, usize) {
    let content = content.trim_start();
    if !content.starts_with("---") {
        return (None, None, 0);
    }
    let after_fence = &content[3..];
    let end = after_fence.find("---");
    let (frontmatter, body_start) = match end {
        Some(pos) => {
            let fm = &after_fence[..pos];
            (Some(fm.trim()), pos + 6)
        }
        None => (Some(after_fence.trim()), after_fence.len() + 3),
    };
    let fm = match frontmatter {
        Some(fm) => fm,
        None => return (None, None, 0),
    };
    let mut created = None;
    let mut updated = None;
    for line in fm.lines() {
        let line = line.trim();
        if let Some(val) = line.strip_prefix("created:") {
            created = Some(val.trim().to_string());
        } else if let Some(val) = line.strip_prefix("updated:") {
            updated = Some(val.trim().to_string());
        }
    }
    (created, updated, body_start)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn stem_of_basic() {
        assert_eq!(stem_of("file.md"), Some("file"));
        assert_eq!(stem_of("/a/b/c.md"), Some("c"));
        assert_eq!(stem_of("note"), Some("note"));
        assert_eq!(stem_of(""), None);
    }

    #[test]
    fn stem_of_excalidraw_suffix() {
        assert_eq!(stem_of("sketch.excalidraw.md"), Some("sketch"));
        assert_eq!(stem_of("drawing.excalidraw"), Some("drawing"));
        assert_eq!(stem_of("flowchart.drawing.md"), Some("flowchart"));
        assert_eq!(stem_of("board.kanban.md"), Some("board"));
        assert_eq!(stem_of("board.kanban"), Some("board"));
        assert_eq!(stem_of("schedule.calendar.md"), Some("schedule"));
    }

    #[test]
    fn stem_lower_basic() {
        assert_eq!(stem_lower("File.MD"), Some("file".to_string()));
        assert_eq!(stem_lower("/A/B/Note.Markdown"), Some("note".to_string()));
    }

    #[test]
    fn is_md_path_case_insensitive() {
        assert!(is_md_path(Path::new("note.md")));
        assert!(is_md_path(Path::new("NOTE.MD")));
        assert!(is_md_path(Path::new("note.markdown")));
        assert!(is_md_path(Path::new("NOTE.MARKDOWN")));
        assert!(!is_md_path(Path::new("note.txt")));
        assert!(!is_md_path(Path::new("note.canvas")));
    }

    #[test]
    fn is_canvas_path_case_insensitive() {
        assert!(is_canvas_path(Path::new("board.canvas")));
        assert!(is_canvas_path(Path::new("BOARD.CANVAS")));
        assert!(!is_canvas_path(Path::new("board.md")));
    }

    #[test]
    fn is_drawing_path_variants() {
        assert!(is_drawing_path(Path::new("sketch.excalidraw")));
        assert!(is_drawing_path(Path::new("SKETCH.EXCALIDRAW")));
        assert!(is_drawing_path(Path::new("diagram.excalidraw.md")));
        assert!(is_drawing_path(Path::new("DIAGRAM.EXCALIDRAW.MD")));
        assert!(is_drawing_path(Path::new("flowchart.drawing.md")));
        assert!(is_drawing_path(Path::new("FLOWCHART.DRAWING.MD")));
        assert!(!is_drawing_path(Path::new("note.md")));
        assert!(!is_drawing_path(Path::new("board.canvas")));
    }

    #[test]
    fn is_kanban_path_variants() {
        assert!(is_kanban_path(Path::new("board.kanban")));
        assert!(is_kanban_path(Path::new("BOARD.KANBAN")));
        assert!(is_kanban_path(Path::new("project.kanban.md")));
        assert!(is_kanban_path(Path::new("PROJECT.KANBAN.MD")));
        assert!(!is_kanban_path(Path::new("note.md")));
    }

    #[test]
    fn is_calendar_path_variants() {
        assert!(is_calendar_path(Path::new("schedule.calendar.md")));
        assert!(is_calendar_path(Path::new("SCHEDULE.CALENDAR.MD")));
        assert!(!is_calendar_path(Path::new("note.md")));
    }

    #[test]
    fn is_note_path_union() {
        assert!(is_note_path(Path::new("note.md")));
        assert!(is_note_path(Path::new("note.markdown")));
        assert!(is_note_path(Path::new("board.canvas")));
        assert!(is_note_path(Path::new("sketch.excalidraw")));
        assert!(is_note_path(Path::new("diagram.excalidraw.md")));
        assert!(!is_note_path(Path::new("image.png")));
        assert!(!is_note_path(Path::new("file.txt")));
    }

    #[test]
    fn is_pdf_path_case_insensitive() {
        assert!(is_pdf_path(Path::new("document.pdf")));
        assert!(is_pdf_path(Path::new("DOCUMENT.PDF")));
        assert!(is_pdf_path(Path::new("paper.Pdf")));
        assert!(!is_pdf_path(Path::new("document.md")));
        assert!(!is_pdf_path(Path::new("document.txt")));
    }

    #[test]
    fn is_searchable_path_superset() {
        // Notes are searchable
        assert!(is_searchable_path(Path::new("note.md")));
        assert!(is_searchable_path(Path::new("board.canvas")));
        assert!(is_searchable_path(Path::new("sketch.excalidraw")));
        assert!(is_searchable_path(Path::new("diagram.excalidraw.md")));
        // PDFs are searchable but not notes
        assert!(is_searchable_path(Path::new("document.pdf")));
        assert!(is_searchable_path(Path::new("DOCUMENT.PDF")));
        // Non-searchable
        assert!(!is_searchable_path(Path::new("image.png")));
        assert!(!is_searchable_path(Path::new("file.txt")));
        assert!(!is_searchable_path(Path::new("data.json")));
    }
    #[test]
    fn ics_is_neither_note_nor_searchable() {
        assert!(!is_note_path(Path::new("team.ics")));
        assert!(!is_searchable_path(Path::new("team.ics")));
    }



    #[test]
    fn note_vs_searchable_distinction() {
        // PDF is searchable but NOT a note
        assert!(is_searchable_path(Path::new("doc.pdf")));
        assert!(!is_note_path(Path::new("doc.pdf")));

        // Markdown is both
        assert!(is_note_path(Path::new("note.md")));
        assert!(is_searchable_path(Path::new("note.md")));

        // Canvas is both
        assert!(is_note_path(Path::new("board.canvas")));
        assert!(is_searchable_path(Path::new("board.canvas")));

        // Drawing is both
        assert!(is_note_path(Path::new("draw.excalidraw")));
        assert!(is_searchable_path(Path::new("draw.excalidraw")));
    }
    #[test]
    fn resolve_creation_path_basic() {
        let vault = Path::new("/vault");
        let (dir, file, name) = resolve_creation_path(vault, None, "note.md", false).unwrap();
        assert_eq!(name, "note.md");
        assert_eq!(file, Path::new("/vault/note.md"));
        assert_eq!(dir, Path::new("/vault"));
    }

    #[test]
    fn resolve_creation_path_nested() {
        let vault = Path::new("/vault");
        let (dir, file, name) = resolve_creation_path(vault, Some("folder/sub"), "note.md", false).unwrap();
        assert_eq!(name, "note.md");
        assert_eq!(file, Path::new("/vault/folder/sub/note.md"));
        assert_eq!(dir, Path::new("/vault/folder/sub"));
    }

    #[test]
    fn resolve_creation_path_folder() {
        let vault = Path::new("/vault");
        let (dir, file, name) = resolve_creation_path(vault, None, "new_folder", true).unwrap();
        assert_eq!(name, "new_folder");
        assert_eq!(file, Path::new("/vault/new_folder"));
        assert_eq!(dir, Path::new("/vault"));
    }
    #[test]
    fn resolve_creation_path_rejects_traversal() {
        let vault = Path::new("/vault");
        assert!(resolve_creation_path(vault, Some("../escape"), "note.md", false).is_err());
    }

    #[test]
    fn resolve_creation_path_rejects_invalid_chars() {
        let vault = Path::new("/vault");
        assert!(resolve_creation_path(vault, None, "note<.md", false).is_err());
        assert!(resolve_creation_path(vault, None, "note|.md", false).is_err());
    }

    #[test]
    fn resolve_creation_path_windows_separators() {
        let vault = Path::new("/vault");
        let (dir, file, name) =
            resolve_creation_path(vault, Some("folder\\sub"), "nested\\note.md", false).unwrap();
        assert_eq!(name, "note.md");
        assert_eq!(dir, Path::new("/vault/folder/sub/nested"));
        assert_eq!(file, Path::new("/vault/folder/sub/nested/note.md"));
    }

    #[test]
    fn sanitize_path_for_fs_basic() {
        let path = "some/normal/path.md";
        assert_eq!(sanitize_path_for_fs(path), PathBuf::from(path));
    }

    #[test]
    fn parse_frontmatter_timestamps_basic() {
        let content = "---\ncreated: 2024-01-01\nupdated: 2024-01-02\n---\n\nBody";
        let (c, u, start) = parse_frontmatter_timestamps(content);
        assert_eq!(c, Some("2024-01-01".to_string()));
        assert_eq!(u, Some("2024-01-02".to_string()));
        assert!(start > 0);
    }

    #[test]
    fn parse_frontmatter_timestamps_no_fm() {
        let content = "No frontmatter here";
        let (c, u, start) = parse_frontmatter_timestamps(content);
        assert_eq!(c, None);
        assert_eq!(u, None);
        assert_eq!(start, 0);
    }

    #[test]
    fn parse_frontmatter_timestamps_unclosed() {
        let content = "---\ncreated: 2024-01-01\nNo closing fence";
        let (c, u, start) = parse_frontmatter_timestamps(content);
        assert_eq!(c, Some("2024-01-01".to_string()));
        assert_eq!(u, None);
        assert!(start > 0);
    }
}
