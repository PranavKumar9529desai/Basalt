use crate::output::execute_calendar_query;
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet};

use basalt_parser::query::{DataCommand, Expr, QueryType, SortDirection, SortField};
use basalt_types::{compare_typed, DecodedFrontmatterProperty, TypedValue};
use basalt_vault::Vault;

use crate::query::QueryResult;

use crate::expr::{
    collect_filter_frontmatter_keys, collect_query_projection, eval_expr, eval_to_typed, EvalCtx,
};
use crate::grouping::group_rows;
use crate::output::{execute_list_query, execute_table_query, execute_task_rows, expr_text};
use crate::page_row::{build_page_row, build_page_rows_projected, PageRow};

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
    pub(crate) fn ctx_with_key_ids<'a>(&'a self, key_ids: &'a HashMap<String, u32>) -> EvalCtx<'a> {
        match self {
            WorkRow::Page(page) => EvalCtx::PageWithKeyIds { page, key_ids },
            WorkRow::Group {
                key,
                members,
                group_by_path,
            } => EvalCtx::GroupWithKeyIds {
                key,
                members,
                group_by_path: group_by_path.as_deref(),
                key_ids,
            },
        }
    }
}

fn row_path(row: &WorkRow) -> &str {
    match row {
        WorkRow::Page(page) => &page.path,
        WorkRow::Group { members, .. } => {
            // shortcut: scans group members, acceptable for small groups; index the minimum path if group sizes grow.
            members.iter().map(|m| m.path.as_str()).min().unwrap_or("")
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
        self.cmp(other) == Ordering::Equal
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
        let key = compare_typed(&self.key, &other.key);
        let key = if self.desc { key.reverse() } else { key };
        key.then_with(|| row_path(&self.row).cmp(row_path(&other.row)))
    }
}

fn select_top_k(rows: Vec<WorkRow>, expr: &Expr, k: usize, desc: bool) -> Vec<WorkRow> {
    let mut heap: BinaryHeap<TopKNode> = BinaryHeap::with_capacity(k + 1);
    for row in rows {
        let key = eval_to_typed(expr, &row.ctx());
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
    let mut nodes: Vec<TopKNode> = heap.into_vec();
    nodes.sort();
    nodes.into_iter().map(|n| n.row).collect()
}

/// Sort rows using a Schwartzian Transform: pre-evaluates sort expressions once per row,
/// sorts row indexes, optionally truncates to `limit`, then reconstructs the rows.
fn sort_rows_schwartzian(
    rows: Vec<WorkRow>,
    fields: &[SortField],
    limit: Option<usize>,
) -> Vec<WorkRow> {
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

    let mut row_slots: Vec<Option<WorkRow>> = rows.into_iter().map(Some).collect();
    sort_keys
        .into_iter()
        .filter_map(|(_, idx)| row_slots[idx].take())
        .collect()
}

/// Execute a DQL query against the vault's indexed metadata.
pub fn execute_query(vault: &Vault, dql: &str) -> Result<QueryResult, DqlError> {
    let plan = basalt_parser::parse_query(dql)?;

    let outgoing = crate::source_resolve::resolve_outgoing(vault, plan.from.as_ref());
    if let Some(reason) = crate::source_resolve::unsupported_source(plan.from.as_ref()) {
        return Err(DqlError::Runtime(reason.to_string()));
    }

    let is_task = plan.query_type == QueryType::Task;

    // 1. Column projection analysis & predicate push-down
    let (mut projected_keys, needs_tags, needs_links) = collect_query_projection(&plan);
    if is_task {
        if let Some(keys) = projected_keys.as_mut() {
            keys.extend(crate::task_row::task_projection_keys());
        }
    }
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
    let filter_keys = collect_filter_frontmatter_keys(&leading_where);
    let filter_ids: HashSet<u32> = filter_keys
        .iter()
        .filter_map(|key| frontmatter_key_ids.get(key).copied())
        .collect();
    let mut rows = Vec::with_capacity(if plan.from.is_some() {
        64
    } else {
        vault.note_count()
    });
    if is_task {
        rows.extend(
            crate::task_row::build_task_rows(
                vault,
                plan.from.as_ref(),
                projected_keys.as_ref(),
                projected_ids.as_ref(),
                needs_tags,
                needs_links,
                Some(&outgoing),
            )?
            .into_iter()
            .map(WorkRow::Page),
        );
    } else if leading_where.is_empty() {
        rows.extend(
            build_page_rows_projected(
                vault,
                plan.from.as_ref(),
                projected_keys.as_ref(),
                projected_ids.as_ref(),
                needs_tags,
                needs_links,
                Some(&outgoing),
            )?
            .into_iter()
            .map(WorkRow::Page),
        );
    } else {
        for (_node_id, path, meta) in vault.notes() {
            let folder = path.rfind('/').map(|i| &path[..i]).unwrap_or("");
            let tags = meta.tags();
            let links = meta.links();
            if plan.from.as_ref().is_some_and(|source| {
                !crate::page_row::matches_source_with(
                    Some(path),
                    folder,
                    &tags,
                    &links,
                    source,
                    Some(&outgoing),
                )
            }) {
                continue;
            }
            let candidate = build_page_row(
                vault,
                path,
                meta,
                Some(&filter_keys),
                Some(&filter_ids),
                needs_tags,
                needs_links,
                false,
            )?;
            if !leading_where.iter().all(|expr| {
                eval_expr(
                    expr,
                    &EvalCtx::PageWithKeyIds {
                        page: &candidate,
                        key_ids: &frontmatter_key_ids,
                    },
                )
            }) {
                continue;
            }
            let page = if projected_keys.as_ref() == Some(&filter_keys) {
                candidate
            } else {
                build_page_row(
                    vault,
                    path,
                    meta,
                    projected_keys.as_ref(),
                    projected_ids.as_ref(),
                    needs_tags,
                    needs_links,
                    false,
                )?
            };
            rows.push(WorkRow::Page(page));
        }
    }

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
                rows.retain(|r| eval_expr(expr, &r.ctx_with_key_ids(&frontmatter_key_ids)));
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
                        );
                    } else {
                        rows = sort_rows_schwartzian(rows, fields, Some(k));
                    }

                    // Handled both Sort and Limit together
                    cmd_idx += 2;
                } else {
                    rows = sort_rows_schwartzian(rows, fields, None);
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
        QueryType::Table => execute_table_query(&plan, &rows, total),
        QueryType::List => execute_list_query(&plan, &rows, total),
        QueryType::Calendar(_) => execute_calendar_query(&plan, &rows, total),
        QueryType::Task => execute_task_rows(&plan, &rows, total),
    }
}
