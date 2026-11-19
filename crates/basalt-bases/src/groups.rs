//! Single-level grouping of Base rows.
//!
//! Obsidian groups the (filtered, sorted, limited) rows by one property, then
//! renders a header per group. The value *class* is part of a group's identity
//! (`"2024"` and a 2024 date are different groups), which is why keys are keyed
//! by `type_name:to_text` rather than by display text alone.

use std::collections::HashMap;

use basalt_tables::{eval_with_scope, EvalCtx, PageRow, Value};
use basalt_types::TypedValue;
use serde::Serialize;
use serde_yaml_ng::Value as YamlValue;

use crate::config::{BaseGroupBy, SortDirection};
use crate::filter::{lower_expression, FilterError};
use crate::formula::FormulaSet;
use crate::query::compare_values;

/// A group header in a table view.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BaseGroup {
    /// Stable identity: value class plus display text.
    pub id: String,
    /// Text shown in the group header.
    pub label: String,
    /// Number of rows in this group across the whole result.
    pub count: usize,
    /// The key value, typed for callers that need it.
    pub key: TypedValue,
}

#[derive(Debug, thiserror::Error)]
pub enum GroupError {
    #[error(transparent)]
    Filter(#[from] FilterError),
}

/// A row placed in group order: its group id and an index into the caller's
/// already-sorted `matched` slice.
pub type GroupedRow = (String, usize);
/// Group headers plus rows flattened into render order.
pub type GroupedResult = (Vec<BaseGroup>, Vec<GroupedRow>);

struct Accum {
    group: BaseGroup,
    key: Value,
    /// Indices into the already-sorted `matched` slice.
    rows: Vec<usize>,
}

/// Group sorted rows and return `(groups, (group_id, row_index))`.
///
/// `matched` stays owned by the caller; only indices are returned so large
/// vaults are not cloned. Row order inside each group follows `matched`, which
/// is already sorted by the view's sort keys.
pub fn group_matched(
    matched: &[(Vec<Value>, PageRow)],
    group_by: &BaseGroupBy,
    group_order: Option<&Vec<YamlValue>>,
    this: &PageRow,
    formulas: &FormulaSet,
) -> Result<GroupedResult, GroupError> {
    let expr = lower_expression(&group_by.property)?;
    let mut buckets: HashMap<String, Accum> = HashMap::new();

    for (index, (_, row)) in matched.iter().enumerate() {
        let ctx = EvalCtx::PageWithThis { page: row, this };
        let scope = formulas.scope(&ctx);
        let key = eval_with_scope(&expr, &ctx, &scope);
        let id = key_id(&key);
        buckets
            .entry(id.clone())
            .or_insert_with(|| Accum {
                group: BaseGroup {
                    id: id.clone(),
                    label: if matches!(key, Value::Null) {
                        String::new()
                    } else {
                        key.to_text()
                    },
                    count: 0,
                    key: key.clone().to_typed(),
                },
                key,
                rows: Vec::new(),
            })
            .rows
            .push(index);
    }

    let mut accums: Vec<Accum> = buckets.into_values().collect();
    for accum in &mut accums {
        accum.group.count = accum.rows.len();
    }

    let asc = matches!(group_by.direction, SortDirection::Asc);
    let ordered_ids: Option<Vec<String>> = group_order.map(|values| {
        values
            .iter()
            .map(|value| key_id(&yaml_scalar(value)))
            .collect()
    });

    // `groupOrder: []` hides every group (and therefore every row).
    if ordered_ids.as_ref().is_some_and(|ids| ids.is_empty()) {
        return Ok((Vec::new(), Vec::new()));
    }

    accums.sort_by(|left, right| {
        if let Some(ids) = &ordered_ids {
            let left_pos = ids.iter().position(|id| id == &left.group.id);
            let right_pos = ids.iter().position(|id| id == &right.group.id);
            match (left_pos, right_pos) {
                (Some(a), Some(b)) => return a.cmp(&b),
                (Some(_), None) => return std::cmp::Ordering::Less,
                (None, Some(_)) => return std::cmp::Ordering::Greater,
                (None, None) => {}
            }
        }
        compare_values(&left.key, &right.key, asc).then_with(|| left.group.id.cmp(&right.group.id))
    });

    let groups: Vec<BaseGroup> = accums.iter().map(|accum| accum.group.clone()).collect();
    let mut flattened = Vec::with_capacity(matched.len());
    for accum in &accums {
        for index in &accum.rows {
            flattened.push((accum.group.id.clone(), *index));
        }
    }
    Ok((groups, flattened))
}

/// Identity that includes the value class, matching Obsidian's group keys.
fn key_id(value: &Value) -> String {
    format!("{}:{}", value.type_name(), value.to_text())
}

fn yaml_scalar(value: &YamlValue) -> Value {
    match value {
        YamlValue::Null => Value::Null,
        YamlValue::Bool(flag) => Value::Bool(*flag),
        YamlValue::Number(number) => number.as_f64().map(Value::Number).unwrap_or(Value::Null),
        YamlValue::String(text) => Value::Text(text.clone()),
        _ => Value::Null,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::SortDirection;
    use serde_yaml_ng::from_str;

    fn group_by(property: &str) -> BaseGroupBy {
        BaseGroupBy {
            property: property.to_string(),
            direction: SortDirection::Asc,
        }
    }

    #[test]
    fn groups_by_property_and_reports_honest_counts() {
        let rows: Vec<(Vec<Value>, PageRow)> = vec![
            (
                vec![],
                PageRow {
                    path: "a.md".into(),
                    frontmatter: fm("done"),
                    ..PageRow::default()
                },
            ),
            (
                vec![],
                PageRow {
                    path: "b.md".into(),
                    frontmatter: fm("todo"),
                    ..PageRow::default()
                },
            ),
            (
                vec![],
                PageRow {
                    path: "c.md".into(),
                    frontmatter: fm("done"),
                    ..PageRow::default()
                },
            ),
        ];
        let (groups, flat) = group_matched(
            &rows,
            &group_by("status"),
            None,
            &PageRow::default(),
            &FormulaSet::default(),
        )
        .unwrap();
        assert_eq!(groups.len(), 2);
        assert_eq!(flat.len(), 3);
        let done = groups.iter().find(|g| g.label == "done").unwrap();
        assert_eq!(done.count, 2);
        assert_eq!(flat.iter().filter(|(id, _)| id == &done.id).count(), 2);
    }

    fn fm(value: &str) -> Vec<basalt_types::DecodedFrontmatterProperty> {
        vec![basalt_types::DecodedFrontmatterProperty {
            key: "status".to_string(),
            key_id: None,
            value: TypedValue::Text {
                value: value.to_string(),
            },
        }]
    }

    #[test]
    fn group_order_selects_and_orders_groups() {
        let rows: Vec<(Vec<Value>, PageRow)> = vec![
            (
                vec![],
                PageRow {
                    path: "a.md".into(),
                    frontmatter: fm("todo"),
                    ..PageRow::default()
                },
            ),
            (
                vec![],
                PageRow {
                    path: "b.md".into(),
                    frontmatter: fm("done"),
                    ..PageRow::default()
                },
            ),
        ];
        let order: Vec<YamlValue> = from_str("[done, todo]").unwrap();
        let (groups, _) = group_matched(
            &rows,
            &group_by("status"),
            Some(&order),
            &PageRow::default(),
            &FormulaSet::default(),
        )
        .unwrap();
        let labels: Vec<_> = groups.iter().map(|g| g.label.as_str()).collect();
        assert_eq!(labels, ["done", "todo"]);
    }

    #[test]
    fn empty_group_order_hides_all_groups() {
        let rows: Vec<(Vec<Value>, PageRow)> = vec![(
            vec![],
            PageRow {
                path: "a.md".into(),
                frontmatter: fm("done"),
                ..PageRow::default()
            },
        )];
        let order: Vec<YamlValue> = from_str("[]").unwrap();
        let (groups, flat) = group_matched(
            &rows,
            &group_by("status"),
            Some(&order),
            &PageRow::default(),
            &FormulaSet::default(),
        )
        .unwrap();
        assert!(groups.is_empty());
        assert!(flat.is_empty());
    }
}
