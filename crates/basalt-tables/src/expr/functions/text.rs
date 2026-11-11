//! String and regex function implementations.

use std::cell::RefCell;
use std::collections::HashMap;

use regex::Regex;

use super::super::value::Value;
use super::arg_ref;

/// Compiled-pattern cache. DQL filters run the same regex once per row; at
/// 25k notes recompiling each time dominates the query.
fn cached_regex(pattern: &str) -> Option<Regex> {
    thread_local! {
        static CACHE: RefCell<HashMap<String, Regex>> = RefCell::new(HashMap::new());
    }
    CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        if let Some(regex) = cache.get(pattern) {
            return Some(regex.clone());
        }
        let regex = Regex::new(pattern).ok()?;
        if cache.len() >= 128 {
            cache.clear();
        }
        cache.insert(pattern.to_string(), regex.clone());
        Some(regex)
    })
}

fn has_null(args: &[Value], count: usize) -> bool {
    args.iter().take(count).any(|v| matches!(v, Value::Null))
}

pub fn lower(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::Text(text) => Value::Text(text.to_lowercase()),
        Value::Null => Value::Null,
        _ => Value::Null,
    }
}

pub fn upper(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::Text(text) => Value::Text(text.to_uppercase()),
        Value::Null => Value::Null,
        _ => Value::Null,
    }
}

pub fn startswith(args: Vec<Value>) -> Value {
    match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(text), Value::Text(prefix)) => Value::Bool(text.starts_with(prefix)),
        _ => Value::Null,
    }
}

pub fn endswith(args: Vec<Value>) -> Value {
    match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(text), Value::Text(suffix)) => Value::Bool(text.ends_with(suffix)),
        _ => Value::Null,
    }
}

pub fn containsword(args: Vec<Value>) -> Value {
    match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(haystack), Value::Text(needle)) => {
            let pattern = format!(r"(?i)\b{}\b", regex::escape(needle));
            Value::Bool(cached_regex(&pattern).is_some_and(|re| re.is_match(haystack)))
        }
        _ => Value::Null,
    }
}

pub fn regextest(args: Vec<Value>) -> Value {
    match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(pattern), Value::Text(field)) => {
            Value::Bool(cached_regex(pattern).is_some_and(|re| re.is_match(field)))
        }
        _ => Value::Bool(false),
    }
}

pub fn regexmatch(args: Vec<Value>) -> Value {
    match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(pattern), Value::Text(field)) => {
            let anchored = if !pattern.starts_with('^') && !pattern.ends_with('$') {
                format!("^{pattern}$")
            } else {
                pattern.clone()
            };
            Value::Bool(cached_regex(&anchored).is_some_and(|re| re.is_match(field)))
        }
        _ => Value::Bool(false),
    }
}

pub fn regexreplace(args: Vec<Value>) -> Value {
    if has_null(&args, 3) {
        return Value::Null;
    }
    match (arg_ref(&args, 0), arg_ref(&args, 1), arg_ref(&args, 2)) {
        (Value::Text(field), Value::Text(pattern), Value::Text(replacement)) => {
            match cached_regex(pattern) {
                Some(re) => Value::Text(re.replace_all(field, replacement.as_str()).into_owned()),
                None => Value::Null,
            }
        }
        _ => Value::Null,
    }
}

pub fn replace(args: Vec<Value>) -> Value {
    if has_null(&args, 3) {
        return Value::Null;
    }
    match (arg_ref(&args, 0), arg_ref(&args, 1), arg_ref(&args, 2)) {
        (Value::Text(text), Value::Text(pattern), Value::Text(replacement)) => Value::Text(
            text.split(pattern.as_str())
                .collect::<Vec<_>>()
                .join(replacement),
        ),
        _ => Value::Null,
    }
}

pub fn split(args: Vec<Value>) -> Value {
    if has_null(&args, 2) {
        return Value::Null;
    }
    let (text, pattern) = match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(text), Value::Text(pattern)) => (text, pattern),
        _ => return Value::Null,
    };
    let limit = args
        .get(2)
        .and_then(Value::number)
        .map(|n| n.max(0.0) as usize);
    match split_regex(text, pattern, limit) {
        Some(parts) => Value::List(parts.into_iter().map(Value::Text).collect()),
        None => Value::Null,
    }
}

