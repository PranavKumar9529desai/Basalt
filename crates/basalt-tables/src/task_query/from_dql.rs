use super::{
    predicate::*,
    types::{TaskQueryError, TaskSort},
};
use basalt_parser::query::{
    CompareOp, DataCommand, Expr, FieldRef, Literal, QueryPlan, SortDirection, SourceFilter,
};
use chrono::NaiveDate;

type DqlPlanParts = (
    TaskPredicate,
    Option<SourceFilter>,
    Vec<TaskSort>,
    Option<usize>,
);

pub(crate) fn from_plan(plan: &QueryPlan) -> Result<DqlPlanParts, TaskQueryError> {
    debug_assert!(matches!(
        plan.query_type,
        basalt_parser::query::QueryType::Task
    ));
    let mut predicates = Vec::new();
    let mut sorts = Vec::new();
    let mut limit = None;
    for cmd in &plan.commands {
        match cmd {
            DataCommand::Where(e) => predicates.push(from_where(e)?),
            DataCommand::Sort(fields) => {
                for field in fields {
                    let Expr::Field(FieldRef(parts)) = &field.expr else {
                        return err("TASK SORT must name a field");
                    };
                    let Some(name) = parts.first() else {
                        return err("TASK SORT must name a field");
                    };
                    sorts.push(TaskSort {
                        field: name.clone(),
                        reverse: matches!(field.direction, SortDirection::Desc),
                    });
                }
            }
            DataCommand::Limit(n) => limit = Some(usize::try_from(*n).unwrap_or(usize::MAX)),
            DataCommand::GroupBy { .. } => return err("GROUP BY is not supported in TASK queries"),
            DataCommand::Flatten { .. } => return err("FLATTEN is not supported in TASK queries"),
        }
    }
    Ok((
        TaskPredicate::And(predicates),
        plan.from.clone(),
        sorts,
        limit,
    ))
}
fn from_where(expr: &Expr) -> Result<TaskPredicate, TaskQueryError> {
    Ok(match expr {
        Expr::And(a, b) => TaskPredicate::And(vec![from_where(a)?, from_where(b)?]),
        Expr::Or(a, b) => TaskPredicate::Or(vec![from_where(a)?, from_where(b)?]),
        Expr::Not(e) => TaskPredicate::Not(Box::new(from_where(e)?)),
        Expr::Field(FieldRef(p)) => {
            let name = p.join(".");
            TaskPredicate::Leaf(match name.as_str() {
                "done" | "completed" => Leaf::Status { op: StatusOp::Done },
                "blocked" | "is_blocked" => Leaf::Dependency {
                    kind: DependencyKind::Blocked,
                    expected: true,
                },
                "blocking" | "is_blocking" => Leaf::Dependency {
                    kind: DependencyKind::Blocking,
                    expected: true,
                },
                _ => {
                    return Err(unsupported(format!(
                        "unsupported TASK predicate field: {name}"
                    )))
                }
            })
        }
        Expr::Comparison { left, op, right } => {
            let Expr::Field(FieldRef(p)) = left.as_ref() else {
                return err("TASK comparison must compare a field on the left");
            };
            let name = p.join(".");
            if let (CompareOp::In, Expr::Literal(Literal::List(items))) = (op, right.as_ref()) {
                TaskPredicate::Or(
                    items
                        .iter()
                        .map(|v| leaf(&name, &CompareOp::Eq, v))
                        .collect::<Result<_, _>>()?,
                )
            } else if let Expr::Literal(lit) = right.as_ref() {
                let val = literal(lit);
                if matches!(name.as_str(), "status" | "completed")
                    && *op == CompareOp::Eq
                    && matches!(val.as_str(), "done" | "true")
                {
                    TaskPredicate::Leaf(Leaf::Status { op: StatusOp::Done })
                } else if matches!(name.as_str(), "status" | "completed")
                    && *op == CompareOp::Eq
                    && matches!(val.as_str(), "todo" | "false")
                {
                    TaskPredicate::Leaf(Leaf::Status {
                        op: StatusOp::NotDone,
                    })
                } else {
                    leaf(&name, op, lit)?
                }
            } else {
                return err("TASK comparison must compare against a literal");
            }
        }
        Expr::Func { name, args } => {
            if name == "contains" && args.len() == 2 {
                if let (Expr::Field(FieldRef(p)), Expr::Literal(Literal::Text(value))) =
                    (&args[0], &args[1])
                {
                    let field = text_field(&p.join("."))?;
                    TaskPredicate::Leaf(Leaf::Text {
                        field,
                        op: TextOp::Includes,
                        needle: value.clone(),
                    })
                } else {
                    return Err(unsupported(format!("unsupported TASK function: {name}")));
                }
            } else {
                return Err(unsupported(format!("unsupported TASK function: {name}")));
            }
        }
        Expr::Literal(_) => return err("TASK predicate must not be a bare literal"),
    })
}
fn leaf(name: &str, op: &CompareOp, lit: &Literal) -> Result<TaskPredicate, TaskQueryError> {
    if matches!(lit, Literal::List(_)) {
        return Err(unsupported(format!(
            "TASK field {name} requires a scalar literal"
        )));
    }
    let value = literal(lit);
    let invalid = || unsupported(format!("unsupported operator for TASK field: {name}"));
    let leaf = match name {
        "status" | "completed" => Leaf::Status {
            op: match op {
                CompareOp::Eq => StatusOp::Equals(value),
                CompareOp::Ne => StatusOp::NotEquals(value),
                _ => return Err(invalid()),
            },
        },
        "priority" => {
            let p = match op {
                CompareOp::Eq => PriorityOp::Equals,
                CompareOp::Ne => PriorityOp::NotEquals,
                CompareOp::Lt => PriorityOp::Below,
                CompareOp::Gt => PriorityOp::Above,
                _ => return Err(invalid()),
            };
            let lower = value.to_lowercase();
            Leaf::Priority {
                op: p,
                rank: priority_rank_from_name(&lower),
                name: lower,
            }
        }
        "due" | "scheduled" | "start" | "created" | "happens" => {
            let target = NaiveDate::parse_from_str(&value, "%Y-%m-%d")
                .map_err(|_| unsupported(format!("invalid date in TASK filter: {value}")))?;
            let field = match name {
                "due" => DateField::Due,
                "scheduled" => DateField::Scheduled,
                "start" => DateField::Start,
                "created" => DateField::Created,
                _ => DateField::Happens,
            };
            let op = match op {
                CompareOp::Eq => DateOp::Equals,
                CompareOp::Ne => DateOp::NotEquals,
                CompareOp::Lt => DateOp::Before,
                CompareOp::Le => DateOp::OnOrBefore,
                CompareOp::Gt => DateOp::After,
                CompareOp::Ge => DateOp::OnOrAfter,
                _ => return Err(invalid()),
            };
            Leaf::Date { field, op, target }
        }
        "description" | "path" | "folder" | "filename" => {
            let field = text_field(name)?;
            match op {
                CompareOp::Eq => Leaf::Text {
                    field,
                    op: TextOp::Equals,
                    needle: value,
                },
                CompareOp::Ne => {
                    return Ok(TaskPredicate::Not(Box::new(TaskPredicate::Leaf(
                        Leaf::Text {
                            field,
                            op: TextOp::Equals,
                            needle: value,
                        },
                    ))))
                }
                CompareOp::Contains => Leaf::Text {
                    field,
                    op: TextOp::Includes,
                    needle: value,
                },
                _ => return Err(invalid()),
            }
        }
        "tags" => match op {
            CompareOp::Eq | CompareOp::Contains => Leaf::Tag {
                needle: value.trim_start_matches('#').to_string(),
            },
            _ => return Err(invalid()),
        },
        "depends_on" | "recurrence" => return Err(invalid()),
        "is_blocked" | "blocked" | "is_blocking" | "blocking" => {
            let Literal::Bool(expected) = lit else {
                return Err(invalid());
            };
            let kind = if name == "is_blocked" || name == "blocked" {
                DependencyKind::Blocked
            } else {
                DependencyKind::Blocking
            };
            if *op != CompareOp::Eq {
                return Err(invalid());
            };
            Leaf::Dependency {
                kind,
                expected: *expected,
            }
        }
        _ => return Err(unsupported(format!("unsupported TASK field: {name}"))),
    };
    Ok(TaskPredicate::Leaf(leaf))
}
fn text_field(name: &str) -> Result<TextField, TaskQueryError> {
    Ok(match name {
        "description" => TextField::Description,
        "path" => TextField::Path,
        "folder" => TextField::Folder,
        "filename" => TextField::Filename,
        _ => return Err(unsupported(format!("unsupported TASK field: {name}"))),
    })
}
fn literal(l: &Literal) -> String {
    match l {
        Literal::Text(s) => s.clone(),
        Literal::Number(n) => n.to_string(),
        Literal::Bool(b) => b.to_string(),
        Literal::Null => "null".into(),
        Literal::List(_) => "".into(),
    }
}
fn unsupported(s: String) -> TaskQueryError {
    TaskQueryError::Unsupported(s)
}
fn err<T>(s: &str) -> Result<T, TaskQueryError> {
    Err(unsupported(s.into()))
}
