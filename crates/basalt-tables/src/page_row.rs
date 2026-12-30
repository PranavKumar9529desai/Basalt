use std::collections::{HashMap, HashSet};

use basalt_parser::canonical_inline_key;
use basalt_parser::query::SourceFilter;
use basalt_types::{
    inline_str_to_typed, CompactString, DecodedFrontmatterProperty, FrontmatterDecodeError,
    FrontmatterPool, TagKey, TagPattern, TypedValue,
};
use basalt_vault::{MetadataRef, SymbolStrings, Vault};
#[derive(Debug, thiserror::Error)]
#[error("frontmatter decode failed for {path}: {source}")]
pub struct PageRowError {
    pub path: String,
    #[source]
    pub source: FrontmatterDecodeError,
}

#[derive(Clone, Default)]
pub struct PageRow {
    pub path: String,
    pub tags: Vec<String>,
    pub links: Vec<String>,
    /// Wikilinks/embeds pointing out of this file (Obsidian `file.embeds`).
    pub embeds: Vec<String>,
    /// Files linking to this file (Obsidian `file.backlinks`).
    pub backlinks: Vec<String>,
    pub frontmatter: Vec<DecodedFrontmatterProperty>,
    /// Property keys projected from note-body or task-line inline fields on
    /// this row (frontmatter collisions are not included).
    pub inline_field_keys: HashSet<String>,
    /// File size in bytes when known (assets carry it in the asset index).
    pub size: Option<u64>,
    /// Modification / creation times, seconds since the Unix epoch.
    pub mtime: Option<u64>,
    pub ctime: Option<u64>,
}

impl PageRow {
    /// The last path component, extension included: Obsidian's `file.fullname`.
    #[inline]
    pub fn file_name(&self) -> &str {
        self.path.rsplit('/').next().unwrap_or(&self.path)
    }

    /// Obsidian's `file.name`: the basename with its final extension removed.
    #[inline]
    pub fn name(&self) -> &str {
        let base = self.file_name();
        match base.rfind('.') {
            Some(dot) if dot > 0 => &base[..dot],
            _ => base,
        }
    }

    #[inline]
    pub fn folder(&self) -> &str {
        self.path.rfind('/').map(|i| &self.path[..i]).unwrap_or("")
    }
}

/// Append one inline value to an existing projected property value:
/// first occurrence stays scalar, repeats collapse into a list in document
/// order. Shared by row projection and the mutator's post-edit projection.
#[must_use]
pub(crate) fn append_inline_value(existing: Option<TypedValue>, next: TypedValue) -> TypedValue {
    match existing {
        None => next,
        Some(TypedValue::List { mut items }) => {
            items.push(next);
            TypedValue::List { items }
        }
        Some(previous) => TypedValue::List {
            items: vec![previous, next],
        },
    }
}

/// Project raw inline-field value strings for one key into its `TypedValue`:
/// one value stays scalar, repeated values collapse into a list, no values
/// is `None`. Both row projection and the mutator use this single shape.
#[must_use]
pub fn project_inline_values<'a>(values: impl IntoIterator<Item = &'a str>) -> Option<TypedValue> {
    let mut projected: Option<TypedValue> = None;
    for raw in values {
        let next = inline_str_to_typed(raw);
        let existing = projected.take();
        projected = Some(append_inline_value(existing, next));
    }
    projected
}

fn push_inline_entry(
    frontmatter_vals: &mut Vec<DecodedFrontmatterProperty>,
    fm_len: usize,
    key: &str,
    tv: TypedValue,
    pool: &FrontmatterPool,
) -> bool {
    if frontmatter_vals[..fm_len]
        .iter()
        .any(|property| property.key == key || canonical_inline_key(&property.key) == key)
    {
        return false;
    }
    if let Some(property) = frontmatter_vals[fm_len..]
        .iter_mut()
        .find(|property| property.key == key)
    {
        let previous = std::mem::replace(&mut property.value, TypedValue::Null);
        property.value = append_inline_value(Some(previous), tv);
    } else {
        frontmatter_vals.push(DecodedFrontmatterProperty {
            key_id: pool.get(key),
            key: key.to_string(),
            value: append_inline_value(None, tv),
        });
    }
    true
}

