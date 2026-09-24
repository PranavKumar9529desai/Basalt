//! Cross-crate shared filesystem/path utilities.
//!
//! These live in `basalt-types` (the leaf crate) because they are used by
//! `basalt-vault`, `basalt-search`, and `basalt-tables`.  Per CONVENTIONS
//! §12.8, cross-crate shared helpers go in the leaf crate both callers
//! depend on.

use std::path::{Path, PathBuf};

/// Extract the filename stem from a path string.
///
/// `"/vault/notes/borrow-checker.md"` → `Some("borrow-checker")`
/// `"/vault/canvases/board.canvas"` → `Some("board")`
/// `"/vault/diagrams/arch.excalidraw.md"` → `Some("arch")`
#[inline]
pub fn stem_of(path: &str) -> Option<&str> {
    let stem = Path::new(path).file_stem()?.to_str()?;
    if let Some(stripped) = stem.strip_suffix(".excalidraw") {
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

/// True when the path is a drawing document (`.excalidraw.md` or `.excalidraw`).
#[inline]
pub fn is_drawing_path(path: &Path) -> bool {
    let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
    name.get(name.len().saturating_sub(14)..)
        .is_some_and(|s| s.eq_ignore_ascii_case(".excalidraw.md"))
        || path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("excalidraw"))
}

/// True for document kinds the vault indexes and the tree shows:
/// Markdown notes (`.md`/`.markdown`, case-insensitive), JSON Canvas files
/// (`.canvas`), and standalone drawing files (`.excalidraw`).
#[inline]
pub fn is_note_path(path: &Path) -> bool {
    is_md_path(path) || is_canvas_path(path) || is_drawing_path(path)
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
    #[error("name cannot be just slashes")]
    SlashesOnly,
    /// The nested path exceeded the maximum safe depth of 10.
    #[error("path exceeds maximum nested depth of 10 levels")]
    TooDeep,
    /// A component contained an invalid filesystem character.
    #[error("path contains invalid characters")]
    InvalidChars,
    /// A folder or file name exceeded the 255-byte maximum.
    #[error("a folder or file name exceeds the 255 byte maximum limit")]
    NameTooLong,
    /// The resulting path exceeded the safe total length cap.
    #[error("resulting path exceeds safe total length limits")]
    PathTooLong,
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
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err(PathError::EmptyName);
    }

    // Limit overall split depth to prevent malicious nesting streams
    // Split by either / or \ to handle cross-platform inputs
    let components: Vec<&str> = clean_name
        .split(['/', '\\'])
        .filter(|s| !s.is_empty())
        .collect();

    if components.is_empty() {
        return Err(PathError::SlashesOnly);
    }

    if components.len() > 10 {
        return Err(PathError::TooDeep);
    }

    // Reject invalid filesystem characters across all components
    for comp in &components {
        if comp
            .chars()
            .any(|c| matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        {
            return Err(PathError::InvalidChars);
        }
        if comp.len() > 255 {
            return Err(PathError::NameTooLong);
        }
    }

    let target_dir = match &parent {
        Some(rel) if !rel.is_empty() => vault_path.join(rel),
        _ => vault_path.to_path_buf(),
    };

    let mut final_dir = target_dir.clone();

    // Add all intermediate folders
    for component in components.iter().take(components.len() - 1) {
        final_dir.push(component);
    }

    let mut final_name = components.last().unwrap().to_string();
    if !is_folder {
        final_name = final_name.trim_end_matches(".md").to_string();
        final_name.push_str(".md");
    }

    let final_path = final_dir.join(&final_name);

    // Sanity check total resulting path length (using ~1000 char safe cap)
    if final_path.to_string_lossy().len() > 1000 {
        return Err(PathError::PathTooLong);
    }

    Ok((final_dir, final_path, final_name))
}


/// Parse YAML frontmatter for `created:`/`updated:` timestamps.
/// Returns `(created, updated, body_start)` where `body_start` is the byte offset
/// just past the closing frontmatter fence (0 when no frontmatter is present).
pub fn parse_frontmatter_timestamps(content: &str) -> (Option<String>, Option<String>, usize) {
    let trimmed_start = content.trim_start();
    if !trimmed_start.starts_with("---") {
        return (None, None, 0);
    }

    let after_first_fence = &content[3..];
    let Some(second_fence_idx) = after_first_fence.find("\n---") else {
        return (None, None, 0);
    };

    let mut created = None;
    let mut updated = None;

    for line in after_first_fence[..second_fence_idx].lines() {
        let line_trim = line.trim();
        if let Some(rest) = line_trim.strip_prefix("created:") {
            created = Some(
                rest.trim()
                    .trim_matches('\'')
                    .trim_matches('"')
                    .to_string(),
            );
        } else if let Some(rest) = line_trim.strip_prefix("updated:") {
            updated = Some(
                rest.trim()
                    .trim_matches('\'')
                    .trim_matches('"')
                    .to_string(),
            );
        }
    }

    let mut body_start = 3 + second_fence_idx + 4;
    if body_start < content.len() && content.as_bytes()[body_start] == 10 {
        body_start += 1;
    }

    (created, updated, body_start)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stem_of_extracts_filename_stem() {
        assert_eq!(
            stem_of("/vault/notes/borrow-checker.md"),
            Some("borrow-checker")
        );
        assert_eq!(stem_of("file.canvas"), Some("file"));
        assert_eq!(stem_of("sketch.excalidraw.md"), Some("sketch"));
        assert_eq!(stem_of("/a/b/c.txt"), Some("c"));
        assert_eq!(stem_of(""), None);
    }

    #[test]
    fn stem_lower_is_case_insensitive() {
        assert_eq!(
            stem_lower("/vault/Notes/Borrow-Checker.md"),
            Some("borrow-checker".into())
        );
        assert_eq!(stem_lower("FILE.CANVAS"), Some("file".into()));
    }

    #[test]
    fn document_type_predicates() {
        assert!(is_md_path(Path::new("note.md")));
        assert!(!is_md_path(Path::new("note.canvas")));
        assert!(is_canvas_path(Path::new("board.canvas")));
        assert!(!is_canvas_path(Path::new("board.md")));
        assert!(is_note_path(Path::new("note.md")));
        assert!(is_note_path(Path::new("board.canvas")));
        assert!(is_note_path(Path::new("sketch.excalidraw")));
        assert!(is_note_path(Path::new("diagram.excalidraw.md")));
        assert!(!is_note_path(Path::new("image.png")));

        assert!(is_drawing_path(Path::new("diagram.excalidraw.md")));
        assert!(is_drawing_path(Path::new("sketch.excalidraw.md")));
        assert!(is_drawing_path(Path::new("canvas.excalidraw")));
        assert!(!is_drawing_path(Path::new("note.md")));
        // Case-insensitive + .markdown — aligned with the FE leaf registry;
        // previously these indexed as assets, splitting note resolution.
        assert!(is_md_path(Path::new("note.MARKDOWN")));
        assert!(is_md_path(Path::new("Note.MD")));
        assert!(is_canvas_path(Path::new("Board.CANVAS")));
        assert!(is_drawing_path(Path::new("Sketch.EXCALIDRAW.md")));
        assert!(is_note_path(Path::new("note.markdown")));
        assert!(is_note_path(Path::new("Board.CANVAS")));
        assert!(!is_drawing_path(Path::new("board.canvas")));
    }

    #[test]
    fn test_valid_note_creation() {
        let vault = PathBuf::from("/vault");
        let (dir, file, name) = resolve_creation_path(&vault, None, "test", false).unwrap();
        assert_eq!(dir, PathBuf::from("/vault"));
        assert_eq!(file, PathBuf::from("/vault/test.md"));
        assert_eq!(name, "test.md");
    }

    #[test]
    fn test_valid_nested_note() {
        let vault = PathBuf::from("/vault");
        let (dir, file, name) = resolve_creation_path(&vault, None, "a/b/c", false).unwrap();
        assert_eq!(dir, PathBuf::from("/vault/a/b"));
        assert_eq!(file, PathBuf::from("/vault/a/b/c.md"));
        assert_eq!(name, "c.md");
    }

    #[test]
    fn test_valid_folder_creation() {
        let vault = PathBuf::from("/vault");
        let (dir, file, name) = resolve_creation_path(&vault, None, "my_folder", true).unwrap();
        assert_eq!(dir, PathBuf::from("/vault"));
        assert_eq!(file, PathBuf::from("/vault/my_folder"));
        assert_eq!(name, "my_folder");
    }

    #[test]
    fn test_valid_nested_folder() {
        let vault = PathBuf::from("/vault");
        let (dir, file, name) = resolve_creation_path(&vault, None, "a/b/c", true).unwrap();
        assert_eq!(dir, PathBuf::from("/vault/a/b"));
        assert_eq!(file, PathBuf::from("/vault/a/b/c"));
        assert_eq!(name, "c");
    }

    #[test]
    fn test_respects_parent_dir() {
        let vault = PathBuf::from("/vault");
        let (dir, file, name) =
            resolve_creation_path(&vault, Some("parent"), "child", false).unwrap();
        assert_eq!(dir, PathBuf::from("/vault/parent"));
        assert_eq!(file, PathBuf::from("/vault/parent/child.md"));
        assert_eq!(name, "child.md");
    }

    #[test]
    fn test_rejects_empty_name() {
        let vault = PathBuf::from("/vault");
        assert!(resolve_creation_path(&vault, None, "   ", false).is_err());
        assert!(resolve_creation_path(&vault, None, "///", false).is_err());
    }

    #[test]
    fn test_rejects_invalid_chars() {
        let vault = PathBuf::from("/vault");
        assert!(resolve_creation_path(&vault, None, "foo*bar", false).is_err());
        assert!(resolve_creation_path(&vault, None, "foo/bar?baz", false).is_err());
    }

    #[test]
    fn test_rejects_too_deep() {
        let vault = PathBuf::from("/vault");
        // 11 levels deep
        assert!(resolve_creation_path(&vault, None, "1/2/3/4/5/6/7/8/9/10/11", false).is_err());
        // 10 levels deep (allowed)
        assert!(resolve_creation_path(&vault, None, "1/2/3/4/5/6/7/8/9/10", false).is_ok());
    }

    #[test]
    fn test_rejects_long_components() {
        let vault = PathBuf::from("/vault");
        let long_name = "a".repeat(256);
        assert!(resolve_creation_path(&vault, None, &long_name, false).is_err());

        let valid_deep = "a".repeat(255);
        assert!(resolve_creation_path(&vault, None, &valid_deep, false).is_ok());
    }
}
