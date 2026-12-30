//! Cross-crate shared filesystem/path utilities.
//!
//! These live in `basalt-types` (the leaf crate) because they are used by
//! `basalt-vault`, `basalt-search`, and `basalt-tables`.  Per CONVENTIONS
//! §12.8, cross-crate shared helpers go in the leaf crate both callers
//! depend on.

use std::path::{Path, PathBuf};

use crate::asset_format::{self, LeafExtensionKind};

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

/// The filename without a trailing case-insensitive `.md` only — the
/// Obsidian display label. Unlike [`stem_of`], compound and other leaf
/// suffixes are kept: `sketch.excalidraw.md` → `sketch.excalidraw`,
/// `board.canvas` → `board.canvas`. Mirrors `basenameWithoutMd` in
/// `packages/utils/src/paths.ts`.
#[must_use]
pub fn basename_without_md(path: &str) -> &str {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    const MD: &[u8] = b".md";
    let Some(start) = name.len().checked_sub(MD.len()) else {
        return name;
    };
    if start > 0 && name.as_bytes()[start..].eq_ignore_ascii_case(MD) {
        &name[..start]
    } else {
        name
    }
}

/// [`basename_without_md`] applied to a path: only a trailing
/// case-insensitive `.md` in the final segment is removed, directories are
/// unchanged. Used for unambiguous vault-relative link targets.
#[must_use]
pub fn path_without_md(path: &str) -> &str {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let stripped = basename_without_md(name);
    &path[..path.len() - (name.len() - stripped.len())]
}

