//! Wiki-link resolution and backlink context extraction.
//!
//! The graph stores wiki-link targets RAW, exactly as written (`[[B]]`,
//! `[[notes/b.md]]`, `[[Beta]]`), while document nodes are absolute paths.
//! Name/path/alias resolution therefore happens here, on the query side, and
//! it delegates to the one spelling table in
//! [`basalt_types::link_key`]: a link resolves when its normalized text equals
//! one of the keys `link_keys(path, is_folder)` publishes for that file. That
//! covers `[[Note]]`, `[[folder/Note]]`, `[[Note.md]]` and the compound forms
//! (`[[sketch.excalidraw]]` → `sketch.excalidraw.md`) with no per-surface rule.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use basalt_graph::NodeId;
use basalt_parser::metadata::fence_ranges;
use basalt_parser::subpath::{line_of_offset, resolve_subpath, SubpathKind};
use basalt_parser::{markdown_note_target, scan_markdown_link, scan_wikilinks};
use basalt_types::frontmatter_bounds;
use basalt_types::link_key::{
    compare_link_candidates, link_keys, link_keys_into, link_lookup, link_matches_path,
    normalize_link_target, LinkKey, LinkLookup, LinkRank,
};
use basalt_types::path_utils::{is_md_path, stem_of};
use basalt_types::{CompactString, VaultPath};
use rayon::prelude::*;
use serde::Serialize;

use crate::vault::Vault;

/// Alias links (`[[Beta]]`) resolve to a note whose frontmatter declares
/// `aliases: [Beta]` — the alias is a raw interned target exactly like a name
/// or path, so it needs no resolver predicate, only inclusion in the probe.
const MENTION_CAP: usize = 100;
/// Stopword floor for unlinked-mention terms: single/double-character stems
/// match nearly every word and flood the panel.
const MIN_UNLINKED_TERM_LEN: usize = 3;
/// Excerpt window around the matched link, in bytes (expanded to char
/// boundaries): this much before, this much after.
const EXCERPT_BEFORE: usize = 40;
const EXCERPT_AFTER: usize = 120;

/// One note's claim on a link key, with the rank Rust assigned that spelling.
#[derive(Clone, Copy)]
struct Claim<'a> {
    path: &'a str,
    rank: LinkRank,
}

/// Vault-wide link identity: every note's published keys and frontmatter
/// aliases, so a link resolves from the position of the note that wrote it
/// (same folder, ancestor, descendant, then shortest path) instead of by
/// global rank alone.
pub(crate) struct LinkClaims<'a> {
    by_key: HashMap<String, Vec<Claim<'a>>>,
    by_alias: HashMap<String, Vec<&'a str>>,
}

impl<'a> LinkClaims<'a> {
    fn build(vault: &'a Vault) -> Self {
        Self::build_scoped(vault, &[], None)
    }

    /// Claims over the notes plus the given folder paths, for the graph
    /// snapshot (which resolves folder links too).
    pub(crate) fn build_with_folders(vault: &'a Vault, folders: &'a [String]) -> Self {
        Self::build_scoped(vault, folders, None)
    }

    /// Claims over the notes plus any extra folder paths (the graph snapshot
    /// resolves folder links too). `only` restricts the index to the keys the
    /// caller will actually probe, so a backlinks panel does not materialize
    /// every note's spellings: builds are O(notes) but allocation-light.
    fn build_scoped(
        vault: &'a Vault,
        folders: &'a [String],
        only: Option<&HashSet<String>>,
    ) -> Self {
        let mut by_key: HashMap<String, Vec<Claim<'a>>> = HashMap::new();
        let mut by_alias: HashMap<String, Vec<&'a str>> = HashMap::new();
        let keep = |key: &str| only.is_none_or(|set| set.contains(key));
        let mut scratch: Vec<LinkKey> = Vec::with_capacity(6);
        for (_, path, meta) in vault.notes() {
            link_keys_into(path, false, &mut scratch);
            for entry in &scratch {
                if keep(&entry.key) {
                    by_key.entry(entry.key.clone()).or_default().push(Claim {
                        path,
                        rank: entry.rank,
                    });
                }
            }
            for alias in meta.aliases() {
                let key = normalize_link_target(alias);
                if keep(&key) {
                    by_alias.entry(key).or_default().push(path);
                }
            }
        }
        for folder in folders {
            link_keys_into(folder, true, &mut scratch);
            for entry in &scratch {
                if keep(&entry.key) {
                    by_key.entry(entry.key.clone()).or_default().push(Claim {
                        path: folder,
                        rank: entry.rank,
                    });
                }
            }
        }
        Self { by_key, by_alias }
    }

    /// Best claimant of `key` for a link written in `source`; `exact` keeps
    /// only whole-path spellings (vault-root and relative lookups).
    fn best(&self, key: &str, source: &str, exact: bool) -> Option<&'a str> {
        self.by_key
            .get(key)?
            .iter()
            .filter(|claim| !exact || claim.rank.is_exact_path())
            .min_by(|a, b| compare_link_candidates(source, (a.path, a.rank), (b.path, b.rank)))
            .map(|claim| claim.path)
    }

    fn best_alias(&self, key: &str, source: &str) -> Option<&'a str> {
        self.by_alias.get(key)?.iter().copied().min_by(|a, b| {
            compare_link_candidates(source, (a, LinkRank::ExactName), (b, LinkRank::ExactName))
        })
    }

    /// Best note for `raw` written in `source`, borrowing both from the vault.
    /// An empty path answers the source note; a bare key falls back to a
    /// frontmatter alias. `None` when nothing answers.
    pub(crate) fn resolve_in_vault<'b>(&'b self, raw: &str, source: &'b str) -> Option<&'b str>
    where
        'a: 'b,
    {
        match link_lookup(raw, Some(source)) {
            LinkLookup::SourceNote => Some(source),
            LinkLookup::ExactPath(key) => self.best(&key, source, true),
            LinkLookup::Key(key) => self
                .best(&key, source, false)
                .or_else(|| self.best_alias(&key, source)),
        }
    }
}

/// True when `aliases` declares `key` (already normalized link text).
fn alias_matches(aliases: &[CompactString], key: &str) -> bool {
    aliases
        .iter()
        .any(|alias| normalize_link_target(alias) == key)
}

/// One line in a backlinking note containing a link that resolves to the
/// active note.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkMention {
    /// 1-based line number, matching the editor's line convention.
    pub line: u32,
    /// UTF-16 column range within `line`, matching CodeMirror positions.
    pub start_column: usize,
    pub end_column: usize,
    /// Trimmed excerpt of the line, ellipsized around the match.
    pub excerpt: String,
    /// Exact unlinked text matched by `unlinked_mentions`; absent for links.
    pub match_text: Option<String>,
}

/// A backlinking note plus the concrete mentions of the active note inside it.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct BacklinkContext {
    /// Absolute path of the backlinking note.
    pub path: String,
    /// Display name — last path segment.
    pub name: String,
    /// Lines containing a resolving link. Empty when the note links only via
    /// frontmatter (the frontmatter link shape still counts as a backlink).
    pub mentions: Vec<BacklinkMention>,
}

/// Kind of the `#anchor` on an outgoing link, mirroring the Obsidian pane's
/// row glyph: plain link, resolved heading, resolved block reference, or an
/// anchor the target no longer carries.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
pub enum OutgoingSubpathKind {
    None,
    Heading,
    Block,
    Missing,
}

/// One row of the outgoing-links panel: a unique (target, subpath) link of
/// one note, in first-occurrence order.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct OutgoingLink {
    /// Target as written inside `[[...]]` / markdown parens, before any
    /// `|` alias or `#` anchor.
    pub raw_target: String,
    /// Anchor as written after `#`, empty when the link has none.
    pub subpath: String,
    /// Path of the resolved note (vault-relative in production) or asset;
    /// `None` = the target does not exist ("Not created yet").
    pub resolved_path: Option<String>,
    pub subpath_kind: OutgoingSubpathKind,
    /// Primary row text: anchor text for heading/block rows, else the raw
    /// spelling as written — the Obsidian pane shows the link, not the
    /// resolved basename.
    pub display: String,
    /// Secondary row text: the resolved target's path for plain links in
    /// nested folders, or the raw spelling for anchored rows.
    pub subtext: Option<String>,
    /// 1-based line in the resolved target the anchor points at.
    pub target_line: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct OutgoingLinksPlan {
    pub path: String,
    pub raw_edges: Vec<String>,
    pub edge_keys: HashSet<String>,
    pub resolved_edges: HashMap<String, (Option<String>, bool)>,
}

