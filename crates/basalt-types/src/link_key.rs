//! Link identity — the ONE definition of which wikilink spellings name a file.
//!
//! Every consumer derives from here: vault backlinks (`basalt-vault`), rename
//! rewriting (`basalt-parser`), and the renderer's tree index (these keys are
//! pushed in the BTRE payload, so the webview only does map lookups). That is
//! the point: an extension rule (`.excalidraw` → `.excalidraw.md`, `.md`
//! stripping) must never be re-written per surface, which is exactly how
//! `![[Record Format.excalidraw]]` used to resolve in one place and not
//! another.
//!
//! The same table owns path scoping: a leading `/` is vault-root exact, `./`
//! and `../` are relative to the linking note, and an empty path names the
//! linking note itself. Sources that know where a link was written pass that
//! path in; source-less callers keep the bare-key behaviour.

use std::borrow::Cow;

use unicode_normalization::UnicodeNormalization;

use crate::path_utils::stem_of;
use crate::wikilink::wikilink_target;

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

    /// True when the key spells the whole vault path, so a vault-root or
    /// source-relative lookup may answer it. Name and tail keys never do.
    #[must_use]
    pub fn is_exact_path(self) -> bool {
        self <= Self::PathWithoutExtension
    }
}

/// One spelling a wikilink may use to name a file, plus its precedence rank.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkKey {
    pub key: String,
    pub rank: LinkRank,
}

/// Canonical text form shared by link targets and the keys files publish:
/// NFC, NBSP as a plain space, trimmed. Case is preserved.
///
/// ASCII input is already canonical (no NFC composition or NBSP possible), so
/// it borrows the trimmed slice with zero heap allocation.
#[must_use]
pub fn canonical_link_text(raw: &str) -> Cow<'_, str> {
    if raw.is_ascii() {
        return Cow::Borrowed(raw.trim());
    }
    let normalized: String = raw
        .nfc()
        .map(|ch| if ch == '\u{a0}' { ' ' } else { ch })
        .collect();
    let trimmed = normalized.trim();
    if trimmed.len() == normalized.len() {
        Cow::Owned(normalized)
    } else {
        Cow::Owned(trimmed.to_string())
    }
}

/// What a normalized link path selects.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LinkLookup {
    /// Empty path: the link names the note it was written in.
    SourceNote,
    /// A vault-root (`/…`) or source-relative (`./`, `../`) path. Only exact
    /// path spellings may answer it — never a name or a tail.
    ExactPath(String),
    /// A bare target: every published spelling may answer it.
    Key(String),
}

/// Classify raw link text, resolving source-relative forms against the note
/// that wrote them. `source_path` is `None` where the caller cannot know it.
#[must_use]
pub fn link_lookup(raw: &str, source_path: Option<&str>) -> LinkLookup {
    let key = normalize_link_target(raw);
    if key.is_empty() {
        return match source_path {
            Some(source) if !source.is_empty() => LinkLookup::SourceNote,
            _ => LinkLookup::Key(key),
        };
    }
    if let Some(root) = key.strip_prefix('/') {
        return LinkLookup::ExactPath(root.trim_start_matches('/').to_string());
    }
    let relative = key == "." || key == ".." || key.starts_with("./") || key.starts_with("../");
    if relative {
        if let Some(source) = source_path {
            return LinkLookup::ExactPath(relative_path_from(source, &key).to_lowercase());
        }
    }
    LinkLookup::Key(key)
}

/// Resolve `target` (`./x`, `../x`) against the folder holding `source_path`.
/// Segments above the vault root are dropped; a trailing slash is kept so
/// folder links stay distinguishable. Case is preserved so creation paths keep
/// the source folder's spelling; matching lowercases the result.
#[must_use]
pub fn relative_path_from(source_path: &str, target: &str) -> String {
    let source_slash = source_path.replace('\\', "/");
    let source = canonical_link_text(&source_slash);
    let mut segments: Vec<&str> = source.split('/').filter(|part| !part.is_empty()).collect();
    segments.pop();
    for part in target.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                segments.pop();
            }
            other => segments.push(other),
        }
    }
    let mut out = segments.join("/");
    if target.ends_with('/') && !out.is_empty() {
        out.push('/');
    }
    out
}

