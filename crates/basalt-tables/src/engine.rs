use std::cmp::Ordering;
use std::collections::BinaryHeap;

use crate::task_query::{execute_task_query, TaskFilter, TaskQuery, TaskQueryError, TaskSort};
use basalt_parser::query::{
    CompareOp, DataCommand, Expr, Literal, QueryPlan, QueryType, SortDirection,
    SourceFilter,
};
use basalt_types::{compare_typed, TypedValue};
use basalt_vault::Vault;

use crate::query::QueryResult;

use crate::expr::{collect_query_projection, eval_expr, eval_to_typed, EvalCtx};
use crate::grouping::group_rows;
use crate::output::{execute_list_query, execute_table_query, expr_text};
use crate::page_row::{build_page_rows_projected, PageRow};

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
    /// Task-query pipeline failure, surfaced typed instead of wrapped in
    /// [`DqlError::Runtime`].
    #[error(transparent)]
    Task(#[from] TaskQueryError),
}

/// Maximum working rows generated during query pipeline expansion (e.g. FLATTEN).
const MAX_EXPANDED_ROWS: usize = 50_000;

/// A row during query execution: a single page, or a group of pages produced
/// by GROUP BY (a key plus its members).
pub(crate) enum WorkRow {
    Page(PageRow),
    Group {
        key: TypedValue,
        members: Vec<PageRow>,
        group_by_path: Option<Vec<String>>,
    },
}

impl WorkRow {
    pub(crate) fn ctx(&self) -> EvalCtx<'_> {
        match self {
            WorkRow::Page(page) => EvalCtx::Page(page),
            WorkRow::Group {
                key,
                members,
                group_by_path,
            } => EvalCtx::Group {
                key,
                members,
                group_by_path: group_by_path.as_deref(),
            },
        }
    }
}

/// Helper node for bounded Heap in Top-K selection.
struct TopKNode {
    key: TypedValue,
    row: WorkRow,
    desc: bool,
}

impl PartialEq for TopKNode {
    fn eq(&self, other: &Self) -> bool {
        compare_typed(&self.key, &other.key) == Ordering::Equal
    }
}
impl Eq for TopKNode {}

