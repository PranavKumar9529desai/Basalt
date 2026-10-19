use std::collections::HashSet;

use basalt_parser::query::SourceFilter;
use basalt_types::{inline_str_to_typed, yaml_to_typed, CompactString, TypedValue};
use basalt_vault::Vault;

#[derive(Clone)]
pub struct PageRow {
    pub path: String,
    pub tags: Vec<String>,
    pub links: Vec<String>,
    pub frontmatter: Vec<(String, TypedValue)>,
}

impl PageRow {
    #[inline]
    pub fn name(&self) -> &str {
        self.path
            .rsplit('/')
            .next()
            .unwrap_or(&self.path)
            .trim_end_matches(".md")
    }

    #[inline]
    pub fn folder(&self) -> &str {
        self.path.rfind('/').map(|i| &self.path[..i]).unwrap_or("")
    }
}

/// Extract only requested frontmatter keys from parsed YAML, avoiding cloning
/// unreferenced large structures or entire mappings.
pub fn extract_projected_frontmatter(
    val: &serde_yaml_ng::Value,
    projected: Option<&HashSet<String>>,
) -> Vec<(String, TypedValue)> {
    match val {
        serde_yaml_ng::Value::Mapping(map) => {
            if let Some(set) = projected {
                if set.is_empty() {
                    return Vec::new();
                }
                let mut out = Vec::with_capacity(set.len());
                for (k, v) in map {
                    if let Some(key) = k.as_str() {
                        if let Some(target) = set.get(key) {
                            out.push((target.clone(), yaml_to_typed(v)));
                        }
                    }
                }
                out
            } else {
                map.iter()
                    .filter_map(|(k, v)| {
                        let key = k.as_str()?.to_string();
                        Some((key, yaml_to_typed(v)))
                    })
                    .collect()
            }
        }
        _ => vec![],
    }
}

/// Canonical Dataview lookup key: lowercase with whitespace runs collapsed to `-`.
pub fn canonical_inline_key(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_dash = false;
    for c in raw.trim().chars() {
        if c.is_whitespace() {
            if !prev_dash && !out.is_empty() {
                out.push('-');
                prev_dash = true;
            }
        } else {
            for lc in c.to_lowercase() {
                out.push(lc);
            }
            prev_dash = c == '-';
        }
    }
    out
}

fn push_inline_entry(
    frontmatter_vals: &mut Vec<(String, TypedValue)>,
    fm_len: usize,
    key: &str,
    tv: TypedValue,
) {
    if frontmatter_vals[..fm_len]
        .iter()
        .any(|(k, _)| k == key || canonical_inline_key(k) == key)
    {
        return;
    }
    if let Some((_, existing)) = frontmatter_vals[fm_len..]
        .iter_mut()
        .find(|(k, _)| k == key)
    {
        match existing {
            TypedValue::List { items } => items.push(tv),
            other => {
                let prev = std::mem::replace(other, TypedValue::Null);
                *other = TypedValue::List {
                    items: vec![prev, tv],
                };
            }
        }
    } else {
        frontmatter_vals.push((key.to_string(), tv));
    }
}

/// Merge inline fields into `frontmatter_vals`. Frontmatter keys win on exact
/// collision; multiple inline fields sharing a key collapse into `TypedValue::List`.
pub fn merge_inline_fields(
    frontmatter_vals: &mut Vec<(String, TypedValue)>,
    inline_fields: &[(CompactString, CompactString)],
    projected: Option<&HashSet<String>>,
) {
    if let Some(set) = projected {
        if set.is_empty() {
            return;
        }
    }
    let fm_len = frontmatter_vals.len();
    for (raw_key, raw_val) in inline_fields {
        let canon = canonical_inline_key(raw_key);
        let want_raw = projected.is_none_or(|set| set.contains(raw_key.as_str()));
        let want_canon =
            canon != *raw_key && projected.is_none_or(|set| set.contains(canon.as_str()));
        if !want_raw && !want_canon {
            continue;
        }
        let tv = inline_str_to_typed(raw_val);
        if want_raw {
            push_inline_entry(frontmatter_vals, fm_len, raw_key, tv.clone());
        }
        if want_canon {
            push_inline_entry(frontmatter_vals, fm_len, &canon, tv);
        }
    }
}

