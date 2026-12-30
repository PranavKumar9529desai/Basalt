//! Table query: build full vault rows, filter, sort, page, and project.
//!
//! Rust does all the work; the renderer receives exactly one page plus honest
//! counts. Every value/comparison/function comes from `basalt-tables` — this
//! module only orchestrates.

use std::collections::BTreeMap;

use basalt_tables::PageRow;
use basalt_types::TypedValue;
use basalt_vault::Vault;
use serde::Serialize;
use serde_yaml_ng::Value as YamlValue;

use crate::catalog::PropertyDescriptor;
use crate::columns::BaseColumn;
use crate::config::{BaseConfig, BaseSource};
use crate::filter::FilterError;
use crate::formula::{FormulaError, FormulaSet};
use crate::groups::{BaseGroup, GroupError};

pub(crate) mod eval;
pub(crate) mod projection;
pub(crate) mod pushdown;
pub(crate) mod result;
pub(crate) mod search;
pub(crate) mod session;
pub(crate) mod source;
pub(crate) mod task_rows;
#[cfg(test)]
mod tests;

pub(crate) use eval::{compare_values, is_supported_view_type};
use eval::{evaluate_base, select_view, this_row, view_references_backlinks};
use projection::build_row_projection;
use pushdown::{filter_pushdown_paths, lower_view_filter};
pub use session::BaseQuerySession;
use source::{collect_vault_rows, scan_vault_catalog};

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
