//! Table query: build full vault rows, filter, sort, page, and project.
//!
//! Rust does all the work; the renderer receives exactly one page plus honest
//! counts. Every value/comparison/function comes from `basalt-tables` — this
//! module only orchestrates.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};

use basalt_parser::canonical_inline_key;
use basalt_parser::query::{Expr, FieldRef, Literal};
use basalt_tables::{
    build_page_row_full, build_page_row_projected_full, eval_with_scope, EvalCtx, PageRow,
    PageRowError, Value,
};
use basalt_types::{
    inline_str_to_typed, FrontmatterPool, TagKey, TagPattern, TypedValue, BLOB_VERSION,
    TAG_CHECKBOX, TAG_DATE, TAG_DATETIME, TAG_LINK, TAG_LIST, TAG_NULL, TAG_NUMBER, TAG_TEXT,
};
use basalt_vault::Vault;
use basalt_tables::NaiveDate;
use serde::Serialize;
use serde_yaml_ng::Value as YamlValue;

use crate::catalog::{build_catalog, identity_property, resolve_order, PropertyDescriptor};
use crate::columns::{BaseColumn, ColumnKind};
use crate::config::{BaseConfig, BaseSort, BaseSource, SortDirection};
use crate::filter::{lower_expression, lower_filter, FilterError};
use crate::formula::{expr_references_formula, FormulaError, FormulaSet};
use crate::groups::{BaseGroup, GroupError, GroupedResult};
use crate::summaries::compute_summaries_rows;

/// Rows requested per page when the caller passes no explicit size.
pub const DEFAULT_PAGE_LIMIT: usize = 100;
/// Hard ceiling on a single page, regardless of the caller's request.
pub const MAX_PAGE_LIMIT: usize = 500;

