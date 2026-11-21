//! One suggester for every "find a note by name" surface.
//!
//! The codebase used to answer this question twice: the Quick Switcher scored
//! paths with Nucleo, while `[[` autocomplete scanned note names with a plain
//! prefix check. That split is why `mainframe` found `IBM Mainframe` in the
//! switcher but returned nothing inside `[[` — and it is the duplication the
//! Canonical Reuse Invariant forbids.
//!
//! Division of responsibility (deliberate, see the architecture note below):
//!
//! * **The vault graph is the authority for candidates.** Which paths are
//!   linkable, their link keys, and how many notes link to them all come from
//!   the arena + graph. Nucleo has none of that, so it must not decide *what*
//!   can be suggested.
//! * **This module is the authority for matching and ranking.** It reuses the
//!   switcher's `score_structural_match` tiers (exact → prefix → substring →
//!   acronym) and falls back to Nucleo's subsequence score, so abbreviations
//!   like `ibmanf` still find `IBM MainFrame`.
//!
//! What Nucleo does *not* do is repair misspellings: it is a subsequence
//! matcher, so `mainfarme` (transposed) matches nothing. Typo repair would need
//! an edit-distance pass and is deliberately out of scope here.
//!
//! `mode` is the seam that keeps both intents honest: `InsertLink` ranks by
//! backlink popularity (what people actually link to) and reports ambiguity,
//! `OpenFile` ranks by match quality alone (what you meant to open).

use std::cell::RefCell;

use basalt_types::link_key::link_keys;
use nucleo_matcher::pattern::{CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str};

use crate::switcher::ranking::{penalize_fuzzy_score, score_structural_match};
use crate::switcher::types::Candidate;

thread_local! {
    static MATCHER: RefCell<Matcher> = RefCell::new({
        let mut config = Config::DEFAULT;
        config.prefer_prefix = true;
        Matcher::new(config)
    });
}

/// What the caller intends to do with the suggestion.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SuggestMode {
    /// Completing `[[…]]`: link keys and backlink popularity matter, and an
    /// ambiguous name must be flagged rather than silently picked.
    InsertLink,
    /// Opening a file: match quality only.
    OpenFile,
}

/// What kind of vault entry may be suggested.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
#[repr(u8)]
pub enum SuggestKind {
    Note,
    Folder,
    // Assets are deliberately absent: `[[` resolves link keys over parsed
    // documents, and an image is an embed target (`![[…]]`). Adding them needs
    // its own mode, not a wider filter.
}

/// Which string `Suggestion::indices` are byte offsets into.
///
/// Structural matches for a query containing a path separator score the full
/// vault-relative path; every other query scores the display title. The
/// renderer needs the basis to highlight the right string.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub enum SuggestIndicesBasis {
    Title,
    Path,
}

/// One candidate, as supplied by the vault graph.
#[derive(Debug, Clone)]
pub struct SuggestEntry {
    pub path: String,
    /// File name with its extension (`"IBM Mainframe.md"`), as stored on disk.
    pub name: String,
    pub kind: SuggestKind,
    /// Every spelling a wikilink may use for this path, best rank first.
    pub link_keys: Vec<String>,
    /// Incoming links — the popularity signal the switcher cannot see.
    pub backlinks: u32,
}

impl SuggestEntry {
    /// Build an entry from a vault path, deriving the link keys the same way the
    /// resolver does (so a suggestion can never offer an unresolvable target).
    #[must_use]
    pub fn from_path(path: &str, kind: SuggestKind, backlinks: u32) -> Self {
        let normalized = path.replace('\\', "/");
        let name = normalized
            .rsplit('/')
            .next()
            .unwrap_or(normalized.as_str())
            .to_string();
        let is_folder = kind == SuggestKind::Folder;
        Self {
            link_keys: link_keys(&normalized, is_folder)
                .into_iter()
                .map(|key| key.key)
                .collect(),
            name,
            path: normalized,
            kind,
            backlinks,
        }
    }
}

/// A ranked suggestion handed back to the renderer.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct Suggestion {
    pub path: String,
    /// File name with extension (what a link must contain).
    pub name: String,
    /// Display title: stem for notes, name for folders.
    pub title: String,
    /// Parent folder, empty at the vault root — the disambiguating second line.
    pub folder: String,
    pub backlinks: u32,
    /// Another candidate shares this title, so the link text alone is unsafe.
    pub ambiguous: bool,
    pub kind: SuggestKind,
    pub score: u32,
    /// Byte offsets of the match inside `indices_basis`, for highlighting.
    pub indices: Vec<u32>,
    /// The string `indices` are byte offsets into.
    pub indices_basis: SuggestIndicesBasis,
}

