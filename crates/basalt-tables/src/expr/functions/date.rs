//! Date and duration constructors and formatters.

use basalt_parser::query::DurationLit;
use chrono::{Datelike, NaiveDate, Timelike};

use super::super::value::{duration_to_text, DateValue, Value};
use super::arg_ref;

/// Parse `dur("4 hr 15 min")` / `dur("4yr6w9m3s")` via the shared unit table.
pub(super) fn parse_duration_text(text: &str) -> Option<DurationLit> {
    basalt_types::DurationValue::parse_text(text)
}

pub fn date(args: Vec<Value>, today: NaiveDate) -> Value {
    match arg_ref(&args, 0) {
        Value::Null => Value::Null,
        Value::Date(date) => Value::Date(date.clone()),
        Value::Text(text) => DateValue::parse(text)
            .or_else(|| parse_shorthand(text, today))
            .map(Value::Date)
            .unwrap_or(Value::Null),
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

fn parse_shorthand(text: &str, today: NaiveDate) -> Option<DateValue> {
    let text = text.trim();
    let date = if text.eq_ignore_ascii_case("today") || text.eq_ignore_ascii_case("now") {
        today
    } else if text.eq_ignore_ascii_case("yesterday") {
        today.pred_opt()?
    } else if text.eq_ignore_ascii_case("tomorrow") {
        today.succ_opt()?
    } else {
        return None;
    };
    Some(DateValue {
        datetime: date.and_time(chrono::NaiveTime::MIN),
        has_time: false,
    })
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
