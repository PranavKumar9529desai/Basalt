//! Column summaries for Bases views.
//!
//! Obsidian's built-in summaries are formulas over the column's `values` list;
//! custom summaries are user formulas from the base's `summaries` map. Common
//! defaults are computed directly so they hold for every value class, while
//! custom formulas run through the shared evaluator with `values` in scope.

use std::collections::{BTreeMap, HashSet};

use basalt_tables::{eval_with_scope, EvalCtx, PageRow, Scope, Value};
use basalt_types::TypedValue;

use crate::columns::BaseColumn;
use crate::config::BaseConfig;
use crate::query::compare_values;

type Row = (Vec<Value>, PageRow, Scope);

/// Compute one summary value per column that the view configured.
pub fn compute_summaries(
    config: &BaseConfig,
    view_summaries: &BTreeMap<String, String>,
    columns: &[BaseColumn],
    rows: &[Row],
    this: &PageRow,
) -> Result<BTreeMap<String, TypedValue>, crate::filter::FilterError> {
    let refs: Vec<(&PageRow, &Scope)> = rows.iter().map(|(_, r, s)| (r, s)).collect();
    compute_summaries_rows(config, view_summaries, columns, &refs, this)
}

pub(crate) fn compute_summaries_rows(
    config: &BaseConfig,
    view_summaries: &BTreeMap<String, String>,
    columns: &[BaseColumn],
    rows: &[(&PageRow, &Scope)],
    this: &PageRow,
) -> Result<BTreeMap<String, TypedValue>, crate::filter::FilterError> {
    let mut custom = BTreeMap::new();
    for (name, source) in config.summaries() {
        custom.insert(name.clone(), crate::filter::lower_expression(source)?);
    }

    let mut out = BTreeMap::new();
    for column in columns {
        let Some(name) = view_summaries.get(&column.id) else {
            continue;
        };
        let values: Vec<Value> = rows
            .iter()
            .map(|(row, scope)| {
                let ctx = EvalCtx::PageWithThis { page: row, this };
                eval_with_scope(&column.expr(), &ctx, scope)
            })
            .collect();

        let value = if let Some(expression) = custom.get(name) {
            let scope = Scope::bind(
                &Scope::default(),
                &["values".to_string()],
                &[Value::List(values.clone())],
            );
            eval_with_scope(expression, &EvalCtx::Page(this), &scope).to_typed()
        } else {
            default_summary(name, &values)
        };
        out.insert(column.id.clone(), value);
    }
    Ok(out)
}

fn default_summary(name: &str, values: &[Value]) -> TypedValue {
    let nonempty: Vec<&Value> = values
        .iter()
        .filter(|value| !matches!(value, Value::Null) && !is_empty(value))
        .collect();
    match name {
        "Empty" => {
            return TypedValue::Number {
                value: values.iter().filter(|value| is_empty(value)).count() as f64,
            }
        }
        "Filled" => {
            return TypedValue::Number {
                value: nonempty.len() as f64,
            }
        }
        "Unique" => {
            let mut seen = HashSet::new();
            for value in &nonempty {
                seen.insert(key(value));
            }
            return TypedValue::Number {
                value: seen.len() as f64,
            };
        }
        "Checked" | "Unchecked" => {
            let checked = nonempty
                .iter()
                .filter(|value| matches!(value, Value::Bool(true)))
                .count();
            let wanted = if name == "Checked" {
                checked
            } else {
                nonempty.len().saturating_sub(checked)
            };
            return TypedValue::Number {
                value: wanted as f64,
            };
        }
        _ => {}
    }

    if nonempty.is_empty() {
        return TypedValue::Null;
    }
    match name {
        "Average" | "Mean" => mean(&nonempty),
        "Min" | "Earliest" => extremum(&nonempty, true),
        "Max" | "Latest" => extremum(&nonempty, false),
        "Sum" => TypedValue::Number {
            value: numbers(&nonempty).into_iter().sum::<f64>(),
        },
        "Range" => {
            if matches!(nonempty[0], Value::Number(_)) {
                let numbers = numbers(&nonempty);
                let min = numbers.iter().copied().fold(f64::INFINITY, f64::min);
                let max = numbers.iter().copied().fold(f64::NEG_INFINITY, f64::max);
                TypedValue::Number { value: max - min }
            } else {
                // Date ranges yield a duration; the wire type cannot carry it
                // faithfully yet, so report no value rather than a wrong one.
                TypedValue::Null
            }
        }
        "Median" => {
            let mut numbers = numbers(&nonempty);
            numbers.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            let middle = numbers.len() / 2;
            let value = if numbers.len() % 2 == 1 {
                numbers[middle]
            } else {
                (numbers[middle - 1] + numbers[middle]) / 2.0
            };
            TypedValue::Number { value }
        }
        "Stddev" => {
            let numbers = numbers(&nonempty);
            let mean = numbers.iter().sum::<f64>() / numbers.len() as f64;
            let variance = numbers
                .iter()
                .map(|value| (value - mean).powi(2))
                .sum::<f64>()
                / numbers.len() as f64;
            TypedValue::Number {
                value: variance.sqrt(),
            }
        }
        "Count" => TypedValue::Number {
            value: nonempty.len() as f64,
        },
        _ => TypedValue::Null,
    }
}

