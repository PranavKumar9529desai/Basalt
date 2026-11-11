//! Date and duration constructors and formatters.

use basalt_parser::query::DurationLit;
use chrono::{Datelike, Timelike};

use super::super::value::{duration_to_text, DateValue, Value};
use super::arg_ref;

type UnitSetter = fn(&mut DurationLit, f64);

const UNIT_TABLE: &[(&str, UnitSetter)] = &[
    ("milliseconds", |d, v| d.milliseconds = v),
    ("millisecond", |d, v| d.milliseconds = v),
    ("minutes", |d, v| d.minutes = v),
    ("minute", |d, v| d.minutes = v),
    ("seconds", |d, v| d.seconds = v),
    ("second", |d, v| d.seconds = v),
    ("months", |d, v| d.months = v),
    ("month", |d, v| d.months = v),
    ("years", |d, v| d.years = v),
    ("year", |d, v| d.years = v),
    ("weeks", |d, v| d.weeks = v),
    ("week", |d, v| d.weeks = v),
    ("hours", |d, v| d.hours = v),
    ("hour", |d, v| d.hours = v),
    ("days", |d, v| d.days = v),
    ("day", |d, v| d.days = v),
    ("mins", |d, v| d.minutes = v),
    ("min", |d, v| d.minutes = v),
    ("secs", |d, v| d.seconds = v),
    ("sec", |d, v| d.seconds = v),
    ("yrs", |d, v| d.years = v),
    ("yr", |d, v| d.years = v),
    ("wks", |d, v| d.weeks = v),
    ("wk", |d, v| d.weeks = v),
    ("hrs", |d, v| d.hours = v),
    ("hr", |d, v| d.hours = v),
    ("mos", |d, v| d.months = v),
    ("mo", |d, v| d.months = v),
    ("ms", |d, v| d.milliseconds = v),
    ("w", |d, v| d.weeks = v),
    ("d", |d, v| d.days = v),
    ("h", |d, v| d.hours = v),
    ("m", |d, v| d.minutes = v),
    ("s", |d, v| d.seconds = v),
    ("y", |d, v| d.years = v),
];

/// Parse `dur("4 hr 15 min")` / `dur("4yr6w9m3s")`.
pub(super) fn parse_duration_text(text: &str) -> Option<DurationLit> {
    let mut duration = DurationLit::default();
    let mut rest = text.trim();
    let mut parsed_any = false;
    while !rest.is_empty() {
        rest = rest.trim_start_matches([' ', ',', '\t', '\n']);
        if rest.is_empty() {
            break;
        }
        let number_end = rest
            .find(|c: char| !(c.is_ascii_digit() || c == '.'))
            .unwrap_or(rest.len());
        if number_end == 0 {
            return None;
        }
        let count: f64 = rest[..number_end].parse().ok()?;
        let after_number = rest[number_end..].trim_start();
        let (unit, setter) = UNIT_TABLE
            .iter()
            .find(|(unit, _)| after_number.starts_with(unit))?;
        setter(&mut duration, count);
        rest = &after_number[unit.len()..];
        parsed_any = true;
    }
    parsed_any.then_some(duration)
}

pub fn date(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::Null => Value::Null,
        Value::Date(date) => Value::Date(date.clone()),
        Value::Text(text) => match DateValue::parse(text) {
            Some(date) => Value::Date(date),
            None => match parse_shorthand(text) {
                Some(date) => Value::Date(date),
                None => match parse_duration_text(text) {
                    Some(_) => Value::Null,
                    None => Value::Null,
                },
            },
        },
        Value::Link(link) => link
            .display
            .as_deref()
            .and_then(DateValue::parse)
            .or_else(|| DateValue::parse(&link.path))
            .map(Value::Date)
            .unwrap_or(Value::Null),
        _ => Value::Null,
    }
}

fn parse_shorthand(text: &str) -> Option<DateValue> {
    let today = chrono::Utc::now().date_naive();
    let date = match text.trim().to_ascii_lowercase().as_str() {
        "today" | "now" => today,
        "yesterday" => today.pred_opt()?,
        "tomorrow" => today.succ_opt()?,
        _ => return None,
    };
    DateValue::parse(&date.format("%Y-%m-%d").to_string())
}

pub fn dur(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::Null => Value::Null,
        Value::Duration(duration) => Value::Duration(*duration),
        Value::Text(text) => parse_duration_text(text)
            .map(Value::Duration)
            .unwrap_or(Value::Null),
        _ => Value::Null,
    }
}

pub fn striptime(args: Vec<Value>) -> Value {
    match arg_ref(&args, 0) {
        Value::Date(date) => {
            let stripped = date.datetime.date().and_time(chrono::NaiveTime::MIN);
            Value::Date(DateValue {
                datetime: stripped,
                has_time: false,
            })
        }
        Value::Null => Value::Null,
        _ => Value::Null,
    }
}

