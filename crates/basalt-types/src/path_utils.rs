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
    let name = Path::new(path).file_name()?.to_str()?;
    let suffix = leaf_suffix(name);
    if !suffix.is_empty() {
        return Some(&name[..name.len() - suffix.len()]);
    }
    Path::new(name).file_stem().and_then(|s| s.to_str())
}

/// The document extension table — the ONE list of suffixes a vault file can
/// carry, longest-first so `.excalidraw.md` wins over `.md`.
///
/// [`stem_of`] strips it, [`link_key::link_keys`](crate::link_key::link_keys)
/// derives link spellings from it, and let-nothing-else reappear in a command.
/// Mirrors `LEAF_EXTENSIONS` in `packages/utils/src/paths.ts`.
pub const LEAF_SUFFIXES: &[&str] = &[
    ".excalidraw.md",
    ".calendar.md",
    ".drawing.md",
    ".kanban.md",
    ".excalidraw",
    ".kanban",
    ".canvas",
    ".base",
    ".markdown",
    ".md",
];

/// The suffix from [`LEAF_SUFFIXES`] that `name` (a file name, not a path)
/// ends with, preserving the caller's casing. `""` when it has none.
#[must_use]
pub fn leaf_suffix(name: &str) -> &str {
    let lower = name.to_ascii_lowercase();
    LEAF_SUFFIXES
        .iter()
        .find(|suffix| lower.ends_with(**suffix))
        .map_or("", |suffix| &name[name.len() - suffix.len()..])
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
/// `.md` paths are classified by content (ADR-062): a binary or non-UTF-8
/// `foo.md` has no document surface and never reaches the markdown leaf.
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

/// True when the path is an Obsidian Bases file (`.base`).
///
/// A base is a document surface in the workbench but remains a vault *asset*:
/// it is not a note, so it never enters the graph or the search index.
#[inline]
pub fn is_base_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("base"))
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
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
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
    #[error("path escapes vault root (contains '..')")]
    EscapesRoot,
    /// The resolved path depth exceeds the maximum of 10.
    #[error("path depth exceeds maximum of 10")]
    DepthExceeded,
    /// The submitted name contained invalid characters.
    #[error("name contains invalid characters: {0}")]
    InvalidChars(String),
    /// The path is outside the vault root.
    #[error("path is outside the vault: {0}")]
    OutsideVault(String),
}

/// A canonical, vault-relative path using forward slashes.
///
/// Guaranteed invariants:
/// - Forward slashes only (`/`), never backslashes (`\\`).
/// - No leading slash, trailing slash, empty, `.` or `..` components.
/// - Each component fits the common 255-byte filesystem limit.
///
/// This is the universal internal path currency across Basalt.
#[derive(Clone, PartialEq, Eq, Hash, PartialOrd, Ord, serde::Serialize)]
#[serde(transparent)]
pub struct VaultPath(String);

impl<'de> serde::Deserialize<'de> for VaultPath {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let raw = <String as serde::Deserialize>::deserialize(deserializer)?;
        Self::new(&raw).map_err(serde::de::Error::custom)
    }
}

impl VaultPath {
    /// Create and validate a `VaultPath` from a relative path string.
    pub fn new(raw: &str) -> Result<Self, PathError> {
        // Avoid the `replace` allocation unless a backslash is actually present
        // (paths arrive forward-slashed internally, so this is the common case).
        let normalized: std::borrow::Cow<'_, str> = if raw.contains('\\') {
            std::borrow::Cow::Owned(raw.replace('\\', "/"))
        } else {
            std::borrow::Cow::Borrowed(raw)
        };
        if normalized.starts_with('/') || normalized.as_bytes().get(1) == Some(&b':') {
            return Err(PathError::EscapesRoot);
        }
        // Build the normalized path directly — one allocation instead of a
        // `Vec<&str>` plus a final `join`.
        let mut out = String::with_capacity(normalized.len());
        for segment in normalized.split('/').filter(|part| !part.is_empty()) {
            if segment == "." || segment == ".." {
                return Err(PathError::EscapesRoot);
            }
            if segment.len() > 255 {
                return Err(PathError::NameTooLong);
            }
            if segment
                .chars()
                .any(|c| c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
            {
                return Err(PathError::InvalidChars(segment.to_string()));
            }
            if !out.is_empty() {
                out.push('/');
            }
            out.push_str(segment);
        }
        if out.is_empty() {
            return Err(PathError::EmptyName);
        }
        Ok(Self(out))
    }

    #[inline]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    #[inline]
    pub fn into_inner(self) -> String {
        self.0
    }

    /// The parent directory path, or `""` if the path is in the vault root.
    #[inline]
    pub fn parent(&self) -> &str {
        self.0.rfind('/').map(|i| &self.0[..i]).unwrap_or("")
    }