/// The leaf suffix `name` (a file name, not a path) ends with, preserving the
/// caller's casing. `""` when it has none.
///
/// Derived from the vault format table: compound suffixes (longest-first) win
/// over the bare extension, and a single extension counts only when a leaf
/// owns it.
#[must_use]
pub fn leaf_suffix(name: &str) -> &str {
    if let Some(row) = asset_format::COMPOUND_FORMATS.iter().find(|row| {
        name.len() >= row.suffix.len()
            && name.as_bytes()[name.len() - row.suffix.len()..]
                .eq_ignore_ascii_case(row.suffix.as_bytes())
    }) {
        return &name[name.len() - row.suffix.len()..];
    }
    let ext = asset_format::extension_of(name);
    match asset_format::lookup(ext) {
        Some(row) if row.leaf_kind.is_some() => &name[name.len() - ext.len() - 1..],
        _ => "",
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

fn file_name_str(path: &Path) -> &str {
    path.file_name().and_then(|s| s.to_str()).unwrap_or("")
}

/// True when the resolved vault format belongs to `kind` (compound suffixes
/// win over the bare extension).
#[inline]
fn leaf_is(path: &Path, kind: LeafExtensionKind) -> bool {
    asset_format::leaf_extension_kind_for_name(file_name_str(path)) == Some(kind)
}

/// True when the path has a Markdown extension (`.md` or `.markdown`,
/// case-insensitive) — the same set the frontend leaf registry accepts.
///
/// `.md` paths are classified by content (ADR-062): a binary or non-UTF-8
/// `foo.md` has no document surface and never reaches the markdown leaf.
#[inline]
pub fn is_md_path(path: &Path) -> bool {
    asset_format::lookup(asset_format::extension_of(file_name_str(path)))
        .and_then(|row| row.leaf_kind)
        == Some(LeafExtensionKind::Markdown)
}

/// True when the path has a `.canvas` extension (JSON Canvas).
#[inline]
pub fn is_canvas_path(path: &Path) -> bool {
    leaf_is(path, LeafExtensionKind::Canvas)
}

/// True when the path is a drawing document (`.excalidraw.md`, `.drawing.md`, or `.excalidraw`).
#[inline]
pub fn is_drawing_path(path: &Path) -> bool {
    leaf_is(path, LeafExtensionKind::Drawing)
}

/// True when the path is a kanban board (`.kanban.md` or `.kanban`).
#[inline]
pub fn is_kanban_path(path: &Path) -> bool {
    leaf_is(path, LeafExtensionKind::Kanban)
}

/// True when the path is a calendar document (`.calendar.md`).
#[inline]
pub fn is_calendar_path(path: &Path) -> bool {
    leaf_is(path, LeafExtensionKind::Calendar)
}

/// True when the path is an Obsidian Bases file (`.base`).
///
/// A base is a document surface in the workbench but remains a vault *asset*:
/// it is not a note, so it never enters the graph or the search index.
#[inline]
pub fn is_base_path(path: &Path) -> bool {
    leaf_is(path, LeafExtensionKind::Bases)
}

/// True for document kinds the vault indexes and the tree shows:
/// Markdown notes, canvas, drawing, and kanban (`.ics` files are plain assets again).
#[inline]
pub fn is_note_path(path: &Path) -> bool {
    asset_format::capabilities_for_name(file_name_str(path)).in_graph()
}

/// True when the path has a `.pdf` extension (case-insensitive).
#[inline]
pub fn is_pdf_path(path: &Path) -> bool {
    asset_format::kind_of(asset_format::extension_of(file_name_str(path)))
        == asset_format::AssetKind::Pdf
}

/// True when the path has an Office/ODF document extension (`.docx`, `.pptx`, `.xlsx`, `.odt`):
/// in the table these are exactly the non-leaf `Document` rows with full-text
/// capability but no graph membership.
#[inline]
pub fn is_office_doc_path(path: &Path) -> bool {
    asset_format::lookup(asset_format::extension_of(file_name_str(path))).is_some_and(|row| {
        row.kind == asset_format::AssetKind::Document
            && row.leaf_kind.is_none()
            && row.capabilities.in_fulltext()
            && !row.capabilities.in_graph()
    })
}

/// True for file types that receive full-text indexing in Tantivy.
/// Superset of `is_note_path` — adds PDFs and Office/ODF documents which are
/// indexed for full-text search but not "notes" in the vault graph.
#[inline]
pub fn is_searchable_path(path: &Path) -> bool {
    asset_format::capabilities_for_name(file_name_str(path)).in_fulltext()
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

    /// Fast path for directory-walk entries under an already-canonical vault
    /// root: strip the known canonical prefix and validate the relative path
    /// directly, skipping the per-file `canonicalize` syscall.
    ///
    /// Symlinks and entries whose path does not start with `canonical_root`
    /// delegate to [`Self::from_fs_path`] so outside-vault rejection and
    /// symlink resolution stay identical to full canonicalization.
    pub fn from_walk_entry(
        canonical_root: &Path,
        fs_path: &Path,
        is_symlink: bool,
    ) -> Result<Self, PathError> {
        if !is_symlink {
            if let Ok(relative) = fs_path.strip_prefix(canonical_root) {
                return match relative.to_str() {
                    Some(text) => Self::new(text),
                    None => Self::new(&relative.to_string_lossy()),
                };
            }
        }
        Self::from_fs_path(canonical_root, fs_path)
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

    #[derive(serde::Deserialize)]
    struct DisplayLabelVectors {
        basename_without_md: Vec<(String, String)>,
        path_without_md: Vec<(String, String)>,
    }

    #[test]
    fn display_labels_match_shared_vectors() {
        let vectors: DisplayLabelVectors = serde_json::from_str(include_str!(
            "../../../packages/utils/src/display-label-vectors.json"
        ))
        .expect("valid shared display-label vectors");
        for (input, expected) in vectors.basename_without_md {
            assert_eq!(
                basename_without_md(&input),
                expected.as_str(),
                "basename_without_md({input:?})"
            );
        }
        for (input, expected) in vectors.path_without_md {
            assert_eq!(
                path_without_md(&input),
                expected.as_str(),
                "path_without_md({input:?})"
            );
        }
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
    fn office_doc_predicate_matches_the_fulltext_document_rows() {
        // `is_office_doc_path` derives from the table; pin the exact set so a
        // capability flip on another Document row cannot widen it silently.
        let mut got: Vec<&str> = asset_format::ASSET_FORMATS
            .iter()
            .map(|row| row.ext)
            .filter(|ext| is_office_doc_path(Path::new(&format!("file.{ext}"))))
            .collect();
        got.sort_unstable();
        assert_eq!(got, ["docx", "odt", "pptx", "xlsx"]);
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
    fn walk_entry_fast_path_matches_full_canonicalization() {
        let root = std::env::temp_dir().join(format!(
            "basalt-walk-entry-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("docs")).unwrap();
        let note = root.join("docs/intro.md");
        std::fs::write(&note, "test").unwrap();
        let canonical_root = canonicalize(&root).unwrap();

        for (raw_entry, is_symlink) in
            [(note.clone(), false), (root.join("docs/missing.md"), false)]
        {
            let fast = VaultPath::from_walk_entry(&canonical_root, &raw_entry, is_symlink);
            let full = VaultPath::from_fs_path(&root, &raw_entry);
            assert_eq!(fast, full, "entry: {raw_entry:?}");
        }

        let outside = root.with_extension("outside");
        std::fs::write(&outside, "outside").unwrap();
        assert!(matches!(
            VaultPath::from_walk_entry(&canonical_root, &outside, false),
            Err(PathError::OutsideVault(_))
        ));
        #[cfg(unix)]
        {
            let link = root.join("docs/linked.md");
            std::os::unix::fs::symlink(&outside, &link).unwrap();
            let fast = VaultPath::from_walk_entry(&canonical_root, &link, true);
            let full = VaultPath::from_fs_path(&root, &link);
            assert_eq!(fast, full);
            assert!(fast.is_err(), "symlink to outside must be rejected");
            std::fs::remove_file(link).unwrap();
        }
        std::fs::remove_file(outside).unwrap();
        std::fs::remove_dir_all(root).unwrap();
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
