use std::borrow::Cow;
use std::collections::HashSet;

use basalt_parser::query::{Expr, Literal};
use basalt_types::link_key::normalize_link_target_cow;
use basalt_types::{TagKey, TagPattern};
use basalt_vault::Vault;

use crate::config::BaseConfig;
use crate::filter::lower_filter;

use super::BaseError;

fn tag_pattern_paths(vault: &Vault, pattern: &TagPattern) -> HashSet<String> {
    let mut out = HashSet::new();
    match pattern {
        TagPattern::Subtree(key) => {
            out.extend(vault.tag_notes_including_children(key.as_str()));
        }
        TagPattern::Descendants(key) => {
            out.extend(vault.tag_descendant_notes(key.as_str()));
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

fn in_folder_path(path: &str, folder: &str) -> bool {
    let folder = folder.trim_matches('/');
    if folder.is_empty() {
        return !path.contains('/');
    }
    path.len() > folder.len() && path.as_bytes()[folder.len()] == b'/' && path.starts_with(folder)
}

/// Canonical `hasLink` key: canonical link normalization (alias, anchor,
/// escapes, Unicode, case) plus the file-path suffix rules `hasLink` compares.
fn has_link_target_key(raw: &str) -> Cow<'_, str> {
    let raw = raw.trim();
    let raw = raw.strip_prefix("[[").unwrap_or(raw);
    let raw = raw.strip_suffix("]]").unwrap_or(raw);
    let normalized = normalize_link_target_cow(raw);
    let text = normalized.as_ref();
    let trimmed = text
        .strip_suffix(".md")
        .unwrap_or(text)
        .trim_start_matches("./")
        .trim_matches('/');
    if trimmed.len() == text.len() {
        return normalized;
    }
    let offset = trimmed.as_ptr() as usize - text.as_ptr() as usize;
    let len = trimmed.len();
    match normalized {
        Cow::Borrowed(borrowed) => Cow::Borrowed(&borrowed[offset..offset + len]),
        Cow::Owned(owned) => Cow::Owned(owned[offset..offset + len].to_owned()),
    }
}

fn has_link_target_matches(link: &str, target: &str) -> bool {
    link == target
        || link.rsplit('/').next() == Some(target)
        || link
            .strip_suffix(target)
            .is_some_and(|prefix| prefix.ends_with('/'))
}

fn has_link_candidates(vault: &Vault, target: &str) -> Option<HashSet<String>> {
    let normalized = has_link_target_key(target);
    if normalized.is_empty() {
        return Some(HashSet::new());
    }
    Some(vault.notes_linking_where(|raw| {
        let norm = has_link_target_key(raw);
        !norm.is_empty() && has_link_target_matches(norm.as_ref(), normalized.as_ref())
    }))
}

fn pushdown_node(vault: &Vault, expr: &Expr) -> Option<HashSet<String>> {
    match expr {
        Expr::And(left, right) => match (pushdown_node(vault, left), pushdown_node(vault, right)) {
            (Some(mut left), Some(right)) => {
                left.retain(|path| right.contains(path));
                Some(left)
            }
            (Some(set), None) | (None, Some(set)) => Some(set),
            (None, None) => None,
        },
        Expr::Func { name, args } if name.eq_ignore_ascii_case("hastag") => {
            let [Expr::Literal(Literal::Text(raw) | Literal::Tag(raw))] = args.as_slice() else {
                return None;
            };
            Some(match TagPattern::parse(raw) {
                Ok(pattern) => tag_pattern_paths(vault, &pattern),
                Err(_) => HashSet::new(),
            })
        }
        Expr::Func { name, args } if name.eq_ignore_ascii_case("infolder") => {
            let [Expr::Literal(Literal::Text(folder))] = args.as_slice() else {
                return None;
            };
            let mut out = HashSet::new();
            for (_id, path, _meta) in vault.notes() {
                if in_folder_path(path, folder) {
                    out.insert(path.to_string());
                }
            }
            for asset in vault.asset_index.iter() {
                if in_folder_path(&asset.path, folder) {
                    out.insert(asset.path.to_string());
                }
            }
            Some(out)
        }
        Expr::Func { name, args } if name.eq_ignore_ascii_case("haslink") => {
            let [Expr::Literal(Literal::Text(target))] = args.as_slice() else {
                return None;
            };
            has_link_candidates(vault, target)
        }
        _ => None,
    }
}

/// Candidate note/asset paths for top-level positive `file.hasTag`,
/// `file.inFolder`, and `file.hasLink` conjunctions. `None` means unpushable.
pub(crate) fn filter_pushdown_paths(
    vault: &Vault,
    filter: Option<&Expr>,
) -> Option<HashSet<String>> {
    pushdown_node(vault, filter?)
}

/// Whether `filter` has any pushdown-eligible top-level clause (matching
/// `filter_pushdown_paths(vault, filter).is_some()` without scanning the vault).
pub(crate) fn has_pushdown_filter(filter: Option<&Expr>) -> bool {
    fn check(expr: &Expr) -> bool {
        match expr {
            Expr::And(left, right) => check(left) || check(right),
            Expr::Func { name, args } if name.eq_ignore_ascii_case("hastag") => {
                matches!(
                    args.as_slice(),
                    [Expr::Literal(Literal::Text(_) | Literal::Tag(_))]
                )
            }
            Expr::Func { name, args } if name.eq_ignore_ascii_case("infolder") => {
                matches!(args.as_slice(), [Expr::Literal(Literal::Text(_))])
            }
            Expr::Func { name, args } if name.eq_ignore_ascii_case("haslink") => {
                matches!(args.as_slice(), [Expr::Literal(Literal::Text(_))])
            }
            _ => false,
        }
    }
    filter.is_some_and(check)
}

/// O(1) single-path equivalent of `filter_pushdown_paths(vault, filter).contains(path)`
/// for incremental 1-file delta updates.
pub(crate) fn path_matches_pushdown(vault: &Vault, filter: Option<&Expr>, path: &str) -> bool {
    fn check(vault: &Vault, expr: &Expr, path: &str) -> bool {
        match expr {
            Expr::And(left, right) => check(vault, left, path) && check(vault, right, path),
            Expr::Func { name, args } if name.eq_ignore_ascii_case("hastag") => {
                let [Expr::Literal(Literal::Text(raw) | Literal::Tag(raw))] = args.as_slice()
                else {
                    return true;
                };
                let Ok(pattern) = TagPattern::parse(raw) else {
                    return false;
                };
                vault.metadata(path).is_some_and(|meta| {
                    meta.tags()
                        .iter()
                        .any(|tag| TagKey::parse(tag).is_ok_and(|key| pattern.matches(&key)))
                })
            }
            Expr::Func { name, args } if name.eq_ignore_ascii_case("infolder") => {
                let [Expr::Literal(Literal::Text(folder))] = args.as_slice() else {
                    return true;
                };
                in_folder_path(path, folder)
            }
            Expr::Func { name, args } if name.eq_ignore_ascii_case("haslink") => {
                let [Expr::Literal(Literal::Text(target))] = args.as_slice() else {
                    return true;
                };
                let normalized = has_link_target_key(target);
                if normalized.is_empty() {
                    return false;
                }
                vault.metadata(path).is_some_and(|meta| {
                    meta.links().iter().any(|link| {
                        let norm = has_link_target_key(link);
                        !norm.is_empty()
                            && has_link_target_matches(norm.as_ref(), normalized.as_ref())
                    })
                })
            }
            _ => true,
        }
    }
    filter.is_none_or(|expr| check(vault, expr, path))
}

pub(crate) fn lower_view_filter(
    config: &BaseConfig,
    view: &crate::config::BaseViewConfig,
) -> Result<Option<Expr>, BaseError> {
    Ok(match (config.global_filters(), view.filters.as_ref()) {
        (Some(global), Some(local)) => Some(Expr::And(
            Box::new(lower_filter(global)?),
            Box::new(lower_filter(local)?),
        )),
        (Some(global), None) => Some(lower_filter(global)?),
        (None, Some(local)) => Some(lower_filter(local)?),
        (None, None) => None,
    })
}