/// One plain-text occurrence in the source note that names another note —
/// the outgoing panel's "Unlinked mentions" row.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct OutgoingUnlinkedMatch {
    pub line: u32,
    /// UTF-16 column range within `line`, matching CodeMirror positions.
    pub start_column: usize,
    pub end_column: usize,
    /// Trimmed excerpt of the line, ellipsized around the match.
    pub excerpt: String,
    /// The exact source text matched; becomes the link target's alias when
    /// the row's link button converts it.
    pub match_text: String,
    /// Paths of every note the text names (same-named notes each keep their
    /// own button, mirroring Obsidian).
    pub files: Vec<String>,
}

impl Vault {
    /// Absolute paths of the notes that link to `path`, resolved across every
    /// spelling the graph accepts: the absolute path itself, the bare name /
    /// path form (case- and `.md`-insensitive, per the graph resolver), and
    /// every declared alias of the target. Excludes the target itself.
    ///
    /// Scans interned strings once (O(nodes)) rather than enumerating spellings
    /// — arbitrary casing like `[[ProjecT]]` must resolve, and the interned
    /// set is exactly the set of targets notes actually wrote.
    pub fn backlink_sources(&self, path: &str) -> Vec<String> {
        self.backlinks_for_paths([path])
            .remove(path)
            .unwrap_or_default()
    }

    /// Every note's backlinks in a single pass. Bases builds a row per file,
    /// so calling `backlink_sources` per row would rescan the whole arena for
    /// every row (O(n²)); this is O(notes + links).
    pub fn all_backlinks(&self) -> HashMap<String, Vec<String>> {
        let paths: Vec<&str> = self.notes().map(|(_, path, _)| path).collect();
        self.backlinks_for_paths(paths)
    }

