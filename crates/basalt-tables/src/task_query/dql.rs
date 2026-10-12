//! Translation from parsed DQL [`QueryPlan`] into [`TaskQuery`].

use basalt_parser::query::{
    CompareOp, DataCommand, Expr, Literal, QueryPlan, SortDirection, SourceFilter,
};

use super::types::{TaskFilter, TaskQuery, TaskSort};

/// Translate a parsed DQL query plan into a [`TaskQuery`].
pub fn plan_to_task_query(plan: &QueryPlan) -> TaskQuery {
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
                } else if name == "blocked" || name == "is_blocked" {
                    filters.push(TaskFilter {
                        field: "is_blocked".into(),
                        op: "equals".into(),
                        value: "false".into(),
                    });
                } else if name == "blocking" || name == "is_blocking" {
                    filters.push(TaskFilter {
                        field: "is_blocking".into(),
                        op: "equals".into(),
                        value: "false".into(),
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
            } else if name == "blocked" || name == "is_blocked" {
                filters.push(TaskFilter {
                    field: "is_blocked".into(),
                    op: "equals".into(),
                    value: "true".into(),
                });
            } else if name == "blocking" || name == "is_blocking" {
                filters.push(TaskFilter {
                    field: "is_blocking".into(),
                    op: "equals".into(),
                    value: "true".into(),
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
