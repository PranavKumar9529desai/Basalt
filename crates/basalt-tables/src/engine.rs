use crate::output::execute_calendar_query;
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet};

use basalt_parser::query::{DataCommand, Expr, QueryType, SortDirection, SortField};
use basalt_types::{compare_typed, DecodedFrontmatterProperty, TypedValue};
use basalt_vault::Vault;

use crate::query::QueryResult;

use crate::expr::{
    collect_filter_projection, collect_query_projection, current_today, eval_expr, eval_to_typed,
    EvalCtx,
};
use crate::grouping::group_rows;
use crate::output::{execute_list_query, execute_table_query, execute_task_rows, expr_text};
use crate::page_row::{
    build_page_row, build_page_rows_projected, PageRow, PageRowError,
};
use crate::source_resolve::CompiledSource;
use crate::task_row::TaskRowRef;
use chrono::NaiveDate;

/// Runtime errors during DQL query execution.
#[derive(Debug, thiserror::Error)]
pub enum DqlError {
    /// Query text failed to parse.
    #[error("{0}")]
    Parse(#[from] basalt_parser::ParseError),
    /// Working-row evaluation limit exceeded (safety ceiling).
    #[error("evaluation limit exceeded: {0}")]
    EvaluationLimitExceeded(String),
    /// Runtime error during execution.
    #[error("{0}")]
    Runtime(String),
    /// Frontmatter blob failed to decode for one note.
    #[error(transparent)]
    PageRow(#[from] crate::page_row::PageRowError),
}

/// Maximum working rows generated during query pipeline expansion (e.g. FLATTEN).
const MAX_EXPANDED_ROWS: usize = 50_000;

/// A row during query execution: a single page, a borrowed task view, or a
/// group of pages produced by GROUP BY (a key plus its members).
pub(crate) enum WorkRow<'a> {
    Page(PageRow),
    Task(TaskRowRef<'a>),
    Group {
        key: TypedValue,
        members: Vec<PageRow>,
        group_by_path: Option<Vec<String>>,
    },
}

impl<'a> WorkRow<'a> {
    pub(crate) fn ctx<'b>(
        &'b self,
        today: NaiveDate,
        key_ids: Option<&'b HashMap<String, u32>>,
    ) -> EvalCtx<'b> {
        match self {
            WorkRow::Page(page) => match key_ids {
                Some(ids) => EvalCtx::page_with_key_ids_at(page, ids, today),
                None => EvalCtx::page_at(page, today),
            },
            WorkRow::Task(task) => EvalCtx::task_row_at(task, key_ids, today),
            WorkRow::Group {
                key,
                members,
                group_by_path,
            } => match key_ids {
                Some(ids) => EvalCtx::group_with_key_ids_at(
                    key,
                    members,
                    group_by_path.as_deref(),
                    ids,
                    today,
                ),
                None => EvalCtx::group_at(key, members, group_by_path.as_deref(), today),
            },
        }
    }

    pub(crate) fn path(&self) -> &str {
        match self {
            WorkRow::Page(page) => &page.path,
            WorkRow::Task(task) => task.path(),
            WorkRow::Group { members, .. } => members
                .iter()
                .map(|m| m.path.as_str())
                .min()
                .unwrap_or(""),
        }
    }
}

fn row_path<'a>(row: &'a WorkRow<'_>) -> &'a str {
    row.path()
}

/// Helper node for bounded Heap in Top-K selection.
struct TopKNode<'a> {
    key: TypedValue,
    row: WorkRow<'a>,
    desc: bool,
}

impl PartialEq for TopKNode<'_> {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Equal
    }
}
impl Eq for TopKNode<'_> {}

impl PartialOrd for TopKNode<'_> {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for TopKNode<'_> {
    fn cmp(&self, other: &Self) -> Ordering {
        let key = compare_typed(&self.key, &other.key);
        let key = if self.desc { key.reverse() } else { key };
        key.then_with(|| row_path(&self.row).cmp(row_path(&other.row)))
    }
}

fn select_top_k<'a>(
    rows: Vec<WorkRow<'a>>,
    expr: &Expr,
    k: usize,
    desc: bool,
    today: NaiveDate,
    key_ids: &HashMap<String, u32>,
) -> Vec<WorkRow<'a>> {
    let mut heap: BinaryHeap<TopKNode<'a>> = BinaryHeap::with_capacity(k + 1);
    for row in rows {
        let key = eval_to_typed(expr, &row.ctx(today, Some(key_ids)));
        if heap.len() < k {
            heap.push(TopKNode { key, row, desc });
            continue;
        }
        let candidate = TopKNode { key, row, desc };
        if heap
            .peek()
            .is_some_and(|top| candidate.cmp(top) == Ordering::Less)
        {
            heap.pop();
            heap.push(candidate);
        }
    }
    let mut nodes: Vec<TopKNode<'a>> = heap.into_vec();
    nodes.sort();
    nodes.into_iter().map(|n| n.row).collect()
}

