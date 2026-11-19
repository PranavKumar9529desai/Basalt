//! Surgical `[[wikilink]]`-only rewriting for note renames.
//!
//! A note rename must keep every other note that references it working. This
//! module rewrites the *target* portion of `[[...]]` links while preserving
//! aliases, anchors, and surrounding text — it never touches prose or the
//! YAML structure itself, so a rewrite is safe to diff and write back.
//!
//! A single linear token scan, mirroring the extractor's zero-AST philosophy
//! (`metadata::extract_metadata`): measure the raw text, splice replacements
//! from the end so byte offsets stay valid.

use crate::markdown_links::{markdown_note_target, scan_markdown_link};
use basalt_types::link_key::{link_keys, normalize_link_target};
use basalt_types::path_utils::stem_of;
use std::path::Path;

/// Strip only the final extension segment of a path-like string, keeping any
/// directory components. `"_attachments/foo.png"` → `"_attachments/foo"`;
/// `"_attachments/foo"` (no dot) is returned unchanged.
pub fn strip_last_ext(s: &str) -> &str {
    let slash = s.rfind('/').map_or(0, |v| v + 1);
    match s[slash..].rfind('.') {
        Some(dot) => &s[..slash + dot],
        None => s,
    }
}

/// The old/new names of a renamed note.
///
/// Matching delegates to the one spelling table
/// ([`basalt_types::link_key::link_keys`]): a target matches when its final
/// segment is any normalized spelling the old file answered to. That is what
/// makes `[[sketch.excalidraw]]` → `sketch.excalidraw.md` rename correctly
/// along with every plainer form. The replacement keeps the suffix the author
/// actually wrote (`[[Note.md]]` stays `[[RenamedNote.md]]`), because only the
/// stem portion is substituted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteRename {
    pub old_stem: String,
    pub new_stem: String,
    old_keys: std::collections::HashSet<String>,
}
/// Old/new vault-relative folder path prefixes for a folder rename.
///
/// A folder rename must keep every `[[folder/Note]]`-style link pointing at
/// the moved notes. `PathRename` rewrites the *path portion* of such links
/// while leaving the file segment, aliases, anchors, and bare-name links
/// (`[[Note]]` still resolve after the move — they're name-based) untouched.
///
/// Prefixes are vault-relative with no leading or trailing slash, e.g. old
/// `"Folder/Sub"` → new `"Folder/Docs"`. Matching is case-insensitive per
/// path segment and only fires when the target actually begins with the old
/// folder path and has at least one more segment (a file) after it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PathRename {
    pub old_prefix: String,
    pub new_prefix: String,
}

impl PathRename {
    /// Build from vault-relative prefixes, tolerating sloppy callers
    /// (leading/trailing slashes are stripped).
    pub fn new(old_prefix: &str, new_prefix: &str) -> Self {
        Self {
            old_prefix: old_prefix.trim_matches('/').to_string(),
            new_prefix: new_prefix.trim_matches('/').to_string(),
        }
    }

    /// Byte range `[start, end)` of the old-folder path within `raw` — the
    /// span that must be replaced — when the target begins with the folder
    /// prefix (case-insensitively) plus at least one more segment. Leading
    /// whitespace is preserved before `start`.
    fn prefix_range(&self, raw: &str) -> Option<(usize, usize)> {
        let start = raw.len() - raw.trim_start().len();
        if start == raw.len() {
            return None;
        }
        let core = &raw[start..];
        let old_segs: Vec<&str> = self
            .old_prefix
            .split('/')
            .filter(|s| !s.is_empty())
            .collect();
        if old_segs.is_empty() {
            return None;
        }
        let raw_segs: Vec<&str> = core.split('/').collect();
        // A folder path alone is not a realistic link target — there must be
        // a file segment after the renamed folder.
        if raw_segs.len() <= old_segs.len() {
            return None;
        }
        for (i, seg) in old_segs.iter().enumerate() {
            if i >= raw_segs.len() || !raw_segs[i].eq_ignore_ascii_case(seg) {
                return None;
            }
        }
        let mut end = 0usize;
        for (i, seg) in raw_segs.iter().enumerate() {
            end += seg.len();
            if i + 1 < raw_segs.len() {
                end += 1;
            }
            if i + 1 == old_segs.len() {
                break;
            }
        }
        Some((start, start + end))
    }

    /// True when `raw` is a wikilink target that points inside the renamed
    /// folder (its leading path matches `old_prefix`).
    pub fn matches(&self, raw: &str) -> bool {
        self.prefix_range(raw).is_some()
    }

    /// Rewrite the folder path of a matching target, preserving leading
    /// whitespace, the file segment, and everything after it. Returns the
    /// input unchanged when nothing matches.
    pub fn rewrite(&self, raw: &str) -> Option<String> {
        let (start, end) = self.prefix_range(raw)?;
        let mut out = String::with_capacity(raw.len() + self.new_prefix.len() + 1);
        out.push_str(&raw[..start]);
        out.push_str(&self.new_prefix);
        out.push('/');
        out.push_str(&raw[end..]);
        Some(out)
    }
}