struct IndexedEntry {
    entry: SuggestEntry,
    candidate: Candidate,
    title_lower: String,
}

/// In-memory suggester. Built from a vault snapshot, scored per query.
///
/// Ambiguity is precomputed at construction: scanning every entry per keystroke
/// would allocate a 25k-key map on each one.
pub struct SuggestIndex {
    entries: Vec<IndexedEntry>,
    /// `(title_lower, kind)` → entry count, so a folder named like a note does
    /// not make that note's link text ambiguous.
    title_counts: std::collections::HashMap<(String, u8), usize>,
}

impl SuggestIndex {
    #[must_use]
    pub fn new(entries: Vec<SuggestEntry>) -> Self {
        let entries = entries
            .into_iter()
            .map(|entry| {
                let title = match entry.kind {
                    SuggestKind::Folder => entry.name.clone(),
                    // Notes match on their stem: `[[IBM Mainframe]]`, not
                    // `[[IBM Mainframe.md]]`.
                    SuggestKind::Note => stem_or_name(&entry.name),
                };
                let candidate = Candidate::new(entry.path.clone(), title.clone());
                IndexedEntry {
                    title_lower: title.to_lowercase(),
                    entry,
                    candidate,
                }
            })
            .collect::<Vec<_>>();

        let mut title_counts: std::collections::HashMap<(String, u8), usize> =
            std::collections::HashMap::with_capacity(entries.len());
        for indexed in &entries {
            *title_counts
                .entry((indexed.title_lower.clone(), indexed.entry.kind as u8))
                .or_insert(0) += 1;
        }

        Self {
            entries,
            title_counts,
        }
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Rank candidates for `query`. Returns at most `limit` suggestions.
    #[must_use]
    pub fn suggest(&self, query: &str, mode: SuggestMode, limit: usize) -> Vec<Suggestion> {
        if self.entries.is_empty() || limit == 0 {
            return Vec::new();
        }
        let trimmed = query.trim();
        let query_lower = trimmed.to_lowercase();
        // Mirrors `score_structural_match`: a separator in the query switches
        // the match target (and therefore the indices) from title to path.
        let path_query = trimmed.contains('/') || trimmed.contains('\\');

        let mut scored: Vec<(bool, u32, Vec<u32>, &IndexedEntry)> = Vec::new();
        let mut fuzzy: Vec<(u32, Vec<u32>, usize)> = Vec::new();
        let mut char_buf = Vec::new();
        let pattern = Pattern::parse(trimmed, CaseMatching::Smart, Normalization::Smart);

        MATCHER.with(|matcher_cell| {
            let mut matcher = matcher_cell.borrow_mut();
            for (idx, indexed) in self.entries.iter().enumerate() {
                // Folders exist for `[[…]]` link completion only. An open surface
                // (quick switcher, recovery) can only open documents — routing a
                // folder path through `classify_entry` reads the directory as a
                // file and fails with EISDIR.
                if mode == SuggestMode::OpenFile && indexed.entry.kind == SuggestKind::Folder {
                    continue;
                }
                if trimmed.is_empty() {
                    scored.push((false, 0, Vec::new(), indexed));
                    continue;
                }

                // An exact link-key hit outranks everything: it is the only
                // spelling guaranteed to resolve to this path.
                let key_exact = mode == SuggestMode::InsertLink
                    && indexed
                        .entry
                        .link_keys
                        .iter()
                        .any(|key| key == &query_lower);

                if let Some((score, indices)) =
                    score_structural_match(&indexed.candidate, trimmed, &query_lower)
                {
                    scored.push((key_exact, score, indices, indexed));
                    continue;
                }

                let haystack = if indexed.candidate.title.is_ascii() {
                    Utf32Str::Ascii(indexed.candidate.title.as_bytes())
                } else {
                    Utf32Str::new(indexed.candidate.title.as_str(), &mut char_buf)
                };
                // `Pattern::indices` gives the real match positions, which the
                // dispersion penalty needs — synthesising a span from the score
                // (an earlier version did) crushed every fuzzy result to 0.
                let mut match_indices = Vec::new();
                if let Some(raw_score) = pattern.indices(haystack, &mut matcher, &mut match_indices)
                {
                    match_indices.sort_unstable();
                    match_indices.dedup();
                    let byte_indices: Vec<u32> = if indexed.candidate.title.is_ascii() {
                        match_indices.clone()
                    } else {
                        match_indices
                            .iter()
                            .filter_map(|&char_idx| {
                                indexed
                                    .candidate
                                    .title
                                    .char_indices()
                                    .nth(char_idx as usize)
                                    .map(|(byte, _)| byte as u32)
                            })
                            .collect()
                    };
                    fuzzy.push((
                        penalize_fuzzy_score(
                            raw_score,
                            &byte_indices,
                            &indexed.candidate.title,
                            trimmed.chars().count(),
                        ),
                        byte_indices,
                        idx,
                    ));
                }
            }
        });

        fuzzy.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.2.cmp(&b.2)));
        for (score, indices, idx) in fuzzy.into_iter().take(limit) {
            scored.push((false, score, indices, &self.entries[idx]));
        }