    /// The filename (last segment), including extension.
    #[inline]
    pub fn file_name(&self) -> &str {
        self.0
            .rfind('/')
            .map(|i| &self.0[i + 1..])
            .unwrap_or(&self.0)
    }

    /// The stem (filename without storage extension).
    #[inline]
    pub fn stem(&self) -> Option<&str> {
        stem_of(&self.0)
    }

    /// Returns true if the file is directly in the vault root.
    #[inline]
    pub fn is_root_level(&self) -> bool {
        !self.0.contains('/')
    }

    /// Resolve this `VaultPath` against an absolute vault root for filesystem I/O.
    pub fn to_fs_path(&self, vault_root: &Path) -> PathBuf {
        vault_root.join(sanitize_path_for_fs(&self.0))
    }

    /// Convert an OS filesystem path to a `VaultPath` relative to `vault_root`.
    /// Supports deleted watcher paths by resolving the nearest existing parent.
    pub fn from_fs_path(vault_root: &Path, fs_path: &Path) -> Result<Self, PathError> {
        let root = canonicalize(vault_root).map_err(|e| PathError::OutsideVault(e.to_string()))?;
        let clean_path = sanitize_path_for_fs(&fs_path.to_string_lossy());
        let candidate = if clean_path.is_absolute() {
            clean_path
        } else {
            root.join(clean_path)
        };

        if let Ok(path) = canonicalize(&candidate) {
            let rel = path
                .strip_prefix(&root)
                .map_err(|_| PathError::OutsideVault(fs_path.to_string_lossy().to_string()))?;
            return Self::new(&rel.to_string_lossy());
        }

        let mut ancestor = candidate.as_path();
        let mut missing = Vec::new();
        while !ancestor.exists() {
            let name = ancestor
                .file_name()
                .ok_or_else(|| PathError::OutsideVault(fs_path.to_string_lossy().to_string()))?;
            missing.push(name.to_os_string());
            ancestor = ancestor
                .parent()
                .ok_or_else(|| PathError::OutsideVault(fs_path.to_string_lossy().to_string()))?;
        }
        let ancestor =
            canonicalize(ancestor).map_err(|e| PathError::OutsideVault(e.to_string()))?;
        let mut rel = ancestor
            .strip_prefix(&root)
            .map_err(|_| PathError::OutsideVault(fs_path.to_string_lossy().to_string()))?
            .to_path_buf();
        for component in missing.iter().rev() {
            rel.push(component);
        }
        Self::new(&rel.to_string_lossy())
    }
}

impl std::ops::Deref for VaultPath {
    type Target = str;