/// Sort rows using a Schwartzian Transform: pre-evaluates sort expressions once per row,
/// sorts row indexes, optionally truncates to `limit`, then reconstructs the rows.
fn sort_rows_schwartzian<'a>(
    rows: Vec<WorkRow<'a>>,
    fields: &[SortField],
    limit: Option<usize>,
    today: NaiveDate,
    key_ids: &HashMap<String, u32>,
) -> Vec<WorkRow<'a>> {
    let mut sort_keys: Vec<(Vec<TypedValue>, usize)> = rows
        .iter()
        .enumerate()
        .map(|(idx, row)| {
            let ctx = row.ctx(today, Some(key_ids));
            let keys = fields.iter().map(|f| eval_to_typed(&f.expr, &ctx)).collect();
            (keys, idx)
        })
        .collect();

    sort_keys.sort_by(|(ka, ia), (kb, ib)| {
        for (f, (va, vb)) in fields.iter().zip(ka.iter().zip(kb.iter())) {
            let mut cmp = compare_typed(va, vb);
            if f.direction == SortDirection::Desc {
                cmp = cmp.reverse();
            }
            if cmp != Ordering::Equal {
                return cmp;
            }
        }
        row_path(&rows[*ia]).cmp(row_path(&rows[*ib]))
    });

    if let Some(k) = limit {
        if rows.len() > k {
            sort_keys.truncate(k);
        }
    }

    let mut row_slots: Vec<Option<WorkRow<'a>>> = rows.into_iter().map(Some).collect();
    sort_keys
        .into_iter()
        .filter_map(|(_, idx)| row_slots[idx].take())
        .collect()
}

#[allow(clippy::too_many_arguments)]
fn page_rows_for_query<'a>(
    vault: &'a Vault,
    compiled: Option<&CompiledSource>,
    candidate_paths: Option<&[String]>,
    projected_keys: Option<&HashSet<String>>,
    projected_ids: Option<&HashSet<u32>>,
    needs_tags: bool,
    needs_links: bool,
    leading_where: &[&Expr],
    today: NaiveDate,
    key_ids: &HashMap<String, u32>,
) -> Result<Vec<WorkRow<'a>>, DqlError> {
    if leading_where.is_empty() {
        return Ok(build_page_rows_projected(
            vault,
            compiled,
            candidate_paths,
            projected_keys,
            projected_ids,
            needs_tags,
            needs_links,
        )?
        .into_iter()
        .map(WorkRow::Page)
        .collect());
    }
    let capacity = if candidate_paths.is_some() {
        64
    } else if compiled.is_none() {
        vault.note_count()
    } else {
        64
    };
    let mut rows = Vec::with_capacity(capacity);
    let needs_match = compiled.is_some_and(|source| !source.candidates_are_exact());
    let push_candidate = |path: &str,
                              meta: basalt_vault::MetadataRef<'_>,
                              rows: &mut Vec<WorkRow<'a>>|
     -> Result<(), PageRowError> {
        if needs_match {
            let folder = path.rfind('/').map(|i| &path[..i]).unwrap_or("");
            let tags = meta.tags();
            let links = meta.links();
            if compiled.is_some_and(|source| !source.matches(path, folder, &tags, &links)) {
                return Ok(());
            }
        }
        let page = build_page_row(
            vault,
            path,
            meta,
            projected_keys,
            projected_ids,
            needs_tags,
            needs_links,
            false,
        )?;
        let matched = leading_where.iter().all(|expr| {
            eval_expr(
                expr,
                &EvalCtx::page_with_key_ids_at(&page, key_ids, today),
            )
        });
        if matched {
            rows.push(WorkRow::Page(page));
        }
        Ok(())
    };
    if let Some(paths) = candidate_paths {
        for path in paths {
            if let Some(meta) = vault.metadata(path) {
                push_candidate(path, meta, &mut rows)?;
            }
        }
    } else {
        for (_node_id, path, meta) in vault.notes() {
            push_candidate(path, meta, &mut rows)?;
        }
    }
    Ok(rows)
}