/// Normalize raw link text into the comparable key form: NFC, NBSP as space,
/// trim, drop the `|alias` (and the trailing `\` escaping it), then drop the
/// `#anchor`, turn internal `\` path separators into `/`, lowercase. No
/// extension handling — that lives in [`link_keys`], the only place that knows
/// a file's spellings.
#[must_use]
pub fn normalize_link_target(raw: &str) -> String {
    canonical_link_target(raw).to_lowercase()
}

/// Borrowing companion of [`normalize_link_target`]: ASCII input without
/// alias/anchor/backslash separators stays a borrowed trimmed/lowercased slice
/// (or inline-allocated only when case changes); the Unicode/general path
/// delegates to [`normalize_link_target`].
#[must_use]
pub fn normalize_link_target_cow(raw: &str) -> Cow<'_, str> {
    if raw.is_ascii() && !raw.bytes().any(|b| b == b'|' || b == b'#') {
        let trimmed = raw.trim_matches(|c: char| c.is_ascii_whitespace());
        let trimmed = trimmed.strip_suffix('\\').unwrap_or(trimmed);
        if !trimmed.as_bytes().contains(&b'\\') {
            let trimmed = trimmed.trim_matches(|c: char| c.is_ascii_whitespace());
            if !trimmed.bytes().any(|b| b.is_ascii_uppercase()) {
                return Cow::Borrowed(trimmed);
            }
            return Cow::Owned(trimmed.to_ascii_lowercase());
        }
    }
    Cow::Owned(normalize_link_target(raw))
}

/// Case-preserving companion of [`normalize_link_target`]: the target text a
/// link names, with the alias and anchor dropped and `\` separators repaired.
/// Creation paths use it so a written note keeps the author's casing.
#[must_use]
pub fn canonical_link_target(raw: &str) -> String {
    let target = wikilink_target(raw);
    canonical_link_text(&target.replace('\\', "/")).into_owned()
}

/// Every spelling `link_keys` accepts for `path`, best rank first, deduped.
///
/// `is_folder` adds the trailing-slash forms Obsidian uses for folder links
/// (`[[docs/]]`). Keys are always forward-slash, lowercased.
#[must_use]
pub fn link_keys(path: &str, is_folder: bool) -> Vec<LinkKey> {
    let mut out = Vec::with_capacity(6);
    link_keys_into(path, is_folder, &mut out);
    out
}

/// [`link_keys`] into a caller-owned buffer: clears `out` first so hot
/// callers (vault-wide claim building) reuse one allocation per scan.
pub fn link_keys_into(path: &str, is_folder: bool, out: &mut Vec<LinkKey>) {
    out.clear();
    let path_slash = path.replace('\\', "/");
    let normalized = canonical_link_text(&path_slash);
    let path = normalized.trim_matches('/');
    if path.is_empty() {
        return;
    }
    let lower = path.to_lowercase();
    let name_start = lower.rfind('/').map_or(0, |i| i + 1);
    let name = &lower[name_start..];
    let parent = &lower[..name_start];

    push_key(out, lower.clone(), LinkRank::ExactPath);

    if is_folder {
        push_key(out, format!("{lower}/"), LinkRank::ExactPath);
        push_key(out, name.to_string(), LinkRank::ExactName);
        push_key(out, format!("{name}/"), LinkRank::ExactName);
        return;
    }

    if let Some(bare) = strip_final_extension(name) {
        push_key(
            out,
            format!("{parent}{bare}"),
            LinkRank::PathWithoutExtension,
        );
    }
    push_key(out, name.to_string(), LinkRank::ExactName);
    if let Some(bare) = strip_final_extension(name) {
        push_key(out, bare.to_string(), LinkRank::NameWithoutExtension);
    }
    if let Some(stem) = stem_of(name) {
        let stem = stem.to_lowercase();
        if stem != name {
            push_key(out, format!("{parent}{stem}"), LinkRank::PathStem);
            push_key(out, stem.clone(), LinkRank::NameStem);
        }
    }
    // Relative tails: `[[notes/b]]` names `deep/notes/b.md`.
    for (index, _) in lower.match_indices('/') {
        let tail = &lower[index + 1..];
        push_key(out, tail.to_string(), LinkRank::PathTail);
        if let Some(bare) = strip_final_extension(tail) {
            push_key(out, bare.to_string(), LinkRank::PathTail);
        }
        if let Some(stem) = stem_of(tail) {
            let stem = stem.to_lowercase();
            if stem != tail {
                push_key(out, stem, LinkRank::PathTailStem);
            }
        }
    }
    out.sort_by_key(|key| key.rank);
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

/// Does `target` (raw link text, written in `source_path` when known) name the
/// file at `path`? Source-relative and vault-root forms only accept exact-path
/// keys; a bare target accepts every published spelling.
#[must_use]
pub fn link_matches_path(
    target: &str,
    source_path: Option<&str>,
    path: &str,
    is_folder: bool,
) -> bool {
    match link_lookup(target, source_path) {
        LinkLookup::SourceNote => source_path.is_some_and(|source| {
            canonical_link_text(&source.replace('\\', "/")).to_lowercase()
                == canonical_link_text(&path.replace('\\', "/")).to_lowercase()
        }),
        LinkLookup::ExactPath(key) => {
            !key.is_empty()
                && link_keys(path, is_folder)
                    .iter()
                    .any(|entry| entry.rank.is_exact_path() && entry.key == key)
        }
        LinkLookup::Key(key) => {
            !key.is_empty()
                && link_keys(path, is_folder)
                    .iter()
                    .any(|entry| entry.key == key)
        }
    }
}

/// Where a candidate sits relative to the note that linked it, best first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum LinkProximity {
    SameFolder = 0,
    /// The candidate's folder contains the source's.
    Ancestor = 1,
    /// The candidate's folder sits inside the source's.
    Descendant = 2,
    Elsewhere = 3,
}