/// Matches a vault-relative folder against a pattern, including subfolders.
pub fn folder_matches(cur_folder: &str, pattern: &str) -> bool {
    let pat = pattern.trim_matches('/');
    let cur = cur_folder.trim_matches('/');
    if pat.is_empty() {
        return true;
    }
    if cur.eq_ignore_ascii_case(pat) {
        return true;
    }
    // Subtree: cur starts with pat/
    if cur.len() > pat.len()
        && cur[pat.len()..].starts_with('/')
        && cur[..pat.len()].eq_ignore_ascii_case(pat)
    {
        return true;
    }
    false
}

/// Build `PageRow`s with predicate push-down and column projection.
/// Only notes matching `source` (if given) have rows materialized.
/// Frontmatter, tags, and links are only cloned/extracted if requested.
pub fn build_page_rows_projected(
    vault: &Vault,
    source: Option<&SourceFilter>,
    projected_frontmatter: Option<&HashSet<String>>,
    needs_tags: bool,
    needs_links: bool,
) -> Vec<PageRow> {
    let capacity = if source.is_none() {
        vault.note_count()
    } else {
        64
    };
    let mut pages = Vec::with_capacity(capacity);
    for (_node_id, path_str, meta) in vault.notes() {
        let rel_path = path_str;
        let folder_str = rel_path.rfind('/').map(|i| &rel_path[..i]).unwrap_or("");

        // Predicate push-down: evaluate FROM filter before constructing row or parsing frontmatter
        if let Some(src) = source {
            if !matches_source_raw(folder_str, &meta.tags, &meta.links, src) {
                continue;
            }
        }

        let mut frontmatter_vals = if let Some(fm) = &meta.frontmatter {
            extract_projected_frontmatter(fm, projected_frontmatter)
        } else {
            Vec::new()
        };
        if !meta.inline_fields.is_empty() {
            merge_inline_fields(
                &mut frontmatter_vals,
                &meta.inline_fields,
                projected_frontmatter,
            );
        }

        pages.push(PageRow {
            path: rel_path.to_string(),
            tags: if needs_tags {
                meta.tags.iter().map(|s| s.to_string()).collect()
            } else {
                Vec::new()
            },
            links: if needs_links {
                meta.links.iter().map(|s| s.to_string()).collect()
            } else {
                Vec::new()
            },
            frontmatter: frontmatter_vals,
        });
    }
    pages
}

/// Check if raw note metadata matches a `SourceFilter` without constructing a `PageRow`.
pub fn matches_source_raw(
    folder: &str,
    tags: &[CompactString],
    links: &[CompactString],
    source: &SourceFilter,
) -> bool {
    match source {
        SourceFilter::Tag(tag) => {
            let p = tag.strip_prefix('#').unwrap_or(tag);
            tags.iter().any(|t| {
                let t_clean = t.strip_prefix('#').unwrap_or(t);
                t_clean == p || (t_clean.starts_with(p) && t_clean[p.len()..].starts_with('/'))
            })
        }
        SourceFilter::Folder(pattern) => folder_matches(folder, pattern),
        SourceFilter::Link(target) => {
            let clean_target = target.trim_matches(&['[', ']'][..]);
            links
                .iter()
                .any(|l| l.trim_matches(&['[', ']'][..]) == clean_target)
        }
        SourceFilter::And(a, b) => {
            matches_source_raw(folder, tags, links, a) && matches_source_raw(folder, tags, links, b)
        }
        SourceFilter::Or(a, b) => {
            matches_source_raw(folder, tags, links, a) || matches_source_raw(folder, tags, links, b)
        }
        SourceFilter::Not(a) => !matches_source_raw(folder, tags, links, a),
    }
}
