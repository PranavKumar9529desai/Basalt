use std::path::PathBuf;

use basalt_types::frontmatter_bounds;
use serde::Serialize;

use crate::app_state::AppState;
use crate::commands::common::{index_upsert_on, register_self_writes_on};
use crate::error::{AppError, AppResult};

/// Undo keeps the previous bytes in memory; past this the operation simply has
/// no undo rather than a partial restore.
const UNDO_MAX_BYTES: usize = 64 * 1024 * 1024;

/// Tags starting with `prefix`, most-used first — feeds editor and property
/// autocomplete. Keys are canonical (lowercase); display casing is a tag
/// record concern (ADR-108).
pub fn autocomplete_tags(prefix: String, state: &AppState) -> AppResult<Vec<String>> {
    let session = state.session()?;
    let vault = session.vault.read();
    Ok(vault.tag_suggestions(&prefix, 100))
}

#[derive(Serialize, ts_rs::TS)]
pub struct TagCount {
    /// Canonical tag key (no leading `#`).
    pub tag: String,
    /// Notes carrying exactly this tag.
    #[ts(type = "number")]
    pub count: u64,
    /// Notes carrying this tag or any child — what the pane tree shows.
    #[ts(type = "number")]
    pub recursive: u64,
}

/// Every tag in the vault with its direct and subtree note counts, sorted by
/// subtree count descending then name — feeds the Tags pane.
pub fn get_tag_counts(state: &AppState) -> AppResult<Vec<TagCount>> {
    let session = state.session()?;
    let vault = session.vault.read();

    Ok(vault
        .tag_counts()
        .into_iter()
        .map(|(tag, count, recursive)| TagCount {
            tag,
            count,
            recursive,
        })
        .collect())
}