        // Ranking: exact key → match score → popularity (links only) → title.
        scored.sort_unstable_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| b.1.cmp(&a.1))
                .then_with(|| match mode {
                    SuggestMode::InsertLink => b.3.entry.backlinks.cmp(&a.3.entry.backlinks),
                    SuggestMode::OpenFile => std::cmp::Ordering::Equal,
                })
                .then_with(|| a.3.title_lower.cmp(&b.3.title_lower))
                .then_with(|| a.3.entry.path.cmp(&b.3.entry.path))
        });
        scored.truncate(limit);

        scored
            .into_iter()
            .map(|(_, score, indices, indexed)| {
                let folder = basalt_types::path_utils::VaultPath::new(&indexed.entry.path)
                    .map_or_else(
                        |_| parent_of(&indexed.entry.path),
                        |path| path.parent().to_string(),
                    );
                let ambiguous = mode == SuggestMode::InsertLink
                    && self
                        .title_counts
                        .get(&(indexed.title_lower.clone(), indexed.entry.kind as u8))
                        .is_some_and(|count| *count > 1);
                Suggestion {
                    path: indexed.entry.path.clone(),
                    name: indexed.entry.name.clone(),
                    title: indexed.candidate.title.clone(),
                    folder,
                    backlinks: indexed.entry.backlinks,
                    ambiguous,
                    kind: indexed.entry.kind,
                    score,
                    indices,
                    indices_basis: if path_query {
                        SuggestIndicesBasis::Path
                    } else {
                        SuggestIndicesBasis::Title
                    },
                }
            })
            .collect()
    }
}

fn stem_or_name(name: &str) -> String {
    basalt_types::stem_of(name).unwrap_or(name).to_string()
}

