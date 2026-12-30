use std::collections::{HashMap, HashSet};

use basalt_parser::canonical_inline_key;
use basalt_tables::{build_page_row_full, build_page_row_projected_full, PageRow};
use basalt_types::{inline_str_to_typed, BlobValueKind, FrontmatterBlob, FrontmatterPool};
use basalt_vault::Vault;

use crate::columns::ColumnKind;
use crate::config::BaseSource;

use super::projection::RowProjection;
use super::task_rows::{collect_task_rows, collect_task_rows_for_path, insert_task_aggregates};
use super::BaseRowError;

pub(crate) struct CollectedRow {
    pub(crate) row: PageRow,
    pub(crate) row_id: String,
    pub(crate) revision: u64,
    pub(crate) leaf_kind: Option<basalt_types::DocumentKind>,
}

/// Materialize rows for the base source, in vault order, with backlinks
/// enriched when the caller computed the reverse-link map.
pub(crate) fn collect_vault_rows(
    vault: &Vault,
    source: BaseSource,
    backlinks: Option<&HashMap<String, Vec<String>>>,
    candidate_paths: Option<&HashSet<String>>,
    projection: Option<&RowProjection>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    if matches!(source, BaseSource::Tasks) {
        if candidate_paths.is_none() {
            return collect_task_rows(vault, backlinks);
        }
        let mut collected = Vec::new();
        let mut errors = Vec::new();
        for (_id, path, _meta) in vault.notes() {
            if !candidate_paths.is_some_and(|paths| paths.contains(path)) {
                continue;
            }
            let (rows, path_errors) = collect_task_rows_for_path(vault, path, backlinks);
            collected.extend(rows);
            errors.extend(path_errors);
        }
        return (collected, errors);
    }
    let mut collected = Vec::new();
    let mut errors = Vec::new();
    let mut note_paths: HashSet<&str> = HashSet::with_capacity(vault.note_count());
    for (_id, path, meta) in vault.notes() {
        note_paths.insert(path);
        if candidate_paths.is_some_and(|paths| !paths.contains(path)) {
            continue;
        }
        let fp = vault.note_revision(path).unwrap_or(0);
        let built = match projection {
            Some(projection) => build_page_row_projected_full(
                vault,
                path,
                Some(meta),
                Some(&projection.keys),
                Some(&projection.ids),
                projection.needs_tags,
                projection.needs_links,
                projection.needs_stats,
            ),
            None => build_page_row_full(vault, path, Some(meta)),
        };
        match built {
            Ok(mut row) => {
                let needs_task_aggregates = projection.is_none_or(|projection| {
                    projection.keys.contains("tasks.total")
                        || projection.keys.contains("tasks.done")
                        || projection.keys.contains("tasks.open")
                });
                if needs_task_aggregates {
                    insert_task_aggregates(&mut row, meta.tasks());
                }
                if let Some(bl) = backlinks {
                    if let Some(sources) = bl.get(path) {
                        row.backlinks = sources.clone();
                    }
                }
                collected.push(CollectedRow {
                    row_id: path.to_string(),
                    row,
                    revision: fp,
                    leaf_kind: meta.leaf_kind(),
                });
            }
            Err(error) => errors.push(BaseRowError {
                path: path.to_string(),
                message: error.to_string(),
            }),
        }
    }
    for asset in vault.asset_index.iter() {
        if note_paths.contains(asset.path.as_str())
            || candidate_paths.is_some_and(|paths| !paths.contains(asset.path.as_str()))
        {
            continue;
        }
        let fp = asset_revision_key(vault, asset);
        let built = match projection {
            Some(projection) => build_page_row_projected_full(
                vault,
                &asset.path,
                None,
                Some(&projection.keys),
                Some(&projection.ids),
                projection.needs_tags,
                projection.needs_links,
                projection.needs_stats,
            ),
            None => build_page_row_full(vault, &asset.path, None),
        };
        match built {
            Ok(mut row) => {
                if let Some(bl) = backlinks {
                    if let Some(sources) = bl.get(asset.path.as_str()) {
                        row.backlinks = sources.clone();
                    }
                }
                let leaf_kind =
                    basalt_vault::classify_document(std::path::Path::new(&asset.path), None);
                collected.push(CollectedRow {
                    row_id: asset.path.to_string(),
                    row,
                    revision: fp,
                    leaf_kind,
                });
            }
            Err(error) => errors.push(BaseRowError {
                path: asset.path.to_string(),
                message: error.to_string(),
            }),
        }
    }
    (collected, errors)
}

fn blob_value_column_kind(kind: BlobValueKind) -> ColumnKind {
    match kind {
        BlobValueKind::Null => ColumnKind::Other,
        BlobValueKind::Number => ColumnKind::Number,
        BlobValueKind::Date | BlobValueKind::DateTime => ColumnKind::Date,
        BlobValueKind::Checkbox => ColumnKind::Bool,
        BlobValueKind::Link => ColumnKind::Link,
        BlobValueKind::List => ColumnKind::List,
        BlobValueKind::Text => ColumnKind::Text,
    }
}