/// Validate a user-supplied tag name and return it as typed.
///
/// Identity rules (charset, empty segments, pseudo-tags) come from
/// [`basalt_types::TagKey`]; note text keeps the caller's casing so a rename
/// does not silently lowercase what the user wrote.
fn validate_tag_name(raw: &str) -> AppResult<String> {
    let name = raw.trim().to_string();
    basalt_types::TagKey::parse(&name).map_err(|error| AppError::Validation(error.to_string()))?;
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
pub fn tag_rename(old_tag: String, new_tag: String, state: &AppState) -> AppResult<u64> {
    let new_tag = validate_tag_name(&new_tag)?;
    tag_rename_impl(&old_tag, &new_tag, &state)
}

/// Testable core of [`tag_rename`] — see the wrapper for the wire contract.
fn tag_rename_impl(old_tag: &str, new_tag: &str, state: &AppState) -> AppResult<u64> {
    let session = state.session()?;
    let vault_root = session.path.clone();

    // Scan (read lock): candidate notes from the indexed paths — no disk
    // write happens while the read guard is alive; every mutation below
    // needs a write guard and would self-deadlock on it.
    let mut changed: Vec<(String, PathBuf, String, String)> = Vec::new();
    {
        let vault = session.vault.read();
        for path in vault.note_paths() {
            let fs_path = match basalt_types::VaultPath::new(&path) {
                Ok(vp) => vp.to_fs_path(&vault_root),
                Err(_) => PathBuf::from(&path),
            };
            let Ok(content) = std::fs::read_to_string(&fs_path) else {
                // The index outruns disk (renamed-away note not yet pruned):
                // skip it rather than aborting the whole rename.
                continue;
            };
            let next = transform_note_content(&content, old_tag, new_tag);
            if next != content {
                changed.push((path, fs_path, content, next));
            }
        }
    }

    if changed.is_empty() {
        return Ok(0);
    }

    // 1. Self-write markers BEFORE the disk I/O.
    let paths: Vec<PathBuf> = changed
        .iter()
        .map(|(_, fs_path, _, _)| fs_path.clone())
        .collect();
    register_self_writes_on(&session.self_writes, &paths);

    // 2. Disk writes; roll back markers on any failure.
    for (path, fs_path, _, content) in &changed {
        if let Err(e) = std::fs::write(fs_path, content) {
            for p in &paths {
                crate::core::write_choke::rollback_self_write_on(&session.self_writes, p);
            }
            return Err(AppError::Io(format!("failed to write '{path}': {e}")));
        }
    }

    // 3. Vault cache + search index (same authority as the indexing layer).
    {
        let mut vault = session.vault.write();
        for (path, _, _, content) in &changed {
            vault.add_note(path, content);
        }
        drop(vault);
        for (path, _, _, content) in &changed {
            index_upsert_on(&session.search, path, content);
        }
    }

    // 4. Undo snapshot: the previous bytes of every rewritten note. Over the
    // cap the slot is cleared rather than offering a partial restore.
    let total: usize = changed
        .iter()
        .map(|(path, _, previous, _)| path.len() + previous.len())
        .sum();
    let snapshot = (total <= UNDO_MAX_BYTES).then(|| crate::app_state::TagUndoSnapshot {
        vault_root: vault_root.clone(),
        entries: changed
            .iter()
            .map(|(path, _, previous, _)| (path.clone(), previous.clone()))
            .collect(),
    });
    *state.tag_undo.write() = snapshot;

    Ok(changed.len() as u64)
}

/// What a rename would touch, without writing anything.
#[derive(Serialize, ts_rs::TS)]
pub struct TagRenamePlan {
    pub old_tag: String,
    pub new_tag: String,
    #[ts(type = "number")]
    pub notes: u64,
    #[ts(type = "number")]
    pub subtags: u64,
    pub files: Vec<String>,
}

/// Preview a rename from the derived tag index: exact holders plus every
/// descendant, deduplicated. The apply step still scans disk, so this is the
/// count the user confirms, not a guarantee of identical byte output.
pub fn plan_tag_rename(
    old_tag: String,
    new_tag: String,
    state: &AppState,
) -> AppResult<TagRenamePlan> {
    let new_tag = if new_tag.trim().is_empty() {
        String::new()
    } else {
        validate_tag_name(&new_tag)?
    };
    plan_tag_rename_impl(&old_tag, &new_tag, &state)
}

/// Testable core of [`plan_tag_rename`].
fn plan_tag_rename_impl(
    old_tag: &str,
    new_tag: &str,
    state: &AppState,
) -> AppResult<TagRenamePlan> {
    let old = basalt_types::TagKey::parse(old_tag.trim())
        .map_err(|error| AppError::Validation(error.to_string()))?;
    let session = state.session()?;
    let vault = session.vault.read();
    let prefix = format!("{}/", old.as_str());
    let subtags = vault
        .tag_counts()
        .iter()
        .filter(|(key, _, _)| key.starts_with(&prefix))
        .count() as u64;
    let mut files = vault.tag_notes_including_children(old.as_str());
    files.sort();
    files.dedup();
    let notes = files.len() as u64;
    files.truncate(50);
    Ok(TagRenamePlan {
        old_tag: old.as_str().to_string(),
        new_tag: new_tag.to_string(),
        notes,
        subtags,
        files,
    })
}

/// Undo the last tag rename/delete from the in-memory snapshot.
pub fn undo_tag_rename(state: &AppState) -> AppResult<u64> {
    undo_tag_rename_impl(&state)
}

fn undo_tag_rename_impl(state: &AppState) -> AppResult<u64> {
    let session = state.session()?;
    let snapshot = state.tag_undo.write().take();
    let Some(snapshot) = snapshot else {
        return Err(AppError::Validation("nothing to undo".to_string()));
    };
    if snapshot.vault_root != session.path {
        return Err(AppError::Validation(
            "the vault changed; the last tag operation was not restored".to_string(),
        ));
    }

    let paths: Vec<PathBuf> = snapshot
        .entries
        .iter()
        .map(|(path, _)| match basalt_types::VaultPath::new(path) {
            Ok(vp) => vp.to_fs_path(&session.path),
            Err(_) => PathBuf::from(path),
        })
        .collect();
    register_self_writes_on(&session.self_writes, &paths);
    for ((path, content), fs_path) in snapshot.entries.iter().zip(&paths) {
        if let Err(error) = std::fs::write(fs_path, content) {
            for p in &paths {
                crate::core::write_choke::rollback_self_write_on(&session.self_writes, p);
            }
            return Err(AppError::Io(format!("failed to restore '{path}': {error}")));
        }
    }
    {
        let mut vault = session.vault.write();
        for (path, content) in &snapshot.entries {
            vault.add_note(path, content);
        }
        drop(vault);
        for (path, content) in &snapshot.entries {
            index_upsert_on(&session.search, path, content);
        }
    }
    Ok(snapshot.entries.len() as u64)
}

/// Delete `tag` from every note in the vault (inline + frontmatter).
pub fn tag_delete(tag: String, state: &AppState) -> AppResult<u64> {
    let tag = validate_tag_name(&tag)?;
    tag_delete_impl(&tag, &state)
}

/// Testable core of [`tag_delete`].
fn tag_delete_impl(tag: &str, state: &AppState) -> AppResult<u64> {
    tag_rename_impl(tag, "", state)
}

/// The one fence decision for the vault-wide rewrite. Line offsets index the
/// same `content.lines()` view the rewrite helper has always used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FrontmatterShape {
    /// Strict leaf-crate block, BOM-free with a bare `---` closer.
    Canonical { yaml_end: usize, body_start: usize },
    /// Fence the strict rule rejects (padding, leading whitespace, closer at
    /// EOF) but which the command has always rewritten as YAML.
    LegacyBlock { yaml_end: usize, body_start: usize },
    /// Fence-shaped note whose YAML the command has only ever walked as body
    /// text (BOM, `...` closer, four dashes, unclosed block). EXPAND keeps that
    /// byte-for-byte; CONTRACT decides whether these become canonical or no-ops.
    LegacyInline,
    /// No fence at all.
    None,
}