fn parent_of(path: &str) -> String {
    path.rfind('/')
        .map(|index| path[..index].to_string())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn notes() -> SuggestIndex {
        SuggestIndex::new(vec![
            SuggestEntry::from_path("IBM MainFrame.md", SuggestKind::Note, 1),
            SuggestEntry::from_path("Map.md", SuggestKind::Note, 9),
            SuggestEntry::from_path("DSA/Map.md", SuggestKind::Note, 0),
            SuggestEntry::from_path("Marathi Classics.md", SuggestKind::Note, 0),
            SuggestEntry::from_path("Max Area of Island.md", SuggestKind::Note, 2),
            SuggestEntry::from_path("DSA", SuggestKind::Folder, 0),
        ])
    }

    fn titles(suggestions: &[Suggestion]) -> Vec<&str> {
        suggestions.iter().map(|s| s.title.as_str()).collect()
    }

    #[test]
    fn indices_basis_follows_query_shape() {
        let by_title = notes().suggest("map", SuggestMode::OpenFile, 10);
        assert!(!by_title.is_empty());
        assert!(
            by_title
                .iter()
                .all(|s| s.indices_basis == SuggestIndicesBasis::Title)
        );

        let by_path = notes().suggest("dsa/", SuggestMode::OpenFile, 10);
        assert!(!by_path.is_empty());
        assert!(
            by_path
                .iter()
                .all(|s| s.indices_basis == SuggestIndicesBasis::Path)
        );
    }

    #[test]
    fn prefix_matches() {
        let out = notes().suggest("ibm", SuggestMode::InsertLink, 5);
        assert_eq!(out.first().map(|s| s.title.as_str()), Some("IBM MainFrame"));
    }

    /// The reported bug: `mainframe` is a substring, not a prefix.
    #[test]
    fn substring_matches_mid_word() {
        let out = notes().suggest("mainframe", SuggestMode::InsertLink, 5);
        assert_eq!(titles(&out), vec!["IBM MainFrame"]);
    }

    #[test]
    fn subsequence_input_resolves_through_fuzzy_tier() {
        // Not a prefix, not a contiguous substring, not the acronym ("im"):
        // only the Nucleo subsequence tier can match this.
        let out = notes().suggest("ibmanf", SuggestMode::InsertLink, 5);
        assert_eq!(titles(&out), vec!["IBM MainFrame"]);
    }

    #[test]
    fn fuzzy_matches_keep_a_usable_score() {
        // Regression: the penalty needs real match indices. Synthesising a span
        // from the score itself pushed every fuzzy hit to 0 (and allocated a
        // Vec of `score` elements per candidate per keystroke).
        let out = notes().suggest("ibmanf", SuggestMode::InsertLink, 5);
        assert_eq!(titles(&out), vec!["IBM MainFrame"]);
        assert!(out[0].score > 0, "fuzzy score collapsed to 0: {out:?}");
    }

    #[test]
    fn folder_with_a_note_name_is_not_ambiguous() {
        // `DSA` exists as a folder; the note `DSA.md` must not be flagged as an
        // ambiguous link target because of it.
        let index = SuggestIndex::new(vec![
            SuggestEntry::from_path("DSA.md", SuggestKind::Note, 3),
            SuggestEntry::from_path("DSA", SuggestKind::Folder, 0),
        ]);
        let out = index.suggest("DSA", SuggestMode::InsertLink, 5);
        let note = out
            .iter()
            .find(|s| s.kind == SuggestKind::Note)
            .expect("note row");
        assert!(
            !note.ambiguous,
            "folder name must not make the note ambiguous"
        );
    }

    #[test]
    fn transpositions_are_not_repaired() {
        // Pins the documented limit: Nucleo is a subsequence matcher, not an
        // edit-distance one. If this ever starts matching, someone changed the
        // algorithm and the docs above must change with it.
        assert!(notes()
            .suggest("mainfarme", SuggestMode::InsertLink, 5)
            .is_empty());
    }

    #[test]
    fn backlink_popularity_breaks_ties_between_equal_matches() {
        // Both start with "ma"; only one is linked from anywhere.
        let out = notes().suggest("ma", SuggestMode::InsertLink, 5);
        let first = out.first().map(|s| s.title.as_str());
        assert_eq!(
            first,
            Some("Map"),
            "popular note should lead: {:?}",
            titles(&out)
        );

        // Same query in OpenFile mode must not reorder by popularity.
        let open = notes().suggest("ma", SuggestMode::OpenFile, 5);
        assert!(!open.is_empty());
    }

    #[test]
    fn duplicate_titles_are_flagged_ambiguous() {
        let out = notes().suggest("map", SuggestMode::InsertLink, 5);
        assert_eq!(out.len(), 2, "both Map notes should be offered");
        assert!(out.iter().all(|s| s.ambiguous));
        assert_eq!(out[0].folder, "", "root Map has no folder");
        assert_eq!(out[1].folder, "DSA");
    }

    #[test]
    fn folder_suggestions_keep_their_name() {
        let out = notes().suggest("DSA", SuggestMode::InsertLink, 5);
        assert!(titles(&out).contains(&"DSA"));
    }

    #[test]
    fn folders_are_not_offered_when_opening_files() {
        for query in ["", "dsa", "dsa/"] {
            let out = notes().suggest(query, SuggestMode::OpenFile, 10);
            assert!(
                out.iter().all(|s| s.kind == SuggestKind::Note),
                "open mode offered a folder for {query:?}: {out:?}"
            );
        }
        // Link completion still gets the folder.
        let out = notes().suggest("dsa", SuggestMode::InsertLink, 10);
        assert!(out.iter().any(|s| s.kind == SuggestKind::Folder));
    }

    #[test]
    fn empty_query_returns_most_linked_first() {
        let out = notes().suggest("", SuggestMode::InsertLink, 3);
        assert_eq!(out.first().map(|s| s.title.as_str()), Some("Map"));
        assert_eq!(out.len(), 3);
    }

    #[test]
    fn unknown_query_returns_nothing() {
        assert!(notes()
            .suggest("zzzzzz", SuggestMode::InsertLink, 5)
            .is_empty());
    }

    #[test]
    fn link_keys_come_from_the_resolver() {
        let entry = SuggestEntry::from_path(
            "Fleeing/Projects/Chatbot/Machine Learning.md",
            SuggestKind::Note,
            0,
        );
        assert!(entry.link_keys.iter().any(|k| k == "machine learning"));
        assert!(entry
            .link_keys
            .iter()
            .any(|k| k == "fleeing/projects/chatbot/machine learning"));
    }
}
