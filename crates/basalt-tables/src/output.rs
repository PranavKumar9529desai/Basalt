use basalt_parser::query::{CompareOp, DataCommand, Expr, Literal, QueryPlan};
use basalt_types::TypedValue;

use crate::query::{QueryColumn, QueryColumnType, QueryResult};

use crate::engine::{DqlError, WorkRow};
use crate::expr::eval_to_typed;
use crate::task_row::TaskRowRef;
use chrono::NaiveDate;
use std::collections::HashMap;
use crate::page_row::PageRow;

// ---------------------------------------------------------------------------
// DQL TABLE/LIST output (unchanged)
// ---------------------------------------------------------------------------

/// Table query: render user-specified fields as columns.
pub(crate) fn execute_table_query(
    plan: &QueryPlan,
    rows: &[WorkRow<'_>],
    total: usize,
    today: NaiveDate,
    key_ids: &HashMap<String, u32>,
) -> Result<QueryResult, DqlError> {
    let data: Vec<Vec<TypedValue>> = rows
        .iter()
        .map(|r| {
            let ctx = r.ctx(today, Some(key_ids));
            plan.fields
                .iter()
                .map(|f| eval_to_typed(&f.expr, &ctx))
                .collect()
        })
        .collect();
    let columns = table_columns(plan, &data);
    Ok(QueryResult {
        columns,
        rows: data,
        total,
    })
}

/// List query: an optional format column plus the file link (unless
/// `WITHOUT ID`).
pub(crate) fn execute_list_query(
    plan: &QueryPlan,
    rows: &[WorkRow<'_>],
    total: usize,
    today: NaiveDate,
    key_ids: &HashMap<String, u32>,
) -> Result<QueryResult, DqlError> {
    let mut columns = Vec::new();
    if !plan.without_id {
        columns.push(QueryColumn {
            name: "File".to_string(),
            type_: QueryColumnType::Link,
        });
    }
    let data: Vec<Vec<TypedValue>> = rows
        .iter()
        .map(|r| {
            let page =
                first_page(r).ok_or_else(|| DqlError::Runtime("group must have members".into()))?;
            let mut cells = Vec::with_capacity(columns.len());
            if !plan.without_id {
                cells.push(
                    link_row(page.name(), &page.path)
                        .pop()
                        .unwrap_or(TypedValue::Null),
                );
            }
            if let Some(field) = plan.fields.first() {
                let ctx = r.ctx(today, Some(key_ids));
                cells.push(eval_to_typed(&field.expr, &ctx));
            }
            Ok::<_, DqlError>(cells)
        })
        .collect::<Result<_, _>>()?;
    if let Some(field) = plan.fields.first() {
        let type_ = data
            .iter()
            .filter_map(|row| row.last())
            .find(|value| !matches!(value, TypedValue::Null))
            .map(QueryColumnType::from_typed)
            .unwrap_or(QueryColumnType::Text);
        columns.push(QueryColumn {
            name: field
                .alias
                .clone()
                .unwrap_or_else(|| expr_text(&field.expr)),
            type_,
        });
    }
    Ok(QueryResult {
        columns,
        rows: data,
        total,
    })
}

/// TASK query: a task list. One row per task (`File`, `Task`); a grouped query
/// adds a `Group` column and keeps every task in group order.
pub(crate) fn execute_task_rows(
    plan: &QueryPlan,
    rows: &[WorkRow<'_>],
    total: usize,
    _today: NaiveDate,
    _key_ids: &HashMap<String, u32>,
) -> Result<QueryResult, DqlError> {
    let grouped = plan
        .commands
        .iter()
        .any(|command| matches!(command, DataCommand::GroupBy { .. }));
    let mut columns = vec![
        QueryColumn {
            name: "File".to_string(),
            type_: QueryColumnType::Link,
        },
        QueryColumn {
            name: "Task".to_string(),
            type_: QueryColumnType::Text,
        },
    ];
    if grouped {
        columns.push(QueryColumn {
            name: "Group".to_string(),
            type_: QueryColumnType::Text,
        });
    }

    let mut data = Vec::with_capacity(rows.len());
    for row in rows {
        match row {
            WorkRow::Page(page) => data.push(task_cells(page, None)),
            WorkRow::Task(task) => data.push(task_ref_cells(task, None)),
            WorkRow::Group { key, members, .. } => {
                let group = TypedValue::Text {
                    value: key_text(key).into(),
                };
                for member in members {
                    data.push(task_cells(member, Some(group.clone())));
                }
            }
        }
    }
    // Grouped rows expand to one task per member; the `total` footer counts
    // tasks, not groups.
    let total = if grouped { data.len() } else { total };
    Ok(QueryResult {
        columns,
        rows: data,
        total,
    })
}

fn task_cells(page: &PageRow, group: Option<TypedValue>) -> Vec<TypedValue> {
    let mut cells = vec![
        TypedValue::Link {
            name: Box::new(page.name().to_string()),
            path: Box::new(page.path.clone()),
        },
        page.frontmatter
            .iter()
            .find(|property| property.key == "text")
            .map(|property| property.value.clone())
            .unwrap_or(TypedValue::Null),
    ];
    if let Some(group) = group {
        cells.push(group);
    }
    cells
}

fn task_ref_cells(task: &TaskRowRef<'_>, group: Option<TypedValue>) -> Vec<TypedValue> {
    let page = task.page();
    let mut cells = vec![
        TypedValue::Link {
            name: Box::new(page.name().to_string()),
            path: Box::new(page.path.clone()),
        },
        task.property_value("text", None)
            .unwrap_or(TypedValue::Null),
    ];
    if let Some(group) = group {
        cells.push(group);
    }
    cells
}

fn key_text(key: &TypedValue) -> String {
    match key {
        TypedValue::Text { value } => value.to_string(),
        TypedValue::Number { value } => format!("{value}"),
        TypedValue::Checkbox { value } => value.to_string(),
        TypedValue::Date { value } | TypedValue::DateTime { value } => value.to_string(),
        TypedValue::Link { name, .. } => name.as_ref().clone(),
        TypedValue::List { items } => items.len().to_string(),
        TypedValue::Duration { value } => value.to_text(),
        TypedValue::Object { value } => value
            .get("subpath")
            .filter(|value| !matches!(value, TypedValue::Null))
            .or_else(|| value.get("path"))
            .map(|value| match value {
                TypedValue::Text { value } => value.to_string(),
                _ => String::new(),
            })
            .unwrap_or_default(),
        TypedValue::Null => String::new(),
    }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Construct a link-typed value for the given name and path.
fn link_row(name: &str, path: &str) -> Vec<TypedValue> {
    vec![TypedValue::Link {
        name: Box::new(name.to_string()),
        path: Box::new(path.to_string()),
    }]
}

/// The representative page of a row (first member for a group).
fn first_page<'a>(row: &'a WorkRow<'_>) -> Option<&'a PageRow> {
    match row {
        WorkRow::Page(page) => Some(page),
        WorkRow::Task(task) => Some(task.page()),
        WorkRow::Group { members, .. } => members.first(),
    }
}

fn table_columns(plan: &QueryPlan, data: &[Vec<TypedValue>]) -> Vec<QueryColumn> {
    if plan.fields.is_empty() {
        if plan.without_id {
            return vec![];
        }
        // Default: show file link
        return vec![QueryColumn {
            name: "File".to_string(),
            type_: QueryColumnType::Link,
        }];
    }
    plan.fields
        .iter()
        .enumerate()
        .map(|(index, field)| {
            let name = field
                .alias
                .clone()
                .unwrap_or_else(|| expr_text(&field.expr));
            // Infer the type from the first non-null computed cell.
            let type_ = data
                .iter()
                .filter_map(|row| row.get(index))
                .find(|value| !matches!(value, TypedValue::Null))
                .map(QueryColumnType::from_typed)
                .unwrap_or(QueryColumnType::Text);
            QueryColumn { name, type_ }
        })
        .collect()
}

/// Render an expression as its column name when no alias is given.
pub(crate) fn expr_text(expr: &Expr) -> String {
    match expr {
        Expr::Field(f) => f.0.join("."),
        Expr::Literal(Literal::Text(s)) => s.clone(),
        Expr::Literal(Literal::Number(n)) => format!("{}", n),
        Expr::Literal(Literal::Bool(b)) => b.to_string(),
        Expr::Literal(Literal::Null) => "null".to_string(),
        Expr::Literal(Literal::Date(date)) => date.clone(),
        Expr::Literal(Literal::Duration(duration)) => crate::expr::duration_display(duration),
        Expr::Literal(Literal::Link(link)) => {
            let mut out = String::from(if link.embed { "![[" } else { "[[" });
            out.push_str(&link.path);
            if let Some(sub) = &link.subpath {
                out.push('#');
                out.push_str(sub);
            }
            if let Some(display) = &link.display {
                out.push('|');
                out.push_str(display);
            }
            out.push_str("]]");
            out
        }
        Expr::Literal(Literal::Tag(tag)) => tag.clone(),
        Expr::Binary { left, op, right } => format!(
            "{} {} {}",
            expr_text(left),
            match op {
                basalt_parser::query::BinOp::Add => "+",
                basalt_parser::query::BinOp::Sub => "-",
                basalt_parser::query::BinOp::Mul => "*",
                basalt_parser::query::BinOp::Div => "/",
                basalt_parser::query::BinOp::Rem => "%",
            },
            expr_text(right)
        ),
        Expr::Negate(inner) => format!("-{}", expr_text(inner)),
        Expr::Call { target, args } => {
            let args_s: Vec<String> = args.iter().map(expr_text).collect();
            format!("{}({})", expr_text(target), args_s.join(", "))
        }
        Expr::Index { target, index } => format!("{}[{}]", expr_text(target), expr_text(index)),
        Expr::Lambda { params, body } => {
            format!("({}) => {}", params.join(", "), expr_text(body))
        }
        Expr::Object { entries } => {
            let parts: Vec<String> = entries
                .iter()
                .map(|(key, value)| format!("{key}: {}", expr_text(value)))
                .collect();
            format!("{{ {} }}", parts.join(", "))
        }
        Expr::List { items } => {
            let parts: Vec<String> = items.iter().map(expr_text).collect();
            format!("[{}]", parts.join(", "))
        }
        Expr::Func { name, args } => {
            let args_s: Vec<String> = args.iter().map(expr_text).collect();
            format!("{}({})", name, args_s.join(", "))
        }
        Expr::Not(inner) => format!("!{}", expr_text(inner)),
        Expr::And(left, right) => format!("{} AND {}", expr_text(left), expr_text(right)),
        Expr::Or(left, right) => format!("{} OR {}", expr_text(left), expr_text(right)),
        Expr::Comparison { left, op, right } => format!(
            "{} {} {}",
            expr_text(left),
            match op {
                CompareOp::Eq => "=",
                CompareOp::Ne => "!=",
                CompareOp::Lt => "<",
                CompareOp::Gt => ">",
                CompareOp::Le => "<=",
                CompareOp::Ge => ">=",
                CompareOp::Contains => "contains",
                CompareOp::In => "in",
            },
            expr_text(right),
        ),
    }
}

/// CALENDAR query: evaluate target date expression (defaulting to `file.day`)
/// per matching row and bucket notes by resolved ISO date (`day`, `count`).
pub(crate) fn execute_calendar_query(
    plan: &QueryPlan,
    rows: &[WorkRow<'_>],
    _total: usize,
    today: NaiveDate,
    key_ids: &HashMap<String, u32>,
) -> Result<QueryResult, DqlError> {
    let default_expr = Expr::Field(basalt_parser::query::FieldRef(vec![
        "file".to_string(),
        "day".to_string(),
    ]));
    let date_expr = match &plan.query_type {
        basalt_parser::query::QueryType::Calendar(Some(expr)) => expr.as_ref(),
        _ => &default_expr,
    };

    let mut day_counts: std::collections::BTreeMap<String, usize> =
        std::collections::BTreeMap::new();
    for row in rows {
        let val = eval_to_typed(date_expr, &row.ctx(today, Some(key_ids)));
        let date_str = match val {
            TypedValue::Date { value } => value.to_string(),
            TypedValue::DateTime { value } => {
                value.split('T').next().unwrap_or(value.as_str()).to_string()
            }
            TypedValue::Text { value } => {
                let Some(d) = crate::expr::extract_iso_date(&value) else {
                    continue;
                };
                d
            }
            _ => continue,
        };
        *day_counts.entry(date_str).or_insert(0) += 1;
    }

    let columns = vec![
        QueryColumn {
            name: "day".to_string(),
            type_: QueryColumnType::Date,
        },
        QueryColumn {
            name: "count".to_string(),
            type_: QueryColumnType::Number,
        },
    ];
    let data: Vec<Vec<TypedValue>> = day_counts
        .into_iter()
        .map(|(day, count)| {
            vec![
                TypedValue::Date {
                    value: day.into(),
                },
                TypedValue::Number {
                    value: count as f64,
                },
            ]
        })
        .collect();
    let matched_total = data.len();
    Ok(QueryResult {
        columns,
        rows: data,
        total: matched_total,
    })
}