fn classify_frontmatter(content: &str) -> FrontmatterShape {
    if let Some(bounds) = frontmatter_bounds(content) {
        let closer = content[bounds.close_start..].lines().next().unwrap_or("");
        if !content.starts_with('\u{feff}') && closer == "---" {
            let yaml_end = line_at_byte(content, bounds.close_start);
            return FrontmatterShape::Canonical {
                yaml_end,
                body_start: yaml_end + 1,
            };
        }
        return FrontmatterShape::LegacyInline;
    }
    if content.starts_with('\u{feff}') {
        return FrontmatterShape::LegacyInline;
    }

    let lines: Vec<&str> = content.lines().collect();
    if lines.first().is_some_and(|first| first.trim() == "---") {
        if let Some(yaml_end) = (1..lines.len()).find(|&i| lines[i].trim() == "---") {
            return FrontmatterShape::LegacyBlock {
                yaml_end,
                body_start: yaml_end + 1,
            };
        }
    }
    if lines
        .first()
        .is_some_and(|first| first.trim().starts_with("---"))
    {
        return FrontmatterShape::LegacyInline;
    }
    FrontmatterShape::None
}

fn line_at_byte(content: &str, byte: usize) -> usize {
    content.as_bytes()[..byte]
        .iter()
        .filter(|&&b| b == b'\n')
        .count()
}

/// Rewrite a single note's content so that `tag` no longer appears: inline
/// `#tag` hashtags in the body (plus nested `#tag/child` hashtags, which
/// follow the parent) and the frontmatter `tags:` YAML list. `replacement` is
/// what `#tag` / the list entries become; pass `""` to delete the tag.
///
/// Returns `content` unchanged when nothing matched.
fn transform_note_content(content: &str, tag: &str, replacement: &str) -> String {
    let Some(operand) = TagOperand::new(tag, replacement) else {
        return content.to_string();
    };
    let shape = classify_frontmatter(content);
    let lines: Vec<String> = content.lines().map(String::from).collect();
    let mut out = String::new();

    match shape {
        FrontmatterShape::Canonical {
            yaml_end,
            body_start,
        }
        | FrontmatterShape::LegacyBlock {
            yaml_end,
            body_start,
        } => {
            let fm_lines = rewrite_frontmatter_tags(&lines[1..yaml_end], &operand);
            out.push_str(&lines[0]);
            for l in fm_lines {
                out.push('\n');
                out.push_str(&l);
            }
            out.push('\n');
            out.push_str(&lines[yaml_end]);

            if body_start < lines.len() {
                let body_text = lines[body_start..].join("\n");
                out.push('\n');
                out.push_str(&rewrite_inline_tags(&body_text, &operand));
            }
        }
        FrontmatterShape::LegacyInline | FrontmatterShape::None => {
            let body_text = lines.join("\n");
            out.push_str(&rewrite_inline_tags(&body_text, &operand));
        }
    }

    if content.ends_with('\n') {
        out.push('\n');
    }
    out
}