pub fn dateformat(args: Vec<Value>) -> Value {
    match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Date(date), Value::Text(format)) => Value::Text(
            date.datetime
                .format(&translate_date_format(format))
                .to_string(),
        ),
        _ => Value::Null,
    }
}

pub fn durationformat(args: Vec<Value>) -> Value {
    match (arg_ref(&args, 0), arg_ref(&args, 1)) {
        (Value::Duration(duration), Value::Text(format)) => {
            Value::Text(format_duration(duration, format))
        }
        (Value::Duration(duration), Value::Null) => Value::Text(duration_to_text(duration)),
        (Value::Null, _) => Value::Null,
        _ => Value::Null,
    }
}

pub fn currencyformat(args: Vec<Value>) -> Value {
    let currency = match args.get(1) {
        Some(Value::Text(code)) => code.clone(),
        _ => "USD".to_string(),
    };
    match arg_ref(&args, 0) {
        Value::Number(value) => Value::Text(format!("${value:.2} {currency}")),
        _ => Value::Null,
    }
}

/// Translate the common Luxon/moment format tokens DataView documents.
fn translate_date_format(format: &str) -> String {
    let mut out = String::with_capacity(format.len() * 2);
    let mut rest = format;
    while !rest.is_empty() {
        let replacement = [
            ("yyyy", "%Y"),
            ("yy", "%y"),
            ("MMMM", "%B"),
            ("MMM", "%b"),
            ("MM", "%m"),
            ("dd", "%d"),
            ("HH", "%H"),
            ("hh", "%I"),
            ("mm", "%M"),
            ("ss", "%S"),
            ("EEEE", "%A"),
            ("EEE", "%a"),
            ("a", "%p"),
        ]
        .into_iter()
        .find(|(token, _)| rest.starts_with(token));
        match replacement {
            Some((token, chrono)) => {
                out.push_str(chrono);
                rest = &rest[token.len()..];
            }
            None => {
                let ch = rest.chars().next().unwrap_or_default();
                if ch == '%' {
                    out.push_str("%%");
                } else {
                    out.push(ch);
                }
                rest = &rest[ch.len_utf8()..];
            }
        }
    }
    out
}

fn format_duration(duration: &DurationLit, format: &str) -> String {
    let mut out = String::new();
    let mut chars = format.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\'' {
            // Literal section: copy until closing quote.
            for inner in chars.by_ref() {
                if inner == '\'' {
                    break;
                }
                out.push(inner);
            }
            continue;
        }
        let value = match ch {
            'y' => Some(duration.years),
            'M' => Some(duration.months),
            'd' => Some(duration.days + duration.weeks * 7.0),
            'h' => Some(duration.hours),
            'm' => Some(duration.minutes),
            's' => Some(duration.seconds),
            _ => None,
        };
        match value {
            Some(value) => {
                // Collapse repeated unit characters into one value.
                while chars.peek() == Some(&ch) {
                    chars.next();
                }
                out.push_str(&format!("{}", value as i64));
            }
            None => out.push(ch),
        }
    }
    if out.is_empty() {
        duration_to_text(duration)
    } else {
        out
    }
}

/// Exposed for date indexing (`date.year`, `date.month`, ...).
pub(crate) fn date_unit(date: &DateValue, unit: &str) -> Value {
    let datetime = date.datetime;
    match unit {
        "year" => Value::Number(datetime.year() as f64),
        "month" => Value::Number(datetime.month() as f64),
        "weekyear" => Value::Number(datetime.iso_week().year() as f64),
        "week" => Value::Number(datetime.iso_week().week() as f64),
        "weekday" => Value::Number(datetime.weekday().number_from_monday() as f64),
        "day" => Value::Number(datetime.day() as f64),
        "hour" => Value::Number(datetime.hour() as f64),
        "minute" => Value::Number(datetime.minute() as f64),
        "second" => Value::Number(datetime.second() as f64),
        "millisecond" => Value::Number((datetime.nanosecond() / 1_000_000) as f64),
        _ => Value::Null,
    }
}

/// Exposed for duration indexing (`dur.hours`, ...).
pub(crate) fn duration_unit(duration: &DurationLit, unit: &str) -> Value {
    let value = match unit {
        "year" | "years" => duration.years,
        "month" | "months" => duration.months,
        "week" | "weeks" => duration.weeks,
        "day" | "days" => duration.days,
        "hour" | "hours" => duration.hours,
        "minute" | "minutes" => duration.minutes,
        "second" | "seconds" => duration.seconds,
        "millisecond" | "milliseconds" => duration.milliseconds,
        _ => return Value::Null,
    };
    Value::Number(value)
}