/// Execute a DQL query against the vault's indexed metadata.
pub fn execute_query(vault: &Vault, dql: &str) -> Result<QueryResult, DqlError> {
    let plan = basalt_parser::parse_query(dql)?;
    if let Some(reason) = crate::source_resolve::unsupported_source(plan.from.as_ref()) {
        return Err(DqlError::Runtime(reason.to_string()));
    }
    let today = current_today();

    let is_task = plan.query_type == QueryType::Task;

    // 1. Column projection analysis & predicate push-down
    let (mut projected_keys, select_needs_tags, select_needs_links) =
        collect_query_projection(&plan);
    if is_task {
        if let Some(keys) = projected_keys.as_mut() {
            keys.extend(crate::task_row::task_projection_keys());
        }
    }
    // Task predicates reference synthesized task fields, so they cannot be
    // pushed into page filtering; TASK applies every WHERE in the row loop.
    let leading_where_count = if is_task {
        0
    } else {
        plan.commands
            .iter()
            .take_while(|command| matches!(command, DataCommand::Where(_)))
            .count()
    };
    let leading_where: Vec<&Expr> = plan.commands[..leading_where_count]
        .iter()
        .filter_map(|command| match command {
            DataCommand::Where(expr) => Some(expr),
            _ => None,
        })
        .collect();
    let (filter_keys, filter_needs_tags, filter_needs_links) = if is_task {
        (HashSet::new(), false, false)
    } else {
        collect_filter_projection(&leading_where)
    };
    if let Some(keys) = projected_keys.as_mut() {
        keys.extend(filter_keys);
    }
    let needs_tags = select_needs_tags || filter_needs_tags;
    let needs_links = select_needs_links || filter_needs_links;
    let frontmatter_key_ids: HashMap<String, u32> = projected_keys
        .as_ref()
        .into_iter()
        .flat_map(|keys| keys.iter())
        .filter_map(|key| {
            vault
                .frontmatter_pool()
                .get(key)
                .map(|id| (key.clone(), id))
        })
        .collect();
    let projected_ids: Option<HashSet<u32>> = projected_keys
        .as_ref()
        .map(|_| frontmatter_key_ids.values().copied().collect());

    let compiled = CompiledSource::compile(vault, plan.from.as_ref());
    let candidate_paths = compiled
        .as_ref()
        .and_then(|source| source.candidate_paths(vault));

    let mut rows: Vec<WorkRow<'_>> = if is_task {
        let (refs, errors) = crate::task_row::build_task_row_refs_collecting(
            vault,
            compiled.as_ref(),
            candidate_paths.as_deref(),
            projected_keys.as_ref(),
            projected_ids.as_ref(),
            needs_tags,
            needs_links,
        );
        if let Some(error) = errors.into_iter().next() {
            return Err(DqlError::PageRow(error));
        }
        refs.into_iter().map(WorkRow::Task).collect()
    } else {
        page_rows_for_query(
            vault,
            compiled.as_ref(),
            candidate_paths.as_deref(),
            projected_keys.as_ref(),
            projected_ids.as_ref(),
            needs_tags,
            needs_links,
            &leading_where,
            today,
            &frontmatter_key_ids,
        )?
    };

    // Data commands execute in written order (Dataview semantics): each
    // transforms the current row set, so `LIMIT 5 SORT ...` limits before
    // sorting and a mid-chain GROUP BY is legal.

    if !plan
        .commands
        .iter()
        .any(|c| matches!(c, DataCommand::Sort(_)))
    {
        rows.sort_by(|a, b| row_path(a).cmp(row_path(b)));
    }
    let mut total = rows.len();
    let mut seen_limit = false;
    let mut cmd_idx = leading_where_count;

    while cmd_idx < plan.commands.len() {
        match &plan.commands[cmd_idx] {
            DataCommand::Where(expr) => {
                rows.retain(|r| {
                    eval_expr(expr, &r.ctx(today, Some(&frontmatter_key_ids)))
                });
                cmd_idx += 1;
            }
            DataCommand::Sort(fields) => {
                if fields.is_empty() {
                    cmd_idx += 1;
                    continue;
                }

                // Check if immediately followed by LIMIT k (Top-K Heap Selection optimization)
                let next_limit = match plan.commands.get(cmd_idx + 1) {
                    Some(DataCommand::Limit(k)) => Some(usize::try_from(*k).unwrap_or(usize::MAX)),
                    _ => None,
                };

                if let Some(k) = next_limit {
                    total = rows.len();
                    seen_limit = true;

                    if k == 0 {
                        rows.clear();
                    } else if fields.len() == 1 && rows.len() > k {
                        // Top-K Selection: O(N log k) streaming heap selection
                        rows = select_top_k(
                            rows,
                            &fields[0].expr,
                            k,
                            matches!(fields[0].direction, SortDirection::Desc),
                            today,
                            &frontmatter_key_ids,
                        );
                    } else {
                        rows = sort_rows_schwartzian(
                            rows,
                            fields,
                            Some(k),
                            today,
                            &frontmatter_key_ids,
                        );
                    }

                    // Handled both Sort and Limit together
                    cmd_idx += 2;
                } else {
                    rows = sort_rows_schwartzian(
                        rows,
                        fields,
                        None,
                        today,
                        &frontmatter_key_ids,
                    );
                    cmd_idx += 1;
                }
            }
            DataCommand::GroupBy { expr, .. } => {
                rows = group_rows(rows, expr, today, &frontmatter_key_ids);
                cmd_idx += 1;
            }
            DataCommand::Flatten { expr, alias } => {
                // FLATTEN: evaluate the expression per page row. When the
                // result is a List, split the row into N rows (one per
                // element) with each element injected under the alias.
                // An empty list or null yields 0 rows (Dataview semantics).
                // Scalar results inject as-is.
                let flat_name = alias.clone().unwrap_or_else(|| expr_text(expr));
                let mut new_rows: Vec<WorkRow<'_>> = Vec::new();
                for r in rows.drain(..) {
                    let p = match r {
                        WorkRow::Page(p) => p,
                        WorkRow::Task(task) => task.to_page_row(),
                        other @ WorkRow::Group { .. } => {
                            new_rows.push(other);
                            if new_rows.len() > MAX_EXPANDED_ROWS {
                                return Err(DqlError::EvaluationLimitExceeded(format!(
                                    "working set beyond {} rows limit",
                                    MAX_EXPANDED_ROWS
                                )));
                            }
                            continue;
                        }
                    };
                    let val = eval_to_typed(
                        expr,
                        &EvalCtx::page_with_key_ids_at(&p, &frontmatter_key_ids, today),
                    );
                    match val {
                        // DataView flattens an empty list to zero rows:
                        // the page contributes nothing.
                        TypedValue::List { items } if items.is_empty() => {}
                        TypedValue::List { items } => {
                            for item in items {
                                let mut clone = p.clone();
                                clone.frontmatter.push(DecodedFrontmatterProperty {
                                    key_id: frontmatter_key_ids.get(&flat_name).copied(),
                                    key: flat_name.clone(),
                                    value: item,
                                });
                                new_rows.push(WorkRow::Page(clone));
                                if new_rows.len() > MAX_EXPANDED_ROWS {
                                    return Err(DqlError::EvaluationLimitExceeded(format!(
                                        "flatten expanded working set beyond {} rows limit",
                                        MAX_EXPANDED_ROWS
                                    )));
                                }
                            }
                        }
                        _ => {
                            let mut page = p;
                            page.frontmatter.push(DecodedFrontmatterProperty {
                                key_id: frontmatter_key_ids.get(&flat_name).copied(),
                                key: flat_name.clone(),
                                value: val,
                            });
                            new_rows.push(WorkRow::Page(page));
                            if new_rows.len() > MAX_EXPANDED_ROWS {
                                return Err(DqlError::EvaluationLimitExceeded(format!(
                                    "flatten expanded working set beyond {} rows limit",
                                    MAX_EXPANDED_ROWS
                                )));
                            }
                        }
                    }
                }
                rows = new_rows;
                cmd_idx += 1;
            }
            DataCommand::Limit(n) => {
                total = rows.len();
                seen_limit = true;
                rows.truncate(usize::try_from(*n).unwrap_or(usize::MAX));
                cmd_idx += 1;
            }
        }
    }

    if !seen_limit {
        total = rows.len();
    }

    // Build columns + rows
    match plan.query_type {
        QueryType::Table => {
            execute_table_query(&plan, &rows, total, today, &frontmatter_key_ids)
        }
        QueryType::List => {
            execute_list_query(&plan, &rows, total, today, &frontmatter_key_ids)
        }
        QueryType::Calendar(_) => {
            execute_calendar_query(&plan, &rows, total, today, &frontmatter_key_ids)
        }
        QueryType::Task => {
            execute_task_rows(&plan, &rows, total, today, &frontmatter_key_ids)
        }
    }
}