/// Rewrite the frontmatter `tags:` list to `replacement`, preserving nested
/// children (`foo/bar` → `replacement/bar`). Returns the rewritten lines.
fn rewrite_frontmatter_tags(lines: &[String], operand: &TagOperand) -> Vec<String> {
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
            if operand.matches(&entry) {
                if !operand.replacement.is_empty() {
                    out_entries.push(operand.replacement.clone());
                }
            } else if operand.is_child(&entry) {
                if !operand.replacement.is_empty() {
                    out_entries.push(format!("{}{}", operand.replacement, operand.suffix(&entry)));
                }
            } else {
                out_entries.push(entry);
            }
        }

        let mut result = lines[..i].iter().map(|s| s.to_string()).collect::<Vec<_>>();
        if out_entries.is_empty() {
            // A bare `tags:` key is invalid YAML for the indexer (ADR-107), so
            // emptying a list must leave a valid empty sequence.
            result.push(format!("{key_indent}tags: []"));
        } else {
            result.push(format!("{key_indent}tags:"));
            for e in out_entries {
                result.push(format!("{key_indent}  - {e}"));
            }
        }
        result.extend(lines[block_end..].iter().map(|s| s.to_string()));
        return result;
    }
    lines.iter().map(|s| s.to_string()).collect()
}

/// One rewrite operand: canonical identity for matching, the user's typed
/// casing for the replacement. Child suffixes keep their original spelling.
struct TagOperand {
    key: basalt_types::TagKey,
    segments: usize,
    replacement: String,
}

impl TagOperand {
    fn new(tag: &str, replacement: &str) -> Option<Self> {
        let raw = tag.trim().trim_start_matches('#');
        let key = basalt_types::TagKey::parse(raw).ok()?;
        let segments = key.depth();
        Some(Self {
            key,
            segments,
            replacement: replacement.to_string(),
        })
    }

    fn matches(&self, raw: &str) -> bool {
        basalt_types::TagKey::parse(raw).is_ok_and(|key| key == self.key)
    }

    fn is_child(&self, raw: &str) -> bool {
        basalt_types::TagKey::parse(raw).is_ok_and(|key| key.is_descendant_of(&self.key))
    }

    fn suffix(&self, raw: &str) -> String {
        let rest: Vec<&str> = raw.split('/').skip(self.segments).collect();
        if rest.is_empty() {
            String::new()
        } else {
            format!("/{}", rest.join("/"))
        }
    }
}

/// Rewrite `#tag` occurrences with the same byte class the parser scans, so
/// `#Ideas`, `#ideas`, and non-ASCII tags all match the canonical operand.
fn rewrite_inline_tags(text: &str, operand: &TagOperand) -> String {
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'#' && (i == 0 || bytes[i - 1].is_ascii_whitespace()) {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && basalt_types::tag::is_tag_name_byte(bytes[end]) {
                end += 1;
            }
            if end > start {
                let raw = &text[start..end];
                if operand.matches(raw) {
                    if !operand.replacement.is_empty() {
                        out.push('#');
                        out.push_str(&operand.replacement);
                    }
                    i = end;
                    continue;
                }
                if operand.is_child(raw) {
                    if !operand.replacement.is_empty() {
                        out.push('#');
                        out.push_str(&operand.replacement);
                        out.push_str(&operand.suffix(raw));
                    }
                    i = end;
                    continue;
                }
            }
        }
        let ch = text[i..].chars().next().expect("non-empty remainder");
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

#[path = "tags_tests.rs"]
#[cfg(test)]
mod tests;