/// JavaScript `String.prototype.split` with a regex, including capture groups
/// (DataView's `split()` relies on that behavior).
fn split_regex(text: &str, pattern: &str, limit: Option<usize>) -> Option<Vec<String>> {
    // JavaScript splits an empty pattern into individual UTF-16 units; for
    // the ASCII/short-string cases DQL sees, characters match.
    if pattern.is_empty() {
        let mut parts: Vec<String> = text.chars().map(|c| c.to_string()).collect();
        if let Some(limit) = limit {
            parts.truncate(limit);
        }
        return Some(parts);
    }
    let regex = cached_regex(pattern)?;
    let mut parts = Vec::new();
    let mut last = 0;
    for captures in regex.captures_iter(text) {
        let whole = captures.get(0)?;
        parts.push(text[last..whole.start()].to_string());
        for group in 1..captures.len() {
            parts.push(
                captures
                    .get(group)
                    .map(|m| m.as_str().to_string())
                    .unwrap_or_default(),
            );
        }
        last = whole.end();
    }
    parts.push(text[last..].to_string());
    if let Some(limit) = limit {
        parts.truncate(limit);
    }
    Some(parts)
}

pub fn padleft(args: Vec<Value>) -> Value {
    pad(args, true)
}

pub fn padright(args: Vec<Value>) -> Value {
    pad(args, false)
}

fn pad(args: Vec<Value>, left: bool) -> Value {
    if has_null(&args, 2) {
        return Value::Null;
    }
    let (text, length) = match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(text), Value::Number(length)) => (text, *length),
        _ => return Value::Null,
    };
    let padding = match args.get(2) {
        Some(Value::Text(padding)) => padding.as_str(),
        Some(Value::Null) | None => " ",
        _ => return Value::Null,
    };
    if length <= 0.0 || padding.is_empty() {
        return Value::Text(text.clone());
    }
    // Same guard as string repetition: padding must not allocate unbounded.
    const MAX_PAD: f64 = 100_000.0;
    if length > MAX_PAD {
        return Value::Null;
    }
    let target = length as usize;
    let current: Vec<char> = text.chars().collect();
    if current.len() >= target {
        return Value::Text(text.clone());
    }
    let pad: Vec<char> = padding.chars().collect();
    let mut fill = Vec::with_capacity(target - current.len());
    while fill.len() < target - current.len() {
        fill.push(pad[fill.len() % pad.len()]);
    }
    let result: String = if left {
        fill.into_iter().chain(current).collect()
    } else {
        current.into_iter().chain(fill).collect()
    };
    Value::Text(result)
}

pub fn substring(args: Vec<Value>) -> Value {
    if has_null(&args, 2) {
        return Value::Null;
    }
    let text = match arg_ref(&args, 0) {
        Value::Text(text) => text,
        _ => return Value::Null,
    };
    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let start = js_index(arg_ref(&args, 1), len);
    let end = args.get(2).map(|v| js_index(v, len)).unwrap_or(len);
    let (start, end) = if start <= end {
        (start, end)
    } else {
        (end, start)
    };
    Value::Text(chars[start..end].iter().collect())
}

/// JavaScript index coercion for `substring`: negative -> 0, clamp to length.
fn js_index(value: &Value, len: usize) -> usize {
    match value.number() {
        Some(n) if n.is_finite() => {
            if n <= 0.0 {
                0
            } else if n as usize > len {
                len
            } else {
                n as usize
            }
        }
        _ => 0,
    }
}

pub fn truncate(args: Vec<Value>) -> Value {
    if has_null(&args, 2) {
        return Value::Null;
    }
    let (text, length) = match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(text), Value::Number(length)) => (text, *length),
        _ => return Value::Null,
    };
    let suffix = match args.get(2) {
        Some(Value::Text(suffix)) => suffix.clone(),
        Some(Value::Null) | None => "...".to_string(),
        _ => return Value::Null,
    };
    let chars: Vec<char> = text.chars().collect();
    let length = length.max(0.0) as usize;
    let suffix_len = suffix.chars().count();
    if chars.len() > length.saturating_sub(suffix_len) {
        let keep = length.saturating_sub(suffix_len);
        let mut result: String = chars.into_iter().take(keep).collect();
        result.push_str(&suffix);
        Value::Text(result)
    } else {
        Value::Text(text.clone())
    }
}
