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
//! * **The vault candidate seam is the authority for candidates.**
//!   [`SuggestIndex::from_vault`] builds from `Vault::candidates` (ADR-0129):
//!   which paths each surface may offer, their leaf kinds, and how many
//!   notes link to them come from the vault. Nucleo has none of that, so it
//!   must not decide *what* can be suggested.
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
//! backlink popularity (what people actually link to), reports ambiguity and
//! includes folders as link targets; `OpenFile` drops folders — the open
//! surfaces can only open documents — and ranks by match quality alone (what
//! you meant to open).

use std::cell::RefCell;

use basalt_types::asset_format::capabilities_for_name;
use basalt_types::link_key::link_keys;
use basalt_types::{basename_without_md, path_without_md, DocumentKind, VaultCapabilities};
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
    /// A non-graph file the switcher can open (`.base`, PDF, Office, plugin
    /// leaf). Media never reaches here: its format capabilities keep it out
    /// of both modes.
    Asset,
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
    /// Content-classified leaf kind from vault metadata (renamed Kanban /
    /// Calendar / Drawing marker-notes), `None` for assets and folders.
    pub leaf_kind: Option<DocumentKind>,
    /// Which suggest modes may offer this entry. For files this is the vault
    /// format table's row (a plugin extension widens `in_switcher` when the
    /// entry is built from the vault); folders are link targets only.
    pub capabilities: VaultCapabilities,
}

impl SuggestEntry {
    /// Build an entry from a vault path, deriving the link keys the same way the
    /// resolver does (so a suggestion can never offer an unresolvable target).
    #[must_use]
    pub fn from_path(path: &str, kind: SuggestKind, backlinks: u32) -> Self {
        Self::from_path_with_leaf_kind(path, kind, backlinks, None)
    }

    /// [`Self::from_path`] with the vault metadata's leaf kind attached.
    #[must_use]
    pub fn from_path_with_leaf_kind(
        path: &str,
        kind: SuggestKind,
        backlinks: u32,
        leaf_kind: Option<DocumentKind>,
    ) -> Self {
        let normalized = path.replace('\\', "/");
        let name = normalized
            .rsplit('/')
            .next()
            .unwrap_or(normalized.as_str())
            .to_string();
        let is_folder = kind == SuggestKind::Folder;
        let capabilities = if is_folder {
            VaultCapabilities {
                in_link_suggest: true,
                ..VaultCapabilities::NONE
            }
        } else {
            capabilities_for_name(&normalized)
        };
        Self {
            link_keys: link_keys(&normalized, is_folder)
                .into_iter()
                .map(|key| key.key)
                .collect(),
            name,
            path: normalized,
            kind,
            backlinks,
            leaf_kind,
            capabilities,
        }
    }
}