#[derive(Debug, thiserror::Error)]
pub enum BaseError {
    #[error(transparent)]
    Config(#[from] crate::config::BaseConfigError),
    #[error(transparent)]
    Filter(#[from] FilterError),
    #[error(transparent)]
    Group(#[from] GroupError),
    #[error(transparent)]
    Formula(#[from] FormulaError),
    #[error("view not found: {0}")]
    ViewNotFound(String),
    #[error("view `{0}` has type `{1}`; only `table` views are supported")]
    UnsupportedViewType(String, String),
}

/// One row of a Base table. Cells are keyed by [`BaseColumn::id`].
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct BaseRow {
    pub path: String,
    /// Stable row identity. File rows use their path; later multi-row sources append an in-file discriminator.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub row_id: Option<String>,
    /// Task-row stale guard token: the line's description, stamped at
    /// projection so it survives views that hide the description column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub line_description: Option<String>,
    pub cells: BTreeMap<String, TypedValue>,
    /// Group id this row belongs to; `None` when the view has no `groupBy`.
    pub group: Option<String>,
    /// Retained for renderer wire compatibility; Bases rows are never folders
    /// (folder rows belong to the native folder view), so this is always
    /// omitted.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub is_folder: Option<bool>,
    /// Content-derived document surface (`markdown`, `drawing`, `canvas`, `kanban`, `calendar`) when known.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub leaf_kind: Option<basalt_types::DocumentKind>,
}

/// A per-row failure. One malformed row never aborts the query.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct BaseRowError {
    pub path: String,
    pub message: String,
}

/// The editable settings of the selected view, returned so the toolbar can
/// show current sort/group/filter state without a second IPC round trip.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct BaseViewState {
    pub sort: Vec<crate::config::BaseSort>,
    pub group_by: Option<crate::config::BaseGroupBy>,
    pub order: Option<Vec<String>>,
    pub limit: usize,
    #[ts(type = "unknown")]
    pub filters: Option<YamlValue>,
}

/// One page of a Base query.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct BaseResult {
    pub view: String,
    /// The selected view's editable settings, mirrored back to the toolbar.
    pub view_state: BaseViewState,
    /// The selected view's type (`table` | `cards` | `list` | `kanban`).
    pub view_type: String,
    /// The selected view's data-bag (card/row/image options).
    #[ts(type = "Record<string, unknown>")]
    pub view_data: std::collections::BTreeMap<String, YamlValue>,
    /// Top-level row source (`files` | `tasks`); mirrored to the toolbar picker.
    pub source: BaseSource,
    /// All views in the base, in document order; the first is the default.
    pub views: Vec<String>,
    pub columns: Vec<BaseColumn>,
    /// The full property catalog for this row source (shown by the pickers).
    pub properties: Vec<PropertyDescriptor>,
    /// The identity property naming a row (`file.name` or `description`).
    pub identity_property: String,
    /// Incoming links to the base file, used by the status bar.
    pub base_backlinks: u32,
    pub rows: Vec<BaseRow>,
    /// View-configured summary values keyed by column id.
    pub summaries: BTreeMap<String, TypedValue>,
    /// Group headers in render order; empty when the view has no `groupBy`.
    pub groups: Vec<BaseGroup>,
    pub errors: Vec<BaseRowError>,
    /// Rows passing filters before `limit` is applied.
    pub total: usize,
    /// Rows available after `limit`.
    pub available: usize,
    /// Rows on this page.
    pub shown: usize,
    /// Zero-based row offset for continuous viewport windowing.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub offset: Option<usize>,
    pub page: usize,
    pub page_size: usize,
    pub has_more: bool,
    pub truncated: bool,
    /// Retained for renderer wire compatibility; a plain `.base` query has no
    /// backing folder base, so this is always omitted.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub backing_base_path: Option<String>,
}

pub(crate) struct CandidateRow {
    pub row: PageRow,
    pub row_id: String,
    pub leaf_kind: Option<basalt_types::DocumentKind>,
}

/// Run a Base query and return a single page.
///
/// `base_path` is the `.base` file's vault-relative path; it is the document
/// `this` resolves to in filters and formulas. `page` is zero-based.
pub fn run_base(
    vault: &Vault,
    source: &str,
    view_name: Option<&str>,
    base_path: Option<&str>,
    page: usize,
    page_size: usize,
) -> Result<BaseResult, BaseError> {
    run_base_with_search(vault, source, view_name, base_path, page, page_size, None)
}

struct CollectedRow {
    row: PageRow,
    row_id: String,
    revision: u64,
    leaf_kind: Option<basalt_types::DocumentKind>,
}

fn task_row_id(row: &PageRow) -> String {
    match row
        .frontmatter
        .iter()
        .find(|property| property.key == "line")
    {
        Some(property) => match &property.value {
            TypedValue::Number { value } => format!("{}#{}", row.path, *value as u64),
            _ => row.path.clone(),
        },
        None => row.path.clone(),
    }
}

fn collect_task_rows(
    vault: &Vault,
    backlinks: Option<&HashMap<String, Vec<String>>>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    let (rows, page_errors) =
        basalt_tables::build_task_rows_collecting(vault, None, None, None, true, true, None);
    finish_task_rows(vault, rows, page_errors, backlinks)
}

/// Task rows for one note path only, without decoding the rest of the vault.
fn collect_task_rows_for_path(
    vault: &Vault,
    path: &str,
    backlinks: Option<&HashMap<String, Vec<String>>>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    let (rows, page_errors) =
        match basalt_tables::collect_task_rows_for_path(vault, path, None, None, true, true) {
            Ok(rows) => (rows, Vec::new()),
            Err(error) => (Vec::new(), vec![error]),
        };
    finish_task_rows(vault, rows, page_errors, backlinks)
}

/// Shared page-error mapping and candidate decoration for full-vault and
/// per-path task collection.
fn finish_task_rows(
    vault: &Vault,
    rows: Vec<PageRow>,
    page_errors: Vec<PageRowError>,
    backlinks: Option<&HashMap<String, Vec<String>>>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    let mut collected = Vec::new();
    let errors = page_errors
        .into_iter()
        .map(|error| BaseRowError {
            path: error.path.clone(),
            message: error.to_string(),
        })
        .collect();
    for mut row in rows {
        if let Some(backlinks) = backlinks {
            if let Some(sources) = backlinks.get(&row.path) {
                row.backlinks = sources.clone();
            }
        }
        let leaf_kind = vault.metadata(&row.path).and_then(|meta| meta.leaf_kind());
        collected.push(CollectedRow {
            row_id: task_row_id(&row),
            // Per-note revision (ADR-0140 §15): every task row of a note
            // shares the note's revision, so any edit to the note marks
            // exactly its rows dirty.
            revision: vault.note_revision(&row.path).unwrap_or(0),
            row,
            leaf_kind,
        });
    }
    (collected, errors)
}

/// Derived per-file task aggregates (`tasks.total|done|open`, #336 story 8),
/// materialized at candidate-building time. Real frontmatter always wins on
/// collision, so an author-defined key of the same name is kept verbatim.
pub(crate) fn insert_task_aggregates(row: &mut PageRow, tasks: &[basalt_types::TaskData]) {
    let total = tasks.len();
    let done = tasks
        .iter()
        .filter(|task| task.status == basalt_types::TaskStatus::Done)
        .count();
    let open = total - done;
    for (key, value) in [
        ("tasks.total", total),
        ("tasks.done", done),
        ("tasks.open", open),
    ] {
        if !row.frontmatter.iter().any(|property| property.key == key) {
            row.frontmatter
                .push(basalt_types::DecodedFrontmatterProperty {
                    key_id: None,
                    key: key.to_string(),
                    value: basalt_types::TypedValue::Number {
                        value: value as f64,
                    },
                });
        }
    }
}

/// Frontmatter/file-field projection for a stateless Bases query. Rows decode
/// only the keys referenced by filters, formulas, sort, grouping, and output
/// columns; the catalog itself comes from the metadata-blob scan.
struct RowProjection {
    keys: HashSet<String>,
    ids: HashSet<u32>,
    needs_tags: bool,
    needs_links: bool,
    needs_stats: bool,
}

fn add_projection_field(
    parts: &[String],
    keys: &mut HashSet<String>,
    needs_tags: &mut bool,
    needs_links: &mut bool,
    needs_stats: &mut bool,
) -> bool {
    if parts.is_empty() {
        return false;
    }
    let mut index = 0;
    if parts[0] == "this" {
        if parts.len() == 1 {
            return false;
        }
        index = 1;
    }
    match parts[index].as_str() {
        "file" => {
            let Some(second) = parts.get(index + 1).map(String::as_str) else {
                return false;
            };
            match second {
                "tags" | "etags" => *needs_tags = true,
                "links" | "outlinks" => *needs_links = true,
                "embeds" | "size" | "mtime" | "ctime" | "mday" | "cday" => {
                    *needs_stats = true;
                }
                "day" => {
                    keys.insert("date".to_string());
                    keys.insert("day".to_string());
                }
                "frontmatter" => {
                    if index + 2 >= parts.len() {
                        return false;
                    }
                    keys.insert(parts[index + 2..].join("."));
                }
                "name" | "basename" | "fullname" | "path" | "folder" | "ext" | "link"
                | "backlinks" | "inlinks" | "lists" | "tasks" | "aliases" => {}
                _ => return false,
            }
        }
        "frontmatter" => {
            if index + 1 >= parts.len() {
                return false;
            }
            keys.insert(parts[index + 1..].join("."));
        }
        "tags" | "etags" => *needs_tags = true,
        "links" | "outlinks" => *needs_links = true,
        "formula" => {}
        "note" => {
            if index + 1 >= parts.len()
                || matches!(parts[index + 1].as_str(), "file" | "formula" | "note")
            {
                return false;
            }
            keys.insert(parts[index + 1..].join("."));
            if parts.len() > index + 2 {
                keys.insert(parts[index + 1].clone());
            }
        }
        "rows" => return false,
        _ => {
            keys.insert(parts[index..].join("."));
            if parts.len() > index + 1 {
                keys.insert(parts[index].clone());
            }
        }
    }
    true
}

fn collect_projection_expr(
    expr: &Expr,
    fields: &mut Vec<FieldRef>,
    needs_tags: &mut bool,
    needs_links: &mut bool,
) -> bool {
    match expr {
        Expr::Field(field) => fields.push(field.clone()),
        Expr::Literal(_) => {}
        Expr::Comparison { left, right, .. }
        | Expr::Binary { left, right, .. }
        | Expr::And(left, right)
        | Expr::Or(left, right) => {
            if !collect_projection_expr(left, fields, needs_tags, needs_links)
                || !collect_projection_expr(right, fields, needs_tags, needs_links)
            {
                return false;
            }
        }
        Expr::Not(inner) | Expr::Negate(inner) | Expr::Lambda { body: inner, .. } => {
            if !collect_projection_expr(inner, fields, needs_tags, needs_links) {
                return false;
            }
        }
        Expr::Func { name, args } => {
            match name.to_ascii_lowercase().as_str() {
                "hastag" => *needs_tags = true,
                "haslink" => *needs_links = true,
                "hasproperty" => return false,
                _ => {}
            }
            for arg in args {
                if !collect_projection_expr(arg, fields, needs_tags, needs_links) {
                    return false;
                }
            }
        }
        Expr::Call { target, args } => {
            if !collect_projection_expr(target, fields, needs_tags, needs_links) {
                return false;
            }
            for arg in args {
                if !collect_projection_expr(arg, fields, needs_tags, needs_links) {
                    return false;
                }
            }
        }
        Expr::Index { target, index } => {
            if !collect_projection_expr(target, fields, needs_tags, needs_links)
                || !collect_projection_expr(index, fields, needs_tags, needs_links)
            {
                return false;
            }
        }
        Expr::Object { entries } => {
            for (_, value) in entries {
                if !collect_projection_expr(value, fields, needs_tags, needs_links) {
                    return false;
                }
            }
        }
        Expr::List { items } => {
            for item in items {
                if !collect_projection_expr(item, fields, needs_tags, needs_links) {
                    return false;
                }
            }
        }
    }
    true
}

fn build_row_projection(
    vault: &Vault,
    config: &BaseConfig,
    view: &crate::config::BaseViewConfig,
    filter: Option<&Expr>,
    formulas: &FormulaSet,
) -> Option<RowProjection> {
    let mut fields: Vec<FieldRef> = Vec::new();
    let mut needs_tags = false;
    let mut needs_links = false;
    let mut needs_stats = false;
    if let Some(expr) = filter {
        if !collect_projection_expr(
            expr,
            &mut fields,
            &mut needs_tags,
            &mut needs_links,
        ) {
            return None;
        }
    }
    for expression in formulas.expressions() {
        if !collect_projection_expr(
            expression,
            &mut fields,
            &mut needs_tags,
            &mut needs_links,
        ) {
            return None;
        }
    }
    let specs = effective_sort_specs(view);
    if specs.is_empty() {
        fields.push(FieldRef(vec!["file".to_string(), "name".to_string()]));
    } else {
        for spec in &specs {
            let expression = lower_expression(&spec.property).ok()?;
            if !collect_projection_expr(
                &expression,
                &mut fields,
                &mut needs_tags,
                &mut needs_links,
            ) {
                return None;
            }
        }
    }
    let source = config.effective_source(view);
    for id in resolve_order(source, view.order.as_ref()) {
        fields.push(FieldRef(id.split('.').map(str::to_string).collect()));
    }
    if let Some(group_by) = &view.group_by {
        let expression = lower_expression(&group_by.property).ok()?;
        if !collect_projection_expr(
            &expression,
            &mut fields,
            &mut needs_tags,
            &mut needs_links,
        ) {
            return None;
        }
    }
    let mut keys = HashSet::new();
    for field in &fields {
        if !add_projection_field(
            &field.0,
            &mut keys,
            &mut needs_tags,
            &mut needs_links,
            &mut needs_stats,
        ) {
            return None;
        }
    }
    let pool = vault.frontmatter_pool();
    let ids = keys.iter().filter_map(|key| pool.get(key)).collect();
    Some(RowProjection {
        keys,
        ids,
        needs_tags,
        needs_links,
        needs_stats,
    })
}

/// Materialize rows for the base source, in vault order, with backlinks
/// enriched when the caller computed the reverse-link map.
fn collect_vault_rows(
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

fn blob_tag_kind(tag: u8) -> ColumnKind {
    match tag {
        TAG_NULL => ColumnKind::Other,
        TAG_NUMBER => ColumnKind::Number,
        TAG_DATE | TAG_DATETIME => ColumnKind::Date,
        TAG_CHECKBOX => ColumnKind::Bool,
        TAG_LINK => ColumnKind::Link,
        TAG_LIST => ColumnKind::List,
        _ => ColumnKind::Text,
    }
}

fn read_blob_u32(bytes: &[u8], pos: &mut usize) -> Option<u32> {
    let end = pos.checked_add(4)?;
    let slice = bytes.get(*pos..end)?;
    *pos = end;
    Some(u32::from_le_bytes(slice.try_into().ok()?))
}

fn skip_blob_value(bytes: &[u8], pos: &mut usize, tag: u8) -> Option<()> {
    match tag {
        TAG_NULL => Some(()),
        TAG_TEXT | TAG_DATE | TAG_DATETIME => {
            read_blob_u32(bytes, pos)?;
            Some(())
        }
        TAG_NUMBER => {
            let end = pos.checked_add(8)?;
            bytes.get(*pos..end)?;
            *pos = end;
            Some(())
        }
        TAG_CHECKBOX => {
            bytes.get(*pos)?;
            *pos += 1;
            Some(())
        }
        TAG_LINK => {
            read_blob_u32(bytes, pos)?;
            read_blob_u32(bytes, pos)?;
            Some(())
        }
        TAG_LIST => {
            let count = read_blob_u32(bytes, pos)? as usize;
            for _ in 0..count {
                let tag = *bytes.get(*pos)?;
                *pos += 1;
                skip_blob_value(bytes, pos, tag)?;
            }
            Some(())
        }
        _ => None,
    }
}

fn lookup_prop_index(idx: &HashMap<String, usize>, key: &str) -> Option<usize> {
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

fn scan_note_metadata_props(
    meta: basalt_vault::MetadataRef<'_>,
    pool: &FrontmatterPool,
    source: BaseSource,
    vault_props: &mut Vec<(String, ColumnKind)>,
    vault_prop_idx: &mut HashMap<String, usize>,
    inline_keys: &mut HashSet<String>,
) {
    let mut fm_keys: Vec<&str> = Vec::new();
    if let Some(bytes) = meta.frontmatter() {
        if bytes.first() == Some(&BLOB_VERSION) {
            let mut pos = 1;
            if let Some(count) = read_blob_u32(bytes, &mut pos) {
                for _ in 0..count {
                    let Some(key_id) = read_blob_u32(bytes, &mut pos) else {
                        break;
                    };
                    let Some(key) = pool.get_str(key_id) else {
                        break;
                    };
                    if !meta.inline_fields().is_empty() {
                        fm_keys.push(key);
                    }
                    let Some(&tag) = bytes.get(pos) else {
                        break;
                    };
                    pos += 1;
                    record_discovered_prop(vault_props, vault_prop_idx, key, blob_tag_kind(tag));
                    if skip_blob_value(bytes, &mut pos, tag).is_none() {
                        break;
                    }
                }
            }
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
fn scan_vault_catalog(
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
    path.len() > folder.len()
        && path.as_bytes()[folder.len()] == b'/'
        && path.starts_with(folder)
}

fn normalize_has_link_target(raw: &str) -> String {
    let raw = raw.trim();
    let raw = raw.strip_prefix("[[").unwrap_or(raw);
    let raw = raw.strip_suffix("]]").unwrap_or(raw);
    let raw = raw.split('|').next().unwrap_or(raw);
    let raw = raw.split('#').next().unwrap_or(raw);
    let raw = raw.strip_suffix(".md").unwrap_or(raw);
    raw.trim_start_matches("./")
        .trim_matches('/')
        .to_lowercase()
}

fn has_link_target_matches(link: &str, target: &str) -> bool {
    link == target
        || link.rsplit('/').next() == Some(target)
        || link
            .strip_suffix(target)
            .is_some_and(|prefix| prefix.ends_with('/'))
}

fn has_link_candidates(vault: &Vault, target: &str) -> Option<HashSet<String>> {
    let normalized = normalize_has_link_target(target);
    if normalized.is_empty() {
        return Some(HashSet::new());
    }
    Some(vault.notes_linking_where(|raw| {
        let norm = normalize_has_link_target(raw);
        !norm.is_empty() && has_link_target_matches(&norm, &normalized)
    }))
}

fn pushdown_node(vault: &Vault, expr: &Expr) -> Option<HashSet<String>> {
    match expr {
        Expr::And(left, right) => {
            match (pushdown_node(vault, left), pushdown_node(vault, right)) {
                (Some(mut left), Some(right)) => {
                    left.retain(|path| right.contains(path));
                    Some(left)
                }
                (Some(set), None) | (None, Some(set)) => Some(set),
                (None, None) => None,
            }
        }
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
fn filter_pushdown_paths(vault: &Vault, filter: Option<&Expr>) -> Option<HashSet<String>> {
    pushdown_node(vault, filter?)
}

/// Whether `filter` has any pushdown-eligible top-level clause (matching
/// `filter_pushdown_paths(vault, filter).is_some()` without scanning the vault).
fn has_pushdown_filter(filter: Option<&Expr>) -> bool {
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
fn path_matches_pushdown(vault: &Vault, filter: Option<&Expr>, path: &str) -> bool {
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
                let normalized = normalize_has_link_target(target);
                if normalized.is_empty() {
                    return false;
                }
                vault.metadata(path).is_some_and(|meta| {
                    meta.links().iter().any(|link| {
                        let norm = normalize_has_link_target(link);
                        !norm.is_empty() && has_link_target_matches(&norm, &normalized)
                    })
                })
            }
            _ => true,
        }
    }
    filter.is_none_or(|expr| check(vault, expr, path))
}

fn lower_view_filter(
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

/// Same as [`run_base`], with an in-base search applied before limit and paging.
pub fn run_base_with_search(
    vault: &Vault,
    source: &str,
    view_name: Option<&str>,
    base_path: Option<&str>,
    page: usize,
    page_size: usize,
    search: Option<&str>,
) -> Result<BaseResult, BaseError> {
    let config = BaseConfig::parse(source)?;
    let selected_view = select_view(&config, view_name)?;
    let needs_backlinks = view_references_backlinks(&config, selected_view);
    let effective_source = config.effective_source(selected_view);
    let filter = lower_view_filter(&config, selected_view)?;
    let formulas = FormulaSet::compile(config.formulas())?;
    let today = basalt_tables::current_today();

    let pushdown_paths = filter_pushdown_paths(vault, filter.as_ref());
    let (vault_props, inline_keys) = scan_vault_catalog(vault, effective_source);
    let projection = if effective_source == BaseSource::Files {
        build_row_projection(vault, &config, selected_view, filter.as_ref(), &formulas)
    } else {
        None
    };
    let rows_projected = projection.is_some();

    let mut this = this_row(vault, base_path);

    // Only compute the reverse-link pass when the view/config actually references
    // `file.backlinks` or `file.file`.
    let backlinks = if needs_backlinks {
        Some(vault.all_backlinks())
    } else {
        None
    };
    let (collected, errors) = collect_vault_rows(
        vault,
        effective_source,
        backlinks.as_ref(),
        pushdown_paths.as_ref(),
        projection.as_ref(),
    );
    let candidates: Vec<CandidateRow> = collected
        .into_iter()
        .map(|c| CandidateRow {
            row_id: c.row_id,
            row: c.row,
            leaf_kind: c.leaf_kind,
        })
        .collect();
    // `all_backlinks` is keyed by indexed note paths; a `.base` is an asset,
    // so ask the vault directly using the same key normalization as `file.backlinks`.
    if !this.path.is_empty() {
        this.backlinks = vault.backlink_sources(&this.path);
    }

    evaluate_base(
        &config,
        view_name,
        filter,
        formulas,
        today,
        Some(vault),
        rows_projected,
        this,
        candidates,
        errors,
        page,
        page_size,
        search,
        vault_props,
        &inline_keys,
    )
}

/// Whether `view_type` is one of the supported Bases view types (case-insensitive).
pub fn is_supported_view_type(view_type: &str) -> bool {
    view_type.eq_ignore_ascii_case("table")
        || view_type.eq_ignore_ascii_case("cards")
        || view_type.eq_ignore_ascii_case("list")
        || view_type.eq_ignore_ascii_case("kanban")
}

/// Returns `true` when the config or selected view references `file.backlinks`
/// or `file.file`, so the reverse-link graph pass can be skipped otherwise.
pub fn view_references_backlinks(
    config: &BaseConfig,
    view: &crate::config::BaseViewConfig,
) -> bool {
    let mentions_prop = |prop: &str| {
        prop.eq_ignore_ascii_case("file.backlinks")
            || prop.eq_ignore_ascii_case("file.file")
            || prop.to_ascii_lowercase().starts_with("file.file.")
            || prop.to_ascii_lowercase().contains("backlinks")
    };
    if view
        .order
        .as_ref()
        .is_some_and(|order| order.iter().any(|p| mentions_prop(p)))
    {
        return true;
    }
    if view.sort.iter().any(|s| mentions_prop(&s.property)) {
        return true;
    }
    if view
        .group_by
        .as_ref()
        .is_some_and(|g| mentions_prop(&g.property))
    {
        return true;
    }
    if view
        .summaries
        .iter()
        .any(|(k, v)| mentions_prop(k) || mentions_prop(v))
    {
        return true;
    }
    if config.formulas().values().any(|f| mentions_prop(f))
        || config.summaries().values().any(|s| mentions_prop(s))
    {
        return true;
    }
    config
        .global_filters()
        .is_some_and(yaml_references_backlinks)
        || view.filters.as_ref().is_some_and(yaml_references_backlinks)
}

fn yaml_references_backlinks(value: &YamlValue) -> bool {
    match value {
        YamlValue::String(text) => {
            let lower = text.to_ascii_lowercase();
            lower.contains("backlinks") || lower.contains("file.file")
        }
        YamlValue::Sequence(items) => items.iter().any(yaml_references_backlinks),
        YamlValue::Mapping(map) => map.values().any(yaml_references_backlinks),
        _ => false,
    }
}

/// A view's sort specs with legacy `manual` entries removed. Manual sort is
/// no longer supported: a `manual` entry is dropped (and any persisted
/// `manualOrder` data-bag key is left untouched and simply not consulted),
/// so the remaining specs — or the `file.name` default when none remain —
/// decide row order.
fn effective_sort_specs(view: &crate::config::BaseViewConfig) -> Vec<BaseSort> {
    view.sort
        .iter()
        .filter(|entry| entry.property != "manual")
        .cloned()
        .collect()
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn evaluate_base(
    config: &BaseConfig,
    view_name: Option<&str>,
    filter: Option<Expr>,
    formulas: FormulaSet,
    today: NaiveDate,
    vault: Option<&Vault>,
    rows_projected: bool,
    this: PageRow,
    candidates: Vec<CandidateRow>,
    errors: Vec<BaseRowError>,
    page: usize,
    page_size: usize,
    search: Option<&str>,
    vault_props: Vec<(String, ColumnKind)>,
    inline_keys: &HashSet<String>,
) -> Result<BaseResult, BaseError> {
    let page_size = if page_size == 0 {
        DEFAULT_PAGE_LIMIT
    } else {
        page_size.min(MAX_PAGE_LIMIT)
    };
    let start = page.saturating_mul(page_size);
    evaluate_base_slice(
        config,
        view_name,
        filter,
        formulas,
        today,
        vault,
        rows_projected,
        this,
        candidates,
        errors,
        start,
        page_size,
        page,
        page_size,
        search,
        vault_props,
        inline_keys,
    )
}

#[allow(clippy::too_many_arguments)]
fn evaluate_base_slice(
    config: &BaseConfig,
    view_name: Option<&str>,
    filter: Option<Expr>,
    formulas: FormulaSet,
    today: NaiveDate,
    vault: Option<&Vault>,
    rows_projected: bool,
    this: PageRow,
    candidates: Vec<CandidateRow>,
    mut errors: Vec<BaseRowError>,
    start: usize,
    count: usize,
    page: usize,
    page_size: usize,
    search: Option<&str>,
    vault_props: Vec<(String, ColumnKind)>,
    inline_keys: &HashSet<String>,
) -> Result<BaseResult, BaseError> {
    let view = select_view(config, view_name)?;
    // The same row pipeline powers every view; the renderer dispatches on this
    // type. Obsidian's table view is the default of the supported set.
    if !is_supported_view_type(&view.view_type) {
        return Err(BaseError::UnsupportedViewType(
            view.name.clone(),
            view.view_type.clone(),
        ));
    }
    let reported_sort = effective_sort_specs(view);

    // A view with no explicit sort uses the documented `file.name ASC`.
    let sort: Vec<(String, Expr, bool)> = if reported_sort.is_empty() {
        vec![(
            "file.name".to_string(),
            lower_expression("file.name")?,
            true,
        )]
    } else {
        reported_sort
            .iter()
            .map(|entry| {
                let asc = matches!(entry.direction, SortDirection::Asc);
                Ok((
                    entry.property.clone(),
                    lower_expression(&entry.property)?,
                    asc,
                ))
            })
            .collect::<Result<_, BaseError>>()?
    };

    let filter_needs_formulas = filter.as_ref().is_some_and(expr_references_formula);
    let mut leaf_kinds: HashMap<String, basalt_types::DocumentKind> = HashMap::new();
    let mut matched: Vec<(Vec<Value>, PageRow, basalt_tables::Scope, String)> = Vec::new();
    for candidate in candidates {
        if let Some(kind) = candidate.leaf_kind {
            leaf_kinds.insert(candidate.row.path.clone(), kind);
        }
        let row_id = candidate.row_id;
        let row = candidate.row;
        let ctx = EvalCtx::page_with_this_at(&row, &this, today);
        let mut scope = None;
        if let Some(expr) = &filter {
            if filter_needs_formulas {
                let computed = formulas.scope(&ctx);
                if !eval_with_scope(expr, &ctx, &computed).truthy() {
                    continue;
                }
                scope = Some(computed);
            } else if !eval_with_scope(expr, &ctx, &basalt_tables::Scope::default()).truthy() {
                continue;
            }
        }
        let scope = scope.unwrap_or_else(|| formulas.scope(&ctx));
        let keys = sort
            .iter()
            .map(|(_, expr, _)| eval_with_scope(expr, &ctx, &scope))
            .collect();
        matched.push((keys, row, scope, row_id));
    }

    if let Some(tokens) = search_tokens(search) {
        let formula_names: Vec<String> = formulas.names().map(str::to_string).collect();
        if rows_projected {
            if let Some(vault) = vault {
                let mut search_errors = Vec::new();
                matched.retain_mut(|(_, row, scope, row_id)| {
                    let search_row = match build_page_row_projected_full(
                        vault,
                        &row.path,
                        vault.metadata(&row.path),
                        None,
                        None,
                        false,
                        false,
                        false,
                    ) {
                        Ok(mut full) => {
                            let meta = vault.metadata(&row.path);
                            if let Some(meta) = meta {
                                insert_task_aggregates(&mut full, meta.tasks());
                            }
                            full
                        }
                        Err(error) => {
                            search_errors.push(BaseRowError {
                                path: row.path.clone(),
                                message: error.to_string(),
                            });
                            return false;
                        }
                    };
                    let values = searchable_values(&search_row, scope, &formula_names);
                    let keep = tokens
                        .iter()
                        .all(|token| values.iter().any(|value| value.contains(token)));
                    let _ = row_id;
                    keep
                });
                errors.extend(search_errors);
            }
        } else {
            matched.retain(|(_, row, scope, _)| {
                let values = searchable_values(row, scope, &formula_names);
                tokens
                    .iter()
                    .all(|token| values.iter().any(|value| value.contains(token)))
            });
        }
    }

    matched.sort_by(
        |(left_keys, left_row, _, _), (right_keys, right_row, _, _)| {
            for (index, (_, _, asc)) in sort.iter().enumerate() {
                let ordering = compare_values(&left_keys[index], &right_keys[index], *asc);
                if ordering != Ordering::Equal {
                    return ordering;
                }
            }
            // Deterministic tie-break when two files share a name/value.
            left_row.path.cmp(&right_row.path)
        },
    );

    build_evaluated_result(EvaluatedResultInput {
        config,
        view,
        formulas: &formulas,
        reported_sort,
        today,
        this,
        matched,
        vault_props,
        inline_keys,
        leaf_kinds,
        errors,
        start,
        count,
        page,
        page_size,
    })
}

struct EvaluatedResultInput<'a> {
    config: &'a BaseConfig,
    view: &'a crate::config::BaseViewConfig,
    formulas: &'a FormulaSet,
    reported_sort: Vec<BaseSort>,
    today: NaiveDate,
    this: PageRow,
    matched: Vec<(Vec<Value>, PageRow, basalt_tables::Scope, String)>,
    vault_props: Vec<(String, ColumnKind)>,
    inline_keys: &'a HashSet<String>,
    leaf_kinds: HashMap<String, basalt_types::DocumentKind>,
    errors: Vec<BaseRowError>,
    start: usize,
    count: usize,
    page: usize,
    page_size: usize,
}

/// Column derivation shared by the stateless slice and the cached session:
/// build the property catalog from the vault-wide discovered union, then
/// resolve the view's persisted order against it.
fn derive_columns(
    config: &BaseConfig,
    view: &crate::config::BaseViewConfig,
    formulas: &FormulaSet,
    vault_props: &[(String, ColumnKind)],
    inline_keys: &HashSet<String>,
) -> (Vec<BaseColumn>, Vec<PropertyDescriptor>) {
    let source = config.effective_source(view);
    let formula_names: Vec<String> = formulas.names().map(str::to_string).collect();
    let catalog = build_catalog(config, source, vault_props, inline_keys, &formula_names);
    let columns = resolve_order(source, view.order.as_ref())
        .iter()
        .filter_map(|id| {
            catalog.iter().find(|d| &d.id == id).map(|d| BaseColumn {
                id: d.id.clone(),
                name: d.label.clone(),
                kind: d.kind,
                editable: d.editable,
            })
        })
        .collect();
    (columns, catalog)
}

/// Limit-then-group over already-limited refs, shared by the stateless slice
/// and the cached session (the session remaps relative indices afterwards).
fn group_limited(
    view: &crate::config::BaseViewConfig,
    limited_refs: &[(&PageRow, &basalt_tables::Scope)],
    this: &PageRow,
    today: NaiveDate,
) -> Result<GroupedResult, BaseError> {
    if let Some(group_by) = &view.group_by {
        Ok(crate::groups::group_matched_rows(
            limited_refs,
            group_by,
            view.group_order.as_ref(),
            this,
            today,
        )?)
    } else {
        Ok((
            Vec::new(),
            (0..limited_refs.len())
                .map(|index| (String::new(), index))
                .collect(),
        ))
    }
}

/// Project one evaluated row into its wire shape.
#[allow(clippy::too_many_arguments)]
fn project_row(
    row: &PageRow,
    scope: &basalt_tables::Scope,
    columns: &[BaseColumn],
    column_exprs: &[Expr],
    this: &PageRow,
    today: NaiveDate,
    row_id: &str,
    group: Option<String>,
    leaf_kind: Option<basalt_types::DocumentKind>,
) -> BaseRow {
    let ctx = EvalCtx::page_with_this_at(row, this, today);
    let mut cells = BTreeMap::new();
    for (column, expr) in columns.iter().zip(column_exprs.iter()) {
        let value = eval_with_scope(expr, &ctx, scope).to_typed();
        cells.insert(column.id.clone(), value);
    }
    let line_description = if row_id != row.path {
        row.frontmatter
            .iter()
            .find(|property| property.key == "description")
            .and_then(|property| match &property.value {
                TypedValue::Text { value } => Some(value.to_string()),
                _ => None,
            })
    } else {
        None
    };
    BaseRow {
        path: row.path.clone(),
        row_id: Some(row_id.to_owned()),
        line_description,
        cells,
        group,
        is_folder: None,
        leaf_kind,
    }
}

fn build_evaluated_result(input: EvaluatedResultInput<'_>) -> Result<BaseResult, BaseError> {
    let EvaluatedResultInput {
        config,
        view,
        formulas,
        reported_sort,
        today,
        this,
        matched,
        vault_props,
        inline_keys,
        leaf_kinds,
        errors,
        start,
        count,
        page,
        page_size,
    } = input;

    let total = matched.len();
    let limit = view.limit;
    let available = if limit > 0 { total.min(limit) } else { total };
    let truncated = limit > 0 && total > limit;
    let limited = &matched[..available];

    // Obsidian limits rows before grouping (`applySort` → `applyLimit` →
    // `groupedData`), so group counts describe only the rows that survived.
    // The flat list is reordered into group order; each row carries its group
    // id so the UI can render a header when the group changes.
    let limited_refs: Vec<(&PageRow, &basalt_tables::Scope)> = limited
        .iter()
        .map(|(_, row, scope, _)| (row, scope))
        .collect();
    let (groups, grouped) = group_limited(view, &limited_refs, &this, today)?;

    let page_rows = grouped.len();
    let start = start.min(page_rows);
    let end = start.saturating_add(count).min(page_rows);
    let has_more = end < page_rows;

    let (mut columns, properties) =
        derive_columns(config, view, formulas, &vault_props, inline_keys);
    let column_exprs: Vec<Expr> = columns.iter().map(BaseColumn::expr).collect();
    infer_kinds(&mut columns, &column_exprs, &matched, &this, today);
    let summaries = compute_summaries_rows(
        config,
        &view.summaries,
        &columns,
        &limited_refs,
        &this,
        today,
    )?;

    let mut rows = Vec::with_capacity(end.saturating_sub(start));
    if start < end {
        for (group_id, index) in &grouped[start..end] {
            let (_, row, scope, row_id) = &limited[*index];
            let leaf_kind = leaf_kinds.get(&row.path).copied();
            rows.push(project_row(
                row,
                scope,
                &columns,
                &column_exprs,
                &this,
                today,
                row_id,
                if view.group_by.is_some() {
                    Some(group_id.clone())
                } else {
                    None
                },
                leaf_kind,
            ));
        }
    }

    let shown = rows.len();
    let view_data: std::collections::BTreeMap<String, YamlValue> = view
        .data
        .iter()
        .filter_map(|(key, value)| key.as_str().map(|name| (name.to_string(), value.clone())))
        .collect();
    Ok(BaseResult {
        view: view.name.clone(),
        view_state: BaseViewState {
            sort: reported_sort,
            group_by: view.group_by.clone(),
            order: view.order.clone(),
            limit: view.limit,
            filters: view.filters.clone(),
        },
        view_type: view.view_type.clone(),
        view_data,
        source: config.effective_source(view),
        views: config
            .views()
            .iter()
            .map(|entry| entry.name.clone())
            .collect(),
        columns,
        properties,
        identity_property: identity_property(config.effective_source(view)).to_string(),
        base_backlinks: this.backlinks.len() as u32,
        rows,
        summaries,
        groups,
        errors,
        total,
        available,
        shown,
        offset: Some(start),
        page,
        page_size,
        has_more,
        truncated,
        backing_base_path: None,
    })
}

/// Pick the requested view, else the first table view, else the first view.
fn select_view<'a>(
    config: &'a BaseConfig,
    requested: Option<&str>,
) -> Result<&'a crate::config::BaseViewConfig, BaseError> {
    if let Some(name) = requested {
        return config
            .views()
            .iter()
            .find(|view| view.name == name)
            .ok_or_else(|| BaseError::ViewNotFound(name.to_string()));
    }
    config
        .views()
        .first()
        .ok_or_else(|| BaseError::ViewNotFound("default".to_string()))
}

/// Resolve `this`: the `.base` file itself when standalone. Falls back to a
/// path-only row so filters referencing `this.file.path` still work before the
/// file is indexed. A `.base` is never a note, so there is no metadata to
/// merge: the path surface is all `this` can expose.
pub(crate) fn this_row(vault: &Vault, base_path: Option<&str>) -> PageRow {
    let Some(path) = base_path else {
        return PageRow::default();
    };
    build_page_row_full(vault, path, None).unwrap_or(PageRow {
        path: path.to_string(),
        ..PageRow::default()
    })
}

/// Fill column kinds from a sample of matched rows. Stops as soon as every
/// column has a concrete type, so a large vault does not evaluate every cell.
fn infer_kinds(
    columns: &mut [BaseColumn],
    exprs: &[Expr],
    matched: &[(Vec<Value>, PageRow, basalt_tables::Scope, String)],
    this: &PageRow,
    today: NaiveDate,
) {
    let mut resolved: Vec<bool> = columns
        .iter()
        .map(|c| c.kind != ColumnKind::Other)
        .collect();
    if resolved.iter().all(|done| *done) {
        return;
    }
    'rows: for (_, row, scope, _) in matched.iter().take(500) {
        let ctx = EvalCtx::page_with_this_at(row, this, today);
        for index in 0..columns.len() {
            if resolved[index] {
                continue;
            }
            let value = eval_with_scope(&exprs[index], &ctx, scope);
            if !matches!(value, Value::Null) {
                columns[index].kind = ColumnKind::of(&value.to_typed());
                resolved[index] = true;
            }
        }
        if resolved.iter().all(|done| *done) {
            break 'rows;
        }
    }
}

fn fold_accents(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => 'a',
            'ç' => 'c',
            'è' | 'é' | 'ê' | 'ë' => 'e',
            'ì' | 'í' | 'î' | 'ï' => 'i',
            'ñ' => 'n',
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' => 'o',
            'ù' | 'ú' | 'û' | 'ü' => 'u',
            'ý' | 'ÿ' => 'y',
            'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' => 'A',
            'Ç' => 'C',
            'È' | 'É' | 'Ê' | 'Ë' => 'E',
            'Ì' | 'Í' | 'Î' | 'Ï' => 'I',
            'Ñ' => 'N',
            'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' => 'O',
            'Ù' | 'Ú' | 'Û' | 'Ü' => 'U',
            'Ý' => 'Y',
            other => other,
        })
        .collect()
}

fn search_tokens(search: Option<&str>) -> Option<Vec<String>> {
    let tokens: Vec<String> = search
        .unwrap_or("")
        .split_whitespace()
        .map(|token| fold_accents(token).to_lowercase())
        .filter(|token| !token.is_empty())
        .collect();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens)
    }
}

