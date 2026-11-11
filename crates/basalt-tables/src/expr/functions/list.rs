//! List and aggregation function implementations.

use super::super::scope::Scope;
use super::super::value::Value;
use super::super::EvalCtx;
use super::{apply_one, arg_ref};
use basalt_parser::query::BinOp;

pub fn count(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::List(items) => Value::Number(
            items
                .iter()
                .filter(|item| !matches!(item, Value::Null))
                .count() as f64,
        ),
        Value::Null => Value::Number(0.0),
        _ => Value::Number(1.0),
    }
}

pub fn length(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::List(items) => Value::Number(items.len() as f64),
        Value::Object(entries) => Value::Number(entries.len() as f64),
        Value::Text(text) => Value::Number(text.chars().count() as f64),
        Value::Null => Value::Number(0.0),
        _ => Value::Null,
    }
}

pub fn reverse(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::List(items) => Value::List(items.iter().rev().cloned().collect()),
        Value::Text(text) => Value::Text(text.chars().rev().collect()),
        other => other.clone(),
    }
}

pub fn nonnull(args: Vec<Value>) -> Value {
    let values = match args.first() {
        Some(Value::List(items)) => items.clone(),
        _ => args,
    };
    Value::List(
        values
            .into_iter()
            .filter(|value| !matches!(value, Value::Null))
            .collect(),
    )
}

pub fn firstvalue(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::List(items) => items
            .iter()
            .find(|value| !matches!(value, Value::Null))
            .cloned()
            .unwrap_or(Value::Null),
        Value::Null => Value::Null,
        _ => Value::Null,
    }
}

pub fn any(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    quantifier(args, ctx, scope, Quantifier::Any)
}

pub fn all(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    quantifier(args, ctx, scope, Quantifier::All)
}

pub fn none(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    quantifier(args, ctx, scope, Quantifier::None)
}

enum Quantifier {
    Any,
    All,
    None,
}

fn quantifier(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope, quantifier: Quantifier) -> Value {
    let (values, func) = match (args.first(), args.get(1)) {
        (Some(Value::List(items)), Some(func @ Value::Function(_))) => {
            (items.clone(), Some(func.clone()))
        }
        (Some(Value::List(items)), _) => (items.clone(), None),
        (_, _) => (args, None),
    };
    let truthy = |value: &Value| -> bool {
        match &func {
            Some(func) => apply_one(func, value, ctx, scope).truthy(),
            None => value.truthy(),
        }
    };
    let result = match quantifier {
        Quantifier::Any => values.iter().any(truthy),
        Quantifier::All => values.iter().all(truthy),
        Quantifier::None => !values.iter().any(truthy),
    };
    Value::Bool(result)
}

pub fn join(args: Vec<Value>) -> Value {
    let (values, separator) = match (args.first(), args.get(1)) {
        (Some(Value::List(items)), Some(Value::Text(separator))) => (items, separator.clone()),
        (Some(Value::List(items)), _) => (items, ", ".to_string()),
        _ => return Value::Text(arg_ref(&args, 0).to_text()),
    };
    Value::Text(
        values
            .iter()
            .map(Value::to_text)
            .collect::<Vec<_>>()
            .join(&separator),
    )
}

pub fn filter(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    let (items, func) = match (args.first(), args.get(1)) {
        (Some(Value::List(items)), Some(func @ Value::Function(_))) => (items, func),
        _ => return Value::Null,
    };
    Value::List(
        items
            .iter()
            .filter(|item| apply_one(func, item, ctx, scope).truthy())
            .cloned()
            .collect(),
    )
}

pub fn map(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    let (items, func) = match (args.first(), args.get(1)) {
        (Some(Value::List(items)), Some(func @ Value::Function(_))) => (items, func),
        _ => return Value::Null,
    };
    Value::List(
        items
            .iter()
            .map(|item| apply_one(func, item, ctx, scope))
            .collect(),
    )
}

