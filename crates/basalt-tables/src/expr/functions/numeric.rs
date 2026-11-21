//! Numeric function implementations.

use super::super::scope::Scope;
use super::super::value::Value;
use super::super::EvalCtx;
use super::{apply_one, arg, arg_ref};

fn number(value: &Value) -> Option<f64> {
    value.number()
}

pub fn round(args: Vec<Value>) -> Value {
    let value = arg(&args, 0);
    let precision = args.get(1).and_then(Value::number).unwrap_or(0.0);
    match value {
        Value::Null => Value::Null,
        _ => match number(&value) {
            Some(n) if precision > 0.0 => Value::Number(round_to(n, precision)),
            Some(n) => Value::Number(n.round()),
            None => Value::Null,
        },
    }
}

fn round_to(value: f64, precision: f64) -> f64 {
    let factor = 10f64.powi(precision as i32);
    (value * factor).round() / factor
}

pub fn trunc(args: Vec<Value>) -> Value {
    map_number(arg_ref(&args, 0), f64::trunc)
}

pub fn floor(args: Vec<Value>) -> Value {
    map_number(arg_ref(&args, 0), f64::floor)
}

pub fn ceil(args: Vec<Value>) -> Value {
    map_number(arg_ref(&args, 0), f64::ceil)
}

fn map_number(value: &Value, f: fn(f64) -> f64) -> Value {
    match value {
        Value::Null => Value::Null,
        Value::Number(n) => Value::Number(f(*n)),
        _ => Value::Null,
    }
}

fn flatten(args: &[Value]) -> Vec<Value> {
    let mut out = Vec::new();
    for value in args {
        match value {
            Value::List(items) => out.extend(items.iter().cloned()),
            other => out.push(other.clone()),
        }
    }
    out
}

pub fn min(args: Vec<Value>) -> Value {
    extremum(&args, false)
}

pub fn max(args: Vec<Value>) -> Value {
    extremum(&args, true)
}

fn extremum(args: &[Value], want_greater: bool) -> Value {
    let values = flatten(args);
    let mut best = Value::Null;
    for value in values {
        if matches!(value, Value::Null) {
            continue;
        }
        if matches!(best, Value::Null) {
            best = value;
            continue;
        }
        let ordering = value.compare(&best);
        let replace = if want_greater {
            ordering == std::cmp::Ordering::Greater
        } else {
            ordering == std::cmp::Ordering::Less
        };
        if replace {
            best = value;
        }
    }
    best
}

pub fn sum(args: Vec<Value>) -> Value {
    fold(flatten(&args), basalt_parser::query::BinOp::Add)
}

pub fn product(args: Vec<Value>) -> Value {
    fold(flatten(&args), basalt_parser::query::BinOp::Mul)
}

fn fold(values: Vec<Value>, op: basalt_parser::query::BinOp) -> Value {
    let mut iter = values.into_iter();
    let Some(first) = iter.next() else {
        return Value::Null;
    };
    let mut acc = first;
    for value in iter {
        acc = super::super::ops::binary(op, &acc, &value);
    }
    acc
}

pub fn average(args: Vec<Value>) -> Value {
    let values = flatten(&args);
    if values.is_empty() {
        return Value::Null;
    }
    let sum = fold(values.clone(), basalt_parser::query::BinOp::Add);
    if matches!(sum, Value::Null) {
        return Value::Null;
    }
    super::super::ops::binary(
        basalt_parser::query::BinOp::Div,
        &sum,
        &Value::Number(values.len() as f64),
    )
}

fn numbers(args: &[Value]) -> Vec<f64> {
    flatten(args)
        .into_iter()
        .filter_map(|value| match value {
            Value::Number(number) => Some(number),
            _ => None,
        })
        .collect()
}

pub fn median(args: Vec<Value>) -> Value {
    let mut values = numbers(&args);
    if values.is_empty() {
        return Value::Null;
    }
    values.sort_by(|left, right| left.partial_cmp(right).unwrap_or(std::cmp::Ordering::Equal));
    let middle = values.len() / 2;
    let result = if values.len() % 2 == 1 {
        values[middle]
    } else {
        (values[middle - 1] + values[middle]) / 2.0
    };
    Value::Number(result)
}

pub fn stddev(args: Vec<Value>) -> Value {
    let values = numbers(&args);
    if values.is_empty() {
        return Value::Null;
    }
    let mean = values.iter().sum::<f64>() / values.len() as f64;
    let variance = values
        .iter()
        .map(|value| (value - mean).powi(2))
        .sum::<f64>()
        / values.len() as f64;
    Value::Number(variance.sqrt())
}

pub fn minby(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    extremum_by(&args, ctx, scope, false)
}

pub fn maxby(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    extremum_by(&args, ctx, scope, true)
}

fn extremum_by(args: &[Value], ctx: &EvalCtx, scope: &Scope, want_greater: bool) -> Value {
    let (items, func) = match (arg_ref(args, 0), arg_ref(args, 1)) {
        (Value::List(items), func @ Value::Function(_)) => (items.clone(), func.clone()),
        _ => return Value::Null,
    };
    if items.is_empty() {
        return Value::Null;
    }
    let mut best: Option<(Value, Value)> = None;
    for item in &items {
        let key = apply_one(&func, item, ctx, scope);
        if matches!(key, Value::Null) {
            continue;
        }
        best = Some(match best {
            None => (key, item.clone()),
            Some((best_key, best_item)) => {
                let ordering = key.compare(&best_key);
                let replace = if want_greater {
                    ordering == std::cmp::Ordering::Greater
                } else {
                    ordering == std::cmp::Ordering::Less
                };
                if replace {
                    (key, item.clone())
                } else {
                    (best_key, best_item)
                }
            }
        });
    }
    best.map(|(_, item)| item)
        .unwrap_or_else(|| items[0].clone())
}