/// A ranked suggestion handed back to the renderer.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct Suggestion {
    pub path: String,
    /// File name with extension as stored on disk; `title` and `linkTarget`
    /// carry the Obsidian spelling.
    pub name: String,
    /// Display title: Obsidian label for notes (basename without a final
    /// `.md` only, so `Untitled.excalidraw.md` keeps `Untitled.excalidraw`),
    /// full name for folders and assets (so `Projects.base` keeps its
    /// distinguishing extension).
    pub title: String,
    /// Canonical text to insert inside `[[…]]`, derived from the same link
    /// keys and ambiguity decision as resolution. The renderer writes this
    /// verbatim instead of re-deriving link spelling from title/path.
    pub link_target: String,
    /// Parent folder, empty at the vault root — the disambiguating second line.
    pub folder: String,
    pub backlinks: u32,
    /// Another candidate shares this title, so the link text alone is unsafe.
    pub ambiguous: bool,
    pub kind: SuggestKind,
    /// Content-classified leaf kind from vault metadata, matching
    /// `FileMatch::leaf_kind` / `FlatTreeNode::leaf_kind`; absent for assets
    /// and folders, which have no document surface.
    #[ts(optional = nullable)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leaf_kind: Option<DocumentKind>,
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
    /// Build the suggester from the vault candidate seam (ADR-0129): the
    /// union of `OpenFile` and `InsertLink` candidates, plus every ancestor
    /// folder of those paths as a link-only entry. Graph notes become
    /// `Note`, every other candidate an `Asset`, each carrying its vault
    /// metadata leaf kind and effective capabilities — a plugin extension
    /// widens `in_switcher` for the files it claims.
    #[must_use]
    pub fn from_vault(vault: &basalt_vault::Vault, plugin_extensions: &[&str]) -> Self {
        use basalt_vault::VaultCandidateScope;

        let backlinks: std::collections::HashMap<&str, u32> = vault
            .notes()
            .map(|(id, path, _meta)| (path, vault.note_backlinks(id)))
            .collect();

        let mut merged: std::collections::BTreeMap<
            String,
            (VaultCapabilities, Option<DocumentKind>),
        > = std::collections::BTreeMap::new();
        for scope in [
            VaultCandidateScope::OpenFile,
            VaultCandidateScope::InsertLink,
        ] {
            for candidate in vault.candidates(scope, plugin_extensions) {
                let entry = merged
                    .entry(candidate.path.to_string())
                    .or_insert((candidate.capabilities, candidate.leaf_kind));
                // OpenFile membership is exactly `in_switcher || plugin ext`;
                // fold the plugin widening into the effective capability.
                entry.0.in_switcher |=
                    candidate.capabilities.in_switcher || scope == VaultCandidateScope::OpenFile;
                entry.0.in_link_suggest |= candidate.capabilities.in_link_suggest;
                entry.1 = candidate.leaf_kind;
            }
        }

        let mut folders = std::collections::BTreeSet::new();
        let mut entries: Vec<SuggestEntry> = Vec::with_capacity(merged.len() + 8);
        for (path, (capabilities, leaf_kind)) in &merged {
            let kind = if capabilities.in_graph {
                SuggestKind::Note
            } else {
                SuggestKind::Asset
            };
            let mut entry = SuggestEntry::from_path_with_leaf_kind(
                path,
                kind,
                backlinks.get(path.as_str()).copied().unwrap_or(0),
                *leaf_kind,
            );
            entry.capabilities = *capabilities;
            entries.push(entry);

            let mut current = path.as_str();
            while let Some(index) = current.rfind('/') {
                current = &current[..index];
                folders.insert(current.to_string());
            }
        }
        entries.extend(
            folders
                .into_iter()
                .map(|folder| SuggestEntry::from_path(&folder, SuggestKind::Folder, 0)),
        );

        Self::new(entries)
    }

    #[must_use]
    pub fn new(entries: Vec<SuggestEntry>) -> Self {
        let entries = entries
            .into_iter()
            .map(|entry| {
                let title = match entry.kind {
                    // Folders and assets match on their full name, so a
                    // `.base` stays findable (and distinguishable) by its
                    // extension.
                    SuggestKind::Folder | SuggestKind::Asset => entry.name.clone(),
                    // Notes display/search by their Obsidian label: strip only
                    // the trailing `.md`, keeping compound suffixes such as
                    // `.excalidraw` (`Untitled.excalidraw`, not `Untitled`).
                    SuggestKind::Note => basename_without_md(&entry.name).to_string(),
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
                // Mode eligibility is the format table's call, folded into
                // each entry at build time: the quick switcher opens only
                // `in_switcher` files (never folders — routing a folder path
                // through `classify_entry` reads the directory as a file and
                // fails with EISDIR), and `[[…]]` completion offers only
                // `in_link_suggest` entries (notes, folders, `.base`).
                let allowed = match mode {
                    SuggestMode::OpenFile => {
                        indexed.entry.kind != SuggestKind::Folder
                            && indexed.entry.capabilities.in_switcher
                    }
                    SuggestMode::InsertLink => indexed.entry.capabilities.in_link_suggest,
                };
                if !allowed {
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
                let link_target = canonical_link_target(&indexed.entry, ambiguous);
                Suggestion {
                    path: indexed.entry.path.clone(),
                    name: indexed.entry.name.clone(),
                    title: indexed.candidate.title.clone(),
                    link_target,
                    folder,
                    backlinks: indexed.entry.backlinks,
                    ambiguous,
                    kind: indexed.entry.kind,
                    leaf_kind: indexed.entry.leaf_kind,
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

fn canonical_link_target(entry: &SuggestEntry, ambiguous: bool) -> String {
    match entry.kind {
        SuggestKind::Folder => format!("{}/", entry.path.trim_end_matches('/')),
        SuggestKind::Asset => {
            if ambiguous {
                entry.path.clone()
            } else {
                entry.name.clone()
            }
        }
        SuggestKind::Note => {
            if ambiguous {
                path_without_md(&entry.path).to_string()
            } else {
                basename_without_md(&entry.name).to_string()
            }
        }
    }
}

fn parent_of(path: &str) -> String {
    path.rfind('/')
        .map(|index| path[..index].to_string())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests;
