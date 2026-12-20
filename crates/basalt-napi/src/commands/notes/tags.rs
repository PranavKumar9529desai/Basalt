use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use basalt_types::frontmatter_bounds;
use serde::Serialize;

use crate::app_state::AppState;
use crate::core::session::VaultSession;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{
    BatchCommitItem, BatchCommitOptions, BatchCommitRequest, PrepareOutcome,
};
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

/// Commit every planned rewrite through one write-lane batch: the lane owns
/// the per-path locks, markers, atomic writes and batched tail; `prepare` runs
/// inside that transaction on the bytes read under each per-path lock.
fn commit_rewrites<F>(
    session: &Arc<VaultSession>,
    requests: Vec<BatchCommitRequest>,
    prepare: F,
) -> AppResult<Vec<BatchCommitItem>>
where
    F: FnMut(&BatchCommitRequest, Option<&[u8]>) -> AppResult<PrepareOutcome>,
{
    if requests.is_empty() {
        return Ok(Vec::new());
    }
    let st = WriteState::from_session(session);
    st.commit_batch(requests, BatchCommitOptions::default(), prepare)
}

/// Rename `old_tag` → `new_tag` across every note in the vault.
///
/// For each cached note: the inline `#old` hashtags in the body (plus nested
/// `#old/child` hashtags, which follow the parent) and the frontmatter
/// `tags:` list are rewritten to `new_tag`. Every rewritten note commits
/// through one write-lane batch; the watcher stays silent.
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

    // Scan (read lock): candidate notes whose current text carries the tag.
    // This is only a filter for the batch below: the rewrite itself runs in
    // `prepare`, on the bytes read under the per-path write lock.
    let mut candidates: Vec<(String, PathBuf)> = Vec::new();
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
            if transform_note_content(&content, old_tag, new_tag) != content {
                candidates.push((path, fs_path));
            }
        }
    }

    if candidates.is_empty() {
        return Ok(0);
    }

    // One request per canonical file: the vault can hold one note under a
    // relative and an absolute key, and the batch rejects duplicate targets.
    let mut relative_by_abs: HashMap<PathBuf, String> = HashMap::new();
    for (path, fs_path) in candidates {
        let abs = basalt_types::path_utils::canonicalize(&fs_path).unwrap_or(fs_path);
        relative_by_abs.entry(abs).or_insert(path);
    }
    let requests: Vec<BatchCommitRequest> = relative_by_abs
        .keys()
        .map(|abs| BatchCommitRequest::new(abs.clone()))
        .collect();
    // Undo snapshot: the locked bytes of every note actually rewritten.
    let mut previous: Vec<(String, String)> = Vec::new();
    commit_rewrites(&session, requests, |request, existing| {
        let Some(existing) = existing else {
            return Ok(PrepareOutcome::Skip);
        };
        let Ok(content) = std::str::from_utf8(existing) else {
            return Ok(PrepareOutcome::Skip);
        };
        let next = transform_note_content(content, old_tag, new_tag);
        if next == content {
            return Ok(PrepareOutcome::Skip);
        }
        if let Some(path) = relative_by_abs.get(&request.abs) {
            previous.push((path.clone(), content.to_string()));
        }
        Ok(PrepareOutcome::Apply(next))
    })?;

    // Undo snapshot: the previous bytes of every rewritten note. Over the
    // cap the slot is cleared rather than offering a partial restore.
    let total: usize = previous
        .iter()
        .map(|(path, content)| path.len() + content.len())
        .sum();
    let rewritten = previous.len() as u64;
    let snapshot = (total <= UNDO_MAX_BYTES).then(|| crate::app_state::TagUndoSnapshot {
        vault_root: vault_root.clone(),
        entries: previous,
    });
    *state.tag_undo.write() = snapshot;

    Ok(rewritten)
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

    let mut contents: HashMap<PathBuf, String> = HashMap::new();
    let mut requests = Vec::with_capacity(snapshot.entries.len());
    for (path, content) in &snapshot.entries {
        let fs_path = match basalt_types::VaultPath::new(path) {
            Ok(vp) => vp.to_fs_path(&session.path),
            Err(_) => PathBuf::from(path),
        };
        let key =
            basalt_types::path_utils::canonicalize(&fs_path).unwrap_or_else(|_| fs_path.clone());
        contents.insert(key.clone(), content.clone());
        requests.push(BatchCommitRequest::new(key));
    }

    // Restore inside the lane's `prepare`, on the locked bytes: unchanged
    // files are skipped instead of blindly overwritten.
    let items = commit_rewrites(&session, requests, |request, existing| {
        let Some(existing) = existing else {
            return Ok(PrepareOutcome::Skip);
        };
        let Some(content) = contents.get(&request.abs) else {
            return Ok(PrepareOutcome::Skip);
        };
        if existing == content.as_bytes() {
            return Ok(PrepareOutcome::Skip);
        }
        Ok(PrepareOutcome::Apply(content.clone()))
    })?;
    Ok(items
        .iter()
        .filter(|item| matches!(item, BatchCommitItem::Applied(_)))
        .count() as u64)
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

/// Maps a strict leaf-crate byte offset onto the `content.lines()` view.
fn line_at_byte(content: &str, byte: usize) -> usize {
    content.as_bytes()[..byte]
        .iter()
        .filter(|b| **b == b'\n')
        .count()
}

/// Rewrite a single note's content so that `tag` no longer appears: inline
/// `#tag` hashtags in the body (plus nested `#tag/child` hashtags, which
/// follow the parent) and, when the strict leaf bounds find a block, its
/// `tags:` YAML list. `replacement` is what `#tag` / the list entries become;
/// pass `""` to delete the tag.
///
/// Returns `content` unchanged when nothing matched.
fn transform_note_content(content: &str, tag: &str, replacement: &str) -> String {
    let Some(operand) = TagOperand::new(tag, replacement) else {
        return content.to_string();
    };
    let bounds = frontmatter_bounds(content);
    let lines: Vec<String> = content.lines().map(String::from).collect();
    let mut out = String::new();

    if let Some(bounds) = bounds {
        let yaml_end = line_at_byte(content, bounds.close_start);
        let body_start = line_at_byte(content, bounds.body_start);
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
    } else {
        let body_text = lines.join("\n");
        out.push_str(&rewrite_inline_tags(&body_text, &operand));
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
