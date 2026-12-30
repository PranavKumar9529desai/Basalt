use basalt_parser::query::{Expr, FieldRef};
use chrono::NaiveDate;
use basalt_types::TypedValue;

use crate::engine::WorkRow;
use crate::expr::{eval_to_typed, EvalCtx};
use crate::page_row::PageRow;

/// Group page rows by the evaluated key expression, preserving first-seen
/// group order. Rows that are already groups pass through unchanged (nested
/// grouping is deferred).
///
/// Groups are indexed by a hashable [`GroupKey`] so this is O(N) rather than a
/// per-row linear scan of existing groups (O(N·G)). Grouping uses strict
/// type-and-value equality, so `Number(3)` and `Text("3")` are *not* the same
/// group — matching Dataview semantics (the old `compare_typed == Equal` test
/// conflated unrelated cross-type values, per ADR-023 §3).
pub(crate) fn group_rows<'a>(
    rows: Vec<WorkRow<'a>>,
    expr: &Expr,
    today: NaiveDate,
    key_ids: &std::collections::HashMap<String, u32>,
) -> Vec<WorkRow<'a>> {
    // A simple-field GROUP BY lets that field resolve to the group key in the
    // output (Dataview swizzling); computed GROUP BY exposes only `key`.
    let group_by_path: Option<Vec<String>> = match expr {
        Expr::Field(FieldRef(parts)) => Some(parts.clone()),
        _ => None,
    };
    let mut groups: Vec<(GroupKey, TypedValue, Vec<PageRow>)> = Vec::new();
    // Maps a group's identity to its position in `groups` (first-seen order).
    let mut index: std::collections::HashMap<GroupKey, usize> = std::collections::HashMap::new();
    let mut carried: Vec<WorkRow<'a>> = Vec::new();
    for row in rows {
        let page = match row {
            WorkRow::Page(page) => page,
            WorkRow::Task(task) => task.to_page_row(),
            other @ WorkRow::Group { .. } => {
                carried.push(other);
                continue;
            }
        };
        let key = eval_to_typed(
            expr,
            &EvalCtx::page_with_key_ids_at(&page, key_ids, today),
        );
        let id = GroupKey::from_typed(&key);
        match index.get(&id) {
            Some(&pos) => groups[pos].2.push(page),
            None => {
                let pos = groups.len();
                groups.push((id.clone(), key, vec![page]));
                index.insert(id, pos);
            }
        }
    }
    let mut out: Vec<WorkRow<'a>> = groups
        .into_iter()
        .map(|(_id, key, members)| WorkRow::Group {
            key,
            members,
            group_by_path: group_by_path.clone(),
        })
        .collect();
    out.extend(carried);
    out
}

/// Hashable identity of a group key value (strict type+value equality).
/// Required because [`TypedValue`] holds an `f64` and is neither `Eq` nor
/// `Hash`; `Number` is canonicalized so `-0.0` and `0.0` group together.
#[derive(Clone, PartialEq, Eq, Hash)]
enum GroupKey {
    Text(String),
    Number(u64),
    Date(String),
    Checkbox(bool),
    Link(String, String),
    List(Vec<GroupKey>),
    Duration(u64),
    Object(Vec<(String, GroupKey)>),
    Null,
}

impl GroupKey {
    fn from_typed(v: &TypedValue) -> GroupKey {
        match v {
            TypedValue::Text { value } => GroupKey::Text(value.to_string()),
            TypedValue::Number { value } => GroupKey::Number(canonical_bits(*value)),
            TypedValue::Date { value } => GroupKey::Date(value.to_string()),
            TypedValue::DateTime { value } => GroupKey::Date(value.to_string()),
            TypedValue::Checkbox { value } => GroupKey::Checkbox(*value),
            TypedValue::Link { name, path } => {
                GroupKey::Link(name.as_ref().clone(), path.as_ref().clone())
            }
            TypedValue::List { items } => {
                GroupKey::List(items.iter().map(GroupKey::from_typed).collect())
            }
            TypedValue::Duration { value } => GroupKey::Duration(canonical_bits(value.as_millis())),
            TypedValue::Object { value } => GroupKey::Object(
                value
                    .iter()
                    .map(|(key, value)| (key.clone(), GroupKey::from_typed(value)))
                    .collect(),
            ),
            TypedValue::Null => GroupKey::Null,
        }
    }
}

/// Canonical f64 bits so `-0.0` and `0.0` hash/compare equal. NaNs keep their
/// raw bits (two NaNs never group together), matching `f64`'s `PartialEq`.
fn canonical_bits(value: f64) -> u64 {
    if value == 0.0 {
        0.0f64.to_bits()
    } else {
        value.to_bits()
    }
}