fn is_empty(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::Text(text) => text.is_empty(),
        Value::List(items) => items.is_empty(),
        _ => false,
    }
}

fn key(value: &Value) -> String {
    format!("{}:{}", value.type_name(), value.to_text())
}

fn numbers(values: &[&Value]) -> Vec<f64> {
    values
        .iter()
        .filter_map(|value| match value {
            Value::Number(number) => Some(*number),
            _ => None,
        })
        .collect()
}

fn mean(values: &[&Value]) -> TypedValue {
    let numbers = numbers(values);
    if numbers.is_empty() {
        return TypedValue::Null;
    }
    TypedValue::Number {
        value: numbers.iter().sum::<f64>() / numbers.len() as f64,
    }
}

fn extremum(values: &[&Value], lowest: bool) -> TypedValue {
    let mut best = values[0];
    for value in &values[1..] {
        let ordering = compare_values(value, best, true);
        if (lowest && ordering == std::cmp::Ordering::Less)
            || (!lowest && ordering == std::cmp::Ordering::Greater)
        {
            best = value;
        }
    }
    best.clone().to_typed()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nums(values: &[f64]) -> Vec<Value> {
        values.iter().map(|value| Value::Number(*value)).collect()
    }

    #[test]
    fn numeric_defaults_match_the_documented_set() {
        let values = nums(&[1.0, 2.0, 3.0, 4.0]);
        assert_eq!(
            default_summary("Sum", &values),
            TypedValue::Number { value: 10.0 }
        );
        assert_eq!(
            default_summary("Average", &values),
            TypedValue::Number { value: 2.5 }
        );
        assert_eq!(
            default_summary("Min", &values),
            TypedValue::Number { value: 1.0 }
        );
        assert_eq!(
            default_summary("Max", &values),
            TypedValue::Number { value: 4.0 }
        );
        assert_eq!(
            default_summary("Median", &values),
            TypedValue::Number { value: 2.5 }
        );
        assert_eq!(
            default_summary("Range", &values),
            TypedValue::Number { value: 3.0 }
        );
    }

    #[test]
    fn any_type_defaults_count_empty_filled_and_unique() {
        let values = vec![
            Value::Text("a".into()),
            Value::Text("a".into()),
            Value::Null,
            Value::Text(String::new()),
        ];
        assert_eq!(
            default_summary("Empty", &values),
            TypedValue::Number { value: 2.0 }
        );
        assert_eq!(
            default_summary("Filled", &values),
            TypedValue::Number { value: 2.0 }
        );
        assert_eq!(
            default_summary("Unique", &values),
            TypedValue::Number { value: 1.0 }
        );
    }

    #[test]
    fn boolean_defaults_count_checked_and_unchecked() {
        let values = vec![Value::Bool(true), Value::Bool(false), Value::Bool(true)];
        assert_eq!(
            default_summary("Checked", &values),
            TypedValue::Number { value: 2.0 }
        );
        assert_eq!(
            default_summary("Unchecked", &values),
            TypedValue::Number { value: 1.0 }
        );
    }
}
