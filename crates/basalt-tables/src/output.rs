use basalt_parser::query::{CompareOp, Expr, Literal, QueryPlan};
use basalt_types::TypedValue;

use crate::query::{QueryColumn, QueryColumnType, QueryResult};

use crate::engine::{DqlError, WorkRow};
use crate::expr::eval_to_typed;
use crate::page_row::PageRow;

// ---------------------------------------------------------------------------
// DQL TABLE/LIST output (unchanged)
// ---------------------------------------------------------------------------

/// Table query: render user-specified fields as columns.
pub(crate) fn execute_table_query(
    plan: &QueryPlan,
    rows: &[WorkRow],
    total: usize,
) -> Result<QueryResult, DqlError> {
    let columns = build_columns(plan, rows);
    let data: Vec<Vec<TypedValue>> = rows
        .iter()
        .map(|r| {
            plan.fields
                .iter()
                .map(|f| eval_to_typed(&f.expr, &r.ctx()))
                .collect()
        })
        .collect();
    Ok(QueryResult {
        columns,
        rows: data,
        total,
    })
}

/// List query: single "File" column with a link to each page.
pub(crate) fn execute_list_query(rows: &[WorkRow], total: usize) -> Result<QueryResult, DqlError> {
    let columns = vec![QueryColumn {
        name: "File".to_string(),
        type_: QueryColumnType::Link,
    }];
    let data: Vec<Vec<TypedValue>> = rows
        .iter()
        .map(|r| {
            let p =
                first_page(r).ok_or_else(|| DqlError::Runtime("group must have members".into()))?;
            Ok::<_, DqlError>(link_row(p.name(), &p.path))
        })
        .collect::<Result<_, _>>()?;
    Ok(QueryResult {
        columns,
        rows: data,
        total,
    })
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Construct a link-typed value for the given name and path.
fn link_row(name: &str, path: &str) -> Vec<TypedValue> {
    vec![TypedValue::Link {
        name: name.to_string(),
        path: path.to_string(),
    }]
}

/// The representative page of a row (first member for a group).
fn first_page(row: &WorkRow) -> Option<&PageRow> {
    match row {
        WorkRow::Page(page) => Some(page),
        WorkRow::Group { members, .. } => members.first(),
    }
}

fn build_columns(plan: &QueryPlan, rows: &[WorkRow]) -> Vec<QueryColumn> {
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
        .map(|f| {
            let name = f.alias.clone().unwrap_or_else(|| expr_text(&f.expr));
            // Infer type from first non-null value
            let type_ = rows
                .iter()
                .map(|r| eval_to_typed(&f.expr, &r.ctx()))
                .find(|val| !matches!(val, TypedValue::Null))
                .as_ref()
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
        Expr::Literal(Literal::List(items)) => {
            let parts: Vec<String> = items
                .iter()
                .map(|lit| expr_text(&Expr::Literal(lit.clone())))
                .collect();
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
    rows: &[WorkRow],
    _total: usize,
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
        let val = eval_to_typed(date_expr, &row.ctx());
        let date_str = match val {
            TypedValue::Date { value } => value,
            TypedValue::DateTime { value } => {
                value.split('T').next().unwrap_or(&value).to_string()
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
                TypedValue::Date { value: day },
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
