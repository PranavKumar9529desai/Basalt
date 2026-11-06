//! Link identity — the ONE definition of which wikilink spellings name a file.
//!
//! Every consumer derives from here: vault backlinks (`basalt-vault`), rename
//! rewriting (`basalt-parser`), and the renderer's tree index (these keys are
//! pushed in the BTRE payload, so the webview only does map lookups). That is
//! the point: an extension rule (`.excalidraw` → `.excalidraw.md`, `.md`
//! stripping) must never be re-written per surface, which is exactly how
//! `![[Record Format.excalidraw]]` used to resolve in one place and not
//! another.

use crate::path_utils::stem_of;

/// Rank of a link key. Lower wins when two files claim the same spelling.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u8)]
pub enum LinkRank {
    /// The verbatim vault-relative path (`notes/a.md`).
    ExactPath = 0,
    /// The path with its final extension dropped (`notes/a`).
    PathWithoutExtension = 1,
    /// The file name alone (`a.md`).
    ExactName = 2,
    /// The file name with its final extension dropped (`a`).
    NameWithoutExtension = 3,
    /// The path with the document compound suffix dropped (`x.excalidraw` → `x`).
    PathStem = 4,
    /// The file name with the document compound suffix dropped.
    NameStem = 5,
    /// A relative tail of the path (`notes/b` for `deep/notes/b.md`) — Obsidian
    /// resolves the shortest unambiguous tail.
    PathTail = 6,
    /// A relative tail with the document compound suffix dropped.
    PathTailStem = 7,
}

impl LinkRank {
    /// Inverse of the `u8` wire tag written into the BTRE payload.
    #[must_use]
    pub fn from_wire(tag: u8) -> Option<Self> {
        Some(match tag {
            0 => Self::ExactPath,
            1 => Self::PathWithoutExtension,
            2 => Self::ExactName,
            3 => Self::NameWithoutExtension,
            4 => Self::PathStem,
            5 => Self::NameStem,
            6 => Self::PathTail,
            7 => Self::PathTailStem,
            _ => return None,
        })
    }

    #[must_use]
    pub fn as_wire(self) -> u8 {
        self as u8
    }
}

/// One spelling a wikilink may use to name a file, plus its precedence rank.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkKey {
    pub key: String,
    pub rank: LinkRank,
}

/// Normalize raw link text into the comparable key form: drop the `|alias` and
/// `#anchor` parts, trim, lowercase. No extension handling — that lives in
/// [`link_keys`], the only place that knows a file's spellings.
#[must_use]
pub fn normalize_link_target(raw: &str) -> String {
    let end = raw
        .find(['|', '#'])
        .unwrap_or(raw.len());
    raw[..end].trim().to_lowercase()
}

/// Every spelling `link_keys` accepts for `path`, best rank first, deduped.
///
/// `is_folder` adds the trailing-slash forms Obsidian uses for folder links
/// (`[[docs/]]`). Keys are always forward-slash, lowercased.
#[must_use]
pub fn link_keys(path: &str, is_folder: bool) -> Vec<LinkKey> {
    let normalized = path.replace('\\', "/");
    let path = normalized.trim_matches('/');
    if path.is_empty() {
        return Vec::new();
    }
    let lower = path.to_lowercase();
    let name_start = lower.rfind('/').map_or(0, |i| i + 1);
    let name = &lower[name_start..];
    let parent = &lower[..name_start];

    let mut out: Vec<LinkKey> = Vec::with_capacity(6);
    push_key(&mut out, lower.clone(), LinkRank::ExactPath);

    if is_folder {
        push_key(&mut out, format!("{lower}/"), LinkRank::ExactPath);
        push_key(&mut out, name.to_string(), LinkRank::ExactName);
        push_key(&mut out, format!("{name}/"), LinkRank::ExactName);
        return out;
    }

    if let Some(bare) = strip_final_extension(name) {
        push_key(
            &mut out,
            format!("{parent}{bare}"),
            LinkRank::PathWithoutExtension,
        );
    }
    push_key(&mut out, name.to_string(), LinkRank::ExactName);
    if let Some(bare) = strip_final_extension(name) {
        push_key(&mut out, bare.to_string(), LinkRank::NameWithoutExtension);
    }
    if let Some(stem) = stem_of(name) {
        let stem = stem.to_lowercase();
        if stem != name {
            push_key(&mut out, format!("{parent}{stem}"), LinkRank::PathStem);
            push_key(&mut out, stem.clone(), LinkRank::NameStem);
        }
    }
    // Relative tails: `[[notes/b]]` names `deep/notes/b.md`.
    for (index, _) in lower.match_indices('/') {
        let tail = &lower[index + 1..];
        push_key(&mut out, tail.to_string(), LinkRank::PathTail);
        if let Some(bare) = strip_final_extension(tail) {
            push_key(&mut out, bare.to_string(), LinkRank::PathTail);
        }
        if let Some(stem) = stem_of(tail) {
            let stem = stem.to_lowercase();
            if stem != tail {
                push_key(&mut out, stem, LinkRank::PathTailStem);
            }
        }
    }
    out.sort_by_key(|key| key.rank);
    out
}

