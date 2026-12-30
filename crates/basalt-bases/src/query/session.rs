use std::collections::{BTreeMap, HashMap, HashSet};

use basalt_parser::query::Expr;
use basalt_tables::{eval_with_scope, EvalCtx, NaiveDate, PageRow, Value};
use basalt_types::TypedValue;
use basalt_vault::Vault;

use crate::catalog::{identity_property, PropertyDescriptor};
use crate::columns::{BaseColumn, ColumnKind};
use crate::config::{BaseConfig, BaseSort, BaseSource, SortDirection};
use crate::filter::lower_expression;
use crate::formula::{expr_references_formula, FormulaSet};
use crate::groups::BaseGroup;

use super::eval::{
    effective_sort_specs, is_supported_view_type, select_view, this_row, view_references_backlinks,
};
use super::pushdown::lower_view_filter;
use super::result::project_row;
use super::search::searchable_values;
use super::source::hash_str;
use super::{BaseError, BaseResult, BaseRowError, BaseViewState, DEFAULT_PAGE_LIMIT};

mod delta;
mod stage3;
mod sync;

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
}

impl BaseQuerySession {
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