fn formula_map_from_scope(scope: &basalt_tables::Scope) -> Option<Vec<(String, Value)>> {
    match scope.get("formula") {
        Some(Value::Object(entries)) => Some(entries),
        _ => None,
    }
}

fn searchable_values(
    row: &PageRow,
    scope: &basalt_tables::Scope,
    formula_names: &[String],
) -> Vec<String> {
    let mut parts = vec![row.path.clone(), row.name().to_string()];
    for property in &row.frontmatter {
        parts.push(Value::from_typed(&property.value).to_text());
    }
    let formula_entries = formula_map_from_scope(scope);
    for name in formula_names {
        if let Some(value) = formula_entries
            .as_deref()
            .and_then(|entries| {
                entries
                    .iter()
                    .find(|(k, _)| k == name)
                    .map(|(_, v)| v.clone())
            })
            .or_else(|| scope.get(name))
        {
            parts.push(value.to_text());
        }
    }
    parts
        .iter()
        .map(|value| fold_accents(value).to_lowercase())
        .collect()
}

/// Empty values always sort last, regardless of direction (Obsidian parity).
/// Also used by the grouping module to order group keys.
pub(crate) fn compare_values(left: &Value, right: &Value, asc: bool) -> Ordering {
    let empty = |value: &Value| match value {
        Value::Null => true,
        Value::Text(text) => text.is_empty(),
        Value::List(items) => items.is_empty(),
        _ => false,
    };
    match (empty(left), empty(right)) {
        (true, true) => Ordering::Equal,
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        (false, false) => {
            let ordering = left.compare(right);
            if asc {
                ordering
            } else {
                ordering.reverse()
            }
        }
    }
}

/// Evaluate a Base query and return a continuous `(offset, count)` viewport window
/// without the legacy 200/500-row page cap.
pub fn run_base_window(
    vault: &Vault,
    source: &str,
    view_name: Option<&str>,
    base_path: Option<&str>,
    offset: usize,
    count: usize,
    search: Option<&str>,
) -> Result<BaseResult, BaseError> {
    let mut session = BaseQuerySession::new(vault, source, view_name, base_path, search)?;
    session.window(offset, count)
}

fn hash_str(text: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut hasher);
    hasher.finish()
}

