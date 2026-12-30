//! Source-filter compilation, vault-index pushdown, and `outgoing()` resolution.

use std::collections::{HashMap, HashSet};

use basalt_parser::query::SourceFilter;
use basalt_types::link_key::{link_keys_into, normalize_link_target};
use basalt_types::{TagKey, TagPattern};
use basalt_vault::{SymbolStrings, Vault};

/// Pre-compiled `FROM` filter: tag patterns and link targets are parsed once
/// per query, and `outgoing()` sets are resolved against vault metadata.
pub(crate) struct CompiledSource {
    node: Node,
}

enum Node {
    Tag(TagPattern),
    TagInvalid,
    Folder(String),
    Link { clean: String, normalized: String },
    Outgoing(HashSet<String>),
    And(Box<Node>, Box<Node>),
    Or(Box<Node>, Box<Node>),
    Not(Box<Node>),
}

impl CompiledSource {
    pub(crate) fn compile(vault: &Vault, source: Option<&SourceFilter>) -> Option<Self> {
        source.map(|source| Self {
            node: compile_node(vault, source),
        })
    }

    pub(crate) fn matches(
        &self,
        path: &str,
        folder: &str,
        tags: &SymbolStrings<'_>,
        links: &SymbolStrings<'_>,
    ) -> bool {
        self.node.matches(path, folder, tags, links)
    }

    /// Candidate note paths selected by index-accelerated leaves. `None` means
    /// the filter cannot be narrowed (e.g. a negation) and every note is a
    /// candidate. The final `matches` check still decides membership unless
    /// [`Self::candidates_are_exact`] says the index set is authoritative.
    pub(crate) fn candidate_paths(&self, vault: &Vault) -> Option<Vec<String>> {
        match &self.node {
            Node::Tag(TagPattern::Subtree(key)) => {
                Some(vault.tag_notes_including_children(key.as_str()))
            }
            Node::TagInvalid => Some(Vec::new()),
            Node::Outgoing(allowed) => Some(allowed.iter().cloned().collect()),
            _ => self
                .node
                .candidate_paths(vault)
                .map(|set| set.into_iter().collect()),
        }
    }

    /// Whether `candidate_paths` is the exact source membership, so the
    /// per-candidate `matches` re-check can be skipped.
    pub(crate) fn candidates_are_exact(&self) -> bool {
        matches!(
            self.node,
            Node::Tag(_) | Node::TagInvalid | Node::Outgoing(_)
        )
    }
}

impl Node {
    fn matches(
        &self,
        path: &str,
        folder: &str,
        tags: &SymbolStrings<'_>,
        links: &SymbolStrings<'_>,
    ) -> bool {
        match self {
            Node::Tag(pattern) => tags.iter().any(|tag| {
                TagKey::parse(tag).is_ok_and(|key| pattern.matches(&key))
            }),
            Node::TagInvalid => false,
            Node::Folder(pattern) => crate::page_row::folder_matches(folder, pattern),
            Node::Link { clean, .. } => links.iter().any(|link| {
                link.trim_matches(&['[', ']'][..]) == clean.as_str()
            }),
            Node::Outgoing(allowed) => allowed.contains(path),
            Node::And(a, b) => a.matches(path, folder, tags, links) && b.matches(path, folder, tags, links),
            Node::Or(a, b) => a.matches(path, folder, tags, links) || b.matches(path, folder, tags, links),
            Node::Not(a) => !a.matches(path, folder, tags, links),
        }
    }

    fn candidate_paths(&self, vault: &Vault) -> Option<HashSet<String>> {
        match self {
            Node::Tag(pattern) => Some(tag_pattern_paths(vault, pattern)),
            Node::TagInvalid => Some(HashSet::new()),
            Node::Folder(_) => None,
            Node::Link { normalized, .. } => link_candidates(vault, normalized),
            Node::Outgoing(allowed) => Some(allowed.clone()),
            Node::And(a, b) => match (a.candidate_paths(vault), b.candidate_paths(vault)) {
                (Some(mut left), Some(right)) => {
                    left.retain(|path| right.contains(path));
                    Some(left)
                }
                (Some(set), None) | (None, Some(set)) => Some(set),
                (None, None) => None,
            },
            Node::Or(a, b) => match (a.candidate_paths(vault), b.candidate_paths(vault)) {
                (Some(mut left), Some(right)) => {
                    left.extend(right);
                    Some(left)
                }
                _ => None,
            },
            Node::Not(_) => None,
        }
    }
}

pub(crate) fn tag_pattern_paths(vault: &Vault, pattern: &TagPattern) -> HashSet<String> {
    let mut out = HashSet::new();
    match pattern {
        TagPattern::Subtree(key) => {
            out.extend(vault.tag_notes_including_children(key.as_str()));
        }
        TagPattern::Descendants(key) => {
            for path in vault.tag_notes_including_children(key.as_str()) {
                out.insert(path);
            }
            for path in vault.tag_notes(key.as_str()) {
                out.remove(&path);
            }
        }
        TagPattern::Leaf(segment) => {
            for tag in vault.all_tags() {
                if let Ok(key) = TagKey::parse(&tag) {
                    if key.last_segment() == segment.as_str() {
                        out.extend(vault.tag_notes(&tag));
                    }
                }
            }
        }
    }
    out
}