/// Insert `key`, keeping the best (lowest) rank when it is already present.
fn push_key(out: &mut Vec<LinkKey>, key: String, rank: LinkRank) {
    if key.is_empty() {
        return;
    }
    if let Some(existing) = out.iter_mut().find(|entry| entry.key == key) {
        if rank < existing.rank {
            existing.rank = rank;
        }
        return;
    }
    out.push(LinkKey { key, rank });
}

/// The file name with its final `.ext` segment dropped; `None` when there is
/// no extension (`"a"`, `"a/b"`) or the name is a bare dotfile.
fn strip_final_extension(name: &str) -> Option<&str> {
    let dot = name.rfind('.')?;
    if dot == 0 || dot + 1 == name.len() {
        return None;
    }
    Some(&name[..dot])
}

/// Does `target` (raw link text) name the file at `path`?
#[must_use]
pub fn link_matches_path(target: &str, path: &str, is_folder: bool) -> bool {
    let key = normalize_link_target(target);
    if key.is_empty() {
        return false;
    }
    link_keys(path, is_folder)
        .iter()
        .any(|entry| entry.key == key)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(path: &str) -> Vec<(String, LinkRank)> {
        link_keys(path, false)
            .into_iter()
            .map(|entry| (entry.key, entry.rank))
            .collect()
    }

    #[test]
    fn excalidraw_shorthand_is_a_key_of_the_md_file() {
        let keys = keys("Record Format.excalidraw.md");
        assert!(keys.contains(&(
            "record format.excalidraw".to_string(),
            LinkRank::PathWithoutExtension
        )));
        assert!(link_matches_path(
            "Record Format.excalidraw",
            "Record Format.excalidraw.md",
            false
        ));
        assert!(link_matches_path(
            "Record Format.excalidraw.md",
            "Record Format.excalidraw.md",
            false
        ));
    }

    #[test]
    fn nested_excalidraw_shorthand_resolves_case_insensitively() {
        assert!(link_matches_path(
            "excalidraw/ASGI Server.excalidraw",
            "Excalidraw/ASGI Server.excalidraw.md",
            false
        ));
        assert!(!link_matches_path(
            "excalidraw/other",
            "Excalidraw/ASGI Server.excalidraw.md",
            false
        ));
    }

    #[test]
    fn alias_and_anchor_are_ignored() {
        assert_eq!(
            normalize_link_target(" Record Format.excalidraw#Heading |shown "),
            "record format.excalidraw"
        );
        assert!(link_matches_path(
            "Record Format.excalidraw#Heading|shown",
            "Record Format.excalidraw.md",
            false
        ));
    }

    #[test]
    fn plain_note_keeps_bare_name_and_path_forms() {
        let keys = keys("notes/a.md");
        assert!(keys.contains(&("notes/a.md".to_string(), LinkRank::ExactPath)));
        assert!(keys.contains(&("notes/a".to_string(), LinkRank::PathWithoutExtension)));
        assert!(keys.contains(&("a.md".to_string(), LinkRank::ExactName)));
        assert!(keys.contains(&("a".to_string(), LinkRank::NameWithoutExtension)));
        assert_eq!(keys.len(), 4, "no compound suffix to strip: {keys:?}");
    }

    #[test]
    fn canvas_and_kanban_links_resolve_without_extension() {
        assert!(link_matches_path("board", "board.canvas", false));
        assert!(link_matches_path("sprint", "sprint.kanban.md", false));
        assert!(link_matches_path("sprint.kanban", "sprint.kanban.md", false));
    }

    #[test]
    fn bare_stem_of_drawing_is_ranked_below_the_exact_name() {
        let root_keys = keys("Record Format.excalidraw.md");
        let stem = root_keys
            .iter()
            .find(|(key, _)| key == "record format")
            .expect("stem key present");
        // Root-level file: the path form and the name form are the same key,
        // so the better rank survives the dedupe.
        assert_eq!(stem.1, LinkRank::PathStem);

        let nested = keys("Excalidraw/ASGI Server.excalidraw.md");
        assert!(nested.contains(&(
            "excalidraw/asgi server".to_string(),
            LinkRank::PathStem
        )));
        assert!(nested.contains(&("asgi server".to_string(), LinkRank::NameStem)));
    }

    #[test]
    fn relative_path_tails_resolve() {
        assert!(link_matches_path(
            "notes/b",
            "deep/notes/b.md",
            false
        ));
        assert!(link_matches_path(
            "notes/b.md",
            "deep/notes/b.md",
            false
        ));
        assert!(link_matches_path(
            "Excalidraw/ASGI Server.excalidraw",
            "Vault/Excalidraw/ASGI Server.excalidraw.md",
            false
        ));
        assert!(!link_matches_path("other/notes/b", "deep/notes/b.md", false));
    }

    #[test]
    fn folder_keys_cover_path_name_and_trailing_slash() {
        let keys: Vec<String> = link_keys("Folder/Sub", true)
            .into_iter()
            .map(|entry| entry.key)
            .collect();
        assert!(keys.contains(&"folder/sub".to_string()));
        assert!(keys.contains(&"folder/sub/".to_string()));
        assert!(keys.contains(&"sub".to_string()));
        assert!(keys.contains(&"sub/".to_string()));
        assert!(link_matches_path("Folder/Sub/", "Folder/Sub", true));
    }
}