pub fn flat(args: Vec<Value>) -> Value {
    let depth = args.get(1).and_then(Value::number).unwrap_or(1.0).max(0.0) as usize;
    match args.first() {
        Some(Value::List(items)) => Value::List(flatten(items, depth)),
        Some(Value::Null) => Value::Null,
        _ => Value::Null,
    }
}

fn flatten(items: &[Value], depth: usize) -> Vec<Value> {
    let mut out = Vec::new();
    for item in items {
        match (item, depth) {
            (Value::List(inner), 0) => out.push(Value::List(inner.clone())),
            (Value::List(inner), _) => out.extend(flatten(inner, depth - 1)),
            (other, _) => out.push(other.clone()),
        }
    }
    out
}

pub fn slice(args: Vec<Value>) -> Value {
    let items = match args.first() {
        Some(Value::List(items)) => items,
        Some(Value::Null) => return Value::Null,
        _ => return Value::Null,
    };
    let len = items.len() as i64;
    let start = args
        .get(1)
        .and_then(Value::number)
        .map(|n| normalize_index(n, len))
        .unwrap_or(0);
    let end = args
        .get(2)
        .and_then(Value::number)
        .map(|n| normalize_index(n, len))
        .unwrap_or(len);
    let start = start.clamp(0, len) as usize;
    let end = end.clamp(0, len) as usize;
    if start >= end {
        return Value::List(Vec::new());
    }
    Value::List(items[start..end].to_vec())
}

fn normalize_index(value: f64, len: i64) -> i64 {
    let index = value.trunc() as i64;
    if index < 0 {
        (len + index).max(0)
    } else {
        index
    }
}

pub fn unique(args: Vec<Value>) -> Value {
    match args.first() {
        Some(Value::List(items)) => {
            let mut result: Vec<Value> = Vec::new();
            for item in items {
                if !result
                    .iter()
                    .any(|seen| seen.compare(item) == std::cmp::Ordering::Equal)
                {
                    result.push(item.clone());
                }
            }
            Value::List(result)
        }
        Some(Value::Null) => Value::Null,
        _ => Value::Null,
    }
}

pub fn sort(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    match (args.first(), args.get(1)) {
        (Some(Value::List(items)), Some(func @ Value::Function(_))) => {
            let mut keyed: Vec<(Value, Value)> = items
                .iter()
                .map(|item| (apply_one(func, item, ctx, scope), item.clone()))
                .collect();
            keyed.sort_by(|(a, _), (b, _)| a.compare(b));
            Value::List(keyed.into_iter().map(|(_, item)| item).collect())
        }
        (Some(Value::List(items)), _) => {
            let mut sorted = items.clone();
            sorted.sort_by(|a, b| a.compare(b));
            Value::List(sorted)
        }
        (Some(other), _) => other.clone(),
        _ => Value::Null,
    }
}

pub fn reduce(args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Value {
    let items = match args.first() {
        Some(Value::List(items)) => items,
        Some(Value::Null) => return Value::Null,
        _ => return Value::Null,
    };
    if items.is_empty() {
        return Value::Null;
    }
    match args.get(1) {
        Some(Value::Text(op)) => {
            let binop = match op.as_str() {
                "+" => BinOp::Add,
                "-" => BinOp::Sub,
                "*" => BinOp::Mul,
                "/" => BinOp::Div,
                _ => return Value::Null,
            };
            let mut acc = items[0].clone();
            for item in &items[1..] {
                acc = super::super::ops::binary(binop, &acc, item);
            }
            acc
        }
        Some(func @ Value::Function(_)) => {
            let mut acc = items[0].clone();
            for item in &items[1..] {
                if matches!(item, Value::Null) {
                    continue;
                }
                acc = super::apply_arg(func, &[acc, item.clone()], ctx, scope);
            }
            acc
        }
        _ => Value::Null,
    }
}
