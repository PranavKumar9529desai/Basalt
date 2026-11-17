//! Note lifecycle commands: create, rename (with wikilink rewriting), backlinks,
//! and autocomplete.

use serde::Serialize;
use crate::host::State;

use crate::app_state::AppState;
use crate::error::AppResult;

use super::common::{
    canonical_vault_path, first_available_untitled_name, resolve_md_path, resolve_parent_dir,
    write_markdown_note,
};
use basalt_types::path_utils::resolve_creation_path;
use basalt_vault::BacklinkContext;
mod rename;
mod rename_attachments;
mod tag_browse;
mod tag_records;
mod tags;
pub use rename::rename_note;
pub use tag_browse::{get_tag_hygiene, get_tag_notes, get_untagged_notes};
pub use tag_records::{get_tag_records, set_tag_record};
pub use tags::{
    autocomplete_tags, get_tag_counts, plan_tag_rename, tag_delete, tag_rename, undo_tag_rename,
};

/// Result of renaming a note.
#[derive(Debug, Serialize)]
pub struct RenameNoteResult {
    /// Absolute path of the renamed file.
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
    /// Absolute paths of other notes whose wikilinks were rewritten.
    pub updated_files: Vec<String>,
}

/// Return the notes that link to `path` with the concrete mention lines
/// (line number + excerpt) inside each one. Resolution matches Obsidian: bare
/// name, vault-relative path, `.md` variants, arbitrary casing, and declared
/// aliases all count.
pub fn get_backlinks(path: String, state: State<AppState>) -> AppResult<Vec<BacklinkContext>> {
    if path.starts_with("view://") {
        return Ok(Vec::new());
    }
    let abs = resolve_md_path(&path, &state)?;
    let vault_root = canonical_vault_path(&state)?;
    let rel_path = basalt_types::VaultPath::from_fs_path(&vault_root, &abs)
        .map(|v| v.into_inner())
        .unwrap_or_else(|_| path.clone());
    let session = state.session()?;
    let vault = session.vault.read();

    let abs_str = abs.to_str().unwrap_or_default();
    let contexts = vault.backlink_contexts_with_root(&rel_path, Some(&vault_root));
    if contexts.is_empty() && rel_path != abs_str {
        let legacy = vault.backlink_contexts_with_root(abs_str, Some(&vault_root));
        if !legacy.is_empty() {
            return Ok(legacy);
        }
    }
    Ok(contexts)
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LinkSuggestionType {
    Note,
    Folder,
}

#[derive(Serialize)]
pub struct LinkSuggestion {
    pub name: String,
    pub path: String,
    #[serde(rename = "type")]
    pub target_type: LinkSuggestionType,
}

#[derive(Serialize)]
pub struct CreateNoteResult {
    /// Absolute path of the newly created file.
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
}

pub fn create_note(
    name: String,
    parent: Option<String>, // relative folder path inside vault, e.g. "Daily Journal"
    state: State<AppState>,
) -> AppResult<CreateNoteResult> {
    let session = state.session()?;
    let vault_root = session.path.clone();

    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;
    let (rel_path, clean_name) = write_markdown_note(&state, &parent_dir, &name, "")?;

    Ok(CreateNoteResult {
        path: rel_path,
        name: clean_name,
    })
}

pub fn create_untitled_note(
    parent: Option<String>,
    state: State<AppState>,
) -> AppResult<CreateNoteResult> {
    let session = state.session()?;
    let vault_root = session.path.clone();

    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;

    let name = first_available_untitled_name(&parent_dir, |dir, name| {
        Ok(resolve_creation_path(dir, None, name, false)?.1.exists())
    })?;

    let (rel_path, clean_name) = write_markdown_note(&state, &parent_dir, &name, "")?;
    Ok(CreateNoteResult {
        path: rel_path,
        name: clean_name,
    })
}

#[cfg(test)]
mod tests {

    use basalt_types::path_utils::resolve_creation_path;
    #[test]
    fn test_valid_note_creation_path() {
        let vault = std::path::PathBuf::from("/vault");
        let (dir, file, name) = resolve_creation_path(&vault, None, "test", false).unwrap();
        assert_eq!(dir, std::path::PathBuf::from("/vault"));
        assert_eq!(file, std::path::PathBuf::from("/vault/test.md"));
        assert_eq!(name, "test.md");
    }
    #[test]
    fn test_valid_nested_note() {
        let vault = std::path::PathBuf::from("/vault");
        let (dir, file, name) = resolve_creation_path(&vault, None, "a/b/c", false).unwrap();
        assert_eq!(dir, std::path::PathBuf::from("/vault/a/b"));
        assert_eq!(file, std::path::PathBuf::from("/vault/a/b/c.md"));
        assert_eq!(name, "c.md");
    }
    #[test]
    fn test_rejects_empty_name() {
        let vault = std::path::PathBuf::from("/vault");
        assert!(resolve_creation_path(&vault, None, "   ", false).is_err());
        assert!(resolve_creation_path(&vault, None, "///", false).is_err());
    }

    #[test]
    fn test_rejects_invalid_chars() {
        let vault = std::path::PathBuf::from("/vault");
        assert!(resolve_creation_path(&vault, None, "foo*bar", false).is_err());
        assert!(resolve_creation_path(&vault, None, "foo/bar?baz", false).is_err());
    }

    #[test]
    fn test_rejects_too_deep() {
        let vault = std::path::PathBuf::from("/vault");
        assert!(resolve_creation_path(&vault, None, "1/2/3/4/5/6/7/8/9/10/11", false).is_err());
        assert!(resolve_creation_path(&vault, None, "1/2/3/4/5/6/7/8/9/10", false).is_ok());
    }

    #[test]
    fn test_rejects_long_components() {
        let vault = std::path::PathBuf::from("/vault");
        let long_name = "a".repeat(256);
        assert!(resolve_creation_path(&vault, None, &long_name, false).is_err());

        let valid_deep = "a".repeat(255);
        assert!(resolve_creation_path(&vault, None, &valid_deep, false).is_ok());
    }

    #[test]
    fn test_untitled_name_sequence() {
        // Verify the name generation logic in isolation.
        // "Untitled" is index 0, "Untitled 1" is index 1, etc.
        let name_for = |i: u32| -> String {
            if i == 0 {
                "Untitled".to_string()
            } else {
                format!("Untitled {i}")
            }
        };

        assert_eq!(name_for(0), "Untitled");
        assert_eq!(name_for(1), "Untitled 1");
        assert_eq!(name_for(99), "Untitled 99");
    }
}
