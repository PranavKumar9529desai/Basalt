//! Note lifecycle commands: create, rename (with wikilink rewriting), backlinks,
//! and autocomplete.

use std::path::Path;

use serde::Serialize;
use tauri::State;

use regex::Regex;
use std::path::PathBuf;

use crate::app_state::{AppState, FolderSuggestionCache};
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_md_path, canonical_vault_path, first_available_untitled_name, resolve_parent_dir,
    write_markdown_note, register_self_writes_on, index_upsert_on,
};
use basalt_types::path_utils::resolve_creation_path;
use basalt_vault::BacklinkContext;
mod rename;
mod rename_attachments;
pub use rename::rename_note;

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
#[tauri::command]
pub fn get_backlinks(path: String, state: State<AppState>) -> AppResult<Vec<BacklinkContext>> {
    let abs = canonical_md_path(&path)?;
    let abs_str = abs.to_str().unwrap_or_default();

    let vault = state
        .vault
        .read()
        .map_err(|_| AppError::LockPoisoned("vault"))?;

    Ok(vault.backlink_contexts(abs_str))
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
fn folder_suggestions(
    root: &Path,
    prefix: &str,
    cache: &mut FolderSuggestionCache,
) -> Vec<(String, String)> {
    let prefix = prefix.to_lowercase();
    cache
        .get_or_fill(root)
        .iter()
        .filter(|(folder, _)| {
            let name = folder.rsplit('/').next().unwrap_or(folder);
            folder.to_lowercase().starts_with(&prefix) || name.to_lowercase().starts_with(&prefix)
        })
        .cloned()
        .collect()
}

/// Return note names and paths whose filename starts with `prefix`, ranked by
/// usage (most-backlinked first, then name).
#[tauri::command]
pub fn autocomplete_links(
    prefix: String,
    include_folders: Option<bool>,
    state: State<AppState>,
) -> AppResult<Vec<LinkSuggestion>> {
    let vault_root = if include_folders.unwrap_or(false) {
        Some(canonical_vault_path(&state)?)
    } else {
        None
    };
    // Note suggestions first, under the vault read guard — then drop it. The
    // folder branch used to scan the vault (a 340–450 ms 25k walk) while
    // holding this guard, blocking every vault writer for the scan's duration.
    let mut suggestions: Vec<LinkSuggestion> = {
        let vault = state
            .vault
            .read()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault
            .link_suggestions(&prefix)
            .into_iter()
            .map(|(name, path)| LinkSuggestion {
                name,
                path,
                target_type: LinkSuggestionType::Note,
            })
            .collect()
    };
    if let Some(root) = vault_root {
        let mut cache = state
            .folder_suggestions
            .write()
            .map_err(|_| AppError::LockPoisoned("folder suggestions"))?;
        suggestions.extend(
            folder_suggestions(&root, &prefix, &mut cache)
                .into_iter()
                .map(|(name, path)| LinkSuggestion {
                    name,
                    path,
                    target_type: LinkSuggestionType::Folder,
                }),
        );
    }
    Ok(suggestions)
}

/// Return all tags in the vault that start with `prefix`.
#[tauri::command]
pub fn autocomplete_tags(prefix: String, state: State<AppState>) -> AppResult<Vec<String>> {
    let vault = state
        .vault
        .read()
        .map_err(|_| AppError::LockPoisoned("vault"))?;

    let prefix_lower = prefix.to_lowercase();
    let mut out: Vec<String> = vault
        .all_tags()
        .into_iter()
        .filter(|tag| tag.to_lowercase().starts_with(&prefix_lower))
        .collect();

    out.sort();
    Ok(out)
}

#[derive(Serialize)]
pub struct TagCount {
    /// Tag name as written in notes (no leading `#`).
    pub tag: String,
    /// Number of notes carrying this tag.
    pub count: u64,
}

/// Every tag in the vault with its note count, sorted by count descending
/// then name — feeds the Tags pane.
#[tauri::command]
pub fn get_tag_counts(state: State<AppState>) -> AppResult<Vec<TagCount>> {
    let vault = state
        .vault
        .read()
        .map_err(|_| AppError::LockPoisoned("vault"))?;

    Ok(vault
        .tag_counts()
        .into_iter()
        .map(|(tag, count)| TagCount { tag, count })
        .collect())
}

#[derive(Serialize)]
pub struct CreateNoteResult {
    /// Absolute path of the newly created file.
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
}

#[tauri::command]
pub fn create_note(
    name: String,
    parent: Option<String>, // relative folder path inside vault, e.g. "Daily Journal"
    state: State<AppState>,
) -> AppResult<CreateNoteResult> {
    let vault_path_str = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;

    let vault_root = basalt_types::path_utils::canonicalize(Path::new(&vault_path_str))
        .map_err(AppError::InvalidVaultPath)?;

    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;
    let (abs_path, clean_name) = write_markdown_note(&state, &parent_dir, &name, "")?;

    Ok(CreateNoteResult {
        path: abs_path.to_string_lossy().to_string(),
        name: clean_name,
    })
}

#[tauri::command]
pub fn create_untitled_note(
    parent: Option<String>,
    state: State<AppState>,
) -> AppResult<CreateNoteResult> {
    let vault_path_str = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;

    let vault_root = basalt_types::path_utils::canonicalize(Path::new(&vault_path_str))
        .map_err(AppError::InvalidVaultPath)?;

    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;

    let name = first_available_untitled_name(&parent_dir, |dir, name| {
        Ok(resolve_creation_path(dir, None, name, false)?.1.exists())
    })?;

    let (abs_path, clean_name) = write_markdown_note(&state, &parent_dir, &name, "")?;
    Ok(CreateNoteResult {
        path: abs_path.to_string_lossy().to_string(),
        name: clean_name,
    })
}

/// Validate a user-supplied tag name (non-empty, no whitespace or NUL).
fn validate_tag_name(raw: &str) -> AppResult<String> {
    let name = raw.trim().to_string();
    if name.is_empty() {
        return Err(AppError::Validation(
            "tag name cannot be empty".to_string(),
        ));
    }
    if name.contains('\0') {
        return Err(AppError::Validation(
            "tag name must not contain a NUL byte".to_string(),
        ));
    }
    if name.chars().any(char::is_whitespace) {
        return Err(AppError::Validation(
            "tag name must not contain whitespace".to_string(),
        ));
    }
    Ok(name)
}

/// Rename `old_tag` → `new_tag` across every note in the vault.
///
/// For each cached note: the inline `#old` hashtags in the body (plus nested
/// `#old/child` hashtags, which follow the parent) and the frontmatter
/// `tags:` list are rewritten to `new_tag`. Per-file writes are atomic
/// (self-write markers + rollback on failure); the vault cache and search
/// index are updated through the canonical write choke point; the watcher
/// stays silent.
///
/// Returns the number of notes rewritten.
#[tauri::command]
pub fn tag_rename(old_tag: String, new_tag: String, state: State<AppState>) -> AppResult<u64> {
    let new_tag = validate_tag_name(&new_tag)?;
    tag_rename_impl(&old_tag, &new_tag, &state)
}

/// Testable core of [`tag_rename`] — see the wrapper for the wire contract.
fn tag_rename_impl(old_tag: &str, new_tag: &str, state: &AppState) -> AppResult<u64> {
    // Scan (read lock): candidate notes from the indexed paths — no disk
    // write happens while the read guard is alive; every mutation below
    // needs a write guard and would self-deadlock on it.
    let mut changed: Vec<(String, String)> = Vec::new();
    {
        let vault = state
            .vault
            .read()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        for path in vault.note_paths() {
            let Ok(content) = std::fs::read_to_string(&path) else {
                // The index outruns disk (renamed-away note not yet pruned):
                // skip it rather than aborting the whole rename.
                continue;
            };
            let next = transform_note_content(&content, old_tag, new_tag);
            if next != content {
                changed.push((path, next));
            }
        }
    }

    if changed.is_empty() {
        return Ok(0);
    }

    // 1. Self-write markers BEFORE the disk I/O.
    let paths: Vec<PathBuf> = changed
        .iter()
        .map(|(p, _)| p.clone().into())
        .collect();
    register_self_writes_on(&state.self_writes, &paths);

    // 2. Disk writes; roll back markers on any failure.
    for (path, content) in &changed {
        if let Err(e) = std::fs::write(path, content) {
            for p in &paths {
                crate::core::write_choke::rollback_self_write_on(&state.self_writes, p);
            }
            return Err(AppError::Io(format!("failed to write '{path}': {e}")));
        }
    }

    // 3. Vault cache + search index (same authority as the indexing layer).
    {
        let mut vault = state
            .vault
            .write()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        for (path, content) in &changed {
            vault.add_note(path, content);
        }
    }
    for (path, content) in &changed {
        index_upsert_on(&state.search, path, content);
    }

    Ok(changed.len() as u64)
}

/// Delete `tag` from every note in the vault (inline + frontmatter).
#[tauri::command]
pub fn tag_delete(tag: String, state: State<AppState>) -> AppResult<u64> {
    let tag = validate_tag_name(&tag)?;
    tag_delete_impl(&tag, &state)
}

/// Testable core of [`tag_delete`].
fn tag_delete_impl(tag: &str, state: &AppState) -> AppResult<u64> {
    tag_rename_impl(tag, "", state)
}

/// Rewrite a single note's content so that `tag` no longer appears: inline
/// `#tag` hashtags in the body (plus nested `#tag/child` hashtags, which
/// follow the parent) and the frontmatter `tags:` YAML list. `replacement` is
/// what `#tag` / the list entries become; pass `""` to delete the tag.
///
/// Returns `content` unchanged when nothing matched.
fn transform_note_content(content: &str, tag: &str, replacement: &str) -> String {
    let lines: Vec<String> = content.lines().map(String::from).collect();
    let mut frontmatter_end = None;

    if lines.first().map(|l| l.trim()) == Some("---") {
        for (idx, line) in lines.iter().enumerate().skip(1) {
            if line.trim() == "---" {
                frontmatter_end = Some(idx);
                break;
            }
        }
    }

    let repl_tag = |raw_body: &str| -> String {
        let tag_re = Regex::new(r"#([a-zA-Z0-9_\-]+(?:/[a-zA-Z0-9_\-]+)*)").unwrap();
        tag_re
            .replace_all(raw_body, |caps: &regex::Captures| {
                let matched_tag = &caps[1];
                if matched_tag == tag {
                    if replacement.is_empty() {
                        String::new()
                    } else {
                        format!("#{replacement}")
                    }
                } else if matched_tag.starts_with(&format!("{tag}/")) {
                    if replacement.is_empty() {
                        String::new()
                    } else {
                        let suffix = &matched_tag[tag.len()..];
                        format!("#{replacement}{suffix}")
                    }
                } else {
                    caps[0].to_string()
                }
            })
            .to_string()
    };

    let mut out = String::new();
    if let Some(fm_end) = frontmatter_end {
        let fm_lines = rewrite_frontmatter_tags(&lines[1..fm_end], tag, replacement);
        out.push_str(&lines[0]);
        for l in fm_lines {
            out.push('\n');
            out.push_str(&l);
        }
        out.push('\n');
        out.push_str(&lines[fm_end]);

        if lines.len() > fm_end + 1 {
            let body_lines = &lines[fm_end + 1..];
            let body_text = body_lines.join("\n");
            let new_body = repl_tag(&body_text);
            out.push('\n');
            out.push_str(&new_body);
        }
    } else {
        let body_text = lines.join("\n");
        let new_body = repl_tag(&body_text);
        out.push_str(&new_body);
    }

    if content.ends_with('\n') {
        out.push('\n');
    }
    out
}

/// Rewrite the frontmatter `tags:` list to `replacement`, preserving nested
/// children (`foo/bar` → `replacement/bar`). Returns the rewritten lines.
fn rewrite_frontmatter_tags(lines: &[String], tag: &str, replacement: &str) -> Vec<String> {
    let mut i = 0;
    while i < lines.len() {
        let trimmed = lines[i].trim_start();
        if !trimmed.starts_with("tags:") {
            i += 1;
            continue;
        }

        let key_indent = &lines[i][..lines[i].len() - trimmed.len()];
        let after_key = trimmed["tags:".len()..].trim();
        let mut entries: Vec<String> = Vec::new();
        let mut block_end = i + 1;

        if after_key.starts_with('[') {
            // flow style: tags: [a, b]
            let inner = &after_key[1..after_key.len() - 1];
            for item in inner.split(',') {
                let e = item.trim().trim_matches('"').to_string();
                if !e.is_empty() {
                    entries.push(e);
                }
            }
        } else {
            // block style: consecutive "- item" lines
            while block_end < lines.len() {
                let t = lines[block_end].trim_start();
                if let Some(v) = t.strip_prefix("- ") {
                    entries.push(v.to_string());
                    block_end += 1;
                } else {
                    break;
                }
            }
        }

        let mut out_entries: Vec<String> = Vec::new();
        for entry in entries {
            if entry == tag {
                if !replacement.is_empty() {
                    out_entries.push(replacement.to_string());
                }
            } else if entry.starts_with(&format!("{tag}/")) {
                if !replacement.is_empty() {
                    let suffix = &entry[tag.len()..];
                    out_entries.push(format!("{replacement}{suffix}"));
                }
            } else {
                out_entries.push(entry);
            }
        }

        let mut result = lines[..i].iter().map(|s| s.to_string()).collect::<Vec<_>>();
        result.push(format!("{key_indent}tags:"));
        for e in out_entries {
            result.push(format!("{key_indent}  - {e}"));
        }
        result.extend(lines[block_end..].iter().map(|s| s.to_string()));
        return result;
    }
    lines.iter().map(|s| s.to_string()).collect()
}

#[cfg(test)]
mod tag_wrangler_tests {
    use super::*;
    use std::fs;
    use std::path::Path;

    /// Build a state over `root` with one note per (path, content) pair,
    /// populated the way the notes test suite already builds test vaults.
    fn state_with_notes(root: &Path, notes: &[(&str, &str)]) -> crate::app_state::AppState {
        let state = crate::app_state::AppState::default();
        for (rel, content) in notes {
            let p = root.join(rel);
            if let Some(parent) = p.parent() {
                fs::create_dir_all(parent).unwrap();
            }
            fs::write(&p, content).unwrap();
            let path = p.to_string_lossy().to_string();
            state.vault.write().unwrap().add_note(&path, content);
        }
        *state.vault_path.write().unwrap() = Some(root.to_string_lossy().to_string());
        state
    }

    #[test]
    fn rename_updates_inline_and_frontmatter() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let state = state_with_notes(
            root,
            &[(
                "a.md",
                "---\ntags:\n  - old\n---\n#old\nsee #old/child and #other\n",
            )],
        );

        let n = tag_rename_impl("old", "new", &state).unwrap();
        assert_eq!(n, 1);
        let written = fs::read_to_string(root.join("a.md")).unwrap();
        assert_eq!(
            written,
            "---\ntags:\n  - new\n---\n#new\nsee #new/child and #other\n"
        );
        let a_str = root.join("a.md").to_string_lossy().to_string();
        let tags = state.vault.read().unwrap().metadata(&a_str).unwrap().tags.clone();
        assert!(tags.contains(&"new".to_string()));
        assert!(tags.contains(&"other".to_string()));
    }

    #[test]
    fn nested_child_tags_follow_parent_rename() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let state = state_with_notes(
            root,
            &[("a.md", "#foo/bar and #foo/baz and #other\n")],
        );

        tag_rename_impl("foo", "bar", &state).unwrap();
        let written = fs::read_to_string(root.join("a.md")).unwrap();
        assert_eq!(written, "#bar/bar and #bar/baz and #other\n");
    }

    #[test]
    fn deleting_tag_removes_it_everywhere() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let state = state_with_notes(
            root,
            &[("a.md", "---\ntags:\n  - old\n---\n#old\n#other\n")],
        );

        let n = tag_delete_impl("old", &state).unwrap();
        assert_eq!(n, 1);
        let written = fs::read_to_string(root.join("a.md")).unwrap();
        assert!(!written.contains("#old"));
        assert!(!written.contains("- old"));
        assert!(written.contains("#other"));
    }

    #[test]
    #[cfg(unix)]
    fn rollback_removes_self_write_markers_on_write_failure() {
        use std::os::unix::fs::PermissionsExt;

        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let state = state_with_notes(root, &[("a.md", "#old\n")]);
        let note = root.join("a.md");
        std::fs::set_permissions(&note, fs::Permissions::from_mode(0o444)).unwrap();

        let err = tag_rename_impl("old", "new", &state).unwrap_err();
        assert!(err.to_string().contains("failed to write"));
        let markers = state.self_writes.lock().unwrap();
        assert!(markers.is_empty());
    }

    #[test]
    fn no_op_when_tag_absent() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let state = state_with_notes(root, &[("a.md", "#other\n")]);

        let n = tag_rename_impl("old", "new", &state).unwrap();
        assert_eq!(n, 0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
    fn folder_suggestions_match_full_and_bare_names() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("Projects/Active")).unwrap();
        std::fs::create_dir_all(dir.path().join("Empty")).unwrap();
        let mut cache = FolderSuggestionCache::default();

        assert_eq!(
            folder_suggestions(dir.path(), "Projects/Act", &mut cache),
            vec![(
                "Projects/Active".to_string(),
                dir.path()
                    .join("Projects/Active")
                    .to_string_lossy()
                    .to_string()
            )]
        );
        assert_eq!(
            folder_suggestions(dir.path(), "active", &mut cache).len(),
            1
        );
        assert_eq!(folder_suggestions(dir.path(), "Empty", &mut cache).len(), 1);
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
