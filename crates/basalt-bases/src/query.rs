//! Table query: build full vault rows, filter, sort, page, and project.
//!
//! Rust does all the work; the renderer receives exactly one page plus honest
//! counts. Every value/comparison/function comes from `basalt-tables` — this
//! module only orchestrates.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};

use basalt_parser::query::Expr;
use basalt_tables::{build_page_row_full, eval_with_scope, EvalCtx, PageRow, Value};
use basalt_types::TypedValue;
use basalt_vault::Vault;
use serde::Serialize;
use serde_yaml_ng::Value as YamlValue;

use crate::catalog::{build_catalog, identity_property, resolve_order, PropertyDescriptor};
use crate::columns::{BaseColumn, ColumnKind};
use crate::config::{BaseConfig, BaseSort, BaseSource, SortDirection};
use crate::filter::{lower_expression, lower_filter, FilterError};
use crate::folder_state::{
    compare_manual_keys, compare_natural_file_names, FolderBaseSort, FolderBaseState,
};
use crate::formula::{FormulaError, FormulaSet};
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
    /// Present and `true` when this row represents an immediate subfolder in a folder base.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub is_folder: Option<bool>,
    /// Immediate files and subfolders inside a folder row, excluding hidden entries and self `.base`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub child_count: Option<u32>,
    /// Up to three immediate file paths in natural display order for folder card previews.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub preview_children: Option<Vec<String>>,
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
    /// Vault-relative path to `<folderName>.base` when a folder base is backed by a `.base` file.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub backing_base_path: Option<String>,
    /// Whether folders sort before files in a folder base (defaults to `true` when omitted).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub folders_first: Option<bool>,
    /// Persisted row-key manual order (file path, or path-and-line for task rows), if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub manual_order: Option<Vec<String>>,
}

pub(crate) struct FolderCandidateSummary {
    pub child_count: u32,
    pub preview_children: Vec<String>,
}

pub(crate) struct CandidateRow {
    pub row: PageRow,
    pub row_id: String,
    pub is_folder: bool,
    pub folder_summary: Option<FolderCandidateSummary>,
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
    fingerprint: u64,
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

fn task_row_fingerprint(row: &PageRow) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    row.path.hash(&mut hasher);
    for property in &row.frontmatter {
        property.key.hash(&mut hasher);
        format!("{:?}", property.value).hash(&mut hasher);
    }
    hasher.finish()
}

