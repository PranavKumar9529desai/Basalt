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
use basalt_parser::{markdown_note_target, scan_markdown_link, scan_wikilinks};
use basalt_types::link_key::{link_keys, normalize_link_target};
use basalt_types::{CompactString, VaultPath};
use rayon::prelude::*;
use serde::Serialize;

use crate::vault::Vault;

/// Alias links (`[[Beta]]`) resolve to a note whose frontmatter declares
/// `aliases: [Beta]` — the alias is a raw interned target exactly like a name
/// or path, so it needs no resolver predicate, only inclusion in the probe.
const MENTION_CAP: usize = 100;
/// Excerpt window around the matched link, in bytes (expanded to char
/// boundaries): this much before, this much after.
const EXCERPT_BEFORE: usize = 40;
const EXCERPT_AFTER: usize = 120;

/// Every spelling a wikilink may use to name the note at `path`.
fn accepted_keys(path: &str) -> HashSet<String> {
    link_keys(path, false)
        .into_iter()
        .map(|entry| entry.key)
        .collect()
}

/// True when `aliases` declares `key` (already normalized link text).
fn alias_matches(aliases: &[CompactString], key: &str) -> bool {
    aliases
        .iter()
        .any(|alias| normalize_link_target(alias) == key)
}

/// One line in a backlinking note containing a link that resolves to the
/// active note.
#[derive(Debug, Clone, Serialize)]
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
#[derive(Debug, Clone, Serialize)]
pub struct BacklinkContext {
    /// Absolute path of the backlinking note.
    pub path: String,
    /// Display name — last path segment.
    pub name: String,
    /// Lines containing a resolving link. Empty when the note links only via
    /// frontmatter (the frontmatter link shape still counts as a backlink).
    pub mentions: Vec<BacklinkMention>,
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
        let keys = accepted_keys(path);
        if keys.is_empty() {
            return Vec::new();
        }
        let meta = self.metadata(path);
        let aliases: &[CompactString] = meta.map_or(&[][..], |m| m.aliases.as_slice());

        let mut ids: HashSet<NodeId> = HashSet::new();
        for (id, s) in self.arena.all_strings().enumerate() {
            let norm = normalize_link_target(s);
            if !(keys.contains(&norm) || alias_matches(aliases, &norm)) {
                continue;
            }
            if let Some(back) = self.graph.get_back_links(NodeId::new(id as u32)) {
                ids.extend(back.iter().copied());
            }
        }

