//! One suggester for every "find a note by name" surface.
//!
//! * **The vault candidate seam is the authority for candidates.**
//!   [`SuggestIndex::from_vault`] builds from `Vault::for_each_suggest_candidate`
//!   (ADR-0129): which paths each surface may offer, their leaf kinds, and
//!   how many notes link to them come from the vault in one pass.
//! * **This module is the authority for matching and ranking.** It reuses the
//!   switcher's `score_structural_match` tiers (exact → prefix → substring →
//!   acronym) and falls back to Nucleo's subsequence score, so abbreviations
//!   like `ibmanf` still find `IBM MainFrame`.
//!
//! All candidate strings live in one flat byte arena with byte-offset slices;
//! building a 25k index does not allocate per-note `String`s, duplicate
//! `title_lower` copies, or a pre-allocated `link_keys` vector per entry.

use std::cell::RefCell;

use basalt_types::link_key::{link_keys, link_keys_into, LinkKey};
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

/// One candidate, as supplied by the vault graph / callers.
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
    /// Which suggest modes may offer this entry.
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
            VaultCapabilities::NONE.with_in_link_suggest(true)
        } else {
            basalt_types::asset_format::capabilities_for_name(&normalized)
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Slice {
    start: u32,
    end: u32,
}

impl Slice {
    fn new(start: usize, end: usize) -> Self {
        Self {
            start: start as u32,
            end: end as u32,
        }
    }

    fn get(self, arena: &str) -> &str {
        &arena[self.start as usize..self.end as usize]
    }
}

struct IndexedEntry {
    path: Slice,
    name: Slice,
    title: Slice,
    title_lower: Slice,
    path_lower: Slice,
    /// Lowercased link keys joined by NUL in the arena.
    link_keys: Slice,
    kind: SuggestKind,
    backlinks: u32,
    leaf_kind: Option<DocumentKind>,
    capabilities: VaultCapabilities,
    /// Precomputed ambiguity (same title_lower + kind appears more than once).
    ambiguous: bool,
}

impl IndexedEntry {
    fn allowed(&self, mode: SuggestMode) -> bool {
        match mode {
            SuggestMode::OpenFile => {
                self.kind != SuggestKind::Folder && self.capabilities.in_switcher()
            }
            SuggestMode::InsertLink => self.capabilities.in_link_suggest(),
        }
    }
}

/// In-memory suggester. Built from a vault snapshot, scored per query.
///
/// Strings are stored in one flat byte arena; entries hold byte-offset slices.
/// Ambiguity and empty-query top-K orderings are precomputed at construction.
pub struct SuggestIndex {
    arena: String,
    entries: Vec<IndexedEntry>,
    top_open: Vec<u32>,
    top_link: Vec<u32>,
}

struct ArenaBuilder {
    arena: String,
    entries: Vec<IndexedEntry>,
    folder_ranges: Vec<Slice>,
    key_scratch: Vec<LinkKey>,
}

impl ArenaBuilder {
    fn new(capacity_hint: usize) -> Self {
        Self {
            arena: String::with_capacity(capacity_hint),
            entries: Vec::new(),
            folder_ranges: Vec::new(),
            key_scratch: Vec::new(),
        }
    }

    fn push(&mut self, text: &str) -> Slice {
        let start = self.arena.len();
        self.arena.push_str(text);
        Slice::new(start, self.arena.len())
    }

    fn record_link_keys(&mut self, path: &str, is_folder: bool) -> Slice {
        link_keys_into(path, is_folder, &mut self.key_scratch);
        let start = self.arena.len();
        for key in &self.key_scratch {
            self.arena.push_str(&key.key);
            self.arena.push('\0');
        }
        Slice::new(start, self.arena.len())
    }

    /// Append one vault candidate: copies each unique string once into the
    /// arena and records slices; `name`/`title` reuse the path bytes.
    fn add_candidate(
        &mut self,
        path: &str,
        kind: SuggestKind,
        backlinks: u32,
        leaf_kind: Option<DocumentKind>,
        capabilities: VaultCapabilities,
    ) {
        let name_start = path.rfind('/').map_or(0, |index| index + 1);
        let name = &path[name_start..];
        let title = match kind {
            SuggestKind::Note => basename_without_md(name),
            SuggestKind::Folder | SuggestKind::Asset => name,
        };
        let path_lower = path.to_lowercase();
        let title_lower = title.to_lowercase();
        let link_keys = self.record_link_keys(path, kind == SuggestKind::Folder);
        let path_slice = self.push(path);
        let name_slice = Slice::new(
            path_slice.start as usize + name_start,
            path_slice.start as usize + name_start + name.len(),
        );
        let title_slice = Slice::new(
            name_slice.start as usize,
            name_slice.start as usize + title.len(),
        );
        let path_lower_slice = self.push(&path_lower);
        let title_lower_slice = self.push(&title_lower);
        self.entries.push(IndexedEntry {
            path: path_slice,
            name: name_slice,
            title: title_slice,
            title_lower: title_lower_slice,
            path_lower: path_lower_slice,
            link_keys,
            kind,
            backlinks,
            leaf_kind,
            capabilities,
            ambiguous: false,
        });

        let path_bytes = path_slice;
        let mut end = path.len();
        while let Some(index) = path[..end].rfind('/') {
            if index > 0 {
                self.folder_ranges.push(Slice::new(
                    path_bytes.start as usize,
                    path_bytes.start as usize + index,
                ));
            }
            end = index;
        }
    }

    fn add_folder(&mut self, path: &str) {
        let name_start = path.rfind('/').map_or(0, |index| index + 1);
        let name = &path[name_start..];
        let path_lower = path.to_lowercase();
        let title_lower = name.to_lowercase();
        let link_keys = self.record_link_keys(path, true);
        let path_slice = self.push(path);
        let name_slice = Slice::new(
            path_slice.start as usize + name_start,
            path_slice.start as usize + name_start + name.len(),
        );
        let title_lower_slice = self.push(&title_lower);
        let path_lower_slice = self.push(&path_lower);
        self.entries.push(IndexedEntry {
            path: path_slice,
            name: name_slice,
            title: name_slice,
            title_lower: title_lower_slice,
            path_lower: path_lower_slice,
            link_keys,
            kind: SuggestKind::Folder,
            backlinks: 0,
            leaf_kind: None,
            capabilities: VaultCapabilities::NONE.with_in_link_suggest(true),
            ambiguous: false,
        });
    }

    fn finish(mut self, is_superseded: &dyn Fn() -> bool) -> Option<SuggestIndex> {
        let arena = &self.arena;
        let folders = &mut self.folder_ranges;
        folders.sort_unstable_by(|a, b| a.get(arena).cmp(b.get(arena)));
        folders.dedup_by(|a, b| a.get(arena) == b.get(arena));
        let folders = std::mem::take(folders);
        for (index, folder) in folders.into_iter().enumerate() {
            if index.is_multiple_of(64) && is_superseded() {
                return None;
            }
            let path = folder.get(&self.arena).to_string();
            self.add_folder(&path);
        }
        if is_superseded() {
            return None;
        }
        Some(SuggestIndex::finalize(self.arena, self.entries))
    }
}

impl SuggestIndex {
    /// Build the suggester from the vault candidate seam (ADR-0129) in a
    /// single pass over the vault.
    #[must_use]
    pub fn from_vault(vault: &basalt_vault::Vault, plugin_extensions: &[&str]) -> Self {
        Self::from_vault_cancellable(vault, plugin_extensions, &|| false)
            .expect("uncancelled suggest build")
    }

    /// Cancellable single-pass build: returns `None` when superseded.
    pub fn from_vault_cancellable(
        vault: &basalt_vault::Vault,
        plugin_extensions: &[&str],
        is_superseded: &dyn Fn() -> bool,
    ) -> Option<Self> {
        let capacity_hint = vault.note_count().saturating_mul(96);
        let mut builder = ArenaBuilder::new(capacity_hint);
        let mut seen = 0usize;
        let mut aborted = false;
        vault.for_each_suggest_candidate(
            plugin_extensions,
            |path, capabilities, leaf_kind, backlinks| {
                if seen.is_multiple_of(64) && is_superseded() {
                    aborted = true;
                    return false;
                }
                seen += 1;
                let kind = if capabilities.in_graph() {
                    SuggestKind::Note
                } else {
                    SuggestKind::Asset
                };
                builder.add_candidate(path, kind, backlinks, leaf_kind, capabilities);
                true
            },
        );
        if aborted {
            return None;
        }
        builder.finish(is_superseded)
    }

    #[must_use]
    pub fn new(entries: Vec<SuggestEntry>) -> Self {
        let arena_capacity: usize = entries
            .iter()
            .map(|entry| entry.path.len() + entry.name.len() + 64)
            .sum();
        let mut arena = String::with_capacity(arena_capacity);
        let mut built = Vec::with_capacity(entries.len());
        for entry in entries {
            let title = match entry.kind {
                SuggestKind::Note => basename_without_md(&entry.name),
                SuggestKind::Folder | SuggestKind::Asset => entry.name.as_str(),
            };
            let title_offset = title.as_ptr() as usize - entry.name.as_ptr() as usize;
            let title_len = title.len();
            let path_lower = entry.path.to_lowercase();
            let title_lower = title.to_lowercase();

            let path_slice = push_slice(&mut arena, &entry.path);
            let name_slice = push_slice(&mut arena, &entry.name);
            let title_slice = Slice::new(
                name_slice.start as usize + title_offset,
                name_slice.start as usize + title_offset + title_len,
            );
            let path_lower_slice = push_slice(&mut arena, &path_lower);
            let title_lower_slice = push_slice(&mut arena, &title_lower);
            let link_start = arena.len();
            for key in &entry.link_keys {
                arena.push_str(key);
                arena.push('\0');
            }
            let link_keys_slice = Slice::new(link_start, arena.len());
            built.push(IndexedEntry {
                path: path_slice,
                name: name_slice,
                title: title_slice,
                title_lower: title_lower_slice,
                path_lower: path_lower_slice,
                link_keys: link_keys_slice,
                kind: entry.kind,
                backlinks: entry.backlinks,
                leaf_kind: entry.leaf_kind,
                capabilities: entry.capabilities,
                ambiguous: false,
            });
        }
        Self::finalize(arena, built)
    }

    fn finalize(arena: String, mut entries: Vec<IndexedEntry>) -> Self {
        // Ambiguity: same lower title + kind appearing more than once.
        let mut order: Vec<u32> = (0..entries.len() as u32).collect();
        let arena_ref = &arena;
        order.sort_unstable_by(|&a, &b| {
            let ea = &entries[a as usize];
            let eb = &entries[b as usize];
            ea.title_lower
                .get(arena_ref)
                .cmp(eb.title_lower.get(arena_ref))
                .then_with(|| (ea.kind as u8).cmp(&(eb.kind as u8)))
        });
        let mut start = 0usize;
        while start < order.len() {
            let first = &entries[order[start] as usize];
            let mut end = start + 1;
            while end < order.len() {
                let candidate = &entries[order[end] as usize];
                if candidate.kind == first.kind
                    && candidate.title_lower.get(arena_ref) == first.title_lower.get(arena_ref)
                {
                    end += 1;
                } else {
                    break;
                }
            }
            if end - start > 1 {
                for &index in &order[start..end] {
                    entries[index as usize].ambiguous = true;
                }
            }
            start = end;
        }

        let mut top_open: Vec<u32> = (0..entries.len() as u32).collect();
        top_open.sort_unstable_by(|&a, &b| {
            let ea = &entries[a as usize];
            let eb = &entries[b as usize];
            ea.title_lower
                .get(arena_ref)
                .cmp(eb.title_lower.get(arena_ref))
                .then_with(|| ea.path.get(arena_ref).cmp(eb.path.get(arena_ref)))
        });
        let mut top_link = top_open.clone();
        top_link.sort_unstable_by(|&a, &b| {
            let ea = &entries[a as usize];
            let eb = &entries[b as usize];
            eb.backlinks
                .cmp(&ea.backlinks)
                .then_with(|| {
                    ea.title_lower
                        .get(arena_ref)
                        .cmp(eb.title_lower.get(arena_ref))
                })
                .then_with(|| ea.path.get(arena_ref).cmp(eb.path.get(arena_ref)))
        });

        Self {
            arena,
            entries,
            top_open,
            top_link,
        }
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Rank candidates for `query`. Returns at most `limit` suggestions.
    #[must_use]
    pub fn suggest(&self, query: &str, mode: SuggestMode, limit: usize) -> Vec<Suggestion> {
        self.suggest_with_predicate(query, mode, limit, &|| false)
            .unwrap_or_default()
    }

    /// Cooperative-cancellation variant of [`Self::suggest`]: checks
    /// `is_superseded` periodically and returns `None` when aborted.
    pub fn suggest_with_predicate(
        &self,
        query: &str,
        mode: SuggestMode,
        limit: usize,
        is_superseded: &dyn Fn() -> bool,
    ) -> Option<Vec<Suggestion>> {
        if is_superseded() {
            return None;
        }
        if self.entries.is_empty() || limit == 0 {
            return Some(Vec::new());
        }
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Some(self.suggest_empty(mode, limit));
        }

        let query_lower = trimmed.to_lowercase();
        let query_chars: Vec<char> = query_lower.chars().collect();
        let query_char_len = trimmed.chars().count();
        let path_query = trimmed.contains('/') || trimmed.contains('\\');
        let pattern = Pattern::parse(trimmed, CaseMatching::Smart, Normalization::Smart);
        let arena = &self.arena;
        let entries = &self.entries;

        struct Scored {
            key_exact: bool,
            score: u32,
            indices: Vec<u32>,
            idx: u32,
            indices_basis: SuggestIndicesBasis,
        }

        let mut scored: Vec<Scored> = Vec::new();
        let mut fuzzy: Vec<(u32, u32)> = Vec::new();
        let mut char_buf = Vec::new();
        let mut match_indices: Vec<u32> = Vec::new();

        let aborted = MATCHER.with(|matcher_cell| {
            let mut matcher = matcher_cell.borrow_mut();

            // Pass 1: structural matches + cheap fuzzy score (no indices yet).
            for (idx, entry) in entries.iter().enumerate() {
                if idx & 0xFF == 0 && is_superseded() {
                    return true;
                }
                if !entry.allowed(mode) {
                    continue;
                }
                let path = entry.path.get(arena);
                let title = entry.title.get(arena);
                let title_lower = entry.title_lower.get(arena);
                let path_lower = entry.path_lower.get(arena);
                let candidate = Candidate::new(path, title, title_lower, path_lower);
                if let Some((score, indices)) =
                    score_structural_match(&candidate, trimmed, &query_lower, &query_chars)
                {
                    let key_exact = mode == SuggestMode::InsertLink
                        && has_link_key(entry.link_keys, arena, &query_lower);
                    scored.push(Scored {
                        key_exact,
                        score,
                        indices,
                        idx: idx as u32,
                        indices_basis: if path_query {
                            SuggestIndicesBasis::Path
                        } else {
                            SuggestIndicesBasis::Title
                        },
                    });
                    continue;
                }
                let haystack = if title.is_ascii() {
                    Utf32Str::Ascii(title.as_bytes())
                } else {
                    Utf32Str::new(title, &mut char_buf)
                };
                if let Some(raw_score) = pattern.score(haystack, &mut matcher) {
                    fuzzy.push((raw_score, idx as u32));
                }
            }

            if is_superseded() {
                return true;
            }

            // Evaluate `pattern.indices` and density penalty on top fuzzy
            // candidates (with deterministic tie-breaking and a wider pool so
            // penalized/dropped entries do not shrink the result below `limit`
            // or hide better post-penalty hits).
            if scored.len() < limit && !fuzzy.is_empty() {
                let remaining = limit - scored.len();
                let fuzzy_cmp = |&(sa, ia): &(u32, u32), &(sb, ib): &(u32, u32)| {
                    let ea = &entries[ia as usize];
                    let eb = &entries[ib as usize];
                    sb.cmp(&sa)
                        .then_with(|| match mode {
                            SuggestMode::InsertLink => eb.backlinks.cmp(&ea.backlinks),
                            SuggestMode::OpenFile => std::cmp::Ordering::Equal,
                        })
                        .then_with(|| ea.title_lower.get(arena).cmp(eb.title_lower.get(arena)))
                        .then_with(|| ea.path.get(arena).cmp(eb.path.get(arena)))
                };
                let candidate_cap = remaining.saturating_mul(8).max(128);
                if fuzzy.len() > candidate_cap {
                    fuzzy.select_nth_unstable_by(candidate_cap, fuzzy_cmp);
                    let (head, tail) = fuzzy.split_at_mut(candidate_cap);
                    head.sort_unstable_by(fuzzy_cmp);
                    let mut survived = 0usize;
                    let mut evaluate_fuzzy = |raw_score: u32, idx: u32| -> Option<bool> {
                        if is_superseded() {
                            return None;
                        }
                        let entry = &entries[idx as usize];
                        let title = entry.title.get(arena);
                        match_indices.clear();
                        let haystack = if title.is_ascii() {
                            Utf32Str::Ascii(title.as_bytes())
                        } else {
                            Utf32Str::new(title, &mut char_buf)
                        };
                        let byte_indices = if pattern
                            .indices(haystack, &mut matcher, &mut match_indices)
                            .is_some()
                        {
                            match_indices.sort_unstable();
                            match_indices.dedup();
                            if title.is_ascii() {
                                match_indices.clone()
                            } else {
                                let char_to_byte: Vec<u32> =
                                    title.char_indices().map(|(byte, _)| byte as u32).collect();
                                match_indices
                                    .iter()
                                    .filter_map(|&char_idx| {
                                        char_to_byte.get(char_idx as usize).copied()
                                    })
                                    .collect()
                            }
                        } else {
                            Vec::new()
                        };
                        let final_score =
                            penalize_fuzzy_score(raw_score, &byte_indices, title, query_char_len);
                        if final_score > 0 {
                            scored.push(Scored {
                                key_exact: false,
                                score: final_score,
                                indices: byte_indices,
                                idx,
                                indices_basis: SuggestIndicesBasis::Title,
                            });
                            Some(true)
                        } else {
                            Some(false)
                        }
                    };
                    for &(raw_score, idx) in head.iter() {
                        match evaluate_fuzzy(raw_score, idx) {
                            Some(true) => survived += 1,
                            Some(false) => {}
                            None => return true,
                        }
                    }
                    if survived < remaining {
                        tail.sort_unstable_by(fuzzy_cmp);
                        for &(raw_score, idx) in tail.iter() {
                            match evaluate_fuzzy(raw_score, idx) {
                                Some(true) => {
                                    survived += 1;
                                    if survived >= remaining {
                                        break;
                                    }
                                }
                                Some(false) => {}
                                None => return true,
                            }
                        }
                    }
                } else {
                    fuzzy.sort_unstable_by(fuzzy_cmp);
                    for (raw_score, idx) in fuzzy {
                        if is_superseded() {
                            return true;
                        }
                        let entry = &entries[idx as usize];
                        let title = entry.title.get(arena);
                        match_indices.clear();
                        let haystack = if title.is_ascii() {
                            Utf32Str::Ascii(title.as_bytes())
                        } else {
                            Utf32Str::new(title, &mut char_buf)
                        };
                        let byte_indices = if pattern
                            .indices(haystack, &mut matcher, &mut match_indices)
                            .is_some()
                        {
                            match_indices.sort_unstable();
                            match_indices.dedup();
                            if title.is_ascii() {
                                match_indices.clone()
                            } else {
                                let char_to_byte: Vec<u32> =
                                    title.char_indices().map(|(byte, _)| byte as u32).collect();
                                match_indices
                                    .iter()
                                    .filter_map(|&char_idx| {
                                        char_to_byte.get(char_idx as usize).copied()
                                    })
                                    .collect()
                            }
                        } else {
                            Vec::new()
                        };
                        let final_score =
                            penalize_fuzzy_score(raw_score, &byte_indices, title, query_char_len);
                        if final_score > 0 {
                            scored.push(Scored {
                                key_exact: false,
                                score: final_score,
                                indices: byte_indices,
                                idx,
                                indices_basis: SuggestIndicesBasis::Title,
                            });
                        }
                    }
                }
            }
            false
        });
        if aborted {
            return None;
        }

        scored.sort_unstable_by(|a, b| {
            let ea = &entries[a.idx as usize];
            let eb = &entries[b.idx as usize];
            b.key_exact
                .cmp(&a.key_exact)
                .then_with(|| b.score.cmp(&a.score))
                .then_with(|| match mode {
                    SuggestMode::InsertLink => eb.backlinks.cmp(&ea.backlinks),
                    SuggestMode::OpenFile => std::cmp::Ordering::Equal,
                })
                .then_with(|| ea.title_lower.get(arena).cmp(eb.title_lower.get(arena)))
                .then_with(|| ea.path.get(arena).cmp(eb.path.get(arena)))
        });
        scored.truncate(limit);

        Some(
            scored
                .into_iter()
                .map(|hit| {
                    self.to_suggestion(
                        hit.idx as usize,
                        hit.score,
                        hit.indices,
                        mode,
                        hit.indices_basis,
                    )
                })
                .collect(),
        )
    }

    fn suggest_empty(&self, mode: SuggestMode, limit: usize) -> Vec<Suggestion> {
        let order = match mode {
            SuggestMode::OpenFile => &self.top_open,
            SuggestMode::InsertLink => &self.top_link,
        };
        let mut out = Vec::with_capacity(limit.min(order.len()));
        for &idx in order {
            if !self.entries[idx as usize].allowed(mode) {
                continue;
            }
            out.push(self.to_suggestion(
                idx as usize,
                0,
                Vec::new(),
                mode,
                SuggestIndicesBasis::Title,
            ));
            if out.len() >= limit {
                break;
            }
        }
        out
    }

    fn to_suggestion(
        &self,
        idx: usize,
        score: u32,
        indices: Vec<u32>,
        mode: SuggestMode,
        indices_basis: SuggestIndicesBasis,
    ) -> Suggestion {
        let entry = &self.entries[idx];
        let arena = &self.arena;
        let path = entry.path.get(arena);
        let name = entry.name.get(arena);
        let title = entry.title.get(arena);
        let ambiguous = mode == SuggestMode::InsertLink && entry.ambiguous;
        let folder = basalt_types::path_utils::VaultPath::new(path).map_or_else(
            |_| parent_of(path),
            |validated| validated.parent().to_string(),
        );
        Suggestion {
            path: path.to_string(),
            name: name.to_string(),
            title: title.to_string(),
            link_target: canonical_link_target(path, name, entry.kind, ambiguous),
            folder,
            backlinks: entry.backlinks,
            ambiguous,
            kind: entry.kind,
            leaf_kind: entry.leaf_kind,
            score,
            indices,
            indices_basis,
        }
    }
}

fn push_slice(arena: &mut String, text: &str) -> Slice {
    let start = arena.len();
    arena.push_str(text);
    Slice::new(start, arena.len())
}

fn has_link_key(slice: Slice, arena: &str, query_lower: &str) -> bool {
    slice
        .get(arena)
        .split('\0')
        .any(|key| !key.is_empty() && key == query_lower)
}

fn canonical_link_target(path: &str, name: &str, kind: SuggestKind, ambiguous: bool) -> String {
    match kind {
        SuggestKind::Folder => format!("{}/", path.trim_end_matches('/')),
        SuggestKind::Asset => {
            if ambiguous {
                path.to_string()
            } else {
                name.to_string()
            }
        }
        SuggestKind::Note => {
            if ambiguous {
                path_without_md(path).to_string()
            } else {
                basename_without_md(name).to_string()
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