/// Proximity class plus distance: folder levels between the two notes, or the
/// candidate's depth when they are unrelated.
#[must_use]
pub fn link_proximity(source_path: &str, candidate_path: &str) -> (LinkProximity, usize) {
    let source_dir = parent_dir(source_path);
    let candidate_dir = parent_dir(candidate_path);
    if source_dir == candidate_dir {
        return (LinkProximity::SameFolder, 0);
    }
    let source_depth = dir_depth(source_dir);
    let candidate_depth = dir_depth(candidate_dir);
    if is_ancestor_dir(candidate_dir, source_dir) {
        return (LinkProximity::Ancestor, source_depth - candidate_depth);
    }
    if is_ancestor_dir(source_dir, candidate_dir) {
        return (LinkProximity::Descendant, candidate_depth - source_depth);
    }
    (LinkProximity::Elsewhere, candidate_depth)
}

/// Deterministic order between two notes answering the same link written in
/// `source_path`: proximity first (same folder, ancestor, descendant), then
/// shortest path, then Rust's spelling rank, then path.
#[must_use]
pub fn compare_link_candidates(
    source_path: &str,
    a: (&str, LinkRank),
    b: (&str, LinkRank),
) -> std::cmp::Ordering {
    let (a_class, a_distance) = link_proximity(source_path, a.0);
    let (b_class, b_distance) = link_proximity(source_path, b.0);
    a_class
        .cmp(&b_class)
        .then(a_distance.cmp(&b_distance))
        .then(dir_depth(parent_dir(a.0)).cmp(&dir_depth(parent_dir(b.0))))
        .then(a.1.cmp(&b.1))
        .then_with(|| a.0.to_lowercase().cmp(&b.0.to_lowercase()))
}