    #[inline]
    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl AsRef<str> for VaultPath {
    #[inline]
    fn as_ref(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for VaultPath {
    #[inline]
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::fmt::Debug for VaultPath {
    #[inline]
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "VaultPath({:?})", self.0)
    }
}

impl std::borrow::Borrow<str> for VaultPath {
    #[inline]
    fn borrow(&self) -> &str {
        &self.0
    }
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
        file_path
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or(target_dir)
    } else {
        target_dir
    };
    Ok((out_dir, file_path, final_name))
}

/// Parse YAML frontmatter for `created:`/`updated:` timestamps.
/// Returns `(created, updated, body_start)` where `body_start` is the absolute
/// byte offset where the body starts (0 when there is no well-formed
/// frontmatter block per [`crate::frontmatter_bounds()`]).
pub fn parse_frontmatter_timestamps(content: &str) -> (Option<String>, Option<String>, usize) {
    let Some(bounds) = crate::frontmatter_bounds(content) else {
        return (None, None, 0);
    };
    let fm = &content[bounds.open_end..bounds.close_start];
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
    (created, updated, bounds.body_start)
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
    fn is_base_path_is_an_asset_not_a_note() {
        assert!(is_base_path(Path::new("Projects.base")));
        assert!(is_base_path(Path::new("PROJECTS.BASE")));
        assert!(!is_base_path(Path::new("base.md")));
        // A base has a workbench surface, but it stays a vault asset: it must
        // never enter the graph or the full-text index.
        assert!(!is_note_path(Path::new("Projects.base")));
        assert!(!is_searchable_path(Path::new("Projects.base")));
    }

    #[test]
    fn base_suffix_survives_stem_and_rename_helpers() {
        assert_eq!(stem_of("Projects.base"), Some("Projects"));
        assert_eq!(leaf_suffix("Projects.base"), ".base");
        assert_eq!(leaf_suffix("PROJECTS.BASE"), ".BASE");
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
        let (dir, file, name) =
            resolve_creation_path(vault, Some("folder/sub"), "note.md", false).unwrap();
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
        assert_eq!(start, 48);
        assert_eq!(&content[start..], "\nBody");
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
        assert_eq!(c, None);
        assert_eq!(u, None);
        assert_eq!(start, 0);
    }

    #[test]
    fn parse_frontmatter_timestamps_strict_table() {
        type Case<'a> = (&'a str, Option<&'a str>, Option<&'a str>, usize, &'a str);
        let cases: &[Case<'_>] = &[
            (
                "\u{feff}---\ncreated: 2024-01-01\nupdated: 2024-01-02\n---\nBody",
                Some("2024-01-01"),
                Some("2024-01-02"),
                51,
                "Body",
            ),
            (
                "---\ncreated: 2024-01-01\n...\nBody",
                Some("2024-01-01"),
                None,
                28,
                "Body",
            ),
            (
                "---\r\ncreated: 2024-01-01\r\nupdated: 2024-01-02\r\n---\r\nBody",
                Some("2024-01-01"),
                Some("2024-01-02"),
                52,
                "Body",
            ),
            (
                "---\ntitle: a---b\ncreated: 2024-01-01\n---\nBody",
                Some("2024-01-01"),
                None,
                41,
                "Body",
            ),
            ("--- \ncreated: 2024-01-01\n---\nBody", None, None, 0, ""),
            (" ---\ncreated: 2024-01-01\n---\nBody", None, None, 0, ""),
            ("---\ncreated: 2024-01-01\n--- \nBody", None, None, 0, ""),
            ("\n---\ncreated: 2024-01-01\n---\nBody", None, None, 0, ""),
            ("----\ncreated: 2024-01-01\n---\nBody", None, None, 0, ""),
            ("---\ncreated: 2024-01-01\n----\nBody", None, None, 0, ""),
            ("---\ncreated: 2024-01-01\n---", None, None, 0, ""),
        ];
        for (input, created, updated, body_start, body) in cases {
            let (c, u, start) = parse_frontmatter_timestamps(input);
            assert_eq!(c.as_deref(), *created, "input: {input:?}");
            assert_eq!(u.as_deref(), *updated, "input: {input:?}");
            assert_eq!(start, *body_start, "input: {input:?}");
            if *body_start > 0 {
                assert_eq!(&input[*body_start..], *body, "input: {input:?}");
            }
        }
    }

    #[test]
    fn vault_path_normalization() {
        let vp = VaultPath::new("notes//daily.md").unwrap();
        assert_eq!(vp.as_str(), "notes/daily.md");
        assert_eq!(vp.parent(), "notes");
        assert_eq!(vp.file_name(), "daily.md");
        assert_eq!(vp.stem(), Some("daily"));
        assert!(!vp.is_root_level());

        let root_vp = VaultPath::new("Reactive Test.md").unwrap();
        assert_eq!(root_vp.parent(), "");
        assert!(root_vp.is_root_level());

        let win_vp = VaultPath::new(r"projects\\backend\\api.md").unwrap();
        assert_eq!(win_vp.as_str(), "projects/backend/api.md");
    }

    #[test]
    fn vault_path_rejects_absolute_and_traversal_paths() {
        assert_eq!(VaultPath::new(""), Err(PathError::EmptyName));
        assert_eq!(VaultPath::new("/etc/passwd"), Err(PathError::EscapesRoot));
        assert_eq!(
            VaultPath::new(r"C:\\vault\\note.md"),
            Err(PathError::EscapesRoot)
        );
        assert_eq!(
            VaultPath::new("notes/../secret.md"),
            Err(PathError::EscapesRoot)
        );
        assert!(
            VaultPath::new("one/two/three/four/five/six/seven/eight/nine/ten/eleven/note.md")
                .is_ok()
        );
        assert!(serde_json::from_str::<VaultPath>(r#""/etc/passwd""#).is_err());
        assert_eq!(
            serde_json::from_str::<VaultPath>(r#""notes/daily.md""#)
                .unwrap()
                .as_str(),
            "notes/daily.md"
        );
    }

    #[test]
    fn vault_path_fs_roundtrip() {
        let root = std::env::temp_dir().join(format!(
            "basalt-vault-path-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs/intro.md"), "test").unwrap();
        let vp = VaultPath::new("docs/intro.md").unwrap();
        assert_eq!(vp.to_fs_path(&root), root.join("docs/intro.md"));
        assert_eq!(
            VaultPath::from_fs_path(&root, &root.join("docs/intro.md")).unwrap(),
            vp
        );
        assert!(VaultPath::from_fs_path(&root, &std::env::temp_dir().join("outside.md")).is_err());
        #[cfg(unix)]
        {
            let outside = root.with_extension("outside");
            std::fs::write(&outside, "outside").unwrap();
            std::os::unix::fs::symlink(&outside, root.join("linked.md")).unwrap();
            assert!(VaultPath::from_fs_path(&root, &root.join("linked.md")).is_err());
            std::fs::remove_file(outside).unwrap();
        }
        assert_eq!(
            VaultPath::from_fs_path(&root, &root.join("docs/deleted.md"))
                .unwrap()
                .as_str(),
            "docs/deleted.md"
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
