use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use basalt_parser::query::Expr;
use basalt_tables::{
    build_page_row_full, build_page_row_projected_full, eval_with_scope, EvalCtx, NaiveDate,
    PageRow, Value,
};
use basalt_vault::Vault;
use serde_yaml_ng::Value as YamlValue;

use crate::columns::ColumnKind;
use crate::config::{BaseConfig, BaseSort, SortDirection};
use crate::filter::lower_expression;
use crate::formula::{expr_references_formula, FormulaSet};

use super::result::{build_evaluated_result, EvaluatedResultInput};
use super::search::{search_tokens, searchable_values};
use super::task_rows::insert_task_aggregates;
use super::{
    BaseError, BaseResult, BaseRowError, CandidateRow, DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT,
};

/// Whether `view_type` is one of the supported Bases view types (case-insensitive).
pub(crate) fn is_supported_view_type(view_type: &str) -> bool {
    view_type.eq_ignore_ascii_case("table")
        || view_type.eq_ignore_ascii_case("cards")
        || view_type.eq_ignore_ascii_case("list")
        || view_type.eq_ignore_ascii_case("kanban")
}

/// Returns `true` when the config or selected view references `file.backlinks`
/// or `file.file`, so the reverse-link graph pass can be skipped otherwise.
pub(crate) fn view_references_backlinks(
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
pub(crate) fn effective_sort_specs(view: &crate::config::BaseViewConfig) -> Vec<BaseSort> {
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

/// Pick the requested view, else the first table view, else the first view.
pub(crate) fn select_view<'a>(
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