    /// Backlinks for a bounded subset of note paths (e.g. one folder) in a
    /// single pass. Each link counts only for the note it resolves to from
    /// its own source folder, so an ambiguous `[[plan]]` cannot list the same
    /// source under every `plan.md`.
    pub fn backlinks_for_paths<'a>(
        &self,
        paths: impl IntoIterator<Item = &'a str>,
    ) -> HashMap<String, Vec<String>> {
        let wanted: HashSet<&str> = paths.into_iter().collect();
        if wanted.is_empty() {
            return HashMap::new();
        }
        // Only the keys that can answer a link to a wanted note matter: its
        // spellings and declared aliases. The claim map keeps every claimant
        // of those keys so ambiguity still resolves exactly as elsewhere.
        let mut wanted_keys: HashSet<String> = HashSet::new();
        for path in &wanted {
            wanted_keys.extend(link_keys(path, false).into_iter().map(|entry| entry.key));
            if let Some(meta) = self.metadata(path) {
                wanted_keys.extend(
                    meta.aliases()
                        .iter()
                        .map(|alias| normalize_link_target(alias)),
                );
            }
        }
        let claims = LinkClaims::build_scoped(self, &[], Some(&wanted_keys));
        let mut out: HashMap<&str, Vec<&str>> = HashMap::new();
        for (string_id, raw) in self.arena.all_strings().enumerate() {
            let Some(sources) = self.graph.get_back_links(NodeId::new(string_id as u32)) else {
                continue;
            };
            for &source_id in sources {
                let Some(source) = self.arena.get_string(source_id) else {
                    continue;
                };
                // `resolve_in_vault` already falls back to a frontmatter alias
                // for a bare key, so a second alias pass here would count the
                // same source twice and list it under every alias claimant.
                if let Some(target) = claims.resolve_in_vault(raw, source) {
                    if target != source && wanted.contains(target) {
                        out.entry(target).or_default().push(source);
                    }
                }
            }
        }
        let mut result = HashMap::with_capacity(out.len());
        for (target, mut sources) in out {
            sources.sort_unstable();
            sources.dedup();
            result.insert(
                target.to_string(),
                sources.into_iter().map(str::to_string).collect(),
            );
        }
        result
    }

    /// Like [`Vault::backlink_sources`], but with the concrete mention lines
    /// (line number + excerpt) inside each source note. Reads source files
    /// from disk — the graph keeps metadata, not content.
    pub fn backlink_contexts(&self, path: &str) -> Vec<BacklinkContext> {
        self.backlink_contexts_with_root(path, None)
    }

    /// Like [`Vault::backlink_contexts`], but resolves relative paths against `vault_root`.
    pub fn backlink_contexts_with_root(
        &self,
        path: &str,
        vault_root: Option<&Path>,
    ) -> Vec<BacklinkContext> {
        self.backlink_contexts_with_reader(path, &|src| read_note_with_root(src, vault_root))
    }

    /// Extract candidate source paths and aliases under a read lock so callers
    /// can drop `&Vault` before performing any cached/disk body reads.
    pub fn backlink_sources_and_aliases(&self, path: &str) -> (Vec<String>, Vec<CompactString>) {
        let aliases = self
            .metadata(path)
            .map_or_else(Vec::new, |m| m.aliases().to_vec());
        (self.backlink_sources(path), aliases)
    }

    /// Compute backlink contexts from pre-extracted sources/aliases without holding `&Vault`.
    pub fn compute_backlink_contexts<F>(
        path: &str,
        sources: &[String],
        aliases: &[CompactString],
        read_note: &F,
    ) -> Vec<BacklinkContext>
    where
        F: Fn(&str) -> Option<String> + Sync,
    {
        let mut results: Vec<BacklinkContext> = sources
            .par_iter()
            .filter_map(|src| {
                let content = read_note(src)?;
                let mentions = mention_lines(&content, path, src, aliases);
                let name = Path::new(src)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(src)
                    .to_string();
                Some(BacklinkContext {
                    path: src.clone(),
                    name,
                    mentions,
                })
            })
            .collect();
        results.sort_unstable_by(|a, b| a.path.cmp(&b.path));
        results
    }

    /// Like [`Vault::backlink_contexts_with_root`], using a caller-supplied reader
    /// (e.g. an in-memory body cache backed by disk) to avoid redundant I/O.
    pub fn backlink_contexts_with_reader<F>(
        &self,
        path: &str,
        read_note: &F,
    ) -> Vec<BacklinkContext>
    where
        F: Fn(&str) -> Option<String> + Sync,
    {
        let (sources, aliases) = self.backlink_sources_and_aliases(path);
        Self::compute_backlink_contexts(path, &sources, &aliases, read_note)
    }
    /// Collect all forward links from notes whose target does not resolve to any existing note.
    /// Returns: HashMap<source_abs_path, HashMap<target, count>>
    pub fn unresolved_links(
        &self,
    ) -> std::collections::HashMap<String, std::collections::HashMap<String, usize>> {
        let claims = LinkClaims::build(self);
        let mut unresolved = std::collections::HashMap::new();
        for (_, src_path, meta) in self.notes() {
            let mut file_unresolved = std::collections::HashMap::new();
            for link in meta.links().iter() {
                if claims.resolve_in_vault(link, src_path).is_none() {
                    *file_unresolved.entry(link.to_string()).or_insert(0) += 1;
                }
            }
            if !file_unresolved.is_empty() {
                unresolved.insert(src_path.to_string(), file_unresolved);
            }
        }
        unresolved
    }

    /// Check if a link target resolves to any note in the vault. Source-less:
    /// callers that know where the link was written resolve through
    /// [`LinkClaims`] instead.
    pub fn resolves_to_note(&self, target: &str) -> bool {
        let key = normalize_link_target(target);
        if key.is_empty() {
            return false;
        }
        self.notes().any(|(_, path, meta)| {
            link_keys(path, false).iter().any(|entry| entry.key == key)
                || alias_matches(meta.aliases(), &key)
        })
    }

    /// Search terms for the active note's filename stem and aliases.
    pub fn unlinked_mention_terms(&self, path: &str) -> Vec<String> {
        let Some(stem) = basalt_types::path_utils::stem_of(path) else {
            return Vec::new();
        };
        if stem.trim().chars().count() < MIN_UNLINKED_TERM_LEN {
            return Vec::new();
        }

        let mut terms = vec![stem.to_string()];
        if let Some(meta) = self.metadata(path) {
            terms.extend(meta.aliases().iter().map(|s| s.to_string()));
        }
        terms.retain(|term| term.trim().chars().count() >= MIN_UNLINKED_TERM_LEN);
        terms.sort_unstable();
        terms.dedup();
        terms
    }

    /// Search only indexed candidate files, then verify the actual source text.
    pub fn unlinked_mentions(
        &self,
        path: &str,
        candidate_paths: &[String],
    ) -> Vec<BacklinkContext> {
        self.unlinked_mentions_with_root(path, candidate_paths, None)
    }

    /// Search only indexed candidate files, then verify the actual source text.
    pub fn unlinked_mentions_with_root(
        &self,
        path: &str,
        candidate_paths: &[String],
        vault_root: Option<&Path>,
    ) -> Vec<BacklinkContext> {
        let terms = self.unlinked_mention_terms(path);
        if terms.is_empty() {
            return Vec::new();
        }

        // Bound candidate scanning to 50 files to prevent unbounded disk thrashing
        // in large vaults when a search term matches thousands of files. Keep it in
        // step with `MAX_CANDIDATES` in basalt-search's `candidate_paths_for_terms`,
        // which caps the index side of the same pipeline.
        const MAX_UNLINKED_CANDIDATES: usize = 50;
        let valid_candidates: Vec<&String> = candidate_paths
            .iter()
            .filter(|src_path| *src_path != path && self.metadata(src_path).is_some())
            .take(MAX_UNLINKED_CANDIDATES)
            .collect();

        let mut results: Vec<BacklinkContext> = valid_candidates
            .par_iter()
            .filter_map(|src_path| {
                let content = read_note_with_root(src_path, vault_root)?;
                let mentions = unlinked_mention_lines(&content, &terms);
                if mentions.is_empty() {
                    None
                } else {
                    let name = Path::new(src_path)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(src_path)
                        .to_string();
                    Some(BacklinkContext {
                        path: (*src_path).clone(),
                        name,
                        mentions,
                    })
                }
            })
            .collect();
        results.sort_unstable_by(|a, b| a.path.cmp(&b.path));
        results
    }
    /// Unique outgoing (target, subpath) links of `path`, resolved against
    /// the vault — the query behind the outgoing-links dock panel. Rows keep
    /// first-occurrence order: frontmatter link-properties have no body
    /// position and come first (Obsidian's pos-0 rows), then body order.
    /// Targets the real parser rejected (code-fence examples) never entered
    /// `metadata.links`, so they never surface here either.
    pub fn outgoing_links_with_root(
        &self,
        path: &str,
        vault_root: Option<&Path>,
    ) -> Vec<OutgoingLink> {
        self.outgoing_links_with_reader(path, &mut |target| read_note_with_root(target, vault_root))
    }

    /// Pre-resolved outgoing-link metadata for [`Vault::resolve_outgoing_links_plan`].
    pub fn prepare_outgoing_links(&self, path: &str) -> Option<OutgoingLinksPlan> {
        let meta = self.metadata(path)?;
        let raw_edges: Vec<String> = meta
            .links()
            .iter()
            .chain(meta.embeds().iter())
            .map(str::to_owned)
            .collect();
        let edge_keys: HashSet<String> =
            raw_edges.iter().map(|t| normalize_link_target(t)).collect();
        let claims = LinkClaims::build(self);

        let source_dir = Path::new(path)
            .parent()
            .and_then(|p| p.to_str())
            .filter(|p| !p.is_empty());
        let mut resolved_edges: HashMap<String, (Option<String>, bool)> = HashMap::new();
        for raw in &raw_edges {
            let norm = normalize_link_target(raw);
            if resolved_edges.contains_key(&norm) {
                continue;
            }
            if let Some(claimed) = claims.resolve_in_vault(raw, path) {
                resolved_edges.insert(norm, (Some(claimed.to_string()), true));
            } else {
                let asset = self
                    .asset_index
                    .resolve_asset(raw, source_dir)
                    .map(|asset| asset.path.to_string());
                resolved_edges.insert(norm, (asset, false));
            }
        }

        Some(OutgoingLinksPlan {
            path: path.to_string(),
            raw_edges,
            edge_keys,
            resolved_edges,
        })
    }

    /// Resolve an [`OutgoingLinksPlan`] against note contents without holding `&Vault`.
    pub fn resolve_outgoing_links_plan<F>(
        plan: OutgoingLinksPlan,
        read_note: &mut F,
    ) -> Vec<OutgoingLink>
    where
        F: FnMut(&str) -> Option<String>,
    {
        let OutgoingLinksPlan {
            path,
            raw_edges,
            edge_keys,
            resolved_edges,
        } = plan;
        let resolve = |raw: &str| -> (Option<String>, bool) {
            let norm = normalize_link_target(raw);
            resolved_edges.get(&norm).cloned().unwrap_or((None, false))
        };

        let content = read_note(&path);
        let body_start = content.as_deref().map(body_start_line).unwrap_or(1);

        let fences: Vec<(usize, usize)> = match content.as_deref() {
            Some(content) => {
                let body_byte = body_start_byte_offset(content, body_start);
                fence_ranges(&content[body_byte..])
                    .into_iter()
                    .map(|(open, close)| (open + body_byte, close + body_byte))
                    .collect()
            }
            None => Vec::new(),
        };

        let mut occs: Vec<(String, String, u32, usize)> = Vec::new();
        if let Some(content) = &content {
            let mut line_start = 0usize;
            for (idx, raw_line) in content.split_inclusive('\n').enumerate() {
                let line = raw_line.strip_suffix('\n').unwrap_or(raw_line);
                let line = line.strip_suffix('\r').unwrap_or(line);
                let this_start = line_start;
                line_start += raw_line.len();
                let line_no = (idx + 1) as u32;
                if (line_no as usize) >= body_start
                    && fences
                        .iter()
                        .any(|&(open, close)| this_start >= open && this_start < close)
                {
                    continue;
                }
                push_occurrences(line, line_no, &edge_keys, &mut occs);
            }
        }
        occs.sort_by_key(|a| (a.2, a.3));

        let mut seen: HashSet<String> = HashSet::new();
        let mut rows: Vec<OutgoingLink> = Vec::new();

        let occ_norms: HashSet<String> = occs
            .iter()
            .map(|(target, _, _, _)| normalize_link_target(target))
            .collect();
        for edge in &raw_edges {
            let norm = normalize_link_target(edge);
            if occ_norms.contains(&norm) {
                continue;
            }
            let (resolved, _) = resolve(edge);
            let key = format!("{}#", resolved.as_deref().unwrap_or(norm.as_str()));
            if !seen.insert(key) {
                continue;
            }
            let subtext = resolved
                .as_deref()
                .and_then(|p| Path::new(p).parent())
                .and_then(|p| p.to_str())
                .filter(|p| !p.is_empty())
                .map(str::to_string);
            rows.push(OutgoingLink {
                raw_target: edge.clone(),
                subpath: String::new(),
                resolved_path: resolved,
                subpath_kind: OutgoingSubpathKind::None,
                display: edge.clone(),
                subtext,
                target_line: None,
            });
        }

        let mut content_cache: HashMap<String, Option<String>> = HashMap::new();
        for (raw_target, subpath, _, _) in &occs {
            let norm = normalize_link_target(raw_target);
            let (resolved, is_note) = resolve(raw_target);
            let key = format!(
                "{}#{}",
                resolved.as_deref().unwrap_or(norm.as_str()),
                subpath
            );
            if !seen.insert(key) {
                continue;
            }
            rows.push(outgoing_row(
                raw_target,
                subpath,
                resolved,
                is_note,
                &mut content_cache,
                read_note,
            ));
        }
        rows
    }

    /// Like [`Vault::outgoing_links_with_root`], using a caller-supplied reader
    /// (e.g. an in-memory body cache backed by disk) to avoid redundant I/O.
    pub fn outgoing_links_with_reader<F>(&self, path: &str, read_note: &mut F) -> Vec<OutgoingLink>
    where
        F: FnMut(&str) -> Option<String>,
    {
        let Some(plan) = self.prepare_outgoing_links(path) else {
            return Vec::new();
        };
        Self::resolve_outgoing_links_plan(plan, read_note)
    }

    /// Plain-text occurrences in `path` naming another note (its basename or
    /// declared alias), skipping existing links and frontmatter — the
    /// "Unlinked mentions" section of the outgoing panel. Markdown notes are
    /// the only candidates, matching the Obsidian pane; the 3-character
    /// stopword floor and `MENTION_CAP` bound keep huge vaults cheap.
    pub fn outgoing_unlinked_mentions_with_root(
        &self,
        path: &str,
        vault_root: Option<&Path>,
    ) -> Vec<OutgoingUnlinkedMatch> {
        let Some(content) = read_note_with_root(path, vault_root) else {
            return Vec::new();
        };
        let mut terms: HashMap<String, Vec<String>> = HashMap::new();
        for (_, note_path, note_meta) in self.notes() {
            if note_path == path || !is_md_path(Path::new(note_path)) {
                continue;
            }
            let mut add = |term: &str| {
                let norm = normalize_term(term);
                if norm.chars().count() >= MIN_UNLINKED_TERM_LEN {
                    terms.entry(norm).or_default().push(note_path.to_string());
                }
            };
            if let Some(stem) = stem_of(note_path) {
                add(stem);
            }
            for alias in note_meta.aliases() {
                add(alias);
            }
        }
        if terms.is_empty() {
            return Vec::new();
        }
        for files in terms.values_mut() {
            files.sort_unstable();
            files.dedup();
        }

        let body_start = body_start_line(&content);
        let mut out: Vec<OutgoingUnlinkedMatch> = Vec::new();
        'scan: for (idx, line) in content.lines().enumerate() {
            if idx + 1 < body_start {
                continue;
            }
            let linked_ranges: Vec<(usize, usize)> = scan_wikilinks(line)
                .into_iter()
                .map(|s| (s.link_from, s.link_to))
                .chain(line.match_indices('[').filter_map(|(start, _)| {
                    scan_markdown_link(line, start).map(|spec| (spec.link_from, spec.link_to))
                }))
                .collect();

            let words = word_ranges(line);
            for start in 0..words.len() {
                for width in 1..=MAX_GRAM.min(words.len() - start) {
                    let mut joined = String::new();
                    for (i, &(from, to)) in words[start..start + width].iter().enumerate() {
                        if i > 0 {
                            joined.push(' ');
                        }
                        joined.push_str(&line[from..to].to_lowercase());
                    }
                    let Some(files) = terms.get(&joined) else {
                        continue;
                    };
                    let (from, to) = (words[start].0, words[start + width - 1].1);
                    if linked_ranges
                        .iter()
                        .any(|&(link_from, link_to)| from < link_to && to > link_from)
                    {
                        continue;
                    }
                    out.push(OutgoingUnlinkedMatch {
                        line: (idx + 1) as u32,
                        start_column: line[..from].encode_utf16().count(),
                        end_column: line[..to].encode_utf16().count(),
                        excerpt: excerpt_around(line, from, to),
                        match_text: line[from..to].trim().to_string(),
                        files: files.clone(),
                    });
                    if out.len() >= MENTION_CAP {
                        break 'scan;
                    }
                }
            }
        }
        out
    }
}

