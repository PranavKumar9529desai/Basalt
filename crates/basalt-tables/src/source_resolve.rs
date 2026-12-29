//! Source-filter resolution that needs the vault as a whole: `outgoing()` and
//! the explicit errors for sources that need the querying note's identity.

use std::collections::HashMap;

use basalt_parser::query::SourceFilter;
use basalt_vault::Vault;

use crate::page_row::OutgoingMap;

/// Resolve every `outgoing([[note]])` source into the set of pages that the
/// target note links to. Link identity uses `basalt_types::link_keys`, the
/// same canonical keys the vault tree uses.
pub(crate) fn resolve_outgoing(vault: &Vault, source: Option<&SourceFilter>) -> OutgoingMap {
    let mut targets = Vec::new();
    collect_outgoing(source, &mut targets);
    let mut resolved = OutgoingMap::new();
    if targets.is_empty() {
        return resolved;
    }
    // Key -> note path, best rank first (link_keys orders by rank).
    let mut path_by_key: HashMap<String, &str> = HashMap::new();
    for (_node_id, path, _meta) in vault.notes() {
        for key in basalt_types::link_key::link_keys(path, false) {
            path_by_key.entry(key.key).or_insert(path);
        }
    }
    for target in targets {
        let normalized = basalt_types::link_key::normalize_link_target(&target);
        let mut allowed = std::collections::HashSet::new();
        if let Some(source_path) = path_by_key.get(&normalized).copied() {
            if let Some((_, _, meta)) = vault.notes().find(|(_, path, _)| *path == source_path) {
                for link in meta.links().iter() {
                    let link_key = basalt_types::link_key::normalize_link_target(link);
                    if let Some(path) = path_by_key.get(&link_key) {
                        allowed.insert((*path).to_string());
                    }
                }
            }
        }
        resolved.insert(normalized, allowed);
    }
    resolved
}

fn collect_outgoing(
    source: Option<&basalt_parser::query::SourceFilter>,
    targets: &mut Vec<String>,
) {
    use basalt_parser::query::SourceFilter;
    match source {
        None => {}
        Some(SourceFilter::Outgoing(target)) => targets.push(target.clone()),
        Some(SourceFilter::And(a, b) | SourceFilter::Or(a, b)) => {
            collect_outgoing(Some(a), targets);
            collect_outgoing(Some(b), targets);
        }
        Some(SourceFilter::Not(inner)) => collect_outgoing(Some(inner), targets),
        Some(SourceFilter::Tag(_) | SourceFilter::Folder(_) | SourceFilter::Link(_)) => {}
    }
}

/// Sources that parse but cannot be resolved from the vault alone. Failing
/// loudly beats silently returning an empty result (ADR-020 "no silent
/// widening"); `outgoing()` is resolved above, `[[]]` needs the query origin.
pub(crate) fn unsupported_source(
    source: Option<&basalt_parser::query::SourceFilter>,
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
