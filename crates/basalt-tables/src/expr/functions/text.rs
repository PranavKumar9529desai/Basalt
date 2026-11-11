//! String and regex function implementations.

use regex::Regex;

use super::super::value::Value;
use super::arg_ref;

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
            Value::Bool(Regex::new(&pattern).is_ok_and(|re| re.is_match(haystack)))
        }
        _ => Value::Null,
    }
}

pub fn regextest(args: Vec<Value>) -> Value {
    match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Text(pattern), Value::Text(field)) => {
            Value::Bool(Regex::new(pattern).is_ok_and(|re| re.is_match(field)))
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
            Value::Bool(Regex::new(&anchored).is_ok_and(|re| re.is_match(field)))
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
            match Regex::new(pattern) {
                Ok(re) => Value::Text(re.replace_all(field, replacement.as_str()).into_owned()),
                Err(_) => Value::Null,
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
    let regex = Regex::new(pattern).ok()?;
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