impl NoteRename {
    /// `old_name` is the old file name (extensions allowed, e.g.
    /// `sketch.excalidraw.md`); `new_stem` is the new name without extension,
    /// which the caller re-appends.
    pub fn new(old_name: &str, new_stem: &str) -> Self {
        let old_stem = stem_of(old_name).unwrap_or(old_name).to_string();
        let old_keys = link_keys(old_name, false)
            .into_iter()
            .map(|key| key.key)
            .collect();
        Self {
            old_stem,
            new_stem: new_stem.to_string(),
            old_keys,
        }
    }

    /// True when a raw wikilink target resolves to the note being renamed.
    pub fn matches(&self, target: &str) -> bool {
        let key = normalize_link_target(target);
        let name_key = key.rsplit('/').next().unwrap_or(&key);
        self.old_keys.contains(name_key)
    }

    /// Replacement for a matching target, preserving the folder prefix and the
    /// extension the author wrote (`folder/Note.md` → `folder/NewNote.md`).
    fn replacement(&self, target: &str) -> Option<String> {
        if !self.matches(target) {
            return None;
        }
        let (prefix, basename) = match target.rfind('/') {
            Some(idx) => target.split_at(idx + 1),
            None => ("", target),
        };
        let rest = strip_stem_prefix(basename, &self.old_stem)?;
        Some(format!("{prefix}{}{rest}", self.new_stem))
    }
}

/// `basename` without a leading, case-insensitive `stem`, when present.
fn strip_stem_prefix<'a>(basename: &'a str, stem: &str) -> Option<&'a str> {
    if stem.is_empty() || basename.len() < stem.len() {
        return None;
    }
    let (head, rest) = basename.split_at(stem.len());
    head.eq_ignore_ascii_case(stem).then_some(rest)
}

pub struct WikilinkSpec {
    /// Byte offsets of the whole `[[...]]` span, brackets included.
    pub link_from: usize,
    pub link_to: usize,
    /// Byte offsets of the *target* portion inside `[[...]]` (before any
    /// `|` alias or `#` anchor), with surrounding whitespace trimmed.
    pub target_from: usize,
    pub target_to: usize,
    /// Byte offsets of the anchor text after `#` (before any `|` alias),
    /// trimmed; `None` for plain `[[Target]]` links and empty anchors.
    pub anchor: Option<(usize, usize)>,
}

/// Scan `text` for every `[[...]]` occurrence and return the byte range of
/// each one's target (content before the first `|` or `#`, trimmed) plus the
/// anchor range when the link carries one.
pub fn scan_wikilinks(text: &str) -> Vec<WikilinkSpec> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i + 1 < bytes.len() {
        if bytes[i] == b'[' && bytes[i + 1] == b'[' {
            let content_from = i + 2;
            let mut j = content_from;
            while j + 1 < bytes.len() && !(bytes[j] == b']' && bytes[j + 1] == b']') {
                j += 1;
            }
            if j + 1 < bytes.len() {
                let content = &text[content_from..j];
                // Target ends at the first `|` (alias) or `#` (anchor).
                let mut t = content.len();
                let mut anchor_stop = content.len();
                let mut has_anchor = false;
                for (k, ch) in content.char_indices() {
                    if ch == '|' || ch == '#' {
                        if ch == '#' {
                            has_anchor = true;
                            // The anchor itself ends at the first `|`.
                            anchor_stop = content[k + 1..]
                                .find('|')
                                .map(|rel| k + 1 + rel)
                                .unwrap_or(content.len());
                        }
                        t = k;
                        break;
                    }
                }
                // Trim whitespace off both ends of the target range.
                let mut t_from = 0;
                while t_from < t {
                    let c = content.as_bytes()[t_from];
                    if c == b' ' || c == b'\t' {
                        t_from += 1;
                    } else {
                        break;
                    }
                }
                let mut t_to = t;
                while t_to > t_from {
                    let c = content.as_bytes()[t_to - 1];
                    if c == b' ' || c == b'\t' {
                        t_to -= 1;
                    } else {
                        break;
                    }
                }
                let anchor = if has_anchor {
                    let mut a_from = t + 1;
                    while a_from < anchor_stop {
                        let c = content.as_bytes()[a_from];
                        if c == b' ' || c == b'\t' {
                            a_from += 1;
                        } else {
                            break;
                        }
                    }
                    let mut a_to = anchor_stop;
                    while a_to > a_from {
                        let c = content.as_bytes()[a_to - 1];
                        if c == b' ' || c == b'\t' {
                            a_to -= 1;
                        } else {
                            break;
                        }
                    }
                    (a_from < a_to).then_some((content_from + a_from, content_from + a_to))
                } else {
                    None
                };
                out.push(WikilinkSpec {
                    link_from: i,
                    link_to: j + 2,
                    target_from: content_from + t_from,
                    target_to: content_from + t_to,
                    anchor,
                });
                i = j + 2;
                continue;
            }
            // No closer exists to the right, so no later opener can match.
            break;
        }
        i += 1;
    }
    out
}

