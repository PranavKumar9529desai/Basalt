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

use crate::columns::{infer_columns, BaseColumn, ColumnKind};
use crate::config::{BaseConfig, BaseSort, SortDirection};
use crate::filter::{lower_expression, lower_filter, FilterError};
use crate::folder_state::{
    compare_manual_names, compare_natural_file_names, FolderBaseSort, FolderBaseState,
};
use crate::formula::{FormulaError, FormulaSet};
use crate::groups::{group_matched, BaseGroup, GroupError, GroupedResult};
use crate::summaries::compute_summaries;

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
    /// All views in the base, in document order; the first is the default.
    pub views: Vec<String>,
    pub columns: Vec<BaseColumn>,
    /// Every property available in the vault (shown by the Properties menu).
    pub all_properties: Vec<String>,
    /// Type of every available property, including hidden ones.
    pub property_kinds: std::collections::BTreeMap<String, crate::columns::ColumnKind>,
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
    /// Persisted immediate-child-name manual order for a folder base, if any.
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
    let mut this = this_row(vault, base_path);
    let mut errors = Vec::new();
    let mut candidates = Vec::new();

    // One reverse-link pass for the whole vault keeps `file.backlinks` from
    // turning a full-vault query into an O(n²) scan.
    let backlinks = vault.all_backlinks();
    let mut note_paths = HashSet::new();
    for (_id, path, meta) in vault.notes() {
        note_paths.insert(path.to_string());
        match build_page_row_full(vault, path, Some(meta)) {
            Ok(row) => candidates.push(CandidateRow {
                row,
                is_folder: false,
                folder_summary: None,
                leaf_kind: meta.leaf_kind,
            }),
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
        match build_page_row_full(vault, &asset.path, None) {
            Ok(row) => candidates.push(CandidateRow {
                row,
                is_folder: false,
                folder_summary: None,
                leaf_kind: basalt_vault::classify_document(std::path::Path::new(&asset.path), None),
            }),
            Err(error) => errors.push(BaseRowError {
                path: asset.path.clone(),
                message: error.to_string(),
            }),
        }
    }

    for candidate in &mut candidates {
        if let Some(sources) = backlinks.get(&candidate.row.path) {
            candidate.row.backlinks = sources.clone();
        }
    }
    // `all_backlinks` is keyed by indexed note paths; a `.base` is an asset,
    // so ask the vault directly using the same key normalization as `file.backlinks`.
    if !this.path.is_empty() {
        this.backlinks = vault.backlink_sources(&this.path);
    }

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
    )
}