impl PartialOrd for TopKNode {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for TopKNode {
    fn cmp(&self, other: &Self) -> Ordering {
        let cmp = compare_typed(&self.key, &other.key);
        if self.desc {
            cmp.reverse()
        } else {
            cmp
        }
    }
}

fn select_top_k(rows: Vec<WorkRow>, expr: &Expr, k: usize, desc: bool) -> Vec<WorkRow> {
    let mut heap: BinaryHeap<TopKNode> = BinaryHeap::with_capacity(k + 1);
    for row in rows {
        let key = eval_to_typed(expr, &row.ctx());
        if heap.len() < k {
            heap.push(TopKNode { key, row, desc });
        } else if let Some(top) = heap.peek() {
            let keep = if desc {
                compare_typed(&key, &top.key) == Ordering::Greater
            } else {
                compare_typed(&key, &top.key) == Ordering::Less
            };
            if keep {
                heap.pop();
                heap.push(TopKNode { key, row, desc });
            }
        }
    }
    let mut nodes: Vec<TopKNode> = heap.into_vec();
    nodes.sort_by(|a, b| {
        let cmp = compare_typed(&a.key, &b.key);
        if desc {
            cmp.reverse()
        } else {
            cmp
        }
    });
    nodes.into_iter().map(|n| n.row).collect()
}

/// Execute a DQL query against the vault's indexed metadata.
pub fn execute_query(vault: &Vault, dql: &str) -> Result<QueryResult, DqlError> {
    execute_query_with_root(vault, dql, None)
}

/// Execute a DQL query with an explicit vault root path for path normalization.
pub fn execute_query_with_root(
    vault: &Vault,
    dql: &str,
    vault_root: Option<&str>,
) -> Result<QueryResult, DqlError> {
    let plan = basalt_parser::parse_query(dql)?;

    if plan.query_type == QueryType::Task {
        let task_query = plan_to_task_query(&plan);
        return execute_task_query(vault, Some(&task_query)).map_err(DqlError::from);
    }

    // 1. Column projection analysis & predicate push-down
    let (projected_keys, needs_tags, needs_links) = collect_query_projection(&plan);
    let mut rows: Vec<WorkRow> = build_page_rows_projected(
        vault,
        plan.from.as_ref(),
        projected_keys.as_ref(),
        needs_tags,
        needs_links,
        vault_root,
    )
    .into_iter()
    .map(WorkRow::Page)
    .collect();

    // Data commands execute in written order (Dataview semantics): each
    // transforms the current row set, so `LIMIT 5 SORT ...` limits before
    // sorting and a mid-chain GROUP BY is legal.
    let mut total = rows.len();
    let mut seen_limit = false;
    let mut cmd_idx = 0;

    while cmd_idx < plan.commands.len() {
        match &plan.commands[cmd_idx] {
            DataCommand::Where(expr) => {
                rows.retain(|r| eval_expr(expr, &r.ctx()));
                cmd_idx += 1;
            }
            DataCommand::Sort(fields) => {
                if fields.is_empty() {
                    cmd_idx += 1;
                    continue;
                }

                // Check if immediately followed by LIMIT k (Top-K Heap Selection optimization)
                let next_limit = if cmd_idx + 1 < plan.commands.len() {
                    match plan.commands[cmd_idx + 1] {
                        DataCommand::Limit(k) => Some(k as usize),
                        _ => None,
                    }
                } else {
                    None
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
                        );
                    } else {
                        // Multi-column or rows.len() <= k sort with Schwartzian Transform
                        let mut sort_keys: Vec<(Vec<TypedValue>, usize)> = rows
                            .iter()
                            .enumerate()
                            .map(|(idx, row)| {
                                let keys = fields
                                    .iter()
                                    .map(|f| eval_to_typed(&f.expr, &row.ctx()))
                                    .collect();
                                (keys, idx)
                            })
                            .collect();

                        sort_keys.sort_by(|(ka, _), (kb, _)| {
                            for (f, (va, vb)) in fields.iter().zip(ka.iter().zip(kb.iter())) {
                                let mut cmp = compare_typed(va, vb);
                                if f.direction == SortDirection::Desc {
                                    cmp = cmp.reverse();
                                }
                                if cmp != Ordering::Equal {
                                    return cmp;
                                }
                            }
                            Ordering::Equal
                        });

                        if rows.len() > k {
                            sort_keys.truncate(k);
                        }

                        let mut row_slots: Vec<Option<WorkRow>> =
                            rows.into_iter().map(Some).collect();
                        rows = sort_keys
                            .into_iter()
                            .filter_map(|(_, idx)| row_slots[idx].take())
                            .collect();
                    }

                    // Handled both Sort and Limit together
                    cmd_idx += 2;
                } else {
                    // Schwartzian Transform: pre-evaluate sort key once per row
                    let mut sort_keys: Vec<(Vec<TypedValue>, usize)> = rows
                        .iter()
                        .enumerate()
                        .map(|(idx, row)| {
                            let keys = fields
                                .iter()
                                .map(|f| eval_to_typed(&f.expr, &row.ctx()))
                                .collect();
                            (keys, idx)
                        })
                        .collect();

                    sort_keys.sort_by(|(ka, _), (kb, _)| {
                        for (f, (va, vb)) in fields.iter().zip(ka.iter().zip(kb.iter())) {
                            let mut cmp = compare_typed(va, vb);
                            if f.direction == SortDirection::Desc {
                                cmp = cmp.reverse();
                            }
                            if cmp != Ordering::Equal {
                                return cmp;
                            }
                        }
                        Ordering::Equal
                    });

                    let mut row_slots: Vec<Option<WorkRow>> = rows.into_iter().map(Some).collect();
                    rows = sort_keys
                        .into_iter()
                        .filter_map(|(_, idx)| row_slots[idx].take())
                        .collect();

                    cmd_idx += 1;
                }
            }
            DataCommand::GroupBy { expr, .. } => {
                rows = group_rows(rows, expr);
                cmd_idx += 1;
            }
            DataCommand::Flatten { expr, alias } => {
                // FLATTEN: evaluate the expression per page row. When the
                // result is a List, split the row into N rows (one per
                // element) with each element injected under the alias.
                // An empty list or null yields 0 rows (Dataview semantics).
                // Scalar results inject as-is.
                let flat_name = alias.clone().unwrap_or_else(|| expr_text(expr));
                let mut new_rows: Vec<WorkRow> = Vec::new();
                for r in rows.drain(..) {
                    match r {
                        WorkRow::Page(p) => {
                            let val = eval_to_typed(expr, &EvalCtx::Page(&p));
                            match val {
                                TypedValue::List { items } if !items.is_empty() => {
                                    for item in items {
                                        let mut clone = p.clone();
                                        clone.frontmatter.push((flat_name.clone(), item));
                                        new_rows.push(WorkRow::Page(clone));
                                        if new_rows.len() > MAX_EXPANDED_ROWS {
                                            return Err(DqlError::EvaluationLimitExceeded(
                                                format!(
                                                "flatten expanded working set beyond {} rows limit",
                                                MAX_EXPANDED_ROWS
                                            ),
                                            ));
                                        }
                                    }
                                }
                                _ => {
                                    let mut page = p;
                                    page.frontmatter.push((flat_name.clone(), val));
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
                        other => {
                            new_rows.push(other);
                            if new_rows.len() > MAX_EXPANDED_ROWS {
                                return Err(DqlError::EvaluationLimitExceeded(format!(
                                    "working set beyond {} rows limit",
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
                rows.truncate(*n as usize);
                cmd_idx += 1;
            }
        }
    }

    if !seen_limit {
        total = rows.len();
    }

    // Build columns + rows
    match plan.query_type {
        QueryType::Table => execute_table_query(&plan, &rows, total),
        QueryType::List => execute_list_query(&rows, total),
        QueryType::Task => unreachable!("Task queries handled early"),
    }
}

fn plan_to_task_query(plan: &QueryPlan) -> TaskQuery {
    let mut filters = Vec::new();
    let mut sorts = Vec::new();
    let mut limit = None;

    if let Some(ref from) = plan.from {
        collect_source_task_filters(from, &mut filters);
    }

    for cmd in &plan.commands {
        match cmd {
            DataCommand::Where(expr) => {
                collect_where_task_filters(expr, &mut filters);
            }
            DataCommand::Sort(sort_fields) => {
                for sf in sort_fields {
                    if let Expr::Field(field) = &sf.expr {
                        if let Some(first) = field.0.first() {
                            sorts.push(TaskSort {
                                field: first.clone(),
                                reverse: matches!(sf.direction, SortDirection::Desc),
                            });
                        }
                    }
                }
            }
            DataCommand::Limit(n) => {
                limit = Some(*n as usize);
            }
            _ => {}
        }
    }

    TaskQuery {
        filters,
        sorts,
        groups: vec![],
        limit,
    }
}

fn collect_source_task_filters(src: &SourceFilter, filters: &mut Vec<TaskFilter>) {
    match src {
        SourceFilter::Tag(t) => {
            filters.push(TaskFilter {
                field: "tags".into(),
                op: "includes".into(),
                value: t.trim_start_matches('#').into(),
            });
        }
        SourceFilter::Folder(f) => {
            let trimmed = f.trim_matches('"').trim_matches('/');
            if !trimmed.is_empty() {
                filters.push(TaskFilter {
                    field: "folder".into(),
                    op: "includes".into(),
                    value: trimmed.into(),
                });
            }
        }
        SourceFilter::Link(l) => {
            filters.push(TaskFilter {
                field: "path".into(),
                op: "includes".into(),
                value: l.clone(),
            });
        }
        SourceFilter::And(a, b) => {
            collect_source_task_filters(a, filters);
            collect_source_task_filters(b, filters);
        }
        _ => {}
    }
}

fn collect_where_task_filters(expr: &Expr, filters: &mut Vec<TaskFilter>) {
    match expr {
        Expr::And(left, right) => {
            collect_where_task_filters(left, filters);
            collect_where_task_filters(right, filters);
        }
        Expr::Not(inner) => {
            if let Expr::Field(f) = &**inner {
                let name = f.0.join(".");
                if name == "done" || name == "completed" {
                    filters.push(TaskFilter {
                        field: "status".into(),
                        op: "not_done".into(),
                        value: "".into(),
                    });
                }
            }
        }
        Expr::Field(f) => {
            let name = f.0.join(".");
            if name == "done" || name == "completed" {
                filters.push(TaskFilter {
                    field: "status".into(),
                    op: "done".into(),
                    value: "".into(),
                });
            }
        }
        Expr::Comparison { left, op, right } => {
            if let (Expr::Field(f), Expr::Literal(lit)) = (&**left, &**right) {
                let field_name = f.0.join(".");
                let val_str = match lit {
                    Literal::Text(s) => s.clone(),
                    Literal::Number(n) => n.to_string(),
                    Literal::Bool(b) => b.to_string(),
                    Literal::Null => "".to_string(),
                    Literal::List(_) => "".to_string(),
                };
                if (field_name == "status" || field_name == "completed")
                    && (val_str == "done" || val_str == "true")
                    && *op == CompareOp::Eq
                {
                    filters.push(TaskFilter {
                        field: "status".into(),
                        op: "done".into(),
                        value: "".into(),
                    });
                    return;
                }
                if (field_name == "status" || field_name == "completed")
                    && (val_str == "todo" || val_str == "false")
                    && *op == CompareOp::Eq
                {
                    filters.push(TaskFilter {
                        field: "status".into(),
                        op: "not_done".into(),
                        value: "".into(),
                    });
                    return;
                }

                let op_str = match op {
                    CompareOp::Eq => "equals",
                    CompareOp::Ne => "not_equals",
                    CompareOp::Lt => {
                        if matches!(
                            field_name.as_str(),
                            "due" | "scheduled" | "start" | "created" | "happens"
                        ) {
                            "before"
                        } else {
                            "below"
                        }
                    }
                    CompareOp::Gt => {
                        if matches!(
                            field_name.as_str(),
                            "due" | "scheduled" | "start" | "created" | "happens"
                        ) {
                            "after"
                        } else {
                            "above"
                        }
                    }
                    CompareOp::Le => "on_or_before",
                    CompareOp::Ge => "on_or_after",
                    CompareOp::Contains | CompareOp::In => "includes",
                };

                filters.push(TaskFilter {
                    field: field_name,
                    op: op_str.into(),
                    value: val_str,
                });
            }
        }
        _ => {}
    }
}