        let mut out: Vec<String> = ids
            .into_iter()
            .filter_map(|id| self.arena.get_string(id).cloned())
            .filter(|src| src != path)
            .collect();
        out.sort();
        out
    }

    /// Every note's backlinks in a single pass. Bases builds a row per file,
    /// so calling `backlink_sources` per row would rescan the whole arena for
    /// every row (O(n²)); this is O(notes + links).
    pub fn all_backlinks(&self) -> HashMap<String, Vec<String>> {
        let mut targets: HashMap<String, Vec<NodeId>> = HashMap::new();
        for (id, path, _) in self.notes() {
            for key in accepted_keys(path) {
                targets.entry(key).or_default().push(id);
            }
            if let Some(meta) = self.metadata(path) {
                for alias in &meta.aliases {
                    targets
                        .entry(normalize_link_target(alias))
                        .or_default()
                        .push(id);
                }
            }
        }

        let mut out: HashMap<String, Vec<String>> = HashMap::new();
        for (string_id, raw) in self.arena.all_strings().enumerate() {
            let Some(ids) = targets.get(&normalize_link_target(raw)) else {
                continue;
            };
            let sources: Vec<String> = self
                .graph
                .get_back_links(NodeId::new(string_id as u32))
                .into_iter()
                .flatten()
                .filter_map(|id| self.arena.get_string(*id).cloned())
                .collect();
            if sources.is_empty() {
                continue;
            }
            for target_id in ids {
                let Some(path) = self.arena.get_string(*target_id) else {
                    continue;
                };
                let entry = out.entry(path.clone()).or_default();
                for source in &sources {
                    if source != path && !entry.contains(source) {
                        entry.push(source.clone());
                    }
                }
            }
        }
        for sources in out.values_mut() {
            sources.sort();
        }
        out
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
        let meta = self.metadata(path);
        let aliases: &[CompactString] = meta.map_or(&[][..], |m| m.aliases.as_slice());

        let sources = self.backlink_sources(path);
        let mut results: Vec<BacklinkContext> = sources
            .par_iter()
            .filter_map(|src| {
                let fs_path = match (vault_root, VaultPath::new(src)) {
                    (Some(root), Ok(vp)) => vp.to_fs_path(root),
                    _ => PathBuf::from(src),
                };
                let content = std::fs::read_to_string(&fs_path)
                    .or_else(|_| std::fs::read_to_string(src))
                    .ok()?;
                let mentions = mention_lines(&content, path, aliases);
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
    /// Collect all forward links from notes whose target does not resolve to any existing note.
    /// Returns: HashMap<source_abs_path, HashMap<target, count>>
    pub fn unresolved_links(
        &self,
    ) -> std::collections::HashMap<String, std::collections::HashMap<String, usize>> {
        let mut unresolved = std::collections::HashMap::new();
        for (_, src_path, meta) in self.notes() {
            let mut file_unresolved = std::collections::HashMap::new();
            for link in &meta.links {
                if !self.resolves_to_note(link) {
                    *file_unresolved.entry(link.to_string()).or_insert(0) += 1;
                }
            }
            if !file_unresolved.is_empty() {
                unresolved.insert(src_path.to_string(), file_unresolved);
            }
        }
        unresolved
    }

    /// Check if a link target resolves to any note in the vault.
    pub fn resolves_to_note(&self, target: &str) -> bool {
        let key = normalize_link_target(target);
        if key.is_empty() {
            return false;
        }
        self.notes().any(|(_, path, meta)| {
            link_keys(path, false).iter().any(|entry| entry.key == key)
                || alias_matches(&meta.aliases, &key)
        })
    }

    /// Search terms for the active note's filename stem and aliases.
    pub fn unlinked_mention_terms(&self, path: &str) -> Vec<String> {
        let Some(stem) = basalt_types::path_utils::stem_of(path) else {
            return Vec::new();
        };
        // Unlinked mentions for single/double-character stems (e.g. "a", "to", "1")
        // are pathological stopwords: scanning 25,000 files for single characters
        // matches nearly every word, creates massive noise, and locks the application.
        const MIN_UNLINKED_TERM_LEN: usize = 3;
        if stem.trim().chars().count() < MIN_UNLINKED_TERM_LEN {
            return Vec::new();
        }

        let mut terms = vec![stem.to_string()];
        if let Some(meta) = self.metadata(path) {
            terms.extend(meta.aliases.iter().map(|s| s.to_string()));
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
                let fs_path = match (vault_root, VaultPath::new(src_path)) {
                    (Some(root), Ok(vp)) => vp.to_fs_path(root),
                    _ => PathBuf::from(src_path),
                };
                let content = std::fs::read_to_string(&fs_path)
                    .or_else(|_| std::fs::read_to_string(src_path))
                    .ok()?;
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
}

/// True when a raw wikilink target (as written inside `[[...]]`, before any
/// `|` alias or `#` anchor) resolves to the note named by `keys`.
fn target_resolves_to(target: &str, keys: &HashSet<String>, aliases: &[CompactString]) -> bool {
    let norm = normalize_link_target(target);
    !norm.is_empty() && (keys.contains(&norm) || alias_matches(aliases, &norm))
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
fn mention_lines(content: &str, path: &str, aliases: &[CompactString]) -> Vec<BacklinkMention> {
    // YAML frontmatter is metadata, not prose — a `[[link]]` inside a
    // property still forms a graph edge (backlink_sources), but never
    // surfaces as mention context (mirrors `fm_bounds` delimiters).
    let keys = accepted_keys(path);
    let body_start = body_start_line(content);
    let mut out = Vec::new();
    for (idx, line) in content.lines().enumerate() {
        if idx + 1 < body_start {
            continue;
        }
        let wiki_mentions = scan_wikilinks(line).into_iter().filter_map(|spec| {
            target_resolves_to(&line[spec.target_from..spec.target_to], &keys, aliases).then_some((
                spec.target_from.saturating_sub(2),
                spec.target_to.saturating_add(2).min(line.len()),
            ))
        });
        let markdown_mentions = line.match_indices('[').filter_map(|(start, _)| {
            let spec = scan_markdown_link(line, start)?;
            let target = markdown_note_target(&line[spec.target_from..spec.target_to])?;
            target_resolves_to(target, &keys, aliases).then_some((spec.link_from, spec.link_to))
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
            .map(|s| {
                (
                    s.target_from.saturating_sub(2),
                    s.target_to.saturating_add(2).min(line.len()),
                )
            })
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

/// 1-based line number where the markdown body begins. Returns 1 when the
/// document has no leading `---` frontmatter block.
fn body_start_line(content: &str) -> usize {
    let mut lines = content.lines();
    let Some(first) = lines.next() else {
        return 1;
    };
    if first != "---" && first != "---\r" {
        return 1;
    }
    for (n, line) in lines.enumerate() {
        let l = line.trim_end_matches('\r');
        if l == "---" || l == "..." {
            // `n` is 0-based within `lines` (which starts at line 2); the
            // closing delimiter is line n+2, so the body begins at n+3.
            return n + 3;
        }
    }
    1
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
}