/// Merge inline fields into frontmatter values. Frontmatter keys win on exact
/// collision; multiple inline fields sharing a key collapse into `TypedValue::List`.
pub fn merge_inline_fields(
    frontmatter_vals: &mut Vec<DecodedFrontmatterProperty>,
    inline_fields: &[(CompactString, CompactString)],
    projected: Option<&HashSet<String>>,
    pool: &FrontmatterPool,
) -> HashSet<String> {
    let mut inline_keys = HashSet::new();
    if let Some(set) = projected {
        if set.is_empty() {
            return inline_keys;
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
        if want_raw && push_inline_entry(frontmatter_vals, fm_len, raw_key, tv.clone(), pool) {
            inline_keys.insert(raw_key.to_string());
        }
        if want_canon && push_inline_entry(frontmatter_vals, fm_len, &canon, tv, pool) {
            inline_keys.insert(canon);
        }
    }
    inline_keys
}

/// Matches a vault-relative folder against a pattern, including subfolders.
pub(crate) fn folder_matches(cur_folder: &str, pattern: &str) -> bool {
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

/// Build one page row, decoding only the requested frontmatter pool IDs.
pub(crate) fn build_page_row(
    vault: &Vault,
    path: &str,
    meta: MetadataRef<'_>,
    projected_frontmatter: Option<&HashSet<String>>,
    projected_ids: Option<&HashSet<u32>>,
    needs_tags: bool,
    needs_links: bool,
    needs_stats: bool,
) -> Result<PageRow, PageRowError> {
    let mut frontmatter = match meta.frontmatter() {
        Some(blob) if !blob.as_slice().is_empty() => {
            basalt_types::decode_frontmatter_properties_projected(
                blob.as_slice(),
                vault.frontmatter_pool(),
                projected_ids,
            )
            .map_err(|source| PageRowError {
                path: path.to_string(),
                source,
            })?
        }
        _ => Vec::new(),
    };
    let inline_field_keys = if !meta.inline_fields().is_empty() {
        merge_inline_fields(
            &mut frontmatter,
            meta.inline_fields(),
            projected_frontmatter,
            vault.frontmatter_pool(),
        )
    } else {
        HashSet::new()
    };
    let (embeds, size, mtime, ctime) = if needs_stats {
        let (mtime, ctime) = vault.get_timestamps(path).unwrap_or((None, None));
        (
            meta.embeds().to_string_vec(),
            vault.asset_index.get(path).map(|info| info.size_bytes),
            mtime,
            ctime,
        )
    } else {
        (Vec::new(), None, None, None)
    };
    Ok(PageRow {
        path: path.to_string(),
        tags: if needs_tags {
            meta.tags().to_string_vec()
        } else {
            Vec::new()
        },
        links: if needs_links {
            meta.links().to_string_vec()
        } else {
            Vec::new()
        },
        embeds,
        frontmatter,
        inline_field_keys,
        size,
        mtime,
        ctime,
        ..PageRow::default()
    })
}

/// Build a complete row for every vault file, with no projection.
///
/// Bases rows need the whole `file.*` surface, so this decodes every
/// frontmatter key and fills the stat fields the DQL fast path leaves out.
/// `meta` is `None` for assets, which have no parsed markdown metadata.
pub fn build_page_row_full(
    vault: &Vault,
    path: &str,
    meta: Option<MetadataRef<'_>>,
) -> Result<PageRow, PageRowError> {
    let mut frontmatter = Vec::new();
    let mut inline_field_keys = HashSet::new();
    let mut tags = Vec::new();
    let mut links = Vec::new();
    let mut embeds = Vec::new();
    if let Some(meta) = meta {
        if let Some(blob) = meta.frontmatter() {
            if !blob.as_slice().is_empty() {
                frontmatter = basalt_types::decode_frontmatter_properties_projected(
                    blob.as_slice(),
                    vault.frontmatter_pool(),
                    None,
                )
                .map_err(|source| PageRowError {
                    path: path.to_string(),
                    source,
                })?;
            }
        }
        if !meta.inline_fields().is_empty() {
            inline_field_keys = merge_inline_fields(
                &mut frontmatter,
                meta.inline_fields(),
                None,
                vault.frontmatter_pool(),
            );
        }
        tags = meta.tags().to_string_vec();
        links = meta.links().to_string_vec();
        embeds = meta.embeds().to_string_vec();
    }

    let (mtime, ctime) = vault.get_timestamps(path).unwrap_or((None, None));
    let size = vault.asset_index.get(path).map(|info| info.size_bytes);

    Ok(PageRow {
        path: path.to_string(),
        tags,
        links,
        embeds,
        // Filled once per query by the caller from `Vault::all_backlinks()`.
        backlinks: Vec::new(),
        frontmatter,
        inline_field_keys,
        size,
        mtime,
        ctime,
    })
}

/// Build one page row with an optional frontmatter projection. Shared by
/// Bases' filter pushdown: rows decode only referenced frontmatter ids while
/// `file.*` flags request tags/links/stats on demand.
#[allow(clippy::too_many_arguments)]
pub fn build_page_row_projected_full(
    vault: &Vault,
    path: &str,
    meta: Option<MetadataRef<'_>>,
    projected_frontmatter: Option<&HashSet<String>>,
    projected_ids: Option<&HashSet<u32>>,
    needs_tags: bool,
    needs_links: bool,
    needs_stats: bool,
) -> Result<PageRow, PageRowError> {
    if let Some(meta) = meta {
        return build_page_row(
            vault,
            path,
            meta,
            projected_frontmatter,
            projected_ids,
            needs_tags,
            needs_links,
            needs_stats,
        );
    }
    let (embeds, size, mtime, ctime) = if needs_stats {
        let (mtime, ctime) = vault.get_timestamps(path).unwrap_or((None, None));
        (
            Vec::new(),
            vault.asset_index.get(path).map(|info| info.size_bytes),
            mtime,
            ctime,
        )
    } else {
        (Vec::new(), None, None, None)
    };
    Ok(PageRow {
        path: path.to_string(),
        embeds,
        size,
        mtime,
        ctime,
        ..PageRow::default()
    })
}

pub(crate) fn build_page_rows_projected(
    vault: &Vault,
    source: Option<&crate::source_resolve::CompiledSource>,
    candidate_paths: Option<&[String]>,
    projected_frontmatter: Option<&HashSet<String>>,
    projected_ids: Option<&HashSet<u32>>,
    needs_tags: bool,
    needs_links: bool,
) -> Result<Vec<PageRow>, PageRowError> {
    let capacity = if candidate_paths.is_some() {
        64
    } else if source.is_none() {
        vault.note_count()
    } else {
        64
    };
    let mut pages = Vec::with_capacity(capacity);
    if let Some(paths) = candidate_paths {
        let needs_match = source.is_some_and(|source| !source.candidates_are_exact());
        for path in paths {
            let Some(meta) = vault.metadata(path) else {
                continue;
            };
            if needs_match {
                let folder = path.rfind('/').map(|i| &path[..i]).unwrap_or("");
                let tags = meta.tags();
                let links = meta.links();
                if source.is_some_and(|source| !source.matches(path, folder, &tags, &links)) {
                    continue;
                }
            }
            pages.push(build_page_row(
                vault,
                path,
                meta,
                projected_frontmatter,
                projected_ids,
                needs_tags,
                needs_links,
                false,
            )?);
        }
        return Ok(pages);
    }
    for (_node_id, path, meta) in vault.notes() {
        let folder = path.rfind('/').map(|i| &path[..i]).unwrap_or("");
        let tags = meta.tags();
        let links = meta.links();
        if source.is_some_and(|source| {
            !source.matches(path, folder, &tags, &links)
        }) {
            continue;
        }
        pages.push(build_page_row(
            vault,
            path,
            meta,
            projected_frontmatter,
            projected_ids,
            needs_tags,
            needs_links,
            false,
        )?);
    }
    Ok(pages)
}

/// Resolved `outgoing([[note]])` targets: normalized target → page paths the
/// target links to. Built once per query by the engine.
pub(crate) type OutgoingMap = HashMap<String, HashSet<String>>;

/// Check if raw note metadata matches a `SourceFilter` without constructing a `PageRow`.
pub(crate) fn matches_source_raw(
    folder: &str,
    tags: &SymbolStrings<'_>,
    links: &SymbolStrings<'_>,
    source: &SourceFilter,
) -> bool {
    matches_source_with(None, folder, tags, links, source, None)
}

/// Source matching with the page path and resolved outgoing links available.
pub(crate) fn matches_source_with(
    path: Option<&str>,
    folder: &str,
    tags: &SymbolStrings<'_>,
    links: &SymbolStrings<'_>,
    source: &SourceFilter,
    outgoing: Option<&OutgoingMap>,
) -> bool {
    match source {
        SourceFilter::Tag(tag) => TagPattern::parse(tag).is_ok_and(|pattern| {
            tags.iter()
                .any(|t| TagKey::parse(t).is_ok_and(|key| pattern.matches(&key)))
        }),
        SourceFilter::Folder(pattern) => folder_matches(folder, pattern),
        // `outgoing([[X]])` needs the vault-wide link index; the per-page
        // filter only knows this page's outlinks. Resolved in the engine.
        SourceFilter::Outgoing(target) => {
            let key = basalt_types::link_key::normalize_link_target(target);
            outgoing
                .and_then(|map| map.get(&key))
                .is_some_and(|paths| path.is_some_and(|page| paths.contains(page)))
        }
        SourceFilter::Link(target) => {
            let clean_target = target.trim_matches(&['[', ']'][..]);
            links
                .iter()
                .any(|l| l.trim_matches(&['[', ']'][..]) == clean_target)
        }
        SourceFilter::And(a, b) => {
            matches_source_with(path, folder, tags, links, a, outgoing)
                && matches_source_with(path, folder, tags, links, b, outgoing)
        }
        SourceFilter::Or(a, b) => {
            matches_source_with(path, folder, tags, links, a, outgoing)
                || matches_source_with(path, folder, tags, links, b, outgoing)
        }
        SourceFilter::Not(a) => !matches_source_with(path, folder, tags, links, a, outgoing),
    }
}