/// Change key for an asset candidate. Assets have no per-asset revision in
/// the vault (notes key on [`Vault::note_revision`] instead — the old
/// count-hashing fingerprint is deleted, ADR-0140 §15), so the asset key
/// hashes its row inputs: timestamps, size, and content hash.
fn asset_revision_key(vault: &Vault, asset: &basalt_types::asset::AssetInfo) -> u64 {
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

struct SessionCandidate {
    row: PageRow,
    row_id: String,
    revision: u64,
    leaf_kind: Option<basalt_types::DocumentKind>,
    passes_filter: bool,
    formula_scope: basalt_tables::Scope,
    sort_keys: Vec<Value>,
    search_values: Vec<String>,
}

struct CompiledStage1 {
    config: BaseConfig,
    effective_source: BaseSource,
    formulas: FormulaSet,
    formula_names: Vec<String>,
    needs_backlinks: bool,
    filter: Option<Expr>,
    filter_needs_formulas: bool,
    sort: Vec<(String, Expr, bool)>,
}

/// 4-stage cached `base query session` supporting incremental 1-file delta
/// updates, lazy `file.backlinks`, and continuous `(offset, count)` windowing.
pub struct BaseQuerySession {
    source_hash: u64,
    requested_view: Option<String>,
    base_path: Option<String>,
    search: Option<String>,
    vault_revision: basalt_vault::VaultGraphRevision,
    stage1: CompiledStage1,
    today: NaiveDate,
    this: PageRow,
    candidates: Vec<SessionCandidate>,
    row_index: HashMap<String, usize>,
    vault_props: Vec<(String, ColumnKind)>,
    vault_prop_idx: HashMap<String, usize>,
    inline_keys: HashSet<String>,
    errors: Vec<BaseRowError>,
    last_rebuilt_count: usize,
    props_maybe_stale: bool,
    stage3_dirty: bool,
    limited_indices: Vec<usize>,
    total_matched: usize,
    columns: Vec<BaseColumn>,
    properties: Vec<PropertyDescriptor>,
    groups: Vec<BaseGroup>,
    grouped: Vec<(String, usize)>,
    summaries: BTreeMap<String, TypedValue>,
}

impl BaseQuerySession {
    /// Build a new `BaseQuerySession` for a `.base` source and vault snapshot.
    pub fn new(
        vault: &Vault,
        source: &str,
        view_name: Option<&str>,
        base_path: Option<&str>,
        search: Option<&str>,
    ) -> Result<Self, BaseError> {
        let stage1 = compile_stage1(source, view_name)?;
        let mut session = Self {
            source_hash: hash_str(source),
            requested_view: view_name.map(str::to_string),
            base_path: base_path.map(str::to_string),
            search: search.map(str::to_string),
            vault_revision: vault.graph_revision(),
            stage1,
            today: basalt_tables::current_today(),
            this: this_row(vault, base_path),
            candidates: Vec::new(),
            row_index: HashMap::new(),
            vault_props: Vec::new(),
            vault_prop_idx: HashMap::new(),
            inline_keys: HashSet::new(),
            errors: Vec::new(),
            last_rebuilt_count: 0,
            props_maybe_stale: false,
            stage3_dirty: true,
            limited_indices: Vec::new(),
            total_matched: 0,
            columns: Vec::new(),
            properties: Vec::new(),
            groups: Vec::new(),
            grouped: Vec::new(),
            summaries: BTreeMap::new(),
        };
        session.rebuild_all_candidates(vault);
        Ok(session)
    }

    /// Number of candidate rows rebuilt on construction or the most recent sync/delta.
    pub fn last_rebuilt_count(&self) -> usize {
        self.last_rebuilt_count
    }

    /// Synchronize the session with the current `Vault` and query parameters,
    /// rebuilding only changed files or skipping Stage 1 when only `search` changed.
    pub fn sync_with_vault(
        &mut self,
        vault: &Vault,
        source: &str,
        view_name: Option<&str>,
        base_path: Option<&str>,
        search: Option<&str>,
    ) -> Result<(), BaseError> {
        self.last_rebuilt_count = 0;
        self.today = basalt_tables::current_today();
        let new_hash = hash_str(source);
        let config_changed = new_hash != self.source_hash
            || self.requested_view.as_deref() != view_name
            || self.base_path.as_deref() != base_path;
        let rev = vault.graph_revision();

        let mut source_changed = false;
        if config_changed {
            let prev_backlinks = self.stage1.needs_backlinks;
            let prev_source = self.stage1.effective_source;
            self.stage1 = compile_stage1(source, view_name)?;
            self.source_hash = new_hash;
            self.requested_view = view_name.map(str::to_string);
            self.base_path = base_path.map(str::to_string);
            self.this = this_row(vault, base_path);
            if !self.this.path.is_empty() {
                self.this.backlinks = vault.backlink_sources(&self.this.path);
            }
            source_changed = self.stage1.effective_source != prev_source;
            if !source_changed && !prev_backlinks && self.stage1.needs_backlinks {
                let backlinks = vault.all_backlinks();
                for candidate in &mut self.candidates {
                    if let Some(sources) = backlinks.get(&candidate.row.path) {
                        candidate.row.backlinks = sources.clone();
                    }
                }
            }
        }

        if source_changed {
            // Candidate shapes differ across Files and Tasks (one row per file
            // vs one row per task line), so delta-matching by note revision
            // would reuse stale rows from the previous source.
            self.rebuild_all_candidates(vault);
            self.vault_revision = rev;
        } else {
            // Always delta-sync by per-note revision (ADR-0140 §15): the global
            // graph revision does not move for task-text or frontmatter-only
            // edits, so gating on it missed those changes entirely. The scan
            // is revision compares only — unchanged notes are never decoded —
            // and a config change re-evaluates survivors in place inside the
            // same pass.
            self.sync_changed_candidates(vault, rev, config_changed);
        }

        if self.search.as_deref() != search {
            self.search = search.map(str::to_string);
            if search_tokens(search).is_none() {
                for candidate in &mut self.candidates {
                    candidate.search_values = Vec::new();
                }
            }
            self.stage3_dirty = true;
        }
        Ok(())
    }

    /// Apply an incremental 1-file delta without scanning the rest of the vault.
    pub fn apply_file_delta(&mut self, vault: &Vault, path: &str) -> Result<(), BaseError> {
        self.last_rebuilt_count = 0;
        self.today = basalt_tables::current_today();
        let search_active = search_tokens(self.search.as_deref()).is_some();
        let is_pushed_down = has_pushdown_filter(self.stage1.filter.as_ref());
        let path_is_candidate = !is_pushed_down
            || path_matches_pushdown(vault, self.stage1.filter.as_ref(), path);
        if self.stage1.effective_source == BaseSource::Tasks {
            self.apply_task_file_delta(vault, path, is_pushed_down, path_is_candidate);
            self.vault_revision = vault.graph_revision();
            self.stage3_dirty = true;
            return Ok(());
        }
        if !path_is_candidate {
            // A pushed-down filter excludes this path; drop any stale candidate
            // and keep vault-wide catalog discovery fresh for its properties.
            if let Some(meta) = vault.metadata(path) {
                scan_note_metadata_props(
                    meta,
                    vault.frontmatter_pool(),
                    self.stage1.effective_source,
                    &mut self.vault_props,
                    &mut self.vault_prop_idx,
                    &mut self.inline_keys,
                );
            }
            if let Some(idx) = self.row_index.remove(path) {
                let removed = self.candidates.swap_remove(idx);
                if !removed.row.frontmatter.is_empty() {
                    self.props_maybe_stale = true;
                }
                if idx < self.candidates.len() {
                    let moved_row_id = self.candidates[idx].row_id.clone();
                    self.row_index.insert(moved_row_id, idx);
                }
                self.last_rebuilt_count = 1;
            }
        } else if let Some(meta) = vault.metadata(path) {
            let fp = vault.note_revision(path).unwrap_or(0);
            let mut row = build_page_row_full(vault, path, Some(meta))
                .map_err(|e| BaseError::ViewNotFound(format!("row error for {path}: {e}")))?;
            insert_task_aggregates(&mut row, meta.tasks());
            if self.stage1.needs_backlinks {
                row.backlinks = vault.backlink_sources(path);
            }
            let candidate = evaluate_candidate(
                &self.stage1,
                &self.this,
                row,
                fp,
                meta.leaf_kind(),
                path.to_string(),
                self.today,
                search_active,
            );
            self.record_props(&candidate.row);
            self.upsert_candidate(candidate);
            self.last_rebuilt_count = 1;
        } else if let Some(asset) = vault.asset_index.get(path) {
            let fp = asset_revision_key(vault, asset);
            let mut row = build_page_row_full(vault, path, None)
                .map_err(|e| BaseError::ViewNotFound(format!("row error for {path}: {e}")))?;
            if self.stage1.needs_backlinks {
                row.backlinks = vault.backlink_sources(path);
            }
            let leaf_kind = basalt_vault::classify_document(std::path::Path::new(path), None);
            let candidate = evaluate_candidate(
                &self.stage1,
                &self.this,
                row,
                fp,
                leaf_kind,
                path.to_string(),
                self.today,
                search_active,
            );
            self.record_props(&candidate.row);
            self.upsert_candidate(candidate);
            self.last_rebuilt_count = 1;
        } else if let Some(idx) = self.row_index.remove(path) {
            let removed = self.candidates.swap_remove(idx);
            if !removed.row.frontmatter.is_empty() {
                self.props_maybe_stale = true;
            }
            if idx < self.candidates.len() {
                let moved_row_id = self.candidates[idx].row_id.clone();
                self.row_index.insert(moved_row_id, idx);
            }
            self.last_rebuilt_count = 1;
        }
        if self.props_maybe_stale && is_pushed_down {
            self.refresh_vault_catalog(vault);
        }
        self.vault_revision = vault.graph_revision();
        self.stage3_dirty = true;
        Ok(())
    }

    /// Tasks-source 1-file delta: rebuild only `path`'s task rows in the
    /// session (ADR-0140 §51) through the tables per-path collector, so no
    /// other note is decoded. Stale rows for `path` are removed.
    fn apply_task_file_delta(
        &mut self,
        vault: &Vault,
        path: &str,
        is_pushed_down: bool,
        path_is_candidate: bool,
    ) {
        let backlinks = if self.stage1.needs_backlinks {
            let sources = vault.backlink_sources(path);
            let mut map = HashMap::new();
            if !sources.is_empty() {
                map.insert(path.to_string(), sources);
            }
            Some(map)
        } else {
            None
        };
        if !path_is_candidate {
            if let Some(meta) = vault.metadata(path) {
                scan_note_metadata_props(
                    meta,
                    vault.frontmatter_pool(),
                    self.stage1.effective_source,
                    &mut self.vault_props,
                    &mut self.vault_prop_idx,
                    &mut self.inline_keys,
                );
            }
            let stale: Vec<String> = self
                .candidates
                .iter()
                .filter(|c| c.row.path == path)
                .map(|c| c.row_id.clone())
                .collect();
            let rebuilt = self.remove_candidate_row_ids(&stale);
            if self.props_maybe_stale {
                self.refresh_vault_catalog(vault);
            }
            self.errors.retain(|existing| existing.path != path);
            self.last_rebuilt_count = rebuilt;
            return;
        }
        let (collected, errors) = collect_task_rows_for_path(vault, path, backlinks.as_ref());
        self.errors.retain(|existing| existing.path != path);
        self.errors.extend(errors);
        let search_active = search_tokens(self.search.as_deref()).is_some();

        let mut new_ids: HashSet<String> = HashSet::new();
        let mut rebuilt = 0usize;
        for c in collected {
            new_ids.insert(c.row_id.clone());
            let cand = evaluate_candidate(
                &self.stage1,
                &self.this,
                c.row,
                c.revision,
                c.leaf_kind,
                c.row_id,
                self.today,
                search_active,
            );
            self.record_props(&cand.row);
            self.upsert_candidate(cand);
            rebuilt += 1;
        }
        let stale: Vec<String> = self
            .candidates
            .iter()
            .filter(|c| c.row.path == path && !new_ids.contains(&c.row_id))
            .map(|c| c.row_id.clone())
            .collect();
        rebuilt += self.remove_candidate_row_ids(&stale);
        if self.props_maybe_stale && is_pushed_down {
            self.refresh_vault_catalog(vault);
        }
        self.last_rebuilt_count = rebuilt;
    }

    /// Serve a continuous `(offset, count)` viewport window over the evaluated result.
    pub fn window(&mut self, offset: usize, count: usize) -> Result<BaseResult, BaseError> {
        self.today = basalt_tables::current_today();
        if self.stage3_dirty {
            self.run_stage3()?;
        }
        let view = select_view(&self.stage1.config, self.requested_view.as_deref())?;
        let effective_count = if count == 0 {
            DEFAULT_PAGE_LIMIT
        } else {
            count
        };
        let page_rows = self.grouped.len();
        let start = offset.min(page_rows);
        let end = start.saturating_add(effective_count).min(page_rows);
        let has_more = end < page_rows;
        let limit = view.limit;
        let available = self.limited_indices.len();
        let truncated = limit > 0 && self.total_matched > limit;

        let column_exprs: Vec<Expr> = self.columns.iter().map(BaseColumn::expr).collect();
        let mut rows = Vec::with_capacity(end.saturating_sub(start));
        for (group_id, candidate_idx) in &self.grouped[start..end] {
            let cand = &self.candidates[*candidate_idx];
            rows.push(project_row(
                &cand.row,
                &cand.formula_scope,
                &self.columns,
                &column_exprs,
                &self.this,
                self.today,
                &cand.row_id,
                if view.group_by.is_some() {
                    Some(group_id.clone())
                } else {
                    None
                },
                cand.leaf_kind,
            ));
        }

        let shown = rows.len();
        let view_data = view
            .data
            .iter()
            .filter_map(|(key, value)| key.as_str().map(|name| (name.to_string(), value.clone())))
            .collect();
        Ok(BaseResult {
            view: view.name.clone(),
            view_state: BaseViewState {
                sort: self
                    .stage1
                    .sort
                    .iter()
                    .map(|(property, _, asc)| BaseSort {
                        property: property.clone(),
                        direction: if *asc {
                            SortDirection::Asc
                        } else {
                            SortDirection::Desc
                        },
                    })
                    .collect(),
                group_by: view.group_by.clone(),
                order: view.order.clone(),
                limit: view.limit,
                filters: view.filters.clone(),
            },
            view_type: view.view_type.clone(),
            view_data,
            source: self.stage1.effective_source,
            views: self
                .stage1
                .config
                .views()
                .iter()
                .map(|entry| entry.name.clone())
                .collect(),
            columns: self.columns.clone(),
            properties: self.properties.clone(),
            identity_property: identity_property(self.stage1.effective_source).to_string(),
            base_backlinks: self.this.backlinks.len() as u32,
            rows,
            summaries: self.summaries.clone(),
            groups: self.groups.clone(),
            errors: self.errors.clone(),
            total: self.total_matched,
            available,
            shown,
            offset: Some(start),
            page: start.checked_div(effective_count).unwrap_or(0),
            page_size: effective_count,
            has_more,
            truncated,
            backing_base_path: None,
        })
    }

    fn rebuild_all_candidates(&mut self, vault: &Vault) {
        self.candidates.clear();
        self.row_index.clear();
        self.vault_props.clear();
        self.vault_prop_idx.clear();
        self.inline_keys.clear();
        self.errors.clear();
        if !self.this.path.is_empty() {
            self.this.backlinks = vault.backlink_sources(&self.this.path);
        }
        let (props, inline_keys) = scan_vault_catalog(vault, self.stage1.effective_source);
        for (index, (id, _)) in props.iter().enumerate() {
            self.vault_prop_idx
                .insert(id.to_ascii_lowercase(), index);
        }
        self.vault_props = props;
        self.inline_keys = inline_keys;
        self.props_maybe_stale = false;
        let backlinks = if self.stage1.needs_backlinks {
            Some(vault.all_backlinks())
        } else {
            None
        };
        let candidate_paths = filter_pushdown_paths(vault, self.stage1.filter.as_ref());
        let (collected, errors) = collect_vault_rows(
            vault,
            self.stage1.effective_source,
            backlinks.as_ref(),
            candidate_paths.as_ref(),
            None,
        );
        self.errors = errors;
        let today = self.today;
        let search_active = search_tokens(self.search.as_deref()).is_some();
        for c in collected {
            let cand = evaluate_candidate(
                &self.stage1,
                &self.this,
                c.row,
                c.revision,
                c.leaf_kind,
                c.row_id,
                today,
                search_active,
            );
            self.upsert_candidate(cand);
        }
        self.last_rebuilt_count = self.candidates.len();
        self.stage3_dirty = true;
    }

    /// Delta-sync against `vault` keyed on per-note revisions (ADR-0140
    /// §15): a candidate whose note revision is unchanged is never
    /// re-decoded. Link-only changes refresh just the candidates whose
    /// backlink set actually changed, in place, without re-decoding any
    /// row — the old rebuild-all-rows-on-links-changed branch is deleted.
    fn sync_changed_candidates(
        &mut self,
        vault: &Vault,
        new_rev: basalt_vault::VaultGraphRevision,
        reevaluate_existing: bool,
    ) {
        if self.stage1.effective_source == BaseSource::Tasks {
            self.sync_task_candidates(vault, new_rev, reevaluate_existing);
            return;
        }
        let today = self.today;
        let search_active = search_tokens(self.search.as_deref()).is_some();
        let candidate_paths = filter_pushdown_paths(vault, self.stage1.filter.as_ref());
        let links_changed = self.stage1.needs_backlinks
            && new_rev.link_revision != self.vault_revision.link_revision;
        let backlinks = if links_changed {
            Some(vault.all_backlinks())
        } else {
            None
        };
        if !self.this.path.is_empty() && new_rev.link_revision != self.vault_revision.link_revision
        {
            self.this.backlinks = vault.backlink_sources(&self.this.path);
        }

        let mut live_paths: HashSet<&str> = HashSet::with_capacity(self.candidates.len());
        let mut rebuilt = 0usize;

        for (_id, path, meta) in vault.notes() {
            if candidate_paths
                .as_ref()
                .is_some_and(|paths| !paths.contains(path))
            {
                continue;
            }
            live_paths.insert(path);
            let rev = vault.note_revision(path).unwrap_or(0);
            if let Some(&idx) = self.row_index.get(path) {
                if self.candidates[idx].revision == rev {
                    if reevaluate_existing {
                        if let Some(bl) = &backlinks {
                            self.candidates[idx].row.backlinks =
                                bl.get(path).cloned().unwrap_or_default();
                        }
                        self.reevaluate_candidate_at(idx);
                    } else if let Some(bl) = &backlinks {
                        let fresh = bl.get(path).cloned().unwrap_or_default();
                        if self.refresh_candidate_backlinks(idx, &fresh) {
                            rebuilt += 1;
                        }
                    }
                    continue;
                }
            }
            match build_page_row_full(vault, path, Some(meta)) {
                Ok(mut row) => {
                    insert_task_aggregates(&mut row, meta.tasks());
                    if let Some(bl) = &backlinks {
                        if let Some(sources) = bl.get(path) {
                            row.backlinks = sources.clone();
                        }
                    } else if self.stage1.needs_backlinks {
                        row.backlinks = vault.backlink_sources(path);
                    }
                    let cand = evaluate_candidate(
                        &self.stage1,
                        &self.this,
                        row,
                        rev,
                        meta.leaf_kind(),
                        path.to_string(),
                        today,
                        search_active,
                    );
                    self.record_props(&cand.row);
                    self.upsert_candidate(cand);
                    self.errors.retain(|existing| existing.path != path);
                    rebuilt += 1;
                }
                Err(error) => {
                    self.errors.retain(|existing| existing.path != path);
                    self.errors.push(BaseRowError {
                        path: path.to_string(),
                        message: error.to_string(),
                    });
                }
            }
        }

        for asset in vault.asset_index.iter() {
            if live_paths.contains(asset.path.as_str())
                || candidate_paths
                    .as_ref()
                    .is_some_and(|paths| !paths.contains(asset.path.as_str()))
            {
                continue;
            }
            live_paths.insert(asset.path.as_str());
            let rev = asset_revision_key(vault, asset);
            if let Some(&idx) = self.row_index.get(asset.path.as_str()) {
                if self.candidates[idx].revision == rev {
                    if reevaluate_existing {
                        if let Some(bl) = &backlinks {
                            self.candidates[idx].row.backlinks =
                                bl.get(asset.path.as_str()).cloned().unwrap_or_default();
                        }
                        self.reevaluate_candidate_at(idx);
                    } else if let Some(bl) = &backlinks {
                        let fresh = bl.get(asset.path.as_str()).cloned().unwrap_or_default();
                        if self.refresh_candidate_backlinks(idx, &fresh) {
                            rebuilt += 1;
                        }
                    }
                    continue;
                }
            }
            match build_page_row_full(vault, &asset.path, None) {
                Ok(mut row) => {
                    if let Some(bl) = &backlinks {
                        if let Some(sources) = bl.get(asset.path.as_str()) {
                            row.backlinks = sources.clone();
                        }
                    }
                    let leaf_kind =
                        basalt_vault::classify_document(std::path::Path::new(&asset.path), None);
                    let cand = evaluate_candidate(
                        &self.stage1,
                        &self.this,
                        row,
                        rev,
                        leaf_kind,
                        asset.path.to_string(),
                        today,
                        search_active,
                    );
                    self.record_props(&cand.row);
                    self.upsert_candidate(cand);
                    self.errors.retain(|existing| existing.path != asset.path);
                    rebuilt += 1;
                }
                Err(error) => {
                    self.errors.retain(|existing| existing.path != asset.path);
                    self.errors.push(BaseRowError {
                        path: asset.path.to_string(),
                        message: error.to_string(),
                    });
                }
            }
        }

        let removed: Vec<String> = self
            .row_index
            .keys()
            .filter(|p| !live_paths.contains(p.as_str()))
            .cloned()
            .collect();
        rebuilt += self.remove_candidate_row_ids(&removed);
        if self.props_maybe_stale && candidate_paths.is_some() {
            self.refresh_vault_catalog(vault);
        }

        self.vault_revision = new_rev;
        self.last_rebuilt_count = rebuilt;
        if rebuilt > 0 || reevaluate_existing {
            self.stage3_dirty = true;
        }
    }

    /// Tasks-source delta sync (ADR-0140 §51): only notes whose per-note
    /// revision moved (or that newly carry tasks) have their task rows
    /// rebuilt; unchanged notes keep their candidates, and link-only
    /// changes refresh backlinks in place. Row materialization goes
    /// through the tables per-path collector, so only dirty paths are
    /// decoded.
    fn sync_task_candidates(
        &mut self,
        vault: &Vault,
        new_rev: basalt_vault::VaultGraphRevision,
        reevaluate_existing: bool,
    ) {
        let today = self.today;
        let search_active = search_tokens(self.search.as_deref()).is_some();
        let candidate_paths = filter_pushdown_paths(vault, self.stage1.filter.as_ref());
        let links_changed = self.stage1.needs_backlinks
            && new_rev.link_revision != self.vault_revision.link_revision;
        let backlinks = if links_changed {
            Some(vault.all_backlinks())
        } else {
            None
        };
        if !self.this.path.is_empty() && new_rev.link_revision != self.vault_revision.link_revision
        {
            self.this.backlinks = vault.backlink_sources(&self.this.path);
        }

        let mut by_path: HashMap<&str, Vec<usize>> = HashMap::with_capacity(self.candidates.len());
        for (idx, candidate) in self.candidates.iter().enumerate() {
            by_path
                .entry(candidate.row.path.as_str())
                .or_default()
                .push(idx);
        }
        let mut live_paths: HashSet<&str> = HashSet::with_capacity(vault.note_count());
        let mut dirty_paths: HashSet<&str> = HashSet::new();
        let mut unchanged_indices: Vec<(usize, &str)> = Vec::new();
        for (_id, path, meta) in vault.notes() {
            if candidate_paths
                .as_ref()
                .is_some_and(|paths| !paths.contains(path))
            {
                continue;
            }
            live_paths.insert(path);
            let rev = vault.note_revision(path).unwrap_or(0);
            match by_path.get(path) {
                Some(indices)
                    if indices
                        .iter()
                        .all(|&idx| self.candidates[idx].revision == rev) =>
                {
                    for &idx in indices {
                        unchanged_indices.push((idx, path));
                    }
                }
                Some(_) => {
                    dirty_paths.insert(path);
                }
                None => {
                    if !meta.tasks().is_empty() {
                        dirty_paths.insert(path);
                    }
                }
            }
        }
        drop(by_path);

        let mut rebuilt = 0usize;
        for &(idx, path) in &unchanged_indices {
            if reevaluate_existing {
                if let Some(bl) = &backlinks {
                    self.candidates[idx].row.backlinks =
                        bl.get(path).cloned().unwrap_or_default();
                }
                self.reevaluate_candidate_at(idx);
            } else if let Some(bl) = &backlinks {
                let fresh = bl.get(path).cloned().unwrap_or_default();
                if self.refresh_candidate_backlinks(idx, &fresh) {
                    rebuilt += 1;
                }
            }
        }

        if !dirty_paths.is_empty() {
            let mut collected = Vec::new();
            let mut errors = Vec::new();
            for &path in &dirty_paths {
                let (path_rows, path_errors) =
                    collect_task_rows_for_path(vault, path, backlinks.as_ref());
                collected.extend(path_rows);
                errors.extend(path_errors);
            }
            self.errors
                .retain(|existing| !dirty_paths.contains(existing.path.as_str()));
            self.errors.extend(errors);
            let new_ids: HashSet<String> = collected.iter().map(|c| c.row_id.clone()).collect();
            for c in collected {
                let cand = evaluate_candidate(
                    &self.stage1,
                    &self.this,
                    c.row,
                    c.revision,
                    c.leaf_kind,
                    c.row_id,
                    today,
                    search_active,
                );
                self.record_props(&cand.row);
                self.upsert_candidate(cand);
                rebuilt += 1;
            }
            let stale: Vec<String> = self
                .candidates
                .iter()
                .filter(|c| dirty_paths.contains(c.row.path.as_str()) && !new_ids.contains(&c.row_id))
                .map(|c| c.row_id.clone())
                .collect();
            rebuilt += self.remove_candidate_row_ids(&stale);
        }

        let stale: Vec<String> = self
            .candidates
            .iter()
            .filter(|c| !live_paths.contains(c.row.path.as_str()))
            .map(|c| c.row_id.clone())
            .collect();
        rebuilt += self.remove_candidate_row_ids(&stale);
        if self.props_maybe_stale && candidate_paths.is_some() {
            self.refresh_vault_catalog(vault);
        }

        self.vault_revision = new_rev;
        self.last_rebuilt_count = rebuilt;
        if rebuilt > 0 || reevaluate_existing {
            self.stage3_dirty = true;
        }
    }

    /// Re-evaluate one cached candidate from its existing row (no decode).
    fn reevaluate_candidate_at(&mut self, idx: usize) {
        let row = std::mem::take(&mut self.candidates[idx].row);
        let row_id = std::mem::take(&mut self.candidates[idx].row_id);
        let revision = self.candidates[idx].revision;
        let leaf_kind = self.candidates[idx].leaf_kind;
        let today = self.today;
        let search_active = search_tokens(self.search.as_deref()).is_some();
        self.candidates[idx] = evaluate_candidate(
            &self.stage1,
            &self.this,
            row,
            revision,
            leaf_kind,
            row_id,
            today,
            search_active,
        );
    }

    /// Replace a candidate's backlinks and re-evaluate it in place when
    /// the fresh set differs. Returns whether anything changed.
    fn refresh_candidate_backlinks(&mut self, idx: usize, fresh: &[String]) -> bool {
        if self.candidates[idx].row.backlinks.as_slice() == fresh {
            return false;
        }
        self.candidates[idx].row.backlinks = fresh.to_vec();
        self.reevaluate_candidate_at(idx);
        true
    }

    fn remove_candidate_row_ids(&mut self, row_ids: &[String]) -> usize {
        let mut removed = 0;
        for row_id in row_ids {
            if let Some(idx) = self.row_index.remove(row_id) {
                let stale = self.candidates.swap_remove(idx);
                if !stale.row.frontmatter.is_empty() {
                    self.props_maybe_stale = true;
                }
                if idx < self.candidates.len() {
                    let moved = self.candidates[idx].row_id.clone();
                    self.row_index.insert(moved, idx);
                }
                removed += 1;
            }
        }
        removed
    }

    fn upsert_candidate(&mut self, cand: SessionCandidate) {
        let row_id = cand.row_id.clone();
        if let Some(&idx) = self.row_index.get(&row_id) {
            let old = &self.candidates[idx].row;
            if old.frontmatter.iter().any(|property| {
                !cand
                    .row
                    .frontmatter
                    .iter()
                    .any(|next| next.key.eq_ignore_ascii_case(&property.key))
            }) {
                self.props_maybe_stale = true;
            }
            self.candidates[idx] = cand;
        } else {
            let idx = self.candidates.len();
            self.row_index.insert(row_id, idx);
            self.candidates.push(cand);
        }
    }

    fn record_props(&mut self, row: &PageRow) {
        for key in &row.inline_field_keys {
            self.inline_keys.insert(key.clone());
        }
        for property in &row.frontmatter {
            let kind = ColumnKind::of(&property.value);
            let lower_storage;
            let lower = if property.key.bytes().any(|byte| byte.is_ascii_uppercase()) {
                lower_storage = property.key.to_ascii_lowercase();
                lower_storage.as_str()
            } else {
                property.key.as_str()
            };
            if let Some(&idx) = self.vault_prop_idx.get(lower) {
                if self.vault_props[idx].1 == ColumnKind::Other && kind != ColumnKind::Other {
                    self.vault_props[idx].1 = kind;
                }
            } else {
                let idx = self.vault_props.len();
                self.vault_prop_idx.insert(lower.to_string(), idx);
                self.vault_props.push((property.key.clone(), kind));
            }
        }
    }

    fn refresh_vault_catalog(&mut self, vault: &Vault) {
        let (props, inline_keys) = scan_vault_catalog(vault, self.stage1.effective_source);
        self.vault_prop_idx.clear();
        for (index, (id, _)) in props.iter().enumerate() {
            self.vault_prop_idx
                .insert(id.to_ascii_lowercase(), index);
        }
        self.vault_props = props;
        self.inline_keys = inline_keys;
        self.props_maybe_stale = false;
    }

    /// Drop discovered properties no current candidate carries anymore: a
    /// delta-rebuilt session must derive the same column set a fresh session
    /// would, so a cleared inline field cannot linger as a `Null` column.
    fn prune_discovered_props(&mut self) {
        let mut live = vec![false; self.vault_props.len()];
        for candidate in &self.candidates {
            for property in &candidate.row.frontmatter {
                if let Some(idx) = lookup_prop_index(&self.vault_prop_idx, &property.key) {
                    live[idx] = true;
                }
            }
        }
        let old_props = std::mem::take(&mut self.vault_props);
        let mut kept = Vec::new();
        let mut next_idx = HashMap::new();
        for (index, (id, kind)) in old_props.into_iter().enumerate() {
            if live.get(index).copied().unwrap_or(false) {
                let lower = id.to_ascii_lowercase();
                next_idx.insert(lower, kept.len());
                kept.push((id, kind));
            }
        }
        self.vault_props = kept;
        self.vault_prop_idx = next_idx;
    }

    fn run_stage3(&mut self) -> Result<(), BaseError> {
        if self.props_maybe_stale {
            self.prune_discovered_props();
            self.props_maybe_stale = false;
        }
        let view = select_view(&self.stage1.config, self.requested_view.as_deref())?;
        let tokens = search_tokens(self.search.as_deref());
        if tokens.is_some() {
            let formula_names = &self.stage1.formula_names;
            for cand in &mut self.candidates {
                if cand.passes_filter && cand.search_values.is_empty() {
                    cand.search_values =
                        searchable_values(&cand.row, &cand.formula_scope, formula_names);
                }
            }
        }
        let mut matched_indices: Vec<usize> = self
            .candidates
            .iter()
            .enumerate()
            .filter(|(_, cand)| {
                if !cand.passes_filter {
                    return false;
                }
                if let Some(tokens) = &tokens {
                    tokens
                        .iter()
                        .all(|token| cand.search_values.iter().any(|v| v.contains(token)))
                } else {
                    true
                }
            })
            .map(|(idx, _)| idx)
            .collect();

        let sort_specs = &self.stage1.sort;
        let candidates = &self.candidates;
        matched_indices.sort_by(|&a, &b| {
            let left = &candidates[a];
            let right = &candidates[b];
            for (index, (_, _, asc)) in sort_specs.iter().enumerate() {
                let ord = compare_values(
                    &left.sort_keys[index],
                    &right.sort_keys[index],
                    *asc,
                );
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            left.row_id.cmp(&right.row_id)
        });

        self.total_matched = matched_indices.len();
        let available = if view.limit > 0 {
            self.total_matched.min(view.limit)
        } else {
            self.total_matched
        };
        matched_indices.truncate(available);
        self.limited_indices = matched_indices;

        let (columns, properties) = derive_columns(
            &self.stage1.config,
            view,
            &self.stage1.formulas,
            &self.vault_props,
            &self.inline_keys,
        );

        let (groups, grouped_rel, summaries) =
            if view.group_by.is_some() || !view.summaries.is_empty() {
                let limited_refs: Vec<(&PageRow, &basalt_tables::Scope)> = self
                    .limited_indices
                    .iter()
                    .map(|&idx| {
                        let cand = &self.candidates[idx];
                        (&cand.row, &cand.formula_scope)
                    })
                    .collect();
                let (groups, grouped_rel) = if view.group_by.is_some() {
                    group_limited(view, &limited_refs, &self.this, self.today)?
                } else {
                    (
                        Vec::new(),
                        (0..self.limited_indices.len())
                            .map(|index| (String::new(), index))
                            .collect(),
                    )
                };
                let summaries = if view.summaries.is_empty() {
                    BTreeMap::new()
                } else {
                    crate::summaries::compute_summaries_rows(
                        &self.stage1.config,
                        &view.summaries,
                        &columns,
                        &limited_refs,
                        &self.this,
                        self.today,
                    )?
                };
                (groups, grouped_rel, summaries)
            } else {
                (
                    Vec::new(),
                    (0..self.limited_indices.len())
                        .map(|index| (String::new(), index))
                        .collect(),
                    BTreeMap::new(),
                )
            };
        self.groups = groups;
        self.grouped = grouped_rel
            .into_iter()
            .map(|(gid, rel_idx)| (gid, self.limited_indices[rel_idx]))
            .collect();
        self.summaries = summaries;
        self.columns = columns;
        self.properties = properties;
        self.stage3_dirty = false;
        Ok(())
    }
}

fn compile_stage1(source: &str, view_name: Option<&str>) -> Result<CompiledStage1, BaseError> {
    let config = BaseConfig::parse(source)?;
    let formulas = FormulaSet::compile(config.formulas())?;
    let view = select_view(&config, view_name)?;
    if !is_supported_view_type(&view.view_type) {
        return Err(BaseError::UnsupportedViewType(
            view.name.clone(),
            view.view_type.clone(),
        ));
    }
    let needs_backlinks = view_references_backlinks(&config, view);
    let filter = lower_view_filter(&config, view)?;
    let filter_needs_formulas = filter.as_ref().is_some_and(expr_references_formula);
    let specs = effective_sort_specs(view);
    let sort = if specs.is_empty() {
        vec![(
            "file.name".to_string(),
            lower_expression("file.name")?,
            true,
        )]
    } else {
        specs
            .iter()
            .map(|entry| {
                let asc = matches!(entry.direction, SortDirection::Asc);
                Ok((
                    entry.property.clone(),
                    lower_expression(&entry.property)?,
                    asc,
                ))
            })
            .collect::<Result<Vec<_>, BaseError>>()?
    };
    let effective_source = config.effective_source(view);
    let formula_names = formulas.names().map(str::to_string).collect();
    Ok(CompiledStage1 {
        config,
        effective_source,
        formulas,
        formula_names,
        needs_backlinks,
        filter,
        filter_needs_formulas,
        sort,
    })
}

fn evaluate_candidate(
    stage1: &CompiledStage1,
    this: &PageRow,
    row: PageRow,
    revision: u64,
    leaf_kind: Option<basalt_types::DocumentKind>,
    row_id: String,
    today: NaiveDate,
    search_active: bool,
) -> SessionCandidate {
    let ctx = EvalCtx::page_with_this_at(&row, this, today);
    let mut scope = None;
    if let Some(expr) = &stage1.filter {
        if stage1.filter_needs_formulas {
            let computed = stage1.formulas.scope(&ctx);
            if !eval_with_scope(expr, &ctx, &computed).truthy() {
                return SessionCandidate {
                    row,
                    row_id,
                    revision,
                    leaf_kind,
                    passes_filter: false,
                    formula_scope: basalt_tables::Scope::default(),
                    sort_keys: Vec::new(),
                    search_values: Vec::new(),
                };
            }
            scope = Some(computed);
        } else if !eval_with_scope(expr, &ctx, &basalt_tables::Scope::default()).truthy() {
            return SessionCandidate {
                row,
                row_id,
                revision,
                leaf_kind,
                passes_filter: false,
                formula_scope: basalt_tables::Scope::default(),
                sort_keys: Vec::new(),
                search_values: Vec::new(),
            };
        }
    }
    let scope = scope.unwrap_or_else(|| stage1.formulas.scope(&ctx));
    let sort_keys = stage1
        .sort
        .iter()
        .map(|(_, expr, _)| eval_with_scope(expr, &ctx, &scope))
        .collect();
    let search_values = if search_active {
        searchable_values(&row, &scope, &stage1.formula_names)
    } else {
        Vec::new()
    };
    SessionCandidate {
        row,
        row_id,
        revision,
        leaf_kind,
        passes_filter: true,
        formula_scope: scope,
        sort_keys,
        search_values,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::asset::{AssetInfo, FileType};

    const SOURCE: &str = "views:\n  - name: Table\n    type: table\n";

    #[test]
    fn tasks_source_yields_one_row_per_task() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] One\n- [x] Two\n");
        vault.add_note("b.md", "prose\n");
        let source = "source: tasks\nviews:\n  - name: T\n    type: table\n";

        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        let ids: Vec<&str> = result
            .rows
            .iter()
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        assert_eq!(ids, ["a.md#1", "a.md#2"]);
        assert_eq!(result.source, BaseSource::Tasks);

        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let window = session.window(0, 50).unwrap();
        let session_ids: Vec<&str> = window
            .rows
            .iter()
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        assert_eq!(session_ids, ["a.md#1", "a.md#2"]);
        assert_eq!(window.source, BaseSource::Tasks);

        let files = run_base(&vault, SOURCE, None, None, 0, 50).unwrap();
        assert_eq!(files.source, BaseSource::Files);
    }

    #[test]
    fn legacy_manual_sort_is_ignored_and_manual_order_preserved_in_view_data() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] One\n- [x] Two\n");
        vault.add_note("b.md", "- [ ] Three\n");
        let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    sort:\n      - property: manual\n        direction: ASC\n    manualOrder:\n      - a.md#2\n      - a.md#1\n";

        // The legacy `manual` sort entry and `manualOrder` no longer affect
        // ordering: rows fall back to the `file.name ASC` default (row-id
        // tie-break within one note), while the persisted `manualOrder`
        // data-bag key round-trips verbatim for an explicit save.
        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        let ids: Vec<&str> = result
            .rows
            .iter()
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        assert_eq!(ids, ["a.md#1", "a.md#2", "b.md#1"]);
        assert!(result.view_state.sort.is_empty());
        let preserved: Vec<&str> = result
            .view_data
            .get("manualOrder")
            .and_then(|value| value.as_sequence())
            .map(|items| items.iter().filter_map(|item| item.as_str()).collect())
            .unwrap_or_default();
        assert_eq!(preserved, ["a.md#2", "a.md#1"]);

        // The cached session window applies the same fallback ordering.
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let window = session.window(0, 50).unwrap();
        let session_ids: Vec<&str> = window
            .rows
            .iter()
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        assert_eq!(session_ids, ["a.md#1", "a.md#2", "b.md#1"]);
        assert_eq!(window.view_state.sort[0].property, "file.name");
    }

    #[test]
    fn legacy_child_name_manual_order_is_not_migrated_or_applied() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    sort:\n      - property: manual\n        direction: ASC\n    manualOrder:\n      - beta.md\n      - alpha.md\n";

        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        let paths: Vec<&str> = result.rows.iter().map(|row| row.path.as_str()).collect();
        assert_eq!(
            paths,
            ["notes/alpha.md", "notes/beta.md", "assets/photo.png"]
        );
        // No migration: the persisted child names surface unchanged.
        let preserved: Vec<&str> = result
            .view_data
            .get("manualOrder")
            .and_then(|value| value.as_sequence())
            .map(|items| items.iter().filter_map(|item| item.as_str()).collect())
            .unwrap_or_default();
        assert_eq!(preserved, ["beta.md", "alpha.md"]);
    }

    #[test]
    fn file_rows_carry_derived_task_aggregates() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [x] One\n- [ ] Two\n- [/] Three\n");
        vault.add_note("b.md", "---\ntasks.total: 99\n---\n- [ ] Solo\n");
        vault.add_note("c.md", "no tasks here\n");

        let source = "views:\n  - name: T\n    type: table\n    order:\n      - tasks.total\n      - tasks.done\n      - tasks.open\n";
        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        let by_path: std::collections::HashMap<&str, &BaseRow> = result
            .rows
            .iter()
            .map(|row| (row.path.as_str(), row))
            .collect();

        let number = |row: &BaseRow, key: &str| match row.cells.get(key) {
            Some(TypedValue::Number { value }) => *value,
            other => panic!("expected numeric {key}, got {other:?}"),
        };
        let a = by_path["a.md"];
        assert_eq!(number(a, "tasks.total"), 3.0);
        assert_eq!(number(a, "tasks.done"), 1.0);
        assert_eq!(number(a, "tasks.open"), 2.0);

        // Real frontmatter wins on collision; derived counts still fill the rest.
        let b = by_path["b.md"];
        assert_eq!(number(b, "tasks.total"), 99.0);
        assert_eq!(number(b, "tasks.done"), 0.0);
        assert_eq!(number(b, "tasks.open"), 1.0);

        let c = by_path["c.md"];
        assert_eq!(number(c, "tasks.total"), 0.0);
        assert_eq!(number(c, "tasks.done"), 0.0);
        assert_eq!(number(c, "tasks.open"), 0.0);

        assert!(result.properties.iter().any(|p| p.id == "tasks.total"));
        assert!(result.properties.iter().any(|p| p.id == "tasks.done"));
        assert!(result.properties.iter().any(|p| p.id == "tasks.open"));
    }

    #[test]
    fn tasks_source_without_order_resolves_task_default_columns() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] Write spec 📅 2026-12-11\n- [x] Ship it\n");
        vault.add_note("b.md", "- [/] Review\n");

        // No `order:` at all (the UI-created-then-flipped shape).
        let source = "source: tasks\nviews:\n  - name: T\n    type: table\n";
        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        let column_ids: Vec<&str> = result.columns.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(column_ids, crate::catalog::default_order(BaseSource::Tasks));
        assert_eq!(result.identity_property, "description");
        assert_eq!(result.rows.len(), 3);
        // Task text actually reaches the client in the identity column.
        let first = &result.rows[0].cells["description"];
        assert!(matches!(first, TypedValue::Text { .. }));
        // The catalog offers conditional fields even with sparse data.
        assert!(result.properties.iter().any(|p| p.id == "due"));
        assert!(result.properties.iter().any(|p| p.id == "completed"));
        assert!(result.properties.iter().any(|p| p.id == "line"));

        // Session path resolves identically.
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let window = session.window(0, 50).unwrap();
        let ids: Vec<&str> = window.columns.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, crate::catalog::default_order(BaseSource::Tasks));
        assert_eq!(window.identity_property, "description");
    }

    #[test]
    fn session_delta_keeps_task_aggregates() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [x] One\n- [ ] Two\n");
        let source = "views:\n  - name: T\n    type: table\n    order:\n      - tasks.total\n      - tasks.done\n      - tasks.open\n";
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();

        let number = |row: &BaseRow, key: &str| match row.cells.get(key) {
            Some(TypedValue::Number { value }) => *value,
            other => panic!("expected numeric {key}, got {other:?}"),
        };
        let first = session.window(0, 50).unwrap();
        assert_eq!(number(&first.rows[0], "tasks.total"), 2.0);
        assert_eq!(number(&first.rows[0], "tasks.done"), 1.0);

        vault.add_note("a.md", "- [x] One\n- [x] Two\n- [ ] Three\n");
        session.apply_file_delta(&vault, "a.md").unwrap();

        let second = session.window(0, 50).unwrap();
        assert_eq!(number(&second.rows[0], "tasks.total"), 3.0);
        assert_eq!(number(&second.rows[0], "tasks.done"), 2.0);
        assert_eq!(number(&second.rows[0], "tasks.open"), 1.0);
    }

    #[test]
    fn task_file_delta_adds_updates_empties_and_deletes_against_a_fresh_query() {
        let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    order: [file.name, description, status]\n    sort:\n      - property: description\n        direction: ASC\n    groupBy:\n      property: status\n      direction: ASC\n";
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] A1\n- [ ] A2\n");
        vault.add_note("b.md", "- [x] B1\n");
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();

        let snapshot = |result: &BaseResult| {
            let rows: Vec<_> = result
                .rows
                .iter()
                .map(|row| {
                    (
                        row.row_id.clone(),
                        row.line_description.clone(),
                        row.group.clone(),
                        row.cells.clone(),
                    )
                })
                .collect();
            let groups: Vec<_> = result
                .groups
                .iter()
                .map(|group| (group.label.clone(), group.count))
                .collect();
            (rows, groups, result.total)
        };
        let assert_parity = |session: &mut BaseQuerySession, vault: &Vault, label: &str| {
            let fresh = run_base(vault, source, None, None, 0, 50).unwrap();
            let window = session.window(0, 50).unwrap();
            assert_eq!(
                snapshot(&window),
                snapshot(&fresh),
                "parity drift at {label}"
            );
        };

        assert_parity(&mut session, &vault, "initial");

        // Add: a new note with two tasks appears without touching the rest.
        vault.add_note("c.md", "- [ ] C1\n- [x] C2\n");
        session.apply_file_delta(&vault, "c.md").unwrap();
        assert_eq!(session.last_rebuilt_count(), 2);
        let ids: Vec<String> = session
            .window(0, 50)
            .unwrap()
            .rows
            .iter()
            .filter_map(|row| row.row_id.clone())
            .collect();
        assert!(ids.contains(&"c.md#1".to_string()));
        assert!(ids.contains(&"c.md#2".to_string()));
        assert_parity(&mut session, &vault, "after add");

        // Update: b.md grows from one completed task to three, replacing only
        // b.md's rows (stale b.md#1 is refreshed, new lines added).
        vault.add_note("b.md", "- [x] B1\n- [ ] B2\n- [/] B3\n");
        session.apply_file_delta(&vault, "b.md").unwrap();
        assert_eq!(session.last_rebuilt_count(), 3);
        let fresh = session.window(0, 50).unwrap();
        let b_ids: Vec<&str> = fresh
            .rows
            .iter()
            .filter(|row| row.path == "b.md")
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        assert_eq!(b_ids.len(), 3, "old b rows are replaced, not duplicated");
        assert_parity(&mut session, &vault, "after update");

        // Empty file: removing all tasks in a.md clears every a.md row.
        vault.add_note("a.md", "No tasks here anymore.\n");
        session.apply_file_delta(&vault, "a.md").unwrap();
        assert_eq!(
            session.last_rebuilt_count(),
            2,
            "two stale a.md rows removed"
        );
        assert!(
            session
                .window(0, 50)
                .unwrap()
                .rows
                .iter()
                .all(|row| row.path != "a.md"),
            "emptied note keeps no stale task rows"
        );
        assert_parity(&mut session, &vault, "after empty");

        // Delete: removing the note file removes all of its cached rows.
        vault.remove_note("c.md");
        session.apply_file_delta(&vault, "c.md").unwrap();
        assert_eq!(
            session.last_rebuilt_count(),
            2,
            "two stale c.md rows removed"
        );
        assert!(
            session
                .window(0, 50)
                .unwrap()
                .rows
                .iter()
                .all(|row| row.path != "c.md"),
            "deleted note keeps no stale task rows"
        );
        assert_parity(&mut session, &vault, "after delete");
    }

    #[test]
    fn sync_with_vault_tasks_path_uses_per_path_rows_and_matches_fresh_query() {
        let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    order: [file.name, description, status]\n    sort:\n      - property: description\n        direction: ASC\n";
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] A1\n");
        vault.add_note("b.md", "- [x] B1\n- [ ] B2\n");
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();

        vault.add_note("a.md", "- [ ] A1\n- [ ] A2\n");
        vault.add_note("c.md", "- [/] C1\n");
        session
            .sync_with_vault(&vault, source, None, None, None)
            .unwrap();

        let fresh = run_base(&vault, source, None, None, 0, 50).unwrap();
        let window = session.window(0, 50).unwrap();
        let rows = |result: &BaseResult| {
            result
                .rows
                .iter()
                .map(|row| (row.row_id.clone(), row.cells.clone()))
                .collect::<Vec<_>>()
        };
        assert_eq!(rows(&window), rows(&fresh));
        assert_eq!(window.total, fresh.total);
    }

    #[test]
    fn sync_with_vault_rebuilds_candidates_when_source_switches_files_tasks_files() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] Task one\n- [x] Task two\n");
        vault.add_note("b.md", "Just a file note with no tasks\n");

        let files_src = "views:\n  - name: V\n    type: table\n";
        let tasks_src = "views:\n  - name: V\n    type: table\n    source: tasks\n";

        let mut session = BaseQuerySession::new(&vault, files_src, None, None, None).unwrap();
        let initial = session.window(0, 50).unwrap();
        assert_eq!(initial.source, BaseSource::Files);
        assert_eq!(initial.total, 2);

        // Switch Files -> Tasks in the SAME session without touching note revisions.
        session
            .sync_with_vault(&vault, tasks_src, None, None, None)
            .unwrap();
        let as_tasks = session.window(0, 50).unwrap();
        let fresh_tasks = run_base(&vault, tasks_src, None, None, 0, 50).unwrap();
        assert_eq!(as_tasks.source, BaseSource::Tasks);
        assert_eq!(as_tasks.total, fresh_tasks.total);
        assert_eq!(as_tasks.total, 2);
        assert_eq!(
            as_tasks.columns.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(),
            vec!["description", "status", "due", "priority", "file.name"]
        );
        assert!(as_tasks.rows.iter().all(|r| r.row_id.as_deref().is_some_and(|id| id.contains('#'))));

        // Switch Tasks -> Files back in the SAME session.
        session
            .sync_with_vault(&vault, files_src, None, None, None)
            .unwrap();
        let back_files = session.window(0, 50).unwrap();
        let fresh_files = run_base(&vault, files_src, None, None, 0, 50).unwrap();
        assert_eq!(back_files.source, BaseSource::Files);
        assert_eq!(back_files.total, fresh_files.total);
        assert_eq!(back_files.total, 2);
        assert!(back_files.rows.iter().all(|r| !r.row_id.as_deref().is_some_and(|id| id.contains('#'))));
    }

    #[test]
    fn task_rows_stamp_line_description_without_description_column() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] One\n");
        let source =
            "source: tasks\nviews:\n  - name: T\n    type: table\n    order:\n      - status\n";

        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        assert_eq!(result.rows[0].line_description.as_deref(), Some("One"));
        assert!(!result.rows[0].cells.contains_key("description"));
    }

    fn vault() -> Vault {
        let mut vault = Vault::new();
        vault.add_note(
            "notes/alpha.md",
            "---\nstatus: done\nrating: 3\n---\n# Alpha",
        );
        vault.add_note(
            "notes/beta.md",
            "---\nstatus: todo\ntags: [work]\n---\n# Beta",
        );
        vault.upsert_asset(AssetInfo {
            path: "assets/photo.png".into(),
            file_type: FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 10,
            content_hash: None,
            width: None,
            height: None,
            embeds_by: Vec::new().into(),
            linked_by: Vec::new().into(),
        });
        vault
    }

    #[test]
    fn all_files_are_rows_and_file_ext_excludes_assets() {
        let vault = vault();
        let all = run_base(&vault, SOURCE, None, None, 0, 500).unwrap();
        assert_eq!(all.total, 3, "notes and assets are all rows");

        let with_filter =
            "views:\n  - name: Table\n    type: table\n    filters: 'file.ext == \"md\"'\n";
        let filtered = run_base(&vault, with_filter, None, None, 0, 500).unwrap();
        assert_eq!(filtered.total, 2);
        assert!(filtered.rows.iter().all(|row| row.path.ends_with(".md")));
    }

    #[test]
    fn default_sort_is_file_name_ascending() {
        let vault = vault();
        let result = run_base(&vault, SOURCE, None, None, 0, 500).unwrap();
        let paths: Vec<_> = result.rows.iter().map(|row| row.path.as_str()).collect();
        assert_eq!(
            paths,
            ["notes/alpha.md", "notes/beta.md", "assets/photo.png"]
        );
    }

    #[test]
    fn paging_reports_honest_pre_limit_total() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    limit: 2\n";
        let first = run_base(&vault, source, None, None, 0, 1).unwrap();
        assert_eq!(first.total, 3);
        assert_eq!(first.available, 2);
        assert_eq!(first.shown, 1);
        assert!(first.truncated);
        assert!(first.has_more);

        let last = run_base(&vault, source, None, None, 1, 1).unwrap();
        assert_eq!(last.shown, 1);
        assert!(!last.has_more);
    }

    #[test]
    fn search_finds_rows_outside_the_current_page() {
        let vault = vault();
        let result = run_base_with_search(&vault, SOURCE, None, None, 0, 1, Some("beta")).unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.shown, 1);
        assert_eq!(result.rows[0].path, "notes/beta.md");
        assert!(!result.has_more);
    }

    #[test]
    fn search_tokens_cannot_span_property_boundaries() {
        let vault = vault();
        let joined =
            run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("done5")).unwrap();
        assert_eq!(joined.total, 0);
        let single = run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("done")).unwrap();
        assert_eq!(single.total, 1);
    }

    #[test]
    fn search_folds_accents() {
        let mut vault = vault();
        vault.add_note("notes/cafe.md", "---\ntitle: café\n---\nCafé notes");
        let result = run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("cafe")).unwrap();
        assert!(result.rows.iter().any(|row| row.path == "notes/cafe.md"));
    }

    #[test]
    fn page_size_is_capped() {
        let vault = vault();
        let result = run_base(&vault, SOURCE, None, None, 0, 10_000).unwrap();
        assert_eq!(result.page_size, MAX_PAGE_LIMIT);
    }

    #[test]
    fn backlinks_embeds_and_file_object_are_queryable() {
        let mut vault = Vault::new();
        vault.add_note("notes/target.md", "---\nstatus: done\n---\n# Target");
        vault.add_note(
            "notes/source.md",
            "# Source\n\nLinks [[target]] and embeds ![[image.png]].",
        );
        let source = |filter: &str| {
            format!(
                "views:\n  - name: Table\n    type: table\n    filters: '{}'\n",
                filter
            )
        };

        let backlinks = run_base(&vault, &source("file.backlinks"), None, None, 0, 500).unwrap();
        assert!(
            backlinks
                .rows
                .iter()
                .any(|row| row.path == "notes/target.md"),
            "target has a backlink from source"
        );

        let embeds = run_base(&vault, &source("file.embeds"), None, None, 0, 500).unwrap();
        assert!(
            embeds.rows.iter().any(|row| row.path == "notes/source.md"),
            "source embeds image.png"
        );

        let file_object = run_base(
            &vault,
            &source("file.file.name == \"target\""),
            None,
            None,
            0,
            500,
        )
        .unwrap();
        assert_eq!(file_object.rows.len(), 1);
        assert_eq!(file_object.rows[0].path, "notes/target.md");
    }

    #[test]
    fn file_properties_are_selectable_columns() {
        let mut vault = Vault::new();
        vault.add_note("notes/a.md", "---\nstatus: done\n---\n# A");
        vault.set_ctime("notes/a.md", 1_700_000_000);
        let source =
            "views:\n  - name: Table\n    type: table\n    order: [file.name, file.ctime, file]\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        assert!(result.properties.iter().any(|p| p.id == "file.ctime"));
        let column = result
            .columns
            .iter()
            .find(|column| column.id == "file.ctime");
        assert!(column.is_some(), "file.ctime must be addable as a column");
        assert!(
            result.rows[0]
                .cells
                .get("file.ctime")
                .is_some_and(|value| !matches!(value, TypedValue::Null)),
            "file.ctime must carry the file's creation time, got {:?}",
            result.rows[0].cells
        );
        // Stored `file` (Obsidian's short spelling) resolves to the catalog's
        // `file.file` column instead of being silently dropped.
        assert!(
            result.columns.iter().any(|column| column.id == "file.file"),
            "stored file alias must resolve to the File column: {:?}",
            result.columns.iter().map(|c| &c.id).collect::<Vec<_>>()
        );
        assert!(
            matches!(result.rows[0].cells.get("file.file"), Some(TypedValue::Link { .. })),
            "file.file must carry the file link, got {:?}",
            result.rows[0].cells
        );
    }

    #[test]
    fn space_separated_datetime_frontmatter_reaches_cells() {
        let mut vault = Vault::new();
        vault.add_note(
            "notes/a.md",
            "---\ntitle: A\ncreated_at: 2026-05-15 15:24\nlast_updated_at: 2026-05-15T03:24:34+05:30\n---\n# A",
        );
        let source = "views:\n  - name: Table\n    type: table\n    order: [file.name, created_at, last_updated_at]\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        let cells = &result.rows[0].cells;
        assert!(
            cells
                .get("created_at")
                .is_some_and(|v| !matches!(v, TypedValue::Null)),
            "created_at must not be empty, got {cells:?}"
        );
    }

    #[test]
    fn view_summaries_are_computed() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    order: [file.name, rating]\n    summaries:\n      rating: Average\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        assert_eq!(
            result.summaries.get("rating"),
            Some(&TypedValue::Number { value: 3.0 })
        );
    }

    #[test]
    fn non_table_views_return_rows_and_grouping() {
        let vault = vault();
        for view_type in ["cards", "list"] {
            let source = format!(
                "views:\n  - name: V\n    type: {view_type}\n    order: [file.name, status]\n"
            );
            let result = run_base(&vault, &source, None, None, 0, 500).unwrap();
            assert_eq!(result.view_type, view_type);
            assert_eq!(result.rows.len(), 3);
        }

        let source = "views:\n  - name: Board\n    type: kanban\n    groupBy:\n      property: status\n      direction: ASC\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        assert_eq!(result.view_type, "kanban");
        assert_eq!(result.groups.len(), 3, "done, todo, and the no-value group");
        assert!(result.rows.iter().all(|row| row.group.is_some()));
    }

    #[test]
    fn contains_follows_bases_type_semantics() {
        let mut vault = vault();
        vault.add_note(
            "notes/work.md",
            "---\ntags: [work]\ntitle: Workflow\n---\n# Work",
        );
        vault.add_note(
            "notes/network.md",
            "---\ntags: [network]\ntitle: NET\n---\n# Network",
        );
        let source = |filter: &str| {
            format!(
                "views:\n  - name: Table\n    type: table\n    filters: '{}'\n",
                filter
            )
        };

        let tags = run_base(
            &vault,
            &source("tags.contains(\"work\")"),
            None,
            None,
            0,
            500,
        )
        .unwrap();
        let paths: Vec<_> = tags.rows.iter().map(|row| row.path.as_str()).collect();
        assert!(paths.contains(&"notes/work.md"));
        assert!(
            !paths.contains(&"notes/network.md"),
            "tag matching honors the / boundary"
        );

        let text = run_base(
            &vault,
            &source("title.contains(\"flow\")"),
            None,
            None,
            0,
            500,
        )
        .unwrap();
        assert_eq!(text.total, 1, "text contains is case-insensitive");

        let empty = run_base(&vault, &source("title.contains(\"\")"), None, None, 0, 500).unwrap();
        assert_eq!(empty.total, 0, "an empty needle matches nothing");
    }

    #[test]
    fn formula_catalog_functions_work() {
        let vault = vault();
        let source = "formulas:\n  f: if(rating >= 3, \"high\", \"low\")\n  t: rating.toFixed(2)\n  e: escapeHTML(\"<b>\")\n  z: isEmpty(rating)\nviews:\n  - name: Table\n    type: table\n    order: [file.name, formula.f, formula.t, formula.e, formula.z]\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        let alpha = result
            .rows
            .iter()
            .find(|row| row.path == "notes/alpha.md")
            .unwrap();
        assert_eq!(
            alpha.cells.get("formula.f"),
            Some(&TypedValue::Text {
                value: "high".into()
            })
        );
        assert_eq!(
            alpha.cells.get("formula.t"),
            Some(&TypedValue::Text {
                value: "3.00".into()
            })
        );
        assert_eq!(
            alpha.cells.get("formula.e"),
            Some(&TypedValue::Text {
                value: "&lt;b&gt;".into()
            })
        );
        assert_eq!(
            alpha.cells.get("formula.z"),
            Some(&TypedValue::Checkbox { value: false })
        );
        let beta = result
            .rows
            .iter()
            .find(|row| row.path == "notes/beta.md")
            .unwrap();
        assert_eq!(
            beta.cells.get("formula.z"),
            Some(&TypedValue::Checkbox { value: true })
        );
    }

    #[test]
    fn has_link_filter_matches_outgoing_links() {
        let mut vault = vault();
        vault.add_note(
            "notes/linked.md",
            "---\nstatus: done\n---\n# Linked\n\nSee [[Textbook]] and [[notes/other|Other]].",
        );
        let source =
            "views:\n  - name: Table\n    type: table\n    filters: 'file.hasLink(\"Textbook\")'\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        assert_eq!(
            result.total,
            1,
            "{:?}",
            result.rows.iter().map(|r| &r.path).collect::<Vec<_>>()
        );
        assert_eq!(result.rows[0].path, "notes/linked.md");
    }

    #[test]
    fn canonical_filter_shape_with_has_link_runs() {
        let mut vault = vault();
        vault.add_note(
            "notes/book.md",
            "---\ntags: [book]\n---\n# Book\n\nSee [[Textbook]].",
        );
        let source = "views:\n  - name: Table\n    type: table\n    filters:\n      or:\n        - file.hasTag(\"tag\")\n        - and:\n            - file.hasTag(\"book\")\n            - file.hasLink(\"Textbook\")\n        - not:\n            - file.hasTag(\"book\")\n            - file.inFolder(\"Required Reading\")\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        // The canonical tree lowers and runs; the `and(hasTag, hasLink)` branch
        // admits the book note (the NOR branch admits the other rows).
        assert!(
            result.rows.iter().any(|row| row.path == "notes/book.md"),
            "{:?}",
            result.rows.iter().map(|row| &row.path).collect::<Vec<_>>()
        );
    }

    #[test]
    fn this_resolves_to_the_base_file() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    filters: 'this.file.name == \"index\"'\n";
        let result = run_base(&vault, source, None, Some("index.base"), 0, 500).unwrap();
        assert_eq!(result.total, 3);
    }

    #[test]
    fn unknown_views_and_non_table_views_error() {
        let vault = vault();
        assert!(run_base(&vault, SOURCE, Some("Missing"), None, 0, 10).is_err());
        // Non-table views now run (cards/list/kanban); only genuinely unknown
        // types are rejected.
        let source = "views:\n  - name: Board\n    type: cards\n";
        assert_eq!(
            run_base(&vault, source, None, None, 0, 10)
                .unwrap()
                .view_type,
            "cards"
        );
        let unknown = "views:\n  - name: Board\n    type: scatter\n";
        assert!(run_base(&vault, unknown, None, None, 0, 10).is_err());
    }

    #[test]
    fn formula_columns_are_evaluated_per_row() {
        let vault = vault();
        let source = "formulas:\n  score: rating * 2\nviews:\n  - name: Table\n    type: table\n    order: [file.name, formula.score]\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        let ids: Vec<_> = result.columns.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(
            ids,
            ["file.name", "formula.score"],
            "view order is authoritative"
        );
        let column = result
            .columns
            .iter()
            .find(|c| c.id == "formula.score")
            .expect("formula column");
        assert_eq!(column.name, "score");
        let alpha = result
            .rows
            .iter()
            .find(|row| row.path == "notes/alpha.md")
            .unwrap();
        assert_eq!(
            alpha.cells.get("formula.score"),
            Some(&TypedValue::Number { value: 6.0 })
        );
        let beta = result
            .rows
            .iter()
            .find(|row| row.path == "notes/beta.md")
            .unwrap();
        assert_eq!(beta.cells.get("formula.score"), Some(&TypedValue::Null));
    }

    #[test]
    fn formulas_work_in_filters_sorts_and_grouping() {
        let vault = vault();
        let source = "formulas:\n  doubled: rating * 2\nviews:\n  - name: Table\n    type: table\n    filters: 'formula.doubled >= 6'\n    sort:\n      - property: formula.doubled\n        direction: DESC\n    groupBy:\n      property: formula.doubled\n      direction: DESC\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        assert_eq!(result.total, 1, "only alpha has rating 3 → doubled 6");
        assert_eq!(result.rows[0].path, "notes/alpha.md");
        assert_eq!(result.groups.len(), 1);
        assert_eq!(result.groups[0].label, "6");
    }

    #[test]
    fn chained_methods_and_formula_references_evaluate() {
        let vault = vault();
        let source = "formulas:\n  base: rating * 2\n  label: if(formula.base > 4, \"high\", \"low\")\n  fixed: formula.base.toFixed(1)\nviews:\n  - name: Table\n    type: table\n    order: [file.name, formula.label, formula.fixed]\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        let alpha = result
            .rows
            .iter()
            .find(|row| row.path == "notes/alpha.md")
            .unwrap();
        assert_eq!(
            alpha.cells.get("formula.label"),
            Some(&TypedValue::Text {
                value: "high".into()
            })
        );
        assert_eq!(
            alpha.cells.get("formula.fixed"),
            Some(&TypedValue::Text {
                value: "6.0".into()
            })
        );
    }

    #[test]
    fn circular_formulas_fail_loudly() {
        let vault = vault();
        let source = "formulas:\n  a: formula.b + 1\n  b: formula.a + 2\nviews:\n  - name: Table\n    type: table\n";
        assert!(run_base(&vault, source, None, None, 0, 10).is_err());
    }

    #[test]
    fn group_by_returns_headers_counts_and_grouped_rows() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    groupBy:\n      property: status\n      direction: ASC\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        assert_eq!(result.groups.len(), 3, "{:?}", result.groups);
        let done = result
            .groups
            .iter()
            .find(|group| group.label == "done")
            .unwrap();
        let todo = result
            .groups
            .iter()
            .find(|group| group.label == "todo")
            .unwrap();
        assert_eq!(done.count, 1);
        assert_eq!(todo.count, 1);
        assert_eq!(result.rows.len(), 3);
        assert!(result.rows.iter().all(|row| row.group.is_some()));
        // The asset has no status: it lands in the no-value group, which sorts last.
        assert_eq!(result.groups.last().unwrap().label, "");
        assert_eq!(result.groups.last().unwrap().count, 1);
    }

    #[test]
    fn ungrouped_rows_have_no_group_id() {
        let vault = vault();
        let result = run_base(&vault, SOURCE, None, None, 0, 500).unwrap();
        assert!(result.groups.is_empty());
        assert!(result.rows.iter().all(|row| row.group.is_none()));
    }

    #[test]
    fn limit_applies_before_grouping() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    limit: 2\n    groupBy:\n      property: status\n";
        let result = run_base(&vault, source, None, None, 0, 500).unwrap();
        assert_eq!(result.total, 3, "total still counts every matching row");
        assert_eq!(result.available, 2);
        assert_eq!(
            result.groups.len(),
            2,
            "only the two limited rows are grouped"
        );
        assert!(result.groups.iter().all(|group| group.count == 1));
        assert_eq!(result.rows.len(), 2);
    }

    #[test]
    fn group_order_controls_visibility_and_order() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    groupBy:\n      property: status\n    groupOrder: [todo, done]\n";
        let ordered = run_base(&vault, source, None, None, 0, 500).unwrap();
        let labels: Vec<_> = ordered
            .groups
            .iter()
            .map(|group| group.label.as_str())
            .collect();
        assert_eq!(labels, ["todo", "done", ""]);

        let hidden = "views:\n  - name: Table\n    type: table\n    groupBy:\n      property: status\n    groupOrder: []\n";
        let result = run_base(&vault, hidden, None, None, 0, 500).unwrap();
        assert!(result.groups.is_empty());
        assert!(result.rows.is_empty());
    }

    #[test]
    fn fullname_keeps_the_extension_while_name_drops_it() {
        let vault = vault();
        let by_fullname =
            "views:\n  - name: Table\n    type: table\n    filters: 'file.fullname == \"alpha.md\"'\n";
        assert_eq!(
            run_base(&vault, by_fullname, None, None, 0, 10)
                .unwrap()
                .total,
            1
        );

        let by_name =
            "views:\n  - name: Table\n    type: table\n    filters: 'file.name == \"alpha\"'\n";
        assert_eq!(
            run_base(&vault, by_name, None, None, 0, 10).unwrap().total,
            1
        );
    }

    #[test]
    fn empty_in_folder_is_the_vault_root() {
        let vault = vault();
        let root_only =
            "views:\n  - name: Table\n    type: table\n    filters: 'file.inFolder(\"\")'\n";
        assert_eq!(
            run_base(&vault, root_only, None, None, 0, 10)
                .unwrap()
                .total,
            0,
            "every file in the fixture lives in a folder"
        );

        let notes_folder =
            "views:\n  - name: Table\n    type: table\n    filters: 'file.inFolder(\"notes\")'\n";
        assert_eq!(
            run_base(&vault, notes_folder, None, None, 0, 10)
                .unwrap()
                .total,
            2
        );
    }

    #[test]
    fn columns_follow_first_encounter_order_not_the_alphabet() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    order: [file.name, status, rating, tags]\n";
        let result = run_base(&vault, source, None, None, 0, 10).unwrap();
        let ids: Vec<_> = result.columns.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["file.name", "status", "rating", "tags"]);
    }

    #[test]
    fn all_14_file_properties_and_vault_catalog_survive_zero_match_filter() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    filters: 'status == \"does-not-exist\"'\n";
        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        assert_eq!(result.total, 0);

        for prop in [
            "file.file",
            "file.name",
            "file.basename",
            "file.fullname",
            "file.path",
            "file.folder",
            "file.ext",
            "file.ctime",
            "file.mtime",
            "file.size",
            "file.links",
            "file.backlinks",
            "file.embeds",
            "file.tags",
        ] {
            assert!(
                result.properties.iter().any(|p| p.id == prop),
                "missing built-in property {prop} in {:?}",
                result.properties.iter().map(|p| &p.id).collect::<Vec<_>>()
            );
        }
        assert!(
            result.properties.iter().any(|p| p.id == "status"),
            "vault frontmatter property `status` must remain in catalog on 0-match filter"
        );
        assert!(
            result.properties.iter().any(|p| p.id == "rating"),
            "vault frontmatter property `rating` must remain in catalog on 0-match filter"
        );
        assert_eq!(
            result
                .properties
                .iter()
                .find(|p| p.id == "rating")
                .map(|p| p.kind),
            Some(ColumnKind::Number)
        );
        assert_eq!(
            result
                .properties
                .iter()
                .find(|p| p.id == "status")
                .map(|p| p.kind),
            Some(ColumnKind::Text)
        );
    }

    #[test]
    fn lazy_backlinks_detects_references_across_stages() {
        let plain = BaseConfig::parse(
            "views:\n  - name: T\n    type: cards\n    order: [file.name, status]\n",
        )
        .unwrap();
        assert!(!view_references_backlinks(
            &plain,
            plain.views().first().unwrap()
        ));

        let in_order = BaseConfig::parse(
            "views:\n  - name: T\n    type: table\n    order: [file.name, file.backlinks]\n",
        )
        .unwrap();
        assert!(view_references_backlinks(
            &in_order,
            in_order.views().first().unwrap()
        ));

        let in_filter = BaseConfig::parse(
            "views:\n  - name: T\n    type: table\n    filters: 'file.backlinks.length > 0'\n",
        )
        .unwrap();
        assert!(view_references_backlinks(
            &in_filter,
            in_filter.views().first().unwrap()
        ));

        let in_formula = BaseConfig::parse(
            "formulas:\n  cnt: file.backlinks.length\nviews:\n  - name: T\n    type: table\n",
        )
        .unwrap();
        assert!(view_references_backlinks(
            &in_formula,
            in_formula.views().first().unwrap()
        ));

        let in_sort = BaseConfig::parse("views:\n  - name: T\n    type: table\n    sort:\n      - property: file.backlinks\n        direction: DESC\n").unwrap();
        assert!(view_references_backlinks(
            &in_sort,
            in_sort.views().first().unwrap()
        ));
    }

    #[test]
    fn query_session_serves_continuous_windows_beyond_200_rows() {
        let mut vault = Vault::new();
        vault.begin_note_batch();
        for i in 0..650 {
            vault.add_note(
                &format!("notes/n-{i:04}.md"),
                &format!("---\nidx: {i}\n---\n# Note {i}"),
            );
        }
        vault.end_note_batch();

        let source = "views:\n  - name: Cards\n    type: cards\n    order: [file.name, idx]\n";
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();

        let full = session.window(0, 650).unwrap();
        assert_eq!(full.total, 650);
        assert_eq!(full.available, 650);
        assert_eq!(full.shown, 650);
        assert_eq!(full.rows.len(), 650);
        assert!(!full.has_more);

        let mid = session.window(250, 120).unwrap();
        assert_eq!(mid.total, 650);
        assert_eq!(mid.shown, 120);
        assert_eq!(mid.offset, Some(250));
        assert_eq!(mid.rows[0].path, "notes/n-0250.md");
        assert_eq!(mid.rows[119].path, "notes/n-0369.md");
        assert!(mid.has_more);
    }

    #[test]
    fn query_session_updates_single_file_delta_and_search_incrementally() {
        let mut vault = vault();
        let source = "views:\n  - name: Cards\n    type: cards\n    order: [file.name, status]\n";
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        assert_eq!(session.last_rebuilt_count(), 3);

        // Search change only: 0 rows rebuilt.
        session
            .sync_with_vault(&vault, source, None, None, Some("done"))
            .unwrap();
        assert_eq!(session.last_rebuilt_count(), 0);
        let searched = session.window(0, 50).unwrap();
        assert_eq!(searched.total, 1);
        assert_eq!(searched.rows[0].path, "notes/alpha.md");

        // Clear search, then edit one note in Vault: only 1 row rebuilt.
        vault.add_note("notes/beta.md", "---\nstatus: done\n---\n# Beta");
        session
            .sync_with_vault(&vault, source, None, None, None)
            .unwrap();
        assert_eq!(session.last_rebuilt_count(), 1);

        session
            .sync_with_vault(&vault, source, None, None, Some("done"))
            .unwrap();
        let after_edit = session.window(0, 50).unwrap();
        assert_eq!(after_edit.total, 2);

        // Explicit 1-file delta on delete.
        vault.remove_note("notes/alpha.md");
        session.apply_file_delta(&vault, "notes/alpha.md").unwrap();
        let after_delete = session.window(0, 50).unwrap();
        assert_eq!(after_delete.total, 1);
        assert_eq!(after_delete.rows[0].path, "notes/beta.md");
    }

    #[test]
    fn query_session_window_evaluates_formulas_and_searches_them() {
        let vault = vault();
        let source = "formulas:\n  score: rating * 2\n  label: if(rating >= 3, \"high-priority\", \"low\")\nviews:\n  - name: Cards\n    type: cards\n    order: [file.name, formula.score, formula.label]\n";
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let res = session.window(0, 50).unwrap();
        let alpha = res
            .rows
            .iter()
            .find(|r| r.path == "notes/alpha.md")
            .expect("alpha row");
        assert_eq!(
            alpha.cells.get("formula.score"),
            Some(&TypedValue::Number { value: 6.0 })
        );
        assert_eq!(
            alpha.cells.get("formula.label"),
            Some(&TypedValue::Text {
                value: "high-priority".to_string().into()
            })
        );

        // Search matches computed formula output too.
        session
            .sync_with_vault(&vault, source, None, None, Some("high-priority"))
            .unwrap();
        let searched = session.window(0, 50).unwrap();
        assert_eq!(searched.total, 1);
        assert_eq!(searched.rows[0].path, "notes/alpha.md");
    }

    #[test]
    fn same_count_tag_edit_refreshes_session_row() {
        // Regression (ADR-0140 §15): the old count fingerprint hashed only
        // tag/link *counts*, so swapping #work for #play (same count, no
        // frontmatter blob change) left the session row stale forever.
        let mut vault = Vault::new();
        vault.add_note("a.md", "#work\nbody");
        vault.add_note("b.md", "#other\nbody");
        let source =
            "views:\n  - name: Table\n    type: table\n    filters: 'tags.contains(\"work\")'\n";
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        assert_eq!(session.window(0, 50).unwrap().total, 1);

        vault.add_note("a.md", "#play\nbody");
        session
            .sync_with_vault(&vault, source, None, None, None)
            .unwrap();
        assert_eq!(
            session.last_rebuilt_count(),
            1,
            "exactly the edited note rebuilds"
        );
        assert_eq!(
            session.window(0, 50).unwrap().total,
            0,
            "a.md no longer carries #work after the same-count swap"
        );
    }

    #[test]
    fn link_only_edit_delta_syncs_without_full_rebuild() {
        // Regression (ADR-0140 §15): any link_revision change used to
        // rebuild every row. Now the edited note rebuilds and only the
        // target whose backlink set changed refreshes in place.
        let mut vault = Vault::new();
        vault.add_note("target.md", "target body");
        vault.add_note("linker.md", "see [[target]]");
        vault.add_note("other.md", "prose");
        vault.add_note("third.md", "more prose");
        let source = "views:\n  - name: T\n    type: table\n    filters: 'file.backlinks'\n";
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let before = session.window(0, 50).unwrap();
        assert_eq!(before.total, 1, "only target.md has a backlink");
        assert_eq!(before.rows[0].path, "target.md");

        vault.add_note("linker.md", "no links anymore");
        session
            .sync_with_vault(&vault, source, None, None, None)
            .unwrap();
        assert_eq!(
            session.last_rebuilt_count(),
            2,
            "linker rebuild + target backlink refresh; other/third untouched"
        );
        assert_eq!(
            session.window(0, 50).unwrap().total,
            0,
            "target.md lost its only backlink"
        );
    }

    #[test]
    fn tasks_source_syncs_per_note_delta() {
        // Regression (ADR-0140 §51): the tasks source rebuilt every row on
        // any vault change. A one-note task edit now rebuilds one row.
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] One\n- [ ] Uno\n");
        vault.add_note("b.md", "- [ ] Two\n");
        vault.add_note("c.md", "prose without tasks\n");
        let source = "source: tasks\nviews:\n  - name: T\n    type: table\n";
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        assert_eq!(session.window(0, 50).unwrap().total, 3);

        vault.add_note("b.md", "- [ ] Two changed\n");
        session
            .sync_with_vault(&vault, source, None, None, None)
            .unwrap();
        assert_eq!(
            session.last_rebuilt_count(),
            1,
            "only b.md's task row rebuilds"
        );
        let after = session.window(0, 50).unwrap();
        assert_eq!(after.total, 3);
        assert!(
            after
                .rows
                .iter()
                .any(|r| r.line_description.as_deref() == Some("Two changed")),
            "edited task text must show in the window"
        );

        // Explicit 1-file delta on the tasks source is per-note too.
        vault.add_note("a.md", "- [x] One\n- [ ] Uno\n");
        session.apply_file_delta(&vault, "a.md").unwrap();
        assert_eq!(session.last_rebuilt_count(), 2, "a.md's two task rows");
        assert_eq!(session.window(0, 50).unwrap().total, 3);
    }

    #[test]
    fn files_catalog_marks_projected_inline_fields_origin_without_hiding_frontmatter_winners() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "# A\nInlineOnly:: value\nAuthor Name:: Ada\n");
        vault.add_note("b.md", "---\nrating: 10\n---\n# B\nRating:: 5\n");
        let source = "views:\n  - name: T\n    type: table\n";

        let check = |result: &BaseResult| {
            let by_id = |id: &str| {
                result
                    .properties
                    .iter()
                    .find(|property| property.id == id)
                    .unwrap_or_else(|| panic!("missing property {id}"))
            };
            let inline_only = by_id("InlineOnly");
            assert_eq!(
                inline_only.origin,
                crate::catalog::PropertyOrigin::InlineField
            );
            assert!(inline_only.editable);
            assert_eq!(
                inline_only.group,
                crate::catalog::PropertyGroup::Frontmatter
            );
            let author = by_id("Author Name");
            assert_eq!(author.origin, crate::catalog::PropertyOrigin::InlineField);
            assert!(author.editable);
            let alias = by_id("author-name");
            assert_eq!(alias.origin, crate::catalog::PropertyOrigin::InlineField);
            assert!(alias.editable);
            // The frontmatter `rating` descriptor is the visible winner on b.md;
            // its raw inline `Rating` counterpart is tracked under its own key.
            let rating = by_id("rating");
            assert_eq!(rating.origin, crate::catalog::PropertyOrigin::Frontmatter);
            assert!(rating.editable);
        };

        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        check(&result);

        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let window = session.window(0, 50).unwrap();
        check(&window);
    }

    #[test]
    fn tasks_catalog_exposes_editable_inline_task_fields_and_projection_winner() {
        let mut vault = Vault::new();
        vault.add_note(
            "notes/tasks.md",
            "---\nproject: page\ntasks.total: 99\n---\n# T\n\n- [ ] Ship 📅 2026-01-01 [due:: 2026-12-25] [project:: task] [Author Name:: Ada] [tag:: a] [tag:: b]\n",
        );
        let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    order:\n      - description\n      - project\n      - due\n      - Author Name\n      - tag\n";

        let check = |result: &BaseResult| {
            assert_eq!(result.rows.len(), 1);
            let row = &result.rows[0];
            assert_eq!(
                row.cells.get("due"),
                Some(&TypedValue::Date {
                    value: "2026-12-25".to_string().into()
                })
            );
            assert_eq!(
                row.cells.get("project"),
                Some(&TypedValue::Text {
                    value: "task".to_string().into()
                })
            );
            assert_eq!(
                row.cells.get("Author Name"),
                Some(&TypedValue::Text {
                    value: "Ada".to_string().into()
                })
            );
            assert_eq!(
                row.cells.get("tag"),
                Some(&TypedValue::List {
                    items: vec![
                        TypedValue::Text {
                            value: "a".to_string().into()
                        },
                        TypedValue::Text {
                            value: "b".to_string().into()
                        },
                    ]
                })
            );

            let by_id = |id: &str| {
                result
                    .properties
                    .iter()
                    .find(|property| property.id == id)
                    .unwrap_or_else(|| panic!("missing property {id}"))
            };
            for id in ["project", "Author Name", "tag"] {
                let descriptor = by_id(id);
                assert_eq!(
                    descriptor.origin,
                    crate::catalog::PropertyOrigin::InlineTask,
                    "{id}"
                );
                assert!(descriptor.editable, "{id}");
                assert_eq!(
                    descriptor.group,
                    crate::catalog::PropertyGroup::Task,
                    "{id}"
                );
            }
            // Signifier-derived field descriptors stay builtin; inline values
            // still win in projection and routing.
            let due = by_id("due");
            assert_eq!(due.origin, crate::catalog::PropertyOrigin::Builtin);
            assert!(due.editable);
            // Derived/internal properties remain read-only.
            assert!(!by_id("fullyCompleted").editable);
            assert!(!by_id("line").editable);
            assert!(!by_id("tasks.total").editable);
        };

        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        check(&result);

        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let window = session.window(0, 50).unwrap();
        check(&window);
    }

    #[test]
    fn descendant_tag_self_links_and_unresolved_suffix_links_work_with_pushdown() {
        let mut vault = Vault::new();
        vault.add_note(
            "both.md",
            "---\ntags:\n  - proj\n  - proj/sub\n---\n[[both]] [[missing/Target]]\n",
        );
        vault.add_note("existing/Target.md", "---\nother_prop: keep\n---\nbody\n");

        // Strict descendant tag `#proj/` must include note carrying both `#proj` and `#proj/sub`.
        let desc_source = "filters:\n  and:\n    - 'file.hasTag(\"proj/\")'\nviews:\n  - name: T\n    type: table\n";
        let desc = run_base(&vault, desc_source, None, None, 0, 50).unwrap();
        assert_eq!(desc.rows.len(), 1);
        assert_eq!(desc.rows[0].path, "both.md");

        // Self-link pushdown must preserve `both.md` linking to `[[both]]`.
        let self_link_source = "filters:\n  and:\n    - 'file.hasLink(\"both\")'\nviews:\n  - name: T\n    type: table\n";
        let self_res = run_base(&vault, self_link_source, None, None, 0, 50).unwrap();
        assert_eq!(self_res.rows.len(), 1);
        assert_eq!(self_res.rows[0].path, "both.md");

        // Unresolved suffix link `[[missing/Target]]` must still match `file.hasLink("Target")`.
        let suffix_source = "filters:\n  and:\n    - 'file.hasLink(\"Target\")'\nviews:\n  - name: T\n    type: table\n";
        let suffix_res = run_base(&vault, suffix_source, None, None, 0, 50).unwrap();
        assert_eq!(suffix_res.rows.len(), 1);
        assert_eq!(suffix_res.rows[0].path, "both.md");

        // Filtered session delta removal must preserve vault-wide properties on non-candidate notes.
        let mut session = BaseQuerySession::new(&vault, desc_source, None, None, None).unwrap();
        let before = session.window(0, 50).unwrap();
        assert!(before.properties.iter().any(|p| p.id == "other_prop"));
        vault.remove_note("both.md");
        session.apply_file_delta(&vault, "both.md").unwrap();
        let after = session.window(0, 50).unwrap();
        assert!(
            after.properties.iter().any(|p| p.id == "other_prop"),
            "vault-wide properties outside pushed-down filter must survive delta removal"
        );

        // Adding a new frontmatter property to an excluded note updates vault_props via O(1) delta.
        vault.add_note(
            "existing/Target.md",
            "---\nother_prop: keep\nnewly_added_prop: fresh\n---\nbody\n",
        );
        session
            .apply_file_delta(&vault, "existing/Target.md")
            .unwrap();
        let after_excluded = session.window(0, 50).unwrap();
        assert!(
            after_excluded
                .properties
                .iter()
                .any(|p| p.id == "newly_added_prop"),
            "excluded note delta must still expose newly added frontmatter property"
        );
    }
}