/// Rewrite every wikilink in `text` whose target resolves to the renamed note.
///
/// Only the target portion is replaced; path prefixes are kept (`[[a/Note]]`
/// → `[[a/NewName]]`), and aliases/anchors are untouched. Returns the input
/// unchanged when nothing matches.
pub fn rewrite_wikilinks(text: &str, rename: &NoteRename) -> String {
    splice_wikilinks(text, |target| rename.replacement(target))
}

/// Rewrite Markdown-style note links whose destination resolves to the renamed note.
pub fn rewrite_markdown_links(text: &str, rename: &NoteRename) -> String {
    let mut out = String::with_capacity(text.len() + 16);
    let mut cursor = 0;
    let mut i = 0;
    while i < text.len() {
        let Some(spec) = scan_markdown_link(text, i) else {
            i += 1;
            continue;
        };
        if let Some(replaced) =
            rewrite_markdown_dest(&text[spec.target_from..spec.target_to], rename)
        {
            out.push_str(&text[cursor..spec.target_from]);
            out.push_str(&replaced);
            cursor = spec.target_to;
        }
        i = spec.link_to;
    }
    out.push_str(&text[cursor..]);
    out
}

fn rewrite_markdown_dest(dest: &str, rename: &NoteRename) -> Option<String> {
    let split = dest.find(['#', '?']).unwrap_or(dest.len());
    let (path, suffix) = dest.split_at(split);
    let note = markdown_note_target(path)?;
    // `replacement` keeps the extension the author wrote, so the destination
    // is finished here — nothing to re-append.
    let mut out = rename.replacement(note)?;
    out.push_str(suffix);
    Some(out)
}

/// Rewrite every wikilink in `text` whose leading path points inside a
/// renamed folder. The folder path portion is replaced (`[[Folder/Sub/Note]]`
/// → `[[Folder/Docs/Note]]`); the file segment, aliases, and anchors are
/// untouched, and bare-name links are ignored (they stay valid after a move).
/// Returns the input unchanged when nothing matches.
pub fn rewrite_wikilinks_path(text: &str, rename: &PathRename) -> String {
    splice_wikilinks(text, |target| rename.rewrite(target))
}

// ---------------------------------------------------------------------------
// Asset-move rewriting
// ---------------------------------------------------------------------------

/// Old/new vault-relative asset targets (extension-stripped) for embed-target
/// rewriting during asset moves. Boundary-safe: `_attachments/foo` never
/// corrupts `![[foobar.png]]`. Matching is case-insensitive.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetRename {
    pub old_target: String,
    pub new_target: String,
}

impl AssetRename {
    pub fn new(old_target: &str, new_target: &str) -> Self {
        Self {
            old_target: old_target.to_string(),
            new_target: new_target.to_string(),
        }
    }

    pub fn matches(&self, raw: &str) -> bool {
        strip_last_ext(raw.trim()).eq_ignore_ascii_case(&self.old_target)
    }

    fn replacement(&self, raw: &str) -> Option<String> {
        let trimmed = raw.trim();
        if !self.matches(trimmed) {
            return None;
        }
        let mut out = self.new_target.clone();
        if let Some(ext) = Path::new(trimmed).extension().and_then(|e| e.to_str()) {
            out.push('.');
            out.push_str(ext);
        }
        Some(out)
    }
}

/// Rewrite `[[...]]` / `![[...]]` embed targets whose extension-stripped
/// form matches `rename.old_target`, replacing the target with
/// `rename.new_target` + the original extension.
pub fn rewrite_wikilinks_asset(text: &str, rename: &AssetRename) -> String {
    splice_wikilinks(text, |target| rename.replacement(target))
}

/// Splice `[[...]]` targets in `text` with the replacements produced by
/// `rewrite`: for each scanned target, copy the untouched text up to it, then
/// the replacement. A `None` keeps the target as-is.
///
/// Single linear pass, splicing from the start so byte offsets stay valid
/// (mirrors the extractor's zero-AST philosophy).
fn splice_wikilinks(text: &str, rewrite: impl Fn(&str) -> Option<String>) -> String {
    let specs = scan_wikilinks(text);
    let mut out = String::with_capacity(text.len() + 16);
    let mut cursor = 0;
    for spec in &specs {
        let target = &text[spec.target_from..spec.target_to];
        let Some(replaced) = rewrite(target) else {
            continue;
        };
        out.push_str(&text[cursor..spec.target_from]);
        out.push_str(&replaced);
        cursor = spec.target_to;
    }
    out.push_str(&text[cursor..]);
    out
}

#[cfg(test)]
mod tests;