/// Read a note's content, resolving vault-relative paths against
/// `vault_root` and falling back to the raw string, as the backlink context
/// reader does.
fn read_note_with_root(path: &str, vault_root: Option<&Path>) -> Option<String> {
    let fs_path = match (vault_root, VaultPath::new(path)) {
        (Some(root), Ok(vp)) => vp.to_fs_path(root),
        _ => PathBuf::from(path),
    };
    std::fs::read_to_string(&fs_path)
        .or_else(|_| std::fs::read_to_string(path))
        .ok()
}

/// Append the edge-filtered link occurrences of one line: wikilinks with
/// their authored anchors, then markdown links. The caller sorts by column
/// afterwards, because the two scanners are not interleaved by position.
fn push_occurrences(
    line: &str,
    line_no: u32,
    edge_keys: &HashSet<String>,
    occs: &mut Vec<(String, String, u32, usize)>,
) {
    for spec in scan_wikilinks(line) {
        let target = &line[spec.target_from..spec.target_to];
        if !edge_keys.contains(&normalize_link_target(target)) {
            continue;
        }
        let subpath = spec
            .anchor
            .map(|(a, b)| line[a..b].to_string())
            .unwrap_or_default();
        occs.push((target.to_string(), subpath, line_no, spec.target_from));
    }
    for (start, _) in line.match_indices('[') {
        let Some(spec) = scan_markdown_link(line, start) else {
            continue;
        };
        let dest = &line[spec.target_from..spec.target_to];
        let Some(target) = markdown_note_target(dest) else {
            continue;
        };
        if !edge_keys.contains(&normalize_link_target(target)) {
            continue;
        }
        let subpath = dest
            .split_once('#')
            .map(|(_, anchor)| anchor.trim().to_string())
            .unwrap_or_default();
        occs.push((target.to_string(), subpath, line_no, spec.target_from));
    }
}

/// Byte offset where the 1-based body line `body_start` begins.
fn body_start_byte_offset(content: &str, body_start: usize) -> usize {
    content
        .split_inclusive('\n')
        .take(body_start.saturating_sub(1))
        .map(str::len)
        .sum()
}

/// One occurrence row. Plain rows show the spelling as written with the
/// resolved path as subtext (nested folders only); anchored rows show the
/// anchor, falling back to the raw spelling when the target carries no such
/// heading or block.
fn outgoing_row<F>(
    raw_target: &str,
    subpath: &str,
    resolved: Option<String>,
    resolved_is_note: bool,
    content_cache: &mut HashMap<String, Option<String>>,
    read_note: &mut F,
) -> OutgoingLink
where
    F: FnMut(&str) -> Option<String>,
{
    let Some(resolved) = resolved else {
        return OutgoingLink {
            raw_target: raw_target.to_string(),
            subpath: subpath.to_string(),
            resolved_path: None,
            subpath_kind: OutgoingSubpathKind::None,
            display: raw_target.to_string(),
            subtext: (!subpath.is_empty()).then(|| subpath.to_string()),
            target_line: None,
        };
    };

    let folder_subtext = Path::new(&resolved)
        .parent()
        .and_then(|p| p.to_str())
        .filter(|p| !p.is_empty())
        .map(str::to_string);

    if subpath.is_empty() {
        return OutgoingLink {
            raw_target: raw_target.to_string(),
            subpath: String::new(),
            resolved_path: Some(resolved),
            subpath_kind: OutgoingSubpathKind::None,
            display: raw_target.to_string(),
            subtext: folder_subtext,
            target_line: None,
        };
    }

    // Anchors live in note prose; asset targets carry no headings or blocks.
    let anchored = resolved_is_note
        .then(|| {
            content_cache
                .entry(resolved.clone())
                .or_insert_with(|| read_note(&resolved))
                .clone()
        })
        .flatten()
        .and_then(|content| {
            let matched = resolve_subpath(&content, subpath)?;
            let line = line_of_offset(&content, matched.from);
            let kind = match matched.kind {
                SubpathKind::Block => OutgoingSubpathKind::Block,
                SubpathKind::Heading | SubpathKind::Footnote => OutgoingSubpathKind::Heading,
            };
            let display = match matched.kind {
                SubpathKind::Footnote => format!("[^{}]", matched.label),
                SubpathKind::Heading | SubpathKind::Block => matched.label,
            };
            Some((kind, display, line))
        });

    match anchored {
        Some((kind, display, line)) => OutgoingLink {
            raw_target: raw_target.to_string(),
            subpath: subpath.to_string(),
            resolved_path: Some(resolved),
            subpath_kind: kind,
            display,
            subtext: Some(raw_target.to_string()),
            target_line: Some(line),
        },
        None => OutgoingLink {
            raw_target: raw_target.to_string(),
            subpath: subpath.to_string(),
            resolved_path: Some(resolved),
            subpath_kind: OutgoingSubpathKind::Missing,
            display: subpath.to_string(),
            subtext: Some(raw_target.to_string()),
            target_line: None,
        },
    }
}

/// Longest name window, in words, scanned for unlinked mentions. Note titles
/// longer than this never match; raise it if real titles demand it.
const MAX_GRAM: usize = 6;

