use super::{
    predicate::*,
    types::{TaskFilter, TaskQueryError},
};
use basalt_types::TagPattern;
use chrono::NaiveDate;

pub(crate) fn from_filters(filters: &[TaskFilter]) -> Result<TaskPredicate, TaskQueryError> {
    let mut leaves = Vec::with_capacity(filters.len());
    for f in filters {
        let field = f.field.as_str();
        let op = f.op.as_str();
        let lower = f.value.to_lowercase();
        let leaf = match field {
            "status" => Leaf::Status {
                op: match op {
                    "done" => StatusOp::Done,
                    "not_done" => StatusOp::NotDone,
                    "equals" | "not_equals" => {
                        let lowered = lower.replace(' ', "_");
                        let target = match lowered.as_str() {
                            "in_progress" => "in_progress".to_string(),
                            "on_hold" => "on_hold".to_string(),
                            _ => f.value.trim().to_string(),
                        };
                        if op == "equals" {
                            StatusOp::Equals(target)
                        } else {
                            StatusOp::NotEquals(target)
                        }
                    }
                    _ => return bad_op(op, field),
                },
            },
            "priority" => {
                let p = match op {
                    "equals" => PriorityOp::Equals,
                    "not_equals" => PriorityOp::NotEquals,
                    "above" => PriorityOp::Above,
                    "below" => PriorityOp::Below,
                    _ => return bad_op(op, field),
                };
                Leaf::Priority {
                    op: p,
                    rank: priority_rank_from_name(&lower),
                    name: lower,
                }
            }
            "due" | "scheduled" | "start" | "created" | "happens" => {
                let d = NaiveDate::parse_from_str(&f.value, "%Y-%m-%d").map_err(|_| {
                    TaskQueryError::Unsupported(format!("invalid date in task filter: {}", f.value))
                })?;
                let df = match field {
                    "due" => DateField::Due,
                    "scheduled" => DateField::Scheduled,
                    "start" => DateField::Start,
                    "created" => DateField::Created,
                    _ => DateField::Happens,
                };
                let dop = match op {
                    "equals" | "on" => DateOp::Equals,
                    "not_equals" => DateOp::NotEquals,
                    "before" => DateOp::Before,
                    "on_or_before" => DateOp::OnOrBefore,
                    "after" => DateOp::After,
                    "on_or_after" => DateOp::OnOrAfter,
                    "exists" => DateOp::Exists,
                    "is_empty" => DateOp::IsEmpty,
                    _ => return bad_op(op, field),
                };
                Leaf::Date {
                    field: df,
                    op: dop,
                    target: d,
                }
            }
            "description" | "path" | "folder" | "filename" => {
                let tf = match field {
                    "description" => TextField::Description,
                    "path" => TextField::Path,
                    "folder" => TextField::Folder,
                    _ => TextField::Filename,
                };
                let to = match op {
                    "includes" => TextOp::Includes,
                    "equals" => TextOp::Equals,
                    _ => return bad_op(op, field),
                };
                Leaf::Text {
                    field: tf,
                    op: to,
                    needle: f.value.clone(),
                }
            }
            "tags" if op == "includes" => Leaf::Tag {
                pattern: TagPattern::parse(&f.value)
                    .map_err(|e| TaskQueryError::Unsupported(format!("invalid tag filter: {e}")))?,
            },
            "depends_on" => Leaf::DependsOn {
                present: match op {
                    "exists" => true,
                    "is_empty" => false,
                    _ => return bad_op(op, field),
                },
            },
            "recurrence" => Leaf::Recurrence {
                op: match op {
                    "exists" => RecurrenceOp::Exists,
                    "is_empty" => RecurrenceOp::IsEmpty,
                    "includes" => RecurrenceOp::Includes,
                    _ => return bad_op(op, field),
                },
                needle: f.value.clone(),
            },
            "is_blocked" | "blocked" | "is_blocking" | "blocking" => {
                let kind = if field == "is_blocked" || field == "blocked" {
                    DependencyKind::Blocked
                } else {
                    DependencyKind::Blocking
                };
                let expected = match op {
                    "equals" => f.value == "true",
                    "exists" => true,
                    "is_empty" => false,
                    _ => return bad_op(op, field),
                };
                Leaf::Dependency { kind, expected }
            }
            _ => {
                return Err(TaskQueryError::Unsupported(format!(
                    "unsupported task filter field: {field}"
                )))
            }
        };
        leaves.push(TaskPredicate::Leaf(leaf));
    }
    Ok(TaskPredicate::And(leaves))
}
fn bad_op(op: &str, field: &str) -> Result<TaskPredicate, TaskQueryError> {
    Err(TaskQueryError::Unsupported(format!(
        "unsupported task filter op: {op} for field {field}"
    )))
}