/// Whether `view_type` is one of the supported Bases view types (case-insensitive).
pub fn is_supported_view_type(view_type: &str) -> bool {
    view_type.eq_ignore_ascii_case("table")
        || view_type.eq_ignore_ascii_case("cards")
        || view_type.eq_ignore_ascii_case("list")
        || view_type.eq_ignore_ascii_case("kanban")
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
    left_is_folder: bool,
    right_is_folder: bool,
    positions: &HashMap<&str, usize>,
) -> Ordering {
    compare_manual_names(
        left_row.file_name(),
        row_display_title(left_row, left_is_folder),
        right_row.file_name(),
        row_display_title(right_row, right_is_folder),
        positions,
    )
    .then_with(|| left_row.path.cmp(&right_row.path))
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
) -> Result<BaseResult, BaseError> {
    let config = BaseConfig::parse(source)?;
    let formulas = FormulaSet::compile(config.formulas())?;
    let view = select_view(&config, view_name)?;
    let overrides = apply_folder_overrides(view, folder_state)?;

    let page_size = if page_size == 0 {
        DEFAULT_PAGE_LIMIT
    } else {
        page_size.min(MAX_PAGE_LIMIT)
    };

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
    let sort: Vec<(String, Expr, bool)> = if overrides.is_manual_mode {
        Vec::new()
    } else if !has_explicit_sort {
        vec![("file.name".to_string(), lower_expression("file.name")?, true)]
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
    let mut matched: Vec<(Vec<Value>, PageRow, basalt_tables::Scope)> = Vec::new();
    for candidate in candidates {
        if candidate.is_folder {
            folder_summaries.insert(candidate.row.path.clone(), candidate.folder_summary);
        } else if let Some(kind) = candidate.leaf_kind {
            leaf_kinds.insert(candidate.row.path.clone(), kind);
        }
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
        matched.push((keys, row, scope));
    }

    if let Some(tokens) = search_tokens(search) {
        let formula_names: Vec<String> = formulas.names().map(str::to_string).collect();
        matched.retain(|(_, row, scope)| {
            let values = searchable_values(row, scope, &formula_names);
            tokens
                .iter()
                .all(|token| values.iter().any(|value| value.contains(token)))
        });
    }

    if overrides.is_manual_mode {
        let positions = folder_state
            .map(FolderBaseState::manual_positions)
            .unwrap_or_default();
        matched.sort_by(|(_, left_row, _), (_, right_row, _)| {
            let left_is_folder = folder_summaries.contains_key(&left_row.path);
            let right_is_folder = folder_summaries.contains_key(&right_row.path);
            compare_manual_rows(left_row, right_row, left_is_folder, right_is_folder, &positions)
        });
    } else {
        let folders_first = overrides.folders_first;
        matched.sort_by(|(left_keys, left_row, _), (right_keys, right_row, _)| {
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
                    if *asc { cmp } else { cmp.reverse() }
                } else if folder_state.is_some()
                    && prop == "file.ext"
                    && (left_is_folder || right_is_folder)
                {
                    let folder_cmp = right_is_folder.cmp(&left_is_folder);
                    if folder_cmp != Ordering::Equal {
                        if *asc { folder_cmp } else { folder_cmp.reverse() }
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
        });
    }

    build_evaluated_result(EvaluatedResultInput {
        config: &config,
        view,
        formulas: &formulas,
        overrides,
        this,
        matched,
        folder_summaries,
        leaf_kinds,
        errors,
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
    matched: Vec<(Vec<Value>, PageRow, basalt_tables::Scope)>,
    folder_summaries: HashMap<String, Option<FolderCandidateSummary>>,
    leaf_kinds: HashMap<String, basalt_types::DocumentKind>,
    errors: Vec<BaseRowError>,
    page: usize,
    page_size: usize,
    backing_base_path: Option<String>,
}

fn build_evaluated_result(input: EvaluatedResultInput<'_>) -> Result<BaseResult, BaseError> {
    let EvaluatedResultInput {
        config,
        view,
        formulas,
        overrides,
        this,
        matched,
        folder_summaries,
        leaf_kinds,
        errors,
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
    let (groups, grouped): GroupedResult = if let Some(group_by) = &view.group_by {
        group_matched(limited, group_by, view.group_order.as_ref(), &this)?
    } else {
        (
            Vec::new(),
            (0..limited.len())
                .map(|index| (String::new(), index))
                .collect(),
        )
    };

    let page_rows = grouped.len();
    let start = page.saturating_mul(page_size);
    let end = start.saturating_add(page_size).min(page_rows);
    let has_more = end < page_rows;

    let (mut columns, mut all_properties) = infer_columns(
        config,
        view.order.as_ref(),
        matched.iter().map(|(_, r, _)| r),
    );
    // Formula names are available properties; they become columns only when
    // the view's `order` asks for them, like any other property.
    for name in formulas.names() {
        let id = format!("formula.{name}");
        if all_properties.contains(&id) {
            continue;
        }
        all_properties.push(id.clone());
        if view
            .order
            .as_ref()
            .is_some_and(|order| order.iter().any(|entry| entry == &id))
        {
            let label = config.display_name(&id).unwrap_or(name).to_string();
            columns.push(BaseColumn {
                id,
                name: label,
                kind: ColumnKind::Other,
            });
        }
    }
    // Formulas were added after the frontmatter columns, so re-apply the view
    // order once every available column exists.
    crate::columns::apply_order(&mut columns, view.order.as_ref());
    let mut property_kinds = std::collections::BTreeMap::new();
    for (id, kind) in crate::columns::FILE_PROPERTIES {
        property_kinds.insert((*id).to_string(), *kind);
    }
    for (_, row, _) in &matched {
        for property in &row.frontmatter {
            property_kinds
                .entry(property.key.clone())
                .or_insert_with(|| crate::columns::ColumnKind::of(&property.value));
        }
    }
    infer_kinds(&mut columns, &matched, &this);
    let summaries = compute_summaries(config, &view.summaries, &columns, limited, &this)?;

    let mut rows = Vec::with_capacity(end.saturating_sub(start));
    if start < end {
        for (group_id, index) in &grouped[start..end] {
            let (_, row, scope) = &limited[*index];
            let is_folder = folder_summaries.contains_key(&row.path);
            let ctx = EvalCtx::PageWithThis {
                page: row,
                this: &this,
            };
            let mut cells = BTreeMap::new();
            for column in &columns {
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
            let (child_count, preview_children) = match folder_summaries.get(&row.path) {
                Some(Some(summary)) => (
                    Some(summary.child_count),
                    Some(summary.preview_children.clone()),
                ),
                Some(None) => (Some(0), Some(Vec::new())),
                None => (None, None),
            };
            rows.push(BaseRow {
                path: row.path.clone(),
                cells,
                group: if view.group_by.is_some() {
                    Some(group_id.clone())
                } else {
                    None
                },
                is_folder: if is_folder { Some(true) } else { None },
                child_count,
                preview_children,
                leaf_kind: if is_folder {
                    None
                } else {
                    leaf_kinds.get(&row.path).copied()
                },
            });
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
        views: config
            .views()
            .iter()
            .map(|entry| entry.name.clone())
            .collect(),
        columns,
        all_properties,
        property_kinds,
        base_backlinks: this.backlinks.len() as u32,
        rows,
        summaries,
        groups,
        errors,
        total,
        available,
        shown,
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
    matched: &[(Vec<Value>, PageRow, basalt_tables::Scope)],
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
    'rows: for (_, row, scope) in matched.iter().take(500) {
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

fn searchable_values(
    row: &PageRow,
    scope: &basalt_tables::Scope,
    formula_names: &[String],
) -> Vec<String> {
    let mut parts = vec![row.path.clone(), row.name().to_string()];
    for property in &row.frontmatter {
        parts.push(Value::from_typed(&property.value).to_text());
    }
    for name in formula_names {
        if let Some(value) = scope.get(name) {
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

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::asset::{AssetInfo, FileType};

    const SOURCE: &str = "views:\n  - name: Table\n    type: table\n";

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
        let result = run_base_with_search(
            &vault,
            SOURCE,
            None,
            None,
            0,
            1,
            Some("beta"),
        )
        .unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.shown, 1);
        assert_eq!(result.rows[0].path, "notes/beta.md");
        assert!(!result.has_more);
    }

    #[test]
    fn search_tokens_cannot_span_property_boundaries() {
        let vault = vault();
        let joined = run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("done5"))
            .unwrap();
        assert_eq!(joined.total, 0);
        let single = run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("done"))
            .unwrap();
        assert_eq!(single.total, 1);
    }

    #[test]
    fn search_folds_accents() {
        let mut vault = vault();
        vault.add_note("notes/cafe.md", "---\ntitle: café\n---\nCafé notes");
        let result = run_base_with_search(&vault, SOURCE, None, None, 0, 10, Some("cafe"))
            .unwrap();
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
        assert!(result.all_properties.iter().any(|id| id == "file.ctime"));
        let column = result.columns.iter().find(|column| column.id == "file.ctime");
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
            cells.get("created_at").is_some_and(|v| !matches!(v, TypedValue::Null)),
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
        let alpha = result.rows.iter().find(|row| row.path == "notes/alpha.md").unwrap();
        assert_eq!(alpha.cells.get("formula.f"), Some(&TypedValue::Text { value: "high".into() }));
        assert_eq!(alpha.cells.get("formula.t"), Some(&TypedValue::Text { value: "3.00".into() }));
        assert_eq!(alpha.cells.get("formula.e"), Some(&TypedValue::Text { value: "&lt;b&gt;".into() }));
        assert_eq!(alpha.cells.get("formula.z"), Some(&TypedValue::Checkbox { value: false }));
        let beta = result.rows.iter().find(|row| row.path == "notes/beta.md").unwrap();
        assert_eq!(beta.cells.get("formula.z"), Some(&TypedValue::Checkbox { value: true }));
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
        assert_eq!(ids, ["file.name", "formula.score"], "view order is authoritative");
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
}