fn collect_task_rows(
    vault: &Vault,
    backlinks: Option<&HashMap<String, Vec<String>>>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    let mut collected = Vec::new();
    let mut errors = Vec::new();
    let (rows, page_errors) =
        basalt_tables::build_task_rows_collecting(vault, None, None, None, true, true, None);
    for error in page_errors {
        errors.push(BaseRowError {
            path: error.path.clone(),
            message: error.to_string(),
        });
    }
    for mut row in rows {
        if let Some(backlinks) = backlinks {
            if let Some(sources) = backlinks.get(&row.path) {
                row.backlinks = sources.clone();
            }
        }
        let leaf_kind = vault.metadata(&row.path).and_then(|meta| meta.leaf_kind);
        collected.push(CollectedRow {
            row_id: task_row_id(&row),
            fingerprint: task_row_fingerprint(&row),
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

/// Materialize rows for the base source, in vault order, with backlinks
/// enriched when the caller computed the reverse-link map.
fn collect_vault_rows(
    vault: &Vault,
    source: BaseSource,
    backlinks: Option<&HashMap<String, Vec<String>>>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    if matches!(source, BaseSource::Tasks) {
        return collect_task_rows(vault, backlinks);
    }
    let mut collected = Vec::new();
    let mut errors = Vec::new();
    let mut note_paths = HashSet::new();
    for (_id, path, meta) in vault.notes() {
        note_paths.insert(path.to_string());
        let fp = note_fingerprint(vault, path, meta);
        match build_page_row_full(vault, path, Some(meta)) {
            Ok(mut row) => {
                insert_task_aggregates(&mut row, &meta.tasks);
                if let Some(bl) = backlinks {
                    if let Some(sources) = bl.get(path) {
                        row.backlinks = sources.clone();
                    }
                }
                collected.push(CollectedRow {
                    row_id: path.to_string(),
                    row,
                    fingerprint: fp,
                    leaf_kind: meta.leaf_kind,
                });
            }
            Err(error) => errors.push(BaseRowError {
                path: path.to_string(),
                message: error.to_string(),
            }),
        }
    }
    for asset in vault.asset_index.iter() {
        if note_paths.contains(&asset.path) {
            continue;
        }
        let fp = asset_fingerprint(vault, asset);
        match build_page_row_full(vault, &asset.path, None) {
            Ok(mut row) => {
                if let Some(bl) = backlinks {
                    if let Some(sources) = bl.get(&asset.path) {
                        row.backlinks = sources.clone();
                    }
                }
                let leaf_kind =
                    basalt_vault::classify_document(std::path::Path::new(&asset.path), None);
                collected.push(CollectedRow {
                    row_id: asset.path.clone(),
                    row,
                    fingerprint: fp,
                    leaf_kind,
                });
            }
            Err(error) => errors.push(BaseRowError {
                path: asset.path.clone(),
                message: error.to_string(),
            }),
        }
    }
    (collected, errors)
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

    let mut this = this_row(vault, base_path);

    // Only compute the reverse-link pass when the view/config actually references
    // `file.backlinks` or `file.file`.
    let backlinks = if needs_backlinks {
        Some(vault.all_backlinks())
    } else {
        None
    };
    let (collected, errors) = collect_vault_rows(vault, config.base_source(), backlinks.as_ref());
    let candidates: Vec<CandidateRow> = collected
        .into_iter()
        .map(|c| CandidateRow {
            row_id: c.row_id,
            row: c.row,
            is_folder: false,
            folder_summary: None,
            leaf_kind: c.leaf_kind,
        })
        .collect();
    // `all_backlinks` is keyed by indexed note paths; a `.base` is an asset,
    // so ask the vault directly using the same key normalization as `file.backlinks`.
    if !this.path.is_empty() {
        this.backlinks = vault.backlink_sources(&this.path);
    }

    let inline_keys = inline_task_keys(vault, config.base_source());
    evaluate_base(
        source,
        view_name,
        this,
        candidates,
        errors,
        page,
        page_size,
        search,
        None,
        None,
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

fn row_display_title(row: &PageRow, is_folder: bool) -> &str {
    if is_folder {
        row.file_name()
    } else {
        basalt_types::stem_of(&row.path).unwrap_or_else(|| row.name())
    }
}

fn compare_manual_rows(
    left_row: &PageRow,
    right_row: &PageRow,
    left_row_id: &str,
    right_row_id: &str,
    left_is_folder: bool,
    right_is_folder: bool,
    positions: &HashMap<&str, usize>,
) -> Ordering {
    compare_manual_keys(
        left_row_id,
        row_display_title(left_row, left_is_folder),
        left_row.file_name(),
        right_row_id,
        row_display_title(right_row, right_is_folder),
        right_row.file_name(),
        positions,
    )
    .then_with(|| left_row_id.cmp(right_row_id))
}

/// Raw persisted manual order from a view's data-bag (`manualOrder` row keys).
/// A non-string entry invalidates the whole list rather than silently dropping
/// positions the user saved.
fn view_manual_order(view: &crate::config::BaseViewConfig) -> Option<Vec<String>> {
    let value = view
        .data
        .iter()
        .find(|(key, _)| key.as_str() == Some("manualOrder"))
        .map(|(_, value)| value)?;
    let items = value.as_sequence()?;
    let mut out = Vec::with_capacity(items.len());
    for item in items {
        out.push(item.as_str()?.to_string());
    }
    Some(out)
}

/// Whether a view's own sort/manual-order settings activate manual sort:
/// a leading `manual` sort entry, or a persisted `manualOrder` with no sort.
fn view_manual_active(view: &crate::config::BaseViewConfig, has_manual_order: bool) -> bool {
    match view.sort.first() {
        Some(first) => first.property == "manual",
        None => has_manual_order,
    }
}

struct FolderOverrides {
    view_type: String,
    effective_sort_specs: Vec<BaseSort>,
    is_manual_mode: bool,
    reported_sort: Vec<BaseSort>,
    folders_first: bool,
    reported_folders_first: Option<bool>,
    manual_order: Option<Vec<String>>,
}

fn apply_folder_overrides(
    view: &crate::config::BaseViewConfig,
    folder_state: Option<&FolderBaseState>,
) -> Result<FolderOverrides, BaseError> {
    let view_type = folder_state
        .and_then(|s| s.view_type.as_ref())
        .cloned()
        .unwrap_or_else(|| view.view_type.clone());
    // The same row pipeline powers every view; the renderer dispatches on this
    // type. Obsidian's table view is the default of the supported set.
    if !is_supported_view_type(&view_type) {
        return Err(BaseError::UnsupportedViewType(view.name.clone(), view_type));
    }

    let effective_sort_specs: Vec<BaseSort> = match folder_state.and_then(|s| s.sort.as_ref()) {
        Some(entries) if !entries.is_empty() => {
            entries.iter().map(FolderBaseSort::to_base_sort).collect()
        }
        _ => view.sort.clone(),
    };
    let is_manual_mode =
        folder_state.is_some_and(|state| state.is_manual_active(&effective_sort_specs));
    let reported_sort = if is_manual_mode && effective_sort_specs.is_empty() {
        vec![BaseSort {
            property: "manual".to_string(),
            direction: SortDirection::Asc,
        }]
    } else {
        effective_sort_specs.clone()
    };
    let has_explicit_sort = !effective_sort_specs.is_empty();
    let folders_first = match folder_state {
        Some(state) => state.folders_first.unwrap_or(true),
        None => !has_explicit_sort,
    };

    Ok(FolderOverrides {
        view_type,
        effective_sort_specs,
        is_manual_mode,
        reported_sort,
        folders_first,
        reported_folders_first: folder_state.map(|s| s.folders_first.unwrap_or(true)),
        manual_order: folder_state.and_then(|s| s.manual_order.clone()),
    })
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn evaluate_base(
    source: &str,
    view_name: Option<&str>,
    this: PageRow,
    candidates: Vec<CandidateRow>,
    errors: Vec<BaseRowError>,
    page: usize,
    page_size: usize,
    search: Option<&str>,
    backing_base_path: Option<String>,
    folder_state: Option<&FolderBaseState>,
    inline_keys: &HashSet<String>,
) -> Result<BaseResult, BaseError> {
    let page_size = if page_size == 0 {
        DEFAULT_PAGE_LIMIT
    } else {
        page_size.min(MAX_PAGE_LIMIT)
    };
    let start = page.saturating_mul(page_size);
    evaluate_base_slice(
        source,
        view_name,
        this,
        candidates,
        errors,
        start,
        page_size,
        page,
        page_size,
        search,
        backing_base_path,
        folder_state,
        inline_keys,
    )
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn evaluate_base_window(
    source: &str,
    view_name: Option<&str>,
    this: PageRow,
    candidates: Vec<CandidateRow>,
    errors: Vec<BaseRowError>,
    offset: usize,
    count: usize,
    search: Option<&str>,
    backing_base_path: Option<String>,
    folder_state: Option<&FolderBaseState>,
    inline_keys: &HashSet<String>,
) -> Result<BaseResult, BaseError> {
    let effective_count = if count == 0 {
        DEFAULT_PAGE_LIMIT
    } else {
        count
    };
    let page = offset.checked_div(effective_count).unwrap_or(0);
    evaluate_base_slice(
        source,
        view_name,
        this,
        candidates,
        errors,
        offset,
        effective_count,
        page,
        effective_count,
        search,
        backing_base_path,
        folder_state,
        inline_keys,
    )
}

#[allow(clippy::too_many_arguments)]
fn evaluate_base_slice(
    source: &str,
    view_name: Option<&str>,
    this: PageRow,
    candidates: Vec<CandidateRow>,
    errors: Vec<BaseRowError>,
    start: usize,
    count: usize,
    page: usize,
    page_size: usize,
    search: Option<&str>,
    backing_base_path: Option<String>,
    folder_state: Option<&FolderBaseState>,
    inline_keys: &HashSet<String>,
) -> Result<BaseResult, BaseError> {
    let config = BaseConfig::parse(source)?;
    let formulas = FormulaSet::compile(config.formulas())?;
    let view = select_view(&config, view_name)?;
    let mut overrides = apply_folder_overrides(view, folder_state)?;

    // Effective manual order: folder persisted state wins; otherwise the
    // view's own persisted `manualOrder` row keys, migrated against the
    // current candidates so legacy child-name entries converge to row keys.
    let raw_view_manual_order = view_manual_order(view);
    let manual_order: Option<Vec<String>> = match folder_state.and_then(|s| s.manual_order.clone())
    {
        Some(order) => Some(order),
        None => raw_view_manual_order.as_ref().map(|raw| {
            let pairs: Vec<(String, String)> = candidates
                .iter()
                .map(|c| {
                    (
                        c.row_id.clone(),
                        crate::manual_order_migration::file_name_of_row_key(&c.row_id).to_string(),
                    )
                })
                .collect();
            crate::manual_order_migration::migrate_manual_order(raw, &pairs).0
        }),
    };
    let is_manual_mode = overrides.is_manual_mode
        || (folder_state.is_none()
            && manual_order.is_some()
            && view_manual_active(view, raw_view_manual_order.is_some()));
    overrides.manual_order = manual_order.clone();
    if is_manual_mode && overrides.reported_sort.is_empty() {
        overrides.reported_sort = vec![BaseSort {
            property: "manual".to_string(),
            direction: SortDirection::Asc,
        }];
    }

    // Obsidian merges global and per-view filters with AND.
    let filter = match (config.global_filters(), view.filters.as_ref()) {
        (Some(global), Some(local)) => Some(Expr::And(
            Box::new(lower_filter(global)?),
            Box::new(lower_filter(local)?),
        )),
        (Some(global), None) => Some(lower_filter(global)?),
        (None, Some(local)) => Some(lower_filter(local)?),
        (None, None) => None,
    };

    // A view with no explicit sort uses the documented `file.name ASC`.
    let has_explicit_sort = !overrides.effective_sort_specs.is_empty();
    let sort: Vec<(String, Expr, bool)> = if is_manual_mode {
        Vec::new()
    } else if !has_explicit_sort {
        vec![(
            "file.name".to_string(),
            lower_expression("file.name")?,
            true,
        )]
    } else {
        overrides
            .effective_sort_specs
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

    let mut folder_summaries: HashMap<String, Option<FolderCandidateSummary>> = HashMap::new();
    let mut leaf_kinds: HashMap<String, basalt_types::DocumentKind> = HashMap::new();
    let mut matched: Vec<(Vec<Value>, PageRow, basalt_tables::Scope, String)> = Vec::new();
    let mut vault_props: Vec<(String, ColumnKind)> = Vec::new();
    let mut vault_prop_idx: HashMap<String, usize> = HashMap::new();
    for candidate in candidates {
        for property in &candidate.row.frontmatter {
            let lower = property.key.to_ascii_lowercase();
            let kind = ColumnKind::of(&property.value);
            if let Some(&idx) = vault_prop_idx.get(&lower) {
                if vault_props[idx].1 == ColumnKind::Other && kind != ColumnKind::Other {
                    vault_props[idx].1 = kind;
                }
            } else {
                let idx = vault_props.len();
                vault_prop_idx.insert(lower, idx);
                vault_props.push((property.key.clone(), kind));
            }
        }
        if candidate.is_folder {
            folder_summaries.insert(candidate.row.path.clone(), candidate.folder_summary);
        } else if let Some(kind) = candidate.leaf_kind {
            leaf_kinds.insert(candidate.row.path.clone(), kind);
        }
        let row_id = candidate.row_id;
        let row = candidate.row;
        let ctx = EvalCtx::PageWithThis {
            page: &row,
            this: &this,
        };
        let scope = formulas.scope(&ctx);
        if filter
            .as_ref()
            .is_some_and(|expr| !eval_with_scope(expr, &ctx, &scope).truthy())
        {
            continue;
        }
        let keys = sort
            .iter()
            .map(|(_, expr, _)| eval_with_scope(expr, &ctx, &scope))
            .collect();
        matched.push((keys, row, scope, row_id));
    }

    if let Some(tokens) = search_tokens(search) {
        let formula_names: Vec<String> = formulas.names().map(str::to_string).collect();
        matched.retain(|(_, row, scope, _)| {
            let values = searchable_values(row, scope, &formula_names);
            tokens
                .iter()
                .all(|token| values.iter().any(|value| value.contains(token)))
        });
    }

    if is_manual_mode {
        let positions: HashMap<&str, usize> = manual_order
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .enumerate()
            .map(|(index, key)| (key.as_str(), index))
            .collect();
        matched.sort_by(
            |(_, left_row, _, left_row_id), (_, right_row, _, right_row_id)| {
                let left_is_folder = folder_summaries.contains_key(&left_row.path);
                let right_is_folder = folder_summaries.contains_key(&right_row.path);
                compare_manual_rows(
                    left_row,
                    right_row,
                    left_row_id,
                    right_row_id,
                    left_is_folder,
                    right_is_folder,
                    &positions,
                )
            },
        );
    } else {
        let folders_first = overrides.folders_first;
        matched.sort_by(
            |(left_keys, left_row, _, _), (right_keys, right_row, _, _)| {
                let left_is_folder = folder_summaries.contains_key(&left_row.path);
                let right_is_folder = folder_summaries.contains_key(&right_row.path);
                if folders_first {
                    let folder_ord = right_is_folder.cmp(&left_is_folder);
                    if folder_ord != Ordering::Equal {
                        return folder_ord;
                    }
                }
                for (index, (prop, _, asc)) in sort.iter().enumerate() {
                    let ordering = if folder_state.is_some() && prop == "file.name" {
                        let cmp = compare_natural_file_names(
                            row_display_title(left_row, left_is_folder),
                            left_row.file_name(),
                            row_display_title(right_row, right_is_folder),
                            right_row.file_name(),
                        );
                        if *asc {
                            cmp
                        } else {
                            cmp.reverse()
                        }
                    } else if folder_state.is_some()
                        && prop == "file.ext"
                        && (left_is_folder || right_is_folder)
                    {
                        let folder_cmp = right_is_folder.cmp(&left_is_folder);
                        if folder_cmp != Ordering::Equal {
                            if *asc {
                                folder_cmp
                            } else {
                                folder_cmp.reverse()
                            }
                        } else {
                            compare_values(&left_keys[index], &right_keys[index], *asc)
                        }
                    } else {
                        compare_values(&left_keys[index], &right_keys[index], *asc)
                    };
                    if ordering != Ordering::Equal {
                        return ordering;
                    }
                }
                // Deterministic tie-break when two files share a name/value.
                right_is_folder
                    .cmp(&left_is_folder)
                    .then_with(|| left_row.path.cmp(&right_row.path))
            },
        );
    }

    build_evaluated_result(EvaluatedResultInput {
        config: &config,
        view,
        formulas: &formulas,
        overrides,
        this,
        matched,
        vault_props,
        inline_keys,
        folder_summaries,
        leaf_kinds,
        errors,
        start,
        count,
        page,
        page_size,
        backing_base_path,
    })
}

struct EvaluatedResultInput<'a> {
    config: &'a BaseConfig,
    view: &'a crate::config::BaseViewConfig,
    formulas: &'a FormulaSet,
    overrides: FolderOverrides,
    this: PageRow,
    matched: Vec<(Vec<Value>, PageRow, basalt_tables::Scope, String)>,
    vault_props: Vec<(String, ColumnKind)>,
    inline_keys: &'a HashSet<String>,
    folder_summaries: HashMap<String, Option<FolderCandidateSummary>>,
    leaf_kinds: HashMap<String, basalt_types::DocumentKind>,
    errors: Vec<BaseRowError>,
    start: usize,
    count: usize,
    page: usize,
    page_size: usize,
    backing_base_path: Option<String>,
}

/// Lowercased inline task-field keys across the vault (tasks row source
/// only). These shadow host frontmatter on task rows but must stay
/// read-only in Bases: the mutator has no generic inline-field write, so
/// editing one would silently write the host note's frontmatter instead.
fn inline_task_keys(vault: &Vault, source: BaseSource) -> HashSet<String> {
    if source != BaseSource::Tasks {
        return HashSet::new();
    }
    // Collect borrowed spellings first: the unique set is tiny, so lowercasing
    // runs once per distinct key instead of once per occurrence.
    let mut raw: HashSet<&str> = HashSet::new();
    for (_id, _path, meta) in vault.notes() {
        for task in &meta.tasks {
            for (key, _) in task.inline_fields() {
                raw.insert(key.as_str());
            }
        }
    }
    raw.into_iter()
        .map(|key| key.to_ascii_lowercase())
        .collect()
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
    let source = config.base_source();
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
) -> Result<GroupedResult, BaseError> {
    if let Some(group_by) = &view.group_by {
        Ok(crate::groups::group_matched_rows(
            limited_refs,
            group_by,
            view.group_order.as_ref(),
            this,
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

/// Project one evaluated row into its wire shape; folder rows override the
/// file.name and file.ext cells and carry their child summary.
fn project_row(
    row: &PageRow,
    scope: &basalt_tables::Scope,
    columns: &[BaseColumn],
    this: &PageRow,
    row_id: &str,
    group: Option<String>,
    folder_summary: Option<Option<&FolderCandidateSummary>>,
    leaf_kind: Option<basalt_types::DocumentKind>,
) -> BaseRow {
    let is_folder = folder_summary.is_some();
    let ctx = EvalCtx::PageWithThis { page: row, this };
    let mut cells = BTreeMap::new();
    for column in columns {
        let value = if is_folder && column.id == "file.name" {
            TypedValue::Text {
                value: row.file_name().to_string(),
            }
        } else if is_folder && column.id == "file.ext" {
            TypedValue::Text {
                value: String::new(),
            }
        } else {
            eval_with_scope(&column.expr(), &ctx, scope).to_typed()
        };
        cells.insert(column.id.clone(), value);
    }
    let (child_count, preview_children) = match folder_summary {
        Some(Some(summary)) => (
            Some(summary.child_count),
            Some(summary.preview_children.clone()),
        ),
        Some(None) => (Some(0), Some(Vec::new())),
        None => (None, None),
    };
    let line_description = if row_id != row.path {
        row.frontmatter
            .iter()
            .find(|property| property.key == "description")
            .and_then(|property| match &property.value {
                TypedValue::Text { value } => Some(value.clone()),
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
        is_folder: if is_folder { Some(true) } else { None },
        child_count,
        preview_children,
        leaf_kind,
    }
}

fn build_evaluated_result(input: EvaluatedResultInput<'_>) -> Result<BaseResult, BaseError> {
    let EvaluatedResultInput {
        config,
        view,
        formulas,
        overrides,
        this,
        matched,
        vault_props,
        inline_keys,
        folder_summaries,
        leaf_kinds,
        errors,
        start,
        count,
        page,
        page_size,
        backing_base_path,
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
    let (groups, grouped) = group_limited(view, &limited_refs, &this)?;

    let page_rows = grouped.len();
    let start = start.min(page_rows);
    let end = start.saturating_add(count).min(page_rows);
    let has_more = end < page_rows;

    let (mut columns, properties) =
        derive_columns(config, view, formulas, &vault_props, inline_keys);
    infer_kinds(&mut columns, &matched, &this);
    let summaries =
        compute_summaries_rows(config, &view.summaries, &columns, &limited_refs, &this)?;

    let mut rows = Vec::with_capacity(end.saturating_sub(start));
    if start < end {
        for (group_id, index) in &grouped[start..end] {
            let (_, row, scope, row_id) = &limited[*index];
            let folder_summary = folder_summaries.get(&row.path).map(|s| s.as_ref());
            let leaf_kind = if folder_summary.is_some() {
                None
            } else {
                leaf_kinds.get(&row.path).copied()
            };
            rows.push(project_row(
                row,
                scope,
                &columns,
                &this,
                row_id,
                if view.group_by.is_some() {
                    Some(group_id.clone())
                } else {
                    None
                },
                folder_summary,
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
            sort: overrides.reported_sort,
            group_by: view.group_by.clone(),
            order: view.order.clone(),
            limit: view.limit,
            filters: view.filters.clone(),
        },
        view_type: overrides.view_type,
        view_data,
        source: config.base_source(),
        views: config
            .views()
            .iter()
            .map(|entry| entry.name.clone())
            .collect(),
        columns,
        properties,
        identity_property: identity_property(config.base_source()).to_string(),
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
        backing_base_path,
        folders_first: overrides.reported_folders_first,
        manual_order: overrides.manual_order,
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
    matched: &[(Vec<Value>, PageRow, basalt_tables::Scope, String)],
    this: &PageRow,
) {
    let mut resolved: Vec<bool> = columns
        .iter()
        .map(|c| c.kind != ColumnKind::Other)
        .collect();
    if resolved.iter().all(|done| *done) {
        return;
    }
    let exprs: Vec<Expr> = columns.iter().map(BaseColumn::expr).collect();
    'rows: for (_, row, scope, _) in matched.iter().take(500) {
        let ctx = EvalCtx::PageWithThis { page: row, this };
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

fn note_fingerprint(vault: &Vault, path: &str, meta: &basalt_types::FileMetadata) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    0u8.hash(&mut hasher);
    if let Some((mtime, ctime)) = vault.get_timestamps(path) {
        mtime.hash(&mut hasher);
        ctime.hash(&mut hasher);
    }
    if let Some(blob) = &meta.frontmatter {
        blob.as_slice().hash(&mut hasher);
    }
    meta.tags.len().hash(&mut hasher);
    meta.links.len().hash(&mut hasher);
    meta.embeds.len().hash(&mut hasher);
    meta.inline_fields.len().hash(&mut hasher);
    meta.tasks.len().hash(&mut hasher);
    for task in &meta.tasks {
        task.line.hash(&mut hasher);
        task.status.name().hash(&mut hasher);
        task.description.hash(&mut hasher);
    }
    meta.leaf_kind.hash(&mut hasher);
    hasher.finish()
}

fn asset_fingerprint(vault: &Vault, asset: &basalt_types::asset::AssetInfo) -> u64 {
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
    fingerprint: u64,
    leaf_kind: Option<basalt_types::DocumentKind>,
    passes_filter: bool,
    formula_values: Vec<(String, TypedValue)>,
    sort_keys: Vec<TypedValue>,
    search_values: Vec<String>,
}

struct CompiledStage1 {
    config: BaseConfig,
    formulas: FormulaSet,
    formula_names: Vec<String>,
    needs_backlinks: bool,
    filter: Option<Expr>,
    sort: Vec<(String, Expr, bool)>,
    /// Raw persisted `manualOrder` row keys from the view, when present.
    manual_order: Option<Vec<String>>,
    /// Whether manual sort is active for the selected view.
    is_manual: bool,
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
    this: PageRow,
    candidates: Vec<SessionCandidate>,
    row_index: HashMap<String, usize>,
    vault_props: Vec<(String, ColumnKind)>,
    vault_prop_idx: HashMap<String, usize>,
    errors: Vec<BaseRowError>,
    last_rebuilt_count: usize,
    stage3_dirty: bool,
    limited_indices: Vec<usize>,
    total_matched: usize,
    columns: Vec<BaseColumn>,
    properties: Vec<PropertyDescriptor>,
    inline_keys: HashSet<String>,
    groups: Vec<BaseGroup>,
    grouped: Vec<(String, usize)>,
    summaries: BTreeMap<String, TypedValue>,
    /// Effective migrated manual order from the most recent stage-3 run.
    manual_order: Option<Vec<String>>,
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
            this: this_row(vault, base_path),
            candidates: Vec::new(),
            row_index: HashMap::new(),
            vault_props: Vec::new(),
            vault_prop_idx: HashMap::new(),
            errors: Vec::new(),
            last_rebuilt_count: 0,
            stage3_dirty: true,
            limited_indices: Vec::new(),
            total_matched: 0,
            columns: Vec::new(),
            properties: Vec::new(),
            inline_keys: HashSet::new(),
            groups: Vec::new(),
            grouped: Vec::new(),
            summaries: BTreeMap::new(),
            manual_order: None,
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
        let new_hash = hash_str(source);
        let config_changed = new_hash != self.source_hash
            || self.requested_view.as_deref() != view_name
            || self.base_path.as_deref() != base_path;
        let rev = vault.graph_revision();
        let vault_changed = rev != self.vault_revision;

        if config_changed {
            let prev_backlinks = self.stage1.needs_backlinks;
            self.stage1 = compile_stage1(source, view_name)?;
            self.source_hash = new_hash;
            self.requested_view = view_name.map(str::to_string);
            self.base_path = base_path.map(str::to_string);
            self.this = this_row(vault, base_path);
            if !self.this.path.is_empty() {
                self.this.backlinks = vault.backlink_sources(&self.this.path);
            }
            if !prev_backlinks && self.stage1.needs_backlinks {
                let backlinks = vault.all_backlinks();
                for candidate in &mut self.candidates {
                    if let Some(sources) = backlinks.get(&candidate.row.path) {
                        candidate.row.backlinks = sources.clone();
                    }
                }
            }
            if !vault_changed {
                self.reevaluate_all_stage1();
            }
        }

        if vault_changed {
            self.sync_changed_candidates(vault, rev, config_changed);
        }

        if self.search.as_deref() != search {
            self.search = search.map(str::to_string);
            self.stage3_dirty = true;
        }
        Ok(())
    }

    /// Apply an incremental 1-file delta without scanning the rest of the vault.
    pub fn apply_file_delta(&mut self, vault: &Vault, path: &str) -> Result<(), BaseError> {
        self.last_rebuilt_count = 0;
        if self.stage1.config.base_source() == BaseSource::Tasks {
            self.rebuild_all_candidates(vault);
            self.vault_revision = vault.graph_revision();
            return Ok(());
        }
        if let Some(meta) = vault.metadata(path) {
            let fp = note_fingerprint(vault, path, meta);
            let mut row = build_page_row_full(vault, path, Some(meta))
                .map_err(|e| BaseError::ViewNotFound(format!("row error for {path}: {e}")))?;
            insert_task_aggregates(&mut row, &meta.tasks);
            if self.stage1.needs_backlinks {
                row.backlinks = vault.backlink_sources(path);
            }
            let candidate = evaluate_candidate(
                &self.stage1,
                &self.this,
                row,
                fp,
                meta.leaf_kind,
                path.to_string(),
            );
            self.record_props(&candidate.row);
            self.upsert_candidate(candidate);
            self.last_rebuilt_count = 1;
        } else if let Some(asset) = vault.asset_index.get(path) {
            let fp = asset_fingerprint(vault, asset);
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
            );
            self.record_props(&candidate.row);
            self.upsert_candidate(candidate);
            self.last_rebuilt_count = 1;
        } else if let Some(idx) = self.row_index.remove(path) {
            self.candidates.swap_remove(idx);
            if idx < self.candidates.len() {
                let moved_row_id = self.candidates[idx].row_id.clone();
                self.row_index.insert(moved_row_id, idx);
            }
            self.last_rebuilt_count = 1;
        }
        self.vault_revision = vault.graph_revision();
        self.stage3_dirty = true;
        Ok(())
    }

    /// Serve a continuous `(offset, count)` viewport window over the evaluated result.
    pub fn window(&mut self, offset: usize, count: usize) -> Result<BaseResult, BaseError> {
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

        let mut rows = Vec::with_capacity(end.saturating_sub(start));
        for (group_id, candidate_idx) in &self.grouped[start..end] {
            let cand = &self.candidates[*candidate_idx];
            let scope = row_scope(&cand.formula_values);
            rows.push(project_row(
                &cand.row,
                &scope,
                &self.columns,
                &self.this,
                &cand.row_id,
                if view.group_by.is_some() {
                    Some(group_id.clone())
                } else {
                    None
                },
                None,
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
            source: self.stage1.config.base_source(),
            views: self
                .stage1
                .config
                .views()
                .iter()
                .map(|entry| entry.name.clone())
                .collect(),
            columns: self.columns.clone(),
            properties: self.properties.clone(),
            identity_property: identity_property(self.stage1.config.base_source()).to_string(),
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
            folders_first: None,
            manual_order: self.manual_order.clone(),
        })
    }

    fn rebuild_all_candidates(&mut self, vault: &Vault) {
        self.candidates.clear();
        self.row_index.clear();
        self.vault_props.clear();
        self.vault_prop_idx.clear();
        self.errors.clear();
        self.inline_keys = inline_task_keys(vault, self.stage1.config.base_source());
        if !self.this.path.is_empty() {
            self.this.backlinks = vault.backlink_sources(&self.this.path);
        }
        let backlinks = if self.stage1.needs_backlinks {
            Some(vault.all_backlinks())
        } else {
            None
        };
        let (collected, errors) =
            collect_vault_rows(vault, self.stage1.config.base_source(), backlinks.as_ref());
        self.errors = errors;
        for c in collected {
            let cand = evaluate_candidate(
                &self.stage1,
                &self.this,
                c.row,
                c.fingerprint,
                c.leaf_kind,
                c.row_id,
            );
            self.record_props(&cand.row);
            self.upsert_candidate(cand);
        }
        self.last_rebuilt_count = self.candidates.len();
        self.stage3_dirty = true;
    }

    fn sync_changed_candidates(
        &mut self,
        vault: &Vault,
        new_rev: basalt_vault::VaultGraphRevision,
        reevaluate_existing: bool,
    ) {
        if self.stage1.config.base_source() == BaseSource::Tasks {
            self.rebuild_all_candidates(vault);
            self.vault_revision = new_rev;
            return;
        }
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

        let mut live_paths = HashSet::with_capacity(self.candidates.len());
        let mut rebuilt = 0usize;

        for (_id, path, meta) in vault.notes() {
            live_paths.insert(path.to_string());
            let fp = note_fingerprint(vault, path, meta);
            let existing_fp = self
                .row_index
                .get(path)
                .map(|&idx| self.candidates[idx].fingerprint);
            if existing_fp == Some(fp) && !links_changed && !reevaluate_existing {
                continue;
            }
            if existing_fp == Some(fp) && !links_changed && reevaluate_existing {
                let idx = self.row_index[path];
                let row = std::mem::take(&mut self.candidates[idx].row);
                let row_id = std::mem::take(&mut self.candidates[idx].row_id);
                let leaf_kind = self.candidates[idx].leaf_kind;
                self.candidates[idx] =
                    evaluate_candidate(&self.stage1, &self.this, row, fp, leaf_kind, row_id);
                continue;
            }
            match build_page_row_full(vault, path, Some(meta)) {
                Ok(mut row) => {
                    insert_task_aggregates(&mut row, &meta.tasks);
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
                        fp,
                        meta.leaf_kind,
                        path.to_string(),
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
            if live_paths.contains(&asset.path) {
                continue;
            }
            live_paths.insert(asset.path.clone());
            let fp = asset_fingerprint(vault, asset);
            let existing_fp = self
                .row_index
                .get(&asset.path)
                .map(|&idx| self.candidates[idx].fingerprint);
            if existing_fp == Some(fp) && !links_changed && !reevaluate_existing {
                continue;
            }
            match build_page_row_full(vault, &asset.path, None) {
                Ok(mut row) => {
                    if let Some(bl) = &backlinks {
                        if let Some(sources) = bl.get(&asset.path) {
                            row.backlinks = sources.clone();
                        }
                    }
                    let leaf_kind =
                        basalt_vault::classify_document(std::path::Path::new(&asset.path), None);
                    let cand = evaluate_candidate(
                        &self.stage1,
                        &self.this,
                        row,
                        fp,
                        leaf_kind,
                        asset.path.clone(),
                    );
                    self.record_props(&cand.row);
                    self.upsert_candidate(cand);
                    self.errors.retain(|existing| existing.path != asset.path);
                    rebuilt += 1;
                }
                Err(error) => {
                    self.errors.retain(|existing| existing.path != asset.path);
                    self.errors.push(BaseRowError {
                        path: asset.path.clone(),
                        message: error.to_string(),
                    });
                }
            }
        }

        let removed: Vec<String> = self
            .row_index
            .keys()
            .filter(|p| !live_paths.contains(*p))
            .cloned()
            .collect();
        for path in removed {
            if let Some(idx) = self.row_index.remove(&path) {
                self.candidates.swap_remove(idx);
                if idx < self.candidates.len() {
                    let moved = self.candidates[idx].row_id.clone();
                    self.row_index.insert(moved, idx);
                }
                rebuilt += 1;
            }
        }

        self.vault_revision = new_rev;
        self.last_rebuilt_count = rebuilt;
        if rebuilt > 0 || reevaluate_existing {
            self.stage3_dirty = true;
        }
    }

    fn reevaluate_all_stage1(&mut self) {
        for cand in &mut self.candidates {
            let row = std::mem::take(&mut cand.row);
            let row_id = std::mem::take(&mut cand.row_id);
            let fp = cand.fingerprint;
            let leaf_kind = cand.leaf_kind;
            *cand = evaluate_candidate(&self.stage1, &self.this, row, fp, leaf_kind, row_id);
        }
        self.stage3_dirty = true;
    }

    fn upsert_candidate(&mut self, cand: SessionCandidate) {
        let row_id = cand.row_id.clone();
        if let Some(&idx) = self.row_index.get(&row_id) {
            self.candidates[idx] = cand;
        } else {
            let idx = self.candidates.len();
            self.row_index.insert(row_id, idx);
            self.candidates.push(cand);
        }
    }

    fn record_props(&mut self, row: &PageRow) {
        for property in &row.frontmatter {
            let lower = property.key.to_ascii_lowercase();
            let kind = ColumnKind::of(&property.value);
            if let Some(&idx) = self.vault_prop_idx.get(&lower) {
                if self.vault_props[idx].1 == ColumnKind::Other && kind != ColumnKind::Other {
                    self.vault_props[idx].1 = kind;
                }
            } else {
                let idx = self.vault_props.len();
                self.vault_prop_idx.insert(lower, idx);
                self.vault_props.push((property.key.clone(), kind));
            }
        }
    }

    fn run_stage3(&mut self) -> Result<(), BaseError> {
        let view = select_view(&self.stage1.config, self.requested_view.as_deref())?;
        let tokens = search_tokens(self.search.as_deref());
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
        // Manual sort orders by persisted row-key position first; untracked
        // rows fall back to the view's sort keys, then row id. Migration runs
        // here so legacy child names converge against current candidates.
        let manual_positions: HashMap<String, usize> = if self.stage1.is_manual {
            match self.stage1.manual_order.as_deref() {
                Some(raw) => {
                    let pairs: Vec<(String, String)> = candidates
                        .iter()
                        .map(|c| {
                            (
                                c.row_id.clone(),
                                crate::manual_order_migration::file_name_of_row_key(&c.row_id)
                                    .to_string(),
                            )
                        })
                        .collect();
                    let (migrated, _) =
                        crate::manual_order_migration::migrate_manual_order(raw, &pairs);
                    self.manual_order = Some(migrated.clone());
                    migrated
                        .into_iter()
                        .enumerate()
                        .map(|(index, key)| (key, index))
                        .collect()
                }
                None => {
                    self.manual_order = None;
                    HashMap::new()
                }
            }
        } else {
            HashMap::new()
        };
        let is_manual = self.stage1.is_manual;
        matched_indices.sort_by(|&a, &b| {
            let left = &candidates[a];
            let right = &candidates[b];
            if is_manual {
                match (
                    manual_positions.get(&left.row_id),
                    manual_positions.get(&right.row_id),
                ) {
                    (Some(l), Some(r)) => {
                        if l != r {
                            return l.cmp(r);
                        }
                    }
                    (Some(_), None) => return Ordering::Less,
                    (None, Some(_)) => return Ordering::Greater,
                    (None, None) => {}
                }
            }
            for (index, (_, _, asc)) in sort_specs.iter().enumerate() {
                let ord = compare_values(
                    &Value::from_typed(&left.sort_keys[index]),
                    &Value::from_typed(&right.sort_keys[index]),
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

        let limited_scopes: Vec<basalt_tables::Scope> = self
            .limited_indices
            .iter()
            .map(|&idx| row_scope(&self.candidates[idx].formula_values))
            .collect();
        let limited_refs: Vec<(&PageRow, &basalt_tables::Scope)> = self
            .limited_indices
            .iter()
            .zip(limited_scopes.iter())
            .map(|(&idx, scope)| (&self.candidates[idx].row, scope))
            .collect();

        let (groups, grouped_rel) = group_limited(view, &limited_refs, &self.this)?;
        self.groups = groups;
        self.grouped = grouped_rel
            .into_iter()
            .map(|(gid, rel_idx)| (gid, self.limited_indices[rel_idx]))
            .collect();

        let (columns, properties) = derive_columns(
            &self.stage1.config,
            view,
            &self.stage1.formulas,
            &self.vault_props,
            &self.inline_keys,
        );
        self.summaries = crate::summaries::compute_summaries_rows(
            &self.stage1.config,
            &view.summaries,
            &columns,
            &limited_refs,
            &self.this,
        )?;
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
    let filter = match (config.global_filters(), view.filters.as_ref()) {
        (Some(global), Some(local)) => Some(Expr::And(
            Box::new(lower_filter(global)?),
            Box::new(lower_filter(local)?),
        )),
        (Some(global), None) => Some(lower_filter(global)?),
        (None, Some(local)) => Some(lower_filter(local)?),
        (None, None) => None,
    };
    let manual_order = view_manual_order(view);
    let is_manual = view_manual_active(view, manual_order.is_some());
    let sort = if view.sort.is_empty() {
        if is_manual {
            vec![("manual".to_string(), lower_expression("manual")?, true)]
        } else {
            vec![(
                "file.name".to_string(),
                lower_expression("file.name")?,
                true,
            )]
        }
    } else {
        view.sort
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
    let formula_names = formulas.names().map(str::to_string).collect();
    Ok(CompiledStage1 {
        config,
        formulas,
        formula_names,
        needs_backlinks,
        filter,
        sort,
        manual_order,
        is_manual,
    })
}

fn row_scope(formula_values: &[(String, TypedValue)]) -> basalt_tables::Scope {
    if formula_values.is_empty() {
        return basalt_tables::Scope::default();
    }
    let pairs: Vec<(String, Value)> = formula_values
        .iter()
        .map(|(k, v)| (k.clone(), Value::from_typed(v)))
        .collect();
    basalt_tables::Scope::bind(
        &basalt_tables::Scope::default(),
        &["formula".to_string()],
        &[Value::Object(pairs)],
    )
}

fn evaluate_candidate(
    stage1: &CompiledStage1,
    this: &PageRow,
    row: PageRow,
    fingerprint: u64,
    leaf_kind: Option<basalt_types::DocumentKind>,
    row_id: String,
) -> SessionCandidate {
    let ctx = EvalCtx::PageWithThis { page: &row, this };
    let scope = stage1.formulas.scope(&ctx);
    let passes_filter = stage1
        .filter
        .as_ref()
        .is_none_or(|expr| eval_with_scope(expr, &ctx, &scope).truthy());
    let (formula_values, sort_keys, search_values) = if passes_filter {
        let formula_entries = formula_map_from_scope(&scope);
        let fvals: Vec<(String, TypedValue)> = stage1
            .formula_names
            .iter()
            .filter_map(|name| {
                formula_entries
                    .as_deref()
                    .and_then(|entries| {
                        entries
                            .iter()
                            .find(|(k, _)| k == name)
                            .map(|(_, v)| v.clone())
                    })
                    .or_else(|| scope.get(name))
                    .map(|v| (name.clone(), v.to_typed()))
            })
            .collect();
        let keys = stage1
            .sort
            .iter()
            .map(|(_, expr, _)| eval_with_scope(expr, &ctx, &scope).to_typed())
            .collect();
        let search_vals = searchable_values(&row, &scope, &stage1.formula_names);
        (fvals, keys, search_vals)
    } else {
        (Vec::new(), Vec::new(), Vec::new())
    };
    SessionCandidate {
        row,
        row_id,
        fingerprint,
        leaf_kind,
        passes_filter,
        formula_values,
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
    fn tasks_source_manual_sort_holds_distinct_positions_for_same_note_tasks() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "- [ ] One\n- [x] Two\n");
        vault.add_note("b.md", "- [ ] Three\n");
        let source = "source: tasks\nviews:\n  - name: T\n    type: table\n    sort:\n      - property: manual\n        direction: ASC\n    manualOrder:\n      - a.md#2\n      - a.md#1\n";

        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        let ids: Vec<&str> = result
            .rows
            .iter()
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        // Two tasks in one note hold distinct manual positions; the untracked
        // b.md task appends after them.
        assert_eq!(ids, ["a.md#2", "a.md#1", "b.md#1"]);
        assert_eq!(
            result.manual_order.as_deref(),
            Some(&["a.md#2".to_string(), "a.md#1".to_string()][..])
        );

        // Stable across reload: a fresh query over the same persisted source
        // returns the same payload order.
        let reloaded = run_base(&vault, source, None, None, 0, 50).unwrap();
        let reloaded_ids: Vec<&str> = reloaded
            .rows
            .iter()
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        assert_eq!(reloaded_ids, ids);

        // The cached session window applies the same manual order.
        let mut session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let window = session.window(0, 50).unwrap();
        let session_ids: Vec<&str> = window
            .rows
            .iter()
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        assert_eq!(session_ids, ["a.md#2", "a.md#1", "b.md#1"]);
        assert_eq!(
            window.manual_order.as_deref(),
            Some(&["a.md#2".to_string(), "a.md#1".to_string()][..])
        );
        assert_eq!(window.view_state.sort[0].property, "manual");

        // A fresh session (reload) over the same source serves the same order.
        let mut reloaded_session = BaseQuerySession::new(&vault, source, None, None, None).unwrap();
        let reloaded_window = reloaded_session.window(0, 50).unwrap();
        let reloaded_session_ids: Vec<&str> = reloaded_window
            .rows
            .iter()
            .map(|row| row.row_id.as_deref().unwrap_or(""))
            .collect();
        assert_eq!(reloaded_session_ids, ["a.md#2", "a.md#1", "b.md#1"]);
    }

    #[test]
    fn legacy_child_name_manual_order_in_view_migrates_to_row_keys() {
        let vault = vault();
        let source = "views:\n  - name: Table\n    type: table\n    sort:\n      - property: manual\n        direction: ASC\n    manualOrder:\n      - beta.md\n      - alpha.md\n";

        let result = run_base(&vault, source, None, None, 0, 50).unwrap();
        let paths: Vec<&str> = result.rows.iter().map(|row| row.path.as_str()).collect();
        assert_eq!(
            paths,
            ["notes/beta.md", "notes/alpha.md", "assets/photo.png"]
        );
        assert_eq!(
            result.manual_order.as_deref(),
            Some(&["notes/beta.md".to_string(), "notes/alpha.md".to_string()][..])
        );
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
            path: "assets/photo.png".to_string(),
            file_name: "photo.png".to_string(),
            file_type: FileType::Image,
            mime_type: "image/png".to_string(),
            size_bytes: 10,
            content_hash: "hash".to_string(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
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
            "views:\n  - name: Table\n    type: table\n    order: [file.name, file.ctime]\n";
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
                value: "high-priority".to_string()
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
}