pub(crate) fn lookup_prop_index(idx: &HashMap<String, usize>, key: &str) -> Option<usize> {
    if key.bytes().any(|byte| byte.is_ascii_uppercase()) {
        idx.get(&key.to_ascii_lowercase()).copied()
    } else {
        idx.get(key).copied()
    }
}

fn record_discovered_prop(
    out: &mut Vec<(String, ColumnKind)>,
    idx: &mut HashMap<String, usize>,
    key: &str,
    kind: ColumnKind,
) {
    let lower_key;
    let lower = if key.bytes().any(|byte| byte.is_ascii_uppercase()) {
        lower_key = key.to_ascii_lowercase();
        lower_key.as_str()
    } else {
        key
    };
    if let Some(&position) = idx.get(lower) {
        if out[position].1 == ColumnKind::Other && kind != ColumnKind::Other {
            out[position].1 = kind;
        }
    } else {
        let position = out.len();
        idx.insert(lower.to_string(), position);
        out.push((key.to_string(), kind));
    }
}

pub(crate) fn scan_note_metadata_props(
    meta: basalt_vault::MetadataRef<'_>,
    pool: &FrontmatterPool,
    source: BaseSource,
    vault_props: &mut Vec<(String, ColumnKind)>,
    vault_prop_idx: &mut HashMap<String, usize>,
    inline_keys: &mut HashSet<String>,
) {
    let mut fm_keys: Vec<&str> = Vec::new();
    let has_inline_fields = !meta.inline_fields().is_empty();
    if let Some(blob) = meta.frontmatter() {
        // VaultDb validates blobs on ingest; a malformed in-memory blob stops
        // the property scan without aborting inline-field discovery.
        if let Err(error) = FrontmatterBlob::visit_property_kinds_bytes(blob, pool, |key, kind| {
            if has_inline_fields {
                fm_keys.push(key);
            }
            record_discovered_prop(
                vault_props,
                vault_prop_idx,
                key,
                blob_value_column_kind(kind),
            );
        }) {
            tracing::warn!(
                %error,
                "skipping malformed frontmatter blob during Base property scan"
            );
        }
    }
    for (raw_key, raw_val) in meta.inline_fields() {
        let raw = raw_key.as_str();
        let canon = canonical_inline_key(raw);
        for key in if canon == raw {
            vec![raw]
        } else {
            vec![raw, canon.as_str()]
        } {
            if fm_keys
                .iter()
                .any(|fm| *fm == key || canonical_inline_key(fm) == key)
            {
                continue;
            }
            let value = inline_str_to_typed(raw_val.as_str());
            let kind = ColumnKind::of(&value);
            record_discovered_prop(vault_props, vault_prop_idx, key, kind);
            if source == BaseSource::Files {
                inline_keys.insert(key.to_string());
            }
        }
    }
    if source == BaseSource::Tasks {
        for task in meta.tasks() {
            for (raw_key, raw_val) in task.inline_fields() {
                let raw = raw_key.as_str();
                let canon = canonical_inline_key(raw);
                let value = inline_str_to_typed(raw_val.as_str());
                let kind = ColumnKind::of(&value);
                record_discovered_prop(vault_props, vault_prop_idx, raw, kind);
                inline_keys.insert(raw.to_string());
                if canon != raw {
                    record_discovered_prop(vault_props, vault_prop_idx, &canon, kind);
                    inline_keys.insert(canon);
                }
            }
        }
    }
    if source == BaseSource::Files {
        for key in ["tasks.total", "tasks.done", "tasks.open"] {
            record_discovered_prop(vault_props, vault_prop_idx, key, ColumnKind::Number);
        }
    }
}

/// Derive the vault-wide property catalog from compact metadata blobs and
/// inline-field keys without decoding full `PageRow`s.
pub(crate) fn scan_vault_catalog(
    vault: &Vault,
    source: BaseSource,
) -> (Vec<(String, ColumnKind)>, HashSet<String>) {
    let mut vault_props = Vec::new();
    let mut vault_prop_idx = HashMap::new();
    let mut inline_keys = HashSet::new();
    let pool = vault.frontmatter_pool();
    for (_id, _path, meta) in vault.notes() {
        scan_note_metadata_props(
            meta,
            pool,
            source,
            &mut vault_props,
            &mut vault_prop_idx,
            &mut inline_keys,
        );
    }
    (vault_props, inline_keys)
}

pub(crate) fn hash_str(text: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut hasher);
    hasher.finish()
}

/// Change key for an asset candidate. Assets have no per-asset revision in
/// the vault (notes key on [`Vault::note_revision`] instead — the old
/// count-hashing fingerprint is deleted, ADR-0140 §15), so the asset key
/// hashes its row inputs: timestamps, size, and content hash.
pub(crate) fn asset_revision_key(vault: &Vault, asset: &basalt_types::asset::AssetInfo) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    1u8.hash(&mut hasher);
    if let Some((mtime, ctime)) = vault.get_timestamps(&asset.path) {
        mtime.hash(&mut hasher);
        ctime.hash(&mut hasher);
    }
    asset.size_bytes.hash(&mut hasher);
    asset.content_hash.hash(&mut hasher);
    hasher.finish()
}
