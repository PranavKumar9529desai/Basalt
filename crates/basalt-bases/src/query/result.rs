use std::collections::{BTreeMap, HashMap, HashSet};

use basalt_parser::query::Expr;
use basalt_tables::{eval_with_scope, EvalCtx, NaiveDate, PageRow, Value};
use basalt_types::{DocumentKind, TypedValue};
use serde_yaml_ng::Value as YamlValue;

use crate::catalog::{build_catalog, identity_property, resolve_order, PropertyDescriptor};
use crate::columns::{BaseColumn, ColumnKind};
use crate::config::{BaseConfig, BaseSort, BaseViewConfig};
use crate::formula::FormulaSet;
use crate::groups::GroupedResult;
use crate::summaries::compute_summaries_rows;

use super::{BaseError, BaseResult, BaseRow, BaseRowError, BaseViewState};

pub(crate) struct EvaluatedResultInput<'a> {
    pub(crate) config: &'a BaseConfig,
    pub(crate) view: &'a BaseViewConfig,
    pub(crate) formulas: &'a FormulaSet,
    pub(crate) reported_sort: Vec<BaseSort>,
    pub(crate) today: NaiveDate,
    pub(crate) this: PageRow,
    pub(crate) matched: Vec<(Vec<Value>, PageRow, basalt_tables::Scope, String)>,
    pub(crate) vault_props: Vec<(String, ColumnKind)>,
    pub(crate) inline_keys: &'a HashSet<String>,
    pub(crate) leaf_kinds: HashMap<String, DocumentKind>,
    pub(crate) errors: Vec<BaseRowError>,
    pub(crate) start: usize,
    pub(crate) count: usize,
    pub(crate) page: usize,
    pub(crate) page_size: usize,
}

/// Column derivation shared by the stateless slice and the cached session:
/// build the property catalog from the vault-wide discovered union, then
/// resolve the view's persisted order against it.
pub(crate) fn derive_columns(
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
pub(crate) fn group_limited(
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
pub(crate) fn project_row(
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

pub(crate) fn build_evaluated_result(
    input: EvaluatedResultInput<'_>,
) -> Result<BaseResult, BaseError> {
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