fn link_candidates(vault: &Vault, normalized: &str) -> Option<HashSet<String>> {
    if normalized.is_empty() {
        return Some(HashSet::new());
    }
    let mut target_paths = Vec::new();
    let mut keys = Vec::new();
    for (_id, path, meta) in vault.notes() {
        link_keys_into(path, false, &mut keys);
        let key_match = keys.iter().any(|entry| entry.key == normalized);
        let alias_match = meta
            .aliases()
            .iter()
            .any(|alias| normalize_link_target(alias) == normalized);
        if key_match || alias_match {
            target_paths.push(path.to_string());
        }
    }
    if target_paths.is_empty() {
        // Preserve raw-link matching for unresolved targets by falling back to
        // a metadata scan rather than returning an empty candidate set.
        return None;
    }
    let backlinks = vault.backlinks_for_paths(target_paths.iter().map(String::as_str));
    let mut out = HashSet::new();
    for sources in backlinks.into_values() {
        out.extend(sources);
    }
    Some(out)
}

fn compile_node(vault: &Vault, source: &SourceFilter) -> Node {
    match source {
        SourceFilter::Tag(tag) => match TagPattern::parse(tag) {
            Ok(pattern) => Node::Tag(pattern),
            Err(_) => Node::TagInvalid,
        },
        SourceFilter::Folder(folder) => Node::Folder(folder.clone()),
        SourceFilter::Link(target) => {
            let clean = target.trim_matches(&['[', ']'][..]).to_string();
            let normalized = normalize_link_target(target);
            Node::Link { clean, normalized }
        }
        SourceFilter::Outgoing(target) => Node::Outgoing(resolve_outgoing_target(vault, target)),
        SourceFilter::And(a, b) => Node::And(
            Box::new(compile_node(vault, a)),
            Box::new(compile_node(vault, b)),
        ),
        SourceFilter::Or(a, b) => Node::Or(
            Box::new(compile_node(vault, a)),
            Box::new(compile_node(vault, b)),
        ),
        SourceFilter::Not(inner) => Node::Not(Box::new(compile_node(vault, inner))),
    }
}

/// Resolve one `outgoing([[note]])` source into the set of note paths that the
/// target note links to. Link identity uses `basalt_types::link_key`.
fn resolve_outgoing_target(vault: &Vault, target: &str) -> HashSet<String> {
    let normalized = normalize_link_target(target);
    let mut allowed = HashSet::new();
    if normalized.is_empty() {
        return allowed;
    }
    let Some(source_path) = resolve_key_to_path(vault, &normalized, None) else {
        return allowed;
    };
    let Some(meta) = vault.metadata(&source_path) else {
        return allowed;
    };
    let mut wanted: HashSet<String> = HashSet::new();
    let mut links = Vec::new();
    for link in meta.links().iter() {
        let key = normalize_link_target(link);
        if !key.is_empty() {
            links.push(key.clone());
            wanted.insert(key);
        }
    }
    if wanted.is_empty() {
        return allowed;
    }
    let mut resolved: HashMap<String, String> = HashMap::new();
    let mut keys = Vec::new();
    for (_id, path, _meta) in vault.notes() {
        link_keys_into(path, false, &mut keys);
        for entry in &keys {
            if wanted.contains(&entry.key) {
                resolved
                    .entry(entry.key.clone())
                    .or_insert_with(|| path.to_string());
            }
        }
        if resolved.len() == wanted.len() {
            break;
        }
    }
    for link in links {
        if let Some(path) = resolved.get(&link) {
            allowed.insert(path.clone());
        }
    }
    allowed
}

fn resolve_key_to_path(vault: &Vault, normalized: &str, prefix: Option<&str>) -> Option<String> {
    if let Some(prefix) = prefix {
        let candidate = format!("{prefix}{normalized}");
        if vault.metadata(&candidate).is_some() {
            return Some(candidate);
        }
    } else {
        if vault.metadata(normalized).is_some() {
            return Some(normalized.to_string());
        }
        if let Some(candidate) = normalized.strip_suffix('/') {
            if vault.metadata(candidate).is_some() {
                return Some(candidate.to_string());
            }
        }
    }
    let mut keys = Vec::new();
    for (_id, path, _meta) in vault.notes() {
        link_keys_into(path, false, &mut keys);
        if keys.iter().any(|entry| entry.key == normalized) {
            return Some(path.to_string());
        }
    }
    None
}

/// Sources that parse but cannot be resolved from the vault alone. Failing
/// loudly beats silently returning an empty result (ADR-020 "no silent
/// widening"); `outgoing()` is resolved above, `[[]]` needs the query origin.
pub(crate) fn unsupported_source(
    source: Option<&SourceFilter>,
) -> Option<&'static str> {
    use basalt_parser::query::SourceFilter;
    match source? {
        SourceFilter::Link(target) if target.is_empty() => {
            Some("FROM [[]] requires the query's origin note; pass an explicit link target")
        }
        SourceFilter::And(a, b) | SourceFilter::Or(a, b) => {
            unsupported_source(Some(a)).or_else(|| unsupported_source(Some(b)))
        }
        SourceFilter::Not(inner) => unsupported_source(Some(inner)),
        SourceFilter::Tag(_)
        | SourceFilter::Folder(_)
        | SourceFilter::Link(_)
        | SourceFilter::Outgoing(_) => None,
    }
}