fn parent_dir(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

fn dir_depth(dir: &str) -> usize {
    if dir.is_empty() {
        0
    } else {
        dir.split('/').count()
    }
}

/// `ancestor` is a strict-or-equal folder prefix of `of`; the vault root (`""`)
/// contains every folder.
fn is_ancestor_dir(ancestor: &str, of: &str) -> bool {
    if ancestor == of {
        return true;
    }
    if ancestor.is_empty() {
        return true;
    }
    of.strip_prefix(ancestor)
        .is_some_and(|rest| rest.starts_with('/'))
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

    fn matches(target: &str, path: &str) -> bool {
        link_matches_path(target, None, path, false)
    }

    fn matches_from(target: &str, source: &str, path: &str) -> bool {
        link_matches_path(target, Some(source), path, false)
    }

    #[test]
    fn excalidraw_shorthand_is_a_key_of_the_md_file() {
        let keys = keys("Record Format.excalidraw.md");
        assert!(keys.contains(&(
            "record format.excalidraw".to_string(),
            LinkRank::PathWithoutExtension
        )));
        assert!(matches(
            "Record Format.excalidraw",
            "Record Format.excalidraw.md"
        ));
        assert!(matches(
            "Record Format.excalidraw.md",
            "Record Format.excalidraw.md"
        ));
    }

    #[test]
    fn nested_excalidraw_shorthand_resolves_case_insensitively() {
        assert!(matches(
            "excalidraw/ASGI Server.excalidraw",
            "Excalidraw/ASGI Server.excalidraw.md"
        ));
        assert!(!matches(
            "excalidraw/other",
            "Excalidraw/ASGI Server.excalidraw.md"
        ));
    }

    #[test]
    fn alias_and_anchor_are_ignored() {
        assert_eq!(
            normalize_link_target(" Record Format.excalidraw#Heading |shown "),
            "record format.excalidraw"
        );
        assert!(matches(
            "Record Format.excalidraw#Heading|shown",
            "Record Format.excalidraw.md"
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
        assert!(matches("board", "board.canvas"));
        assert!(matches("sprint", "sprint.kanban.md"));
        assert!(matches("sprint.kanban", "sprint.kanban.md"));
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
        assert!(nested.contains(&("excalidraw/asgi server".to_string(), LinkRank::PathStem)));
        assert!(nested.contains(&("asgi server".to_string(), LinkRank::NameStem)));
    }

    #[test]
    fn relative_path_tails_resolve() {
        assert!(matches("notes/b", "deep/notes/b.md"));
        assert!(matches("notes/b.md", "deep/notes/b.md"));
        assert!(matches(
            "Excalidraw/ASGI Server.excalidraw",
            "Vault/Excalidraw/ASGI Server.excalidraw.md"
        ));
        assert!(!matches("other/notes/b", "deep/notes/b.md"));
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
        assert!(link_matches_path("Folder/Sub/", None, "Folder/Sub", true));
    }

    #[test]
    fn target_text_normalizes_nfc_nbsp_and_escapes() {
        assert_eq!(
            normalize_link_target(" Cafe\u{301} "),
            normalize_link_target("Caf\u{e9}")
        );
        assert_eq!(normalize_link_target("My\u{a0}Note"), "my note");
        assert_eq!(normalize_link_target("Note\\|Alias"), "note");
        assert_eq!(normalize_link_target("Note|Alias#Anchor"), "note");
        assert_eq!(normalize_link_target("Note#Anchor|Alias"), "note");
    }

    #[test]
    fn borrowed_normalizer_matches_reference_normalizer() {
        for raw in [
            "Note",
            "  Note  ",
            "Note|Alias",
            "Note\\|Alias",
            "Note\\\\|Alias",
            "Note\\",
            "Folder\\Note",
            "  Folder\\Note#Head|x ",
            "Cafe\u{301}",
            "Caf\u{e9}",
            "My\u{a0}Note",
            "#Heading",
            "|Alias",
            "",
            "a/b/c",
            "A.EXCALIDRAW.MD",
            ".hidden",
            "foo.",
            "foo..bar",
        ] {
            assert_eq!(
                normalize_link_target_cow(raw).as_ref(),
                normalize_link_target(raw),
                "normalizer parity for {raw:?}"
            );
        }
    }

    #[test]
    fn internal_backslashes_are_path_separators() {
        assert_eq!(normalize_link_target("notes\\b"), "notes/b");
        assert_eq!(normalize_link_target("notes\\b\\|Alias"), "notes/b");
        // The trailing escape before an alias is still only an escape.
        assert_eq!(normalize_link_target("Note\\"), "note");
        assert_eq!(normalize_link_target("Note\\\\|Alias"), "note/");
        assert!(matches_from("notes\\b", "source.md", "notes/b.md"));
        assert_eq!(
            link_lookup("./sub\\b", Some("notes/a.md")),
            LinkLookup::ExactPath("notes/sub/b".into())
        );
        assert_eq!(
            link_lookup("..\\up", Some("notes/sub/a.md")),
            LinkLookup::ExactPath("notes/up".into())
        );
    }

    #[test]
    fn link_keys_into_reuses_and_clears_the_buffer() {
        let mut out = Vec::new();
        link_keys_into("notes/a.md", false, &mut out);
        let first = out.clone();
        assert!(!first.is_empty());
        link_keys_into("", false, &mut out);
        assert!(out.is_empty(), "an empty path clears the buffer");
        link_keys_into("notes/a.md", false, &mut out);
        assert_eq!(out, first);
    }

    #[test]
    fn nfc_and_nbsp_spellings_match_the_file() {
        assert!(matches(" Cafe\u{301} ", "Caf\u{e9}.md"));
        assert!(matches("My\u{a0}Note", "My Note.md"));
    }

    #[test]
    fn empty_path_names_the_source_note() {
        assert_eq!(
            link_lookup("#Heading", Some("notes/a.md")),
            LinkLookup::SourceNote
        );
        assert!(matches_from("#Heading", "notes/a.md", "notes/a.md"));
        assert!(!matches_from("#Heading", "notes/a.md", "notes/b.md"));
    }

    #[test]
    fn relative_paths_resolve_from_the_source_folder() {
        assert_eq!(
            link_lookup("./b", Some("notes/sub/a.md")),
            LinkLookup::ExactPath("notes/sub/b".into())
        );
        assert_eq!(
            link_lookup("../b", Some("notes/sub/a.md")),
            LinkLookup::ExactPath("notes/b".into())
        );
        assert!(matches_from("./b", "notes/sub/a.md", "notes/sub/b.md"));
        assert!(matches_from("../b", "notes/sub/a.md", "notes/b.md"));
        assert!(!matches_from("../b", "notes/sub/a.md", "deep/notes/b.md"));
    }

    #[test]
    fn leading_root_paths_have_no_suffix_fallback() {
        assert_eq!(
            link_lookup("/notes/b", Some("deep/source.md")),
            LinkLookup::ExactPath("notes/b".into())
        );
        assert!(matches_from("/notes/b", "deep/source.md", "notes/b.md"));
        assert!(!matches_from(
            "/notes/b",
            "deep/source.md",
            "deep/notes/b.md"
        ));
        assert!(!matches_from("/b", "deep/source.md", "deep/notes/b.md"));
        assert!(matches_from("/notes/b.md", "deep/source.md", "notes/b.md"));
    }

    #[test]
    fn explicit_extension_spellings_stay_exact_under_root_paths() {
        assert!(matches_from("/notes/b.md", "source.md", "notes/b.md"));
        assert!(!matches_from("/notes/b.md", "source.md", "notes/b.canvas"));
    }

    #[test]
    fn proximity_prefers_same_folder_then_ancestors_descendants_and_depth() {
        let source = "deep/notes/source.md";
        assert_eq!(
            link_proximity(source, "deep/notes/other.md"),
            (LinkProximity::SameFolder, 0)
        );
        assert_eq!(
            link_proximity(source, "deep/other.md"),
            (LinkProximity::Ancestor, 1)
        );
        assert_eq!(
            link_proximity(source, "deep/notes/sub/other.md"),
            (LinkProximity::Descendant, 1)
        );
        assert_eq!(
            link_proximity(source, "elsewhere/other.md"),
            (LinkProximity::Elsewhere, 1)
        );

        let mut candidates = [
            ("elsewhere/plan.md", LinkRank::NameWithoutExtension),
            ("deep/notes/plan.md", LinkRank::NameWithoutExtension),
            ("deep/plan.md", LinkRank::NameWithoutExtension),
        ];
        candidates.sort_by(|a, b| compare_link_candidates(source, *a, *b));
        assert_eq!(
            candidates.iter().map(|(path, _)| *path).collect::<Vec<_>>(),
            vec!["deep/notes/plan.md", "deep/plan.md", "elsewhere/plan.md"]
        );
    }

    #[test]
    fn path_segments_above_the_root_are_dropped() {
        assert_eq!(relative_path_from("notes/a.md", "../../../b"), "b");
    }
}