/// Lowercased, whitespace-normalized form of a note name or alias.
fn normalize_term(term: &str) -> String {
    term.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// Whitespace-delimited word ranges with non-alphanumeric edges stripped, so
/// "Note," still matches a note named Note. Words keep internal punctuation;
/// names containing punctuation therefore do not match.
fn word_ranges(line: &str) -> Vec<(usize, usize)> {
    let base = line.as_ptr() as usize;
    line.split_whitespace()
        .filter_map(|word| {
            let offset = word.as_ptr() as usize - base;
            let mut first = None;
            let mut last = None;
            for (i, ch) in word.char_indices() {
                if ch.is_alphanumeric() || ch == '_' {
                    if first.is_none() {
                        first = Some(i);
                    }
                    last = Some(i + ch.len_utf8());
                }
            }
            first.zip(last).map(|(a, b)| (offset + a, offset + b))
        })
        .collect()
}

/// True when a raw wikilink target (as written inside `[[...]]`, before any
/// `|` alias or `#` anchor) names `path` from `source_path`.
fn target_resolves_to(
    target: &str,
    source_path: &str,
    path: &str,
    aliases: &[CompactString],
) -> bool {
    link_matches_path(target, Some(source_path), path, false)
        || alias_matches(aliases, &normalize_link_target(target))
}

/// Trimmed excerpt of `line`, ellipsized to `[match-BEFORE, match+AFTER)`.
fn excerpt_around(line: &str, from: usize, to: usize) -> String {
    let lo = prev_char_boundary(line, from.saturating_sub(EXCERPT_BEFORE));
    let hi = next_char_boundary(line, (to + EXCERPT_AFTER).min(line.len()));

    let mut out = String::new();
    if lo > 0 {
        out.push('…');
    }
    out.push_str(&line[lo..hi]);
    if hi < line.len() {
        out.push('…');
    }
    out.trim().to_string()
}

/// Collect the lines of `content` that mention `path`, up to `MENTION_CAP`.
fn mention_lines(
    content: &str,
    path: &str,
    source_path: &str,
    aliases: &[CompactString],
) -> Vec<BacklinkMention> {
    // YAML frontmatter is metadata, not prose — a `[[link]]` inside a
    // property still forms a graph edge (backlink_sources), but never
    // surfaces as mention context (mirrors `fm_bounds` delimiters).
    let body_start = body_start_line(content);
    let mut out = Vec::new();
    for (idx, line) in content.lines().enumerate() {
        if idx + 1 < body_start {
            continue;
        }
        let wiki_mentions = scan_wikilinks(line).into_iter().filter_map(|spec| {
            target_resolves_to(
                &line[spec.target_from..spec.target_to],
                source_path,
                path,
                aliases,
            )
            .then_some((
                spec.target_from.saturating_sub(2),
                spec.target_to.saturating_add(2).min(line.len()),
            ))
        });
        let markdown_mentions = line.match_indices('[').filter_map(|(start, _)| {
            let spec = scan_markdown_link(line, start)?;
            let target = markdown_note_target(&line[spec.target_from..spec.target_to])?;
            target_resolves_to(target, source_path, path, aliases)
                .then_some((spec.link_from, spec.link_to))
        });
        let Some((from, to)) = wiki_mentions
            .chain(markdown_mentions)
            .min_by_key(|(from, _)| *from)
        else {
            continue;
        };
        out.push(BacklinkMention {
            line: (idx + 1) as u32,
            start_column: line[..from].encode_utf16().count(),
            end_column: line[..to].encode_utf16().count(),
            excerpt: excerpt_around(line, from, to),
            match_text: None,
        });
        if out.len() >= MENTION_CAP {
            break;
        }
    }
    out
}
#[derive(Clone, Copy)]
struct LowerCharSpan {
    lower_start: usize,
    lower_end: usize,
    source_start: usize,
    source_end: usize,
    column_start: usize,
    column_end: usize,
}

fn lowercase_with_spans(line: &str) -> (String, Vec<LowerCharSpan>) {
    let mut lowercase = String::with_capacity(line.len());
    let mut spans = Vec::with_capacity(line.chars().count());
    let mut column = 0;
    for (source_start, ch) in line.char_indices() {
        let source_end = source_start + ch.len_utf8();
        let column_end = column + ch.len_utf16();
        for lower_ch in ch.to_lowercase() {
            let lower_start = lowercase.len();
            lowercase.push(lower_ch);
            spans.push(LowerCharSpan {
                lower_start,
                lower_end: lowercase.len(),
                source_start,
                source_end,
                column_start: column,
                column_end,
            });
        }
        column = column_end;
    }
    (lowercase, spans)
}

fn source_span_for_lower_range(
    spans: &[LowerCharSpan],
    lower_from: usize,
    lower_to: usize,
) -> Option<(usize, usize, usize, usize)> {
    if lower_from >= lower_to {
        return None;
    }
    let first = spans.get(spans.partition_point(|span| span.lower_end <= lower_from))?;
    let last_index = spans
        .partition_point(|span| span.lower_start < lower_to)
        .checked_sub(1)?;
    let last = spans.get(last_index)?;
    Some((
        first.source_start,
        last.source_end,
        first.column_start,
        last.column_end,
    ))
}

fn unlinked_mention_lines(content: &str, terms: &[String]) -> Vec<BacklinkMention> {
    let body_start = body_start_line(content);
    let mut out = Vec::new();
    for (idx, line) in content.lines().enumerate() {
        if idx + 1 < body_start {
            continue;
        }
        let linked_ranges: Vec<(usize, usize)> = scan_wikilinks(line)
            .into_iter()
            .map(|s| (s.link_from, s.link_to))
            .chain(line.match_indices('[').filter_map(|(start, _)| {
                scan_markdown_link(line, start).map(|spec| (spec.link_from, spec.link_to))
            }))
            .collect();

        let (lowercase, spans) = lowercase_with_spans(line);
        let mut matched: Option<(usize, usize, usize, usize)> = None;
        for term in terms {
            let term_lower = term.to_lowercase();
            if term_lower.is_empty() {
                continue;
            }
            let mut search_from = 0;
            while search_from < lowercase.len() {
                let Some(relative) = lowercase[search_from..].find(&term_lower) else {
                    break;
                };
                let lower_from = search_from + relative;
                let lower_to = lower_from + term_lower.len();
                if let Some((from, to, start_column, end_column)) =
                    source_span_for_lower_range(&spans, lower_from, lower_to)
                {
                    let overlaps_link = linked_ranges
                        .iter()
                        .any(|&(link_from, link_to)| from < link_to && to > link_from);
                    if !overlaps_link {
                        if matched.is_none_or(|current| from < current.0) {
                            matched = Some((from, to, start_column, end_column));
                        }
                        break;
                    }
                }
                search_from = lower_to;
            }
        }

        if let Some((from, to, start_column, end_column)) = matched {
            let Some(match_text) = line.get(from..to) else {
                continue;
            };
            out.push(BacklinkMention {
                line: (idx + 1) as u32,
                start_column,
                end_column,
                excerpt: excerpt_around(line, from, to),
                match_text: Some(match_text.to_string()),
            });
            if out.len() >= MENTION_CAP {
                break;
            }
        }
    }
    out
}

/// 1-based line number where the markdown body begins. Returns 1 when there
/// is no well-formed frontmatter block per `frontmatter_bounds`.
fn body_start_line(content: &str) -> usize {
    frontmatter_bounds(content).map_or(1, |bounds| {
        content[..bounds.body_start]
            .bytes()
            .filter(|&byte| byte == b'\n')
            .count()
            + 1
    })
}
fn prev_char_boundary(s: &str, mut i: usize) -> usize {
    while i > 0 && !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

fn next_char_boundary(s: &str, mut i: usize) -> usize {
    while i < s.len() && !s.is_char_boundary(i) {
        i += 1;
    }
    i
}

#[cfg(test)]
mod tests {
    use crate::vault::Vault;
    use crate::OutgoingSubpathKind;
    use std::path::PathBuf;

    /// Write `files` (absolute path → content) under a unique temp dir and
    /// index them into a fresh Vault. Returns (dir, vault).
    fn fixture(files: &[(&str, &str)]) -> (PathBuf, Vault) {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SEQ: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "basalt-backlinks-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let mut vault = Vault::new();
        for (rel, content) in files {
            let abs = dir.join(rel);
            std::fs::create_dir_all(abs.parent().unwrap()).unwrap();
            std::fs::write(&abs, content).unwrap();
            vault.add_note(abs.to_str().unwrap(), content);
        }
        (dir, vault)
    }

    #[test]
    fn bare_name_link_resolves() {
        let (_dir, vault) = fixture(&[("a.md", "See [[b]] for details"), ("b.md", "hi")]);
        let sources = vault.backlink_sources(_dir.join("b.md").to_str().unwrap());
        assert_eq!(
            sources,
            vec![_dir.join("a.md").to_str().unwrap().to_string()]
        );
    }
    #[test]
    fn casing_and_extension_variants_resolve() {
        let (_dir, vault) = fixture(&[("a.md", "[[B]] and [[b.md]] and [[B.md]]"), ("b.md", "hi")]);
        let path = _dir.join("b.md").to_str().unwrap().to_string();
        let sources = vault.backlink_sources(&path);
        // a.md counted once despite three link spellings.
        assert_eq!(sources.len(), 1);
    }

    #[test]
    fn path_form_link_resolves() {
        let (_dir, vault) = fixture(&[("notes/a.md", "[[notes/b]]"), ("deep/notes/b.md", "hi")]);
        let path = _dir.join("deep/notes/b.md").to_str().unwrap().to_string();
        let sources = vault.backlink_sources(&path);
        assert_eq!(
            sources,
            vec![_dir.join("notes/a.md").to_str().unwrap().to_string()]
        );
    }

    #[test]
    fn compound_extension_link_resolves() {
        // The Obsidian Excalidraw shorthand: the file is `sketch.excalidraw.md`
        // but notes link it as `[[sketch.excalidraw]]`. One spelling table
        // (`basalt_types::link_key`) makes this resolve — the bug this guards
        // against is the extension rule living only in the read path.
        let (_dir, vault) = fixture(&[
            ("a.md", "![[sketch.excalidraw]] and [[sketch.excalidraw]]"),
            (
                "sketch.excalidraw.md",
                "---\nexcalidraw-plugin: parsed\n---\n",
            ),
        ]);
        let path = _dir
            .join("sketch.excalidraw.md")
            .to_str()
            .unwrap()
            .to_string();
        assert_eq!(
            vault.backlink_sources(&path),
            vec![_dir.join("a.md").to_str().unwrap().to_string()]
        );
        let mentions = vault.backlink_contexts(&path);
        assert_eq!(mentions.len(), 1);
        assert_eq!(mentions[0].mentions.len(), 1);
        assert!(vault.resolves_to_note("sketch.excalidraw"));
    }

    #[test]
    fn alias_link_resolves() {
        let (_dir, vault) = fixture(&[
            ("a.md", "[[Beta]]"),
            ("b.md", "---\naliases:\n  - Beta\n---\nhi"),
        ]);
        let path = _dir.join("b.md").to_str().unwrap().to_string();
        let sources = vault.backlink_sources(&path);
        assert_eq!(
            sources,
            vec![_dir.join("a.md").to_str().unwrap().to_string()]
        );
    }

    #[test]
    fn filename_wins_over_another_notes_alias_without_double_counting() {
        // `c.md` exists and `b.md` declares `c` as an alias. `[[c]]` written
        // by a.md must resolve to the real filename once, and the same answer
        // must hold for the backlink pane, the all-backlinks graph snapshot
        // and the outgoing panel.
        let (_dir, vault) = fixture(&[
            ("a.md", "[[c]]"),
            ("b.md", "---\naliases:\n  - c\n---\nhi"),
            ("c.md", "hi"),
        ]);
        let a = _dir.join("a.md").to_str().unwrap().to_string();
        let b = _dir.join("b.md").to_str().unwrap().to_string();
        let c = _dir.join("c.md").to_str().unwrap().to_string();

        assert_eq!(vault.backlink_sources(&c), vec![a.clone()]);
        assert!(vault.backlink_sources(&b).is_empty());

        let all = vault.all_backlinks();
        assert_eq!(all.get(&c).map(Vec::as_slice), Some([a.clone()].as_slice()));
        assert!(!all.contains_key(&b));

        let outgoing =
            vault.outgoing_links_with_reader(&a, &mut |p| std::fs::read_to_string(p).ok());
        assert_eq!(outgoing.len(), 1);
        assert_eq!(outgoing[0].resolved_path.as_deref(), Some(c.as_str()));
    }

    #[test]
    fn dangling_and_unrelated_targets_are_ignored() {
        let (_dir, vault) = fixture(&[
            ("a.md", "[[Missing]] [[other]]"),
            ("b.md", "hi"),
            ("other.md", "hi"),
        ]);
        let path = _dir.join("b.md").to_str().unwrap().to_string();
        assert!(vault.backlink_sources(&path).is_empty());
    }

    #[test]
    fn self_links_are_excluded() {
        let (_dir, vault) = fixture(&[("b.md", "Back to [[b]]")]);
        let path = _dir.join("b.md").to_str().unwrap().to_string();
        assert!(vault.backlink_sources(&path).is_empty());
    }

    #[test]
    fn contexts_report_line_numbers_and_excerpts() {
        let (_dir, vault) = fixture(&[
            (
                "a.md",
                "# Notes\n\nSee [[b]] and [[b]] again on one line.\nNext line no link.",
            ),
            ("b.md", "hi"),
        ]);
        let target = _dir.join("b.md").to_str().unwrap().to_string();
        let contexts = vault.backlink_contexts(&target);
        assert_eq!(contexts.len(), 1);
        let n = contexts[0].name.as_str();
        assert_eq!(n, "a.md");
        assert_eq!(contexts[0].mentions[0].line, 3);
        assert!(contexts[0].mentions[0].excerpt.contains("[[b]]"));
        assert_eq!(contexts[0].mentions.len(), 1, "one line, one mention");
    }

    #[test]
    fn long_line_excerpt_is_ellipsized() {
        let (_dir, vault) = fixture(&[
            (
                "a.md",
                &format!("{}[[b]]{}", "x".repeat(80), "y".repeat(200)),
            ),
            ("b.md", "hi"),
        ]);
        let target = _dir.join("b.md").to_str().unwrap().to_string();
        let contexts = vault.backlink_contexts(&target);
        let ex = &contexts[0].mentions[0].excerpt;
        assert!(ex.starts_with('…') && ex.ends_with('…'));
        assert!(ex.contains("[[b]]"));
    }

    #[test]
    fn frontmatter_only_link_keeps_entry_without_mentions() {
        let (_dir, vault) = fixture(&[
            ("a.md", "---\nrelated: \"[[b]]\"\n---\nBody."),
            ("b.md", "hi"),
        ]);
        let target = _dir.join("b.md").to_str().unwrap().to_string();
        let sources = vault.backlink_sources(&target);
        assert_eq!(sources.len(), 1, "frontmatter links reach the graph");
        let contexts = vault.backlink_contexts(&target);
        assert_eq!(contexts.len(), 1);
        assert!(contexts[0].mentions.is_empty());
    }

    #[test]
    fn bom_frontmatter_link_is_a_backlink_without_a_body_mention() {
        let (_dir, vault) = fixture(&[
            ("a.md", "\u{feff}---\nrelated: \"[[b]]\"\n---\nBody."),
            ("b.md", "hi"),
        ]);
        let target = _dir.join("b.md").to_str().unwrap().to_string();
        assert_eq!(
            vault.backlink_sources(&target),
            vec![_dir.join("a.md").to_str().unwrap().to_string()]
        );
        let contexts = vault.backlink_contexts(&target);
        assert_eq!(contexts.len(), 1);
        assert!(contexts[0].mentions.is_empty());
    }

    #[test]
    fn bom_frontmatter_text_yields_no_unlinked_mention() {
        let (dir, vault) = fixture(&[
            (
                "s.md",
                "\u{feff}---\nsummary: Target\n---\nno mention here\n",
            ),
            ("target.md", "hi"),
        ]);
        let matches = vault
            .outgoing_unlinked_mentions_with_root(dir.join("s.md").to_str().unwrap(), Some(&dir));
        assert!(matches.is_empty());
    }

    #[test]
    fn eof_closer_yaml_is_scanned_as_body() {
        let (dir, vault) = fixture(&[("s.md", "---\nsummary: Target\n---"), ("target.md", "hi")]);
        let matches = vault
            .outgoing_unlinked_mentions_with_root(dir.join("s.md").to_str().unwrap(), Some(&dir));
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].line, 2);
        assert_eq!(matches[0].match_text, "Target");
    }

    #[test]
    fn test_unresolved_links_detects_dangling_targets() {
        let (_dir, vault) = fixture(&[
            ("a.md", "Links to [[existing]] and [[missing-note]]."),
            ("existing.md", "Target note."),
        ]);
        let unresolved = vault.unresolved_links();
        let a_path = _dir.join("a.md").to_str().unwrap().to_string();
        assert!(unresolved.contains_key(&a_path));
        let targets = &unresolved[&a_path];
        assert_eq!(targets.get("missing-note"), Some(&1));
        assert_eq!(targets.get("existing"), None);
    }

    #[test]
    fn test_unlinked_mentions_finds_plain_text_occurrences() {
        let (_dir, vault) = fixture(&[
            ("target.md", "# Target Note"),
            (
                "mentioner.md",
                "Here we mention target in prose without brackets.",
            ),
            ("already_linked.md", "Here is a [[target]] link."),
        ]);
        let target_path = _dir.join("target.md").to_str().unwrap().to_string();
        let candidates = vault.note_paths();
        let mentions = vault.unlinked_mentions(&target_path, &candidates);
        let mention_paths: Vec<&str> = mentions.iter().map(|m| m.path.as_str()).collect();
        let mentioner_path = _dir.join("mentioner.md").to_str().unwrap().to_string();
        let linked_path = _dir.join("already_linked.md").to_str().unwrap().to_string();

        assert_eq!(
            mentions
                .iter()
                .find(|entry| entry.path == mentioner_path)
                .and_then(|entry| entry.mentions.first())
                .and_then(|mention| mention.match_text.as_deref()),
            Some("target"),
        );
        assert!(mention_paths.contains(&mentioner_path.as_str()));
        assert!(!mention_paths.contains(&linked_path.as_str()));
    }

    #[test]
    fn linked_first_match_does_not_hide_later_unlinked_mention() {
        let (_dir, vault) = fixture(&[
            ("target.md", "Target"),
            ("source.md", "[[Target]] and Target"),
        ]);
        let target = _dir.join("target.md").to_str().unwrap().to_string();
        let source = _dir.join("source.md").to_str().unwrap().to_string();

        let mention = vault
            .unlinked_mentions(&target, &vault.note_paths())
            .into_iter()
            .find(|entry| entry.path == source)
            .and_then(|entry| entry.mentions.into_iter().next());

        assert_eq!(
            mention.and_then(|item| item.match_text),
            Some("Target".into())
        );
    }

    #[test]
    fn markdown_note_links_are_linked_mentions_not_unlinked_mentions() {
        let (_dir, vault) = fixture(&[
            ("target.md", "Target note"),
            (
                "source.md",
                "See [target](target.md#heading) and [display](target.md).",
            ),
        ]);
        let target = _dir.join("target.md").to_str().unwrap().to_string();
        let source = _dir.join("source.md").to_str().unwrap().to_string();

        assert_eq!(vault.backlink_sources(&target), vec![source.clone()]);
        let contexts = vault.backlink_contexts(&target);
        assert_eq!(contexts.len(), 1);
        assert_eq!(contexts[0].mentions[0].line, 1);
        assert!(contexts[0].mentions[0]
            .excerpt
            .contains("[target](target.md#heading)"));
        assert!(vault
            .unlinked_mentions(&target, &vault.note_paths())
            .iter()
            .all(|entry| entry.path != source));
    }

    #[test]
    fn short_stems_are_pruned_from_unlinked_mentions() {
        let (_dir, vault) = fixture(&[
            ("a.md", "Short note name"),
            ("to.md", "Two letter name"),
            ("source.md", "This has an a and refers to things."),
        ]);
        let target_a = _dir.join("a.md").to_str().unwrap().to_string();
        let target_to = _dir.join("to.md").to_str().unwrap().to_string();
        assert!(vault.unlinked_mention_terms(&target_a).is_empty());
        assert!(vault.unlinked_mention_terms(&target_to).is_empty());
        assert!(vault
            .unlinked_mentions(&target_a, &vault.note_paths())
            .is_empty());
    }

    #[test]
    fn outgoing_links_resolve_markdown_and_wikilinks() {
        let (dir, vault) = fixture(&[
            (
                "source.md",
                "[[Beta]] then [see](c.md) and ![[b]] plus [[Missing]]",
            ),
            ("b.md", "---\naliases:\n  - Beta\n---\nhi"),
            ("c.md", "hi"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        let targets: Vec<&str> = rows.iter().map(|r| r.display.as_str()).collect();
        // Obsidian dedupes by resolved path + subpath: the alias spelling
        // [[Beta]] and the embed ![[b]] both name b.md, so one row survives.
        assert_eq!(targets, vec!["Beta", "c.md", "Missing"]);
        // Unresolved rows carry no subtext (fixture paths are absolute, so
        // resolved rows legitimately show the temp dir as their folder).
        assert!(rows[2].subtext.is_none());
        assert_eq!(
            rows.iter()
                .map(|r| r.resolved_path.is_some())
                .collect::<Vec<_>>(),
            vec![true, true, false]
        );
        let b = dir.join("b.md").to_str().unwrap().to_string();
        let c = dir.join("c.md").to_str().unwrap().to_string();
        assert_eq!(rows[0].resolved_path.as_deref(), Some(b.as_str()));
        assert_eq!(rows[1].resolved_path.as_deref(), Some(c.as_str()));
        assert_eq!(rows[2].subpath_kind, OutgoingSubpathKind::None);
    }

    #[test]
    fn outgoing_heading_and_block_anchors_resolve() {
        let (dir, vault) = fixture(&[
            ("source.md", "[[b#Intro]] [[b#^blk]] [[b#Gone]]"),
            ("b.md", "# Intro\n\ncarries the marker ^blk\n"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        let kinds: Vec<OutgoingSubpathKind> = rows.iter().map(|r| r.subpath_kind).collect();
        assert_eq!(
            kinds,
            vec![
                OutgoingSubpathKind::Heading,
                OutgoingSubpathKind::Block,
                OutgoingSubpathKind::Missing
            ]
        );
        assert_eq!(rows[0].display, "Intro");
        assert_eq!(rows[0].target_line, Some(1));
        assert_eq!(rows[1].display, "blk");
        assert_eq!(rows[1].target_line, Some(3));
        assert_eq!(rows[2].display, "Gone");
        assert_eq!(rows[2].target_line, None);
        assert_eq!(rows[0].subtext.as_deref(), Some("b"));
    }

    #[test]
    fn outgoing_frontmatter_link_sorts_first_without_a_body_row() {
        let (dir, vault) = fixture(&[
            ("source.md", "---\nrelated: \"[[b]]\"\n---\nSee [[c]].\n"),
            ("b.md", "hi"),
            ("c.md", "hi"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        let b = dir.join("b.md").to_str().unwrap().to_string();
        let c = dir.join("c.md").to_str().unwrap().to_string();
        // The frontmatter property has no body occurrence, so it owns the
        // first row; the body link follows.
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].raw_target, "b");
        assert_eq!(rows[0].resolved_path.as_deref(), Some(b.as_str()));
        assert_eq!(rows[1].raw_target, "c");
        assert_eq!(rows[1].resolved_path.as_deref(), Some(c.as_str()));
    }

    #[test]
    fn outgoing_duplicate_spellings_merge_into_one_row() {
        let (dir, vault) = fixture(&[("source.md", "[[b]] and again [[b.md]]"), ("b.md", "hi")]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].raw_target, "b");
    }

    #[test]
    fn outgoing_links_skip_code_fences() {
        let (dir, vault) = fixture(&[
            ("source.md", "```md\n[[b]]\n```\nreal [[c]]"),
            ("b.md", "hi"),
            ("c.md", "hi"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        let targets: Vec<&str> = rows.iter().map(|r| r.display.as_str()).collect();
        assert_eq!(targets, vec!["c"]);
    }

    #[test]
    fn outgoing_unlinked_mentions_match_names_aliases_and_multigrams() {
        let (dir, vault) = fixture(&[
            (
                "s.md",
                "See Beta today.\nmeeting notes are useful\n[[gamma]] then gamma plain\n",
            ),
            ("b.md", "---\naliases:\n  - Beta\n---\nhi"),
            ("meeting notes.md", "hi"),
            ("gamma.md", "hi"),
        ]);
        let matches = vault
            .outgoing_unlinked_mentions_with_root(dir.join("s.md").to_str().unwrap(), Some(&dir));
        let texts: Vec<&str> = matches.iter().map(|m| m.match_text.as_str()).collect();
        assert_eq!(texts, vec!["Beta", "meeting notes", "gamma"]);
        let b = dir.join("b.md").to_str().unwrap().to_string();
        let meeting = dir.join("meeting notes.md").to_str().unwrap().to_string();
        let gamma = dir.join("gamma.md").to_str().unwrap().to_string();
        assert_eq!(matches[0].files, vec![b]);
        assert_eq!(matches[1].files, vec![meeting]);
        assert_eq!(matches[2].files, vec![gamma]);
        assert_eq!(matches[0].line, 1);
        assert_eq!(matches[1].line, 2);
        assert_eq!(matches[2].line, 3);
        assert_eq!(matches[2].start_column, 15);
    }

    #[test]
    fn outgoing_unlinked_mentions_skip_short_names_and_punctuation_edges() {
        let (dir, vault) = fixture(&[
            ("s.md", "an a, and Gamma; done"),
            ("a.md", "short stem"),
            ("gamma.md", "hi"),
        ]);
        let matches = vault
            .outgoing_unlinked_mentions_with_root(dir.join("s.md").to_str().unwrap(), Some(&dir));
        // "a" is under the stopword floor; "Gamma;" matches with the edge
        // punctuation stripped.
        let texts: Vec<&str> = matches.iter().map(|m| m.match_text.as_str()).collect();
        assert_eq!(texts, vec!["Gamma"]);
    }

    #[test]
    fn outgoing_unlinked_mentions_list_same_named_notes_together() {
        let (dir, vault) = fixture(&[
            ("s.md", "talks about Dup"),
            ("one/dup.md", "hi"),
            ("two/dup.md", "hi"),
        ]);
        let matches = vault
            .outgoing_unlinked_mentions_with_root(dir.join("s.md").to_str().unwrap(), Some(&dir));
        assert_eq!(matches.len(), 1);
        let one = dir.join("one/dup.md").to_str().unwrap().to_string();
        let two = dir.join("two/dup.md").to_str().unwrap().to_string();
        assert_eq!(matches[0].files, vec![one, two]);
    }

    #[test]
    fn outgoing_name_match_outranks_an_alias() {
        let (dir, vault) = fixture(&[
            ("source.md", "[[Projects]]"),
            ("Projects.md", "the real note"),
            ("Archive.md", "---\naliases:\n  - Projects\n---\nhi"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        assert_eq!(rows.len(), 1);
        assert_eq!(
            rows[0].resolved_path.as_deref(),
            Some(dir.join("Projects.md").to_str().unwrap())
        );
    }

    #[test]
    fn outgoing_duplicate_names_prefer_the_shallower_path() {
        let (dir, vault) = fixture(&[
            ("source.md", "[[plan]]"),
            ("plan.md", "short"),
            ("deep/nested/plan.md", "long"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        assert_eq!(rows.len(), 1);
        assert_eq!(
            rows[0].resolved_path.as_deref(),
            Some(dir.join("plan.md").to_str().unwrap())
        );
    }

    #[test]
    fn outgoing_fenced_anchor_does_not_surface() {
        let (dir, vault) = fixture(&[
            ("source.md", "```md\n[[b#Gone]]\n```\nreal [[b]]"),
            ("b.md", "# Intro\n"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].subpath, "");
        assert_eq!(rows[0].subpath_kind, OutgoingSubpathKind::None);
    }

    #[test]
    fn outgoing_frontmatter_link_and_body_anchor_are_separate_rows() {
        let (dir, vault) = fixture(&[
            (
                "source.md",
                "---\nrelated: \"[[b]]\"\n---\nBody [[b#Intro]]\n",
            ),
            ("b.md", "# Intro\n"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        let pairs: Vec<(&str, &str)> = rows
            .iter()
            .map(|row| (row.raw_target.as_str(), row.subpath.as_str()))
            .collect();
        assert_eq!(pairs, vec![("b", ""), ("b", "Intro")]);
    }

    #[test]
    fn outgoing_frontmatter_anchor_is_recovered() {
        let (dir, vault) = fixture(&[
            (
                "source.md",
                "---\nrelated: \"[[b#Intro]]\"\n---\nno body links\n",
            ),
            ("b.md", "# Intro\n"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].subpath, "Intro");
        assert_eq!(rows[0].subpath_kind, OutgoingSubpathKind::Heading);
        assert_eq!(rows[0].display, "Intro");
        assert_eq!(rows[0].target_line, Some(1));
    }

    #[test]
    fn outgoing_unlinked_mentions_skip_alias_text_inside_links() {
        let (dir, vault) = fixture(&[("source.md", "[[Note|Note]] plain"), ("note.md", "hi")]);
        let matches = vault.outgoing_unlinked_mentions_with_root(
            dir.join("source.md").to_str().unwrap(),
            Some(&dir),
        );
        assert!(matches.is_empty());
    }

    #[test]
    fn outgoing_partial_path_prefers_the_ranked_path_over_a_tail() {
        // `[[notes/b]]` is `notes/b.md`'s PathWithoutExtension spelling (rank
        // 1) and only a PathTail (rank 6) for `deep/notes/b.md`. The panel
        // must agree with the editor's tree resolver, not pick the deep file
        // because its path sorts first.
        let (dir, vault) = fixture(&[
            ("source.md", "[[notes/b]]"),
            ("notes/b.md", "near"),
            ("deep/notes/b.md", "far"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        assert_eq!(rows.len(), 1);
        assert_eq!(
            rows[0].resolved_path.as_deref(),
            Some(dir.join("notes/b.md").to_str().unwrap())
        );
    }

    #[test]
    fn outgoing_canvas_target_resolves() {
        let (dir, vault) = fixture(&[
            ("source.md", "[[board.canvas]]"),
            ("board.canvas", "{\"nodes\":[]}"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        assert_eq!(rows.len(), 1);
        assert_eq!(
            rows[0].resolved_path.as_deref(),
            Some(dir.join("board.canvas").to_str().unwrap())
        );
    }

    #[test]
    fn outgoing_standalone_block_marker_points_at_the_block_above() {
        let (dir, vault) = fixture(&[
            ("source.md", "[[b#^blk]]"),
            ("b.md", "the paragraph\n\n^blk\n"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].subpath_kind, OutgoingSubpathKind::Block);
        assert_eq!(rows[0].target_line, Some(1));
    }

    #[test]
    fn outgoing_heading_with_trailing_hash_resolves() {
        let (dir, vault) = fixture(&[
            ("source.md", "[[b#C#]] and [[b#C sharp]]"),
            ("b.md", "# C#\n\n# C sharp ##\n"),
        ]);
        let rows =
            vault.outgoing_links_with_root(dir.join("source.md").to_str().unwrap(), Some(&dir));
        let kinds: Vec<OutgoingSubpathKind> = rows.iter().map(|r| r.subpath_kind).collect();
        assert_eq!(
            kinds,
            vec![OutgoingSubpathKind::Heading, OutgoingSubpathKind::Heading]
        );
        assert_eq!(rows[0].display, "C#");
        assert_eq!(rows[1].display, "C sharp");
        assert_eq!(rows[1].target_line, Some(3));
    }

    /// Index paths exactly as written (no temp dir), so vault-root and
    /// source-relative forms can be exercised against production-shaped
    /// vault-relative paths.
    fn indexed(files: &[(&str, &str)]) -> Vault {
        let mut vault = Vault::new();
        for (path, content) in files {
            vault.add_note(path, content);
        }
        vault
    }

    #[test]
    fn ambiguous_names_resolve_from_the_source_folder() {
        let vault = indexed(&[
            ("projects/source.md", "[[plan]]"),
            ("projects/plan.md", "near"),
            ("archive/plan.md", "far"),
        ]);
        assert_eq!(
            vault.backlink_sources("projects/plan.md"),
            vec!["projects/source.md"]
        );
        assert!(vault.backlink_sources("archive/plan.md").is_empty());
    }

    #[test]
    fn unrelated_candidates_prefer_the_shortest_path() {
        let vault = indexed(&[
            ("source.md", "[[plan]]"),
            ("deep/nested/plan.md", ""),
            ("plan.md", ""),
        ]);
        assert_eq!(vault.backlink_sources("plan.md"), vec!["source.md"]);
        assert!(vault.backlink_sources("deep/nested/plan.md").is_empty());
    }

    #[test]
    fn leading_root_links_match_only_the_exact_path() {
        let vault = indexed(&[
            ("source.md", "[[/notes/b]]"),
            ("notes/b.md", ""),
            ("deep/notes/b.md", ""),
        ]);
        assert_eq!(vault.backlink_sources("notes/b.md"), vec!["source.md"]);
        assert!(vault.backlink_sources("deep/notes/b.md").is_empty());
    }

    #[test]
    fn relative_links_resolve_from_the_source_folder() {
        let vault = indexed(&[
            ("notes/sub/source.md", "[[./local]] [[../up]]"),
            ("notes/sub/local.md", ""),
            ("notes/up.md", ""),
            ("up.md", ""),
        ]);
        assert_eq!(
            vault.backlink_sources("notes/sub/local.md"),
            vec!["notes/sub/source.md"]
        );
        assert_eq!(
            vault.backlink_sources("notes/up.md"),
            vec!["notes/sub/source.md"]
        );
        assert!(vault.backlink_sources("up.md").is_empty());
    }

    #[test]
    fn backslash_path_separators_resolve_like_forward_slashes() {
        let vault = indexed(&[
            ("notes/source.md", "[[sub\\local]] [[.\\sub\\local]]"),
            ("notes/sub/local.md", ""),
        ]);
        // One source note counts once: both spellings name the same file.
        assert_eq!(
            vault.backlink_sources("notes/sub/local.md"),
            vec!["notes/source.md"]
        );
    }

    #[test]
    fn nfc_nbsp_and_escaped_pipe_spellings_resolve() {
        let vault = indexed(&[
            (
                "source.md",
                "[[Cafe\u{301}]] [[My\u{a0}Note]] [[Note\\|alias]]",
            ),
            ("Caf\u{e9}.md", ""),
            ("My Note.md", ""),
            ("Note.md", ""),
        ]);
        for target in ["Caf\u{e9}.md", "My Note.md", "Note.md"] {
            assert_eq!(
                vault.backlink_sources(target),
                vec!["source.md"],
                "{target}"
            );
        }
    }

    #[test]
    fn same_note_anchor_links_are_kept_and_resolve_to_the_source() {
        let vault = indexed(&[("notes/a.md", "See [[#Intro]] and [[#^blk]]")]);
        let meta = vault.metadata("notes/a.md").expect("indexed");
        assert_eq!(meta.links().iter().collect::<Vec<_>>(), ["#Intro", "#^blk"]);
        let rows = vault.outgoing_links_with_reader("notes/a.md", &mut |_| {
            Some("See [[#Intro]] and [[#^blk]]".to_string())
        });
        let resolved: Vec<(Option<&str>, &str)> = rows
            .iter()
            .map(|r| (r.resolved_path.as_deref(), r.subpath.as_str()))
            .collect();
        assert_eq!(
            resolved,
            vec![(Some("notes/a.md"), "Intro"), (Some("notes/a.md"), "^blk")]
        );
    }

    #[test]
    fn outgoing_links_prefer_the_near_duplicate() {
        let vault = indexed(&[
            ("team/source.md", "[[plan]]"),
            ("team/plan.md", "near"),
            ("plan.md", "far"),
        ]);
        let rows = vault.outgoing_links_with_root("team/source.md", None);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].resolved_path.as_deref(), Some("team/plan.md"));
    }
}
