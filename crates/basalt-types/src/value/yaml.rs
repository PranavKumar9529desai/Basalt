//! YAML-to-TypedValue conversion. The single converter shared by the frontmatter
//! engine and DQL.

use super::{is_iso_date_string, is_iso_datetime_string, TypedValue};
use crate::wikilink::{wikilink_alias_and_target_owned, wikilink_target_owned};

/// Convert a `serde_yaml_ng::Value` to a `TypedValue`.
///
/// Booleans/numbers/null/lists map directly; quoted strings are classified as
/// a wikilink (`[[Target]]` → `Link`), an ISO date-time (`DateTime`), an ISO
/// date (`Date`), or plain `Text`.
pub fn yaml_to_typed(val: &serde_yaml_ng::Value) -> TypedValue {
    match val {
        serde_yaml_ng::Value::Null => TypedValue::Null,
        serde_yaml_ng::Value::Bool(b) => TypedValue::Checkbox { value: *b },
        serde_yaml_ng::Value::Number(n) => TypedValue::Number {
            value: n.as_f64().unwrap_or(0.0),
        },
        serde_yaml_ng::Value::String(s) => {
            if let Some(target) = wikilink_target_owned(s) {
                TypedValue::Link {
                    name: Box::new(target.clone()),
                    path: Box::new(target),
                }
            } else if is_iso_datetime_string(s) {
                TypedValue::DateTime {
                    value: s.as_str().into(),
                }
            } else if is_iso_date_string(s) {
                TypedValue::Date {
                    value: s.as_str().into(),
                }
            } else {
                TypedValue::Text {
                    value: s.as_str().into(),
                }
            }
        }
        serde_yaml_ng::Value::Sequence(seq) => TypedValue::List {
            items: seq.iter().map(yaml_to_typed).collect(),
        },
        serde_yaml_ng::Value::Mapping(_) | serde_yaml_ng::Value::Tagged(_) => TypedValue::Text {
            value: serde_yaml_ng::to_string(val).unwrap_or_default().into(),
        },
    }
}

/// Convert a YAML mapping to `(key, TypedValue)` pairs.
pub fn yaml_to_typed_pairs(val: &serde_yaml_ng::Value) -> Vec<(String, TypedValue)> {
    match val {
        serde_yaml_ng::Value::Mapping(map) => map
            .iter()
            .filter_map(|(k, v)| {
                let key = k.as_str()?.to_string();
                let typed = yaml_to_typed(v);
                Some((key, typed))
            })
            .collect(),
        _ => vec![],
    }
}

/// Convert a raw inline field value string into a `TypedValue`.
pub fn inline_str_to_typed(s: &str) -> TypedValue {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return TypedValue::Null;
    }
    if trimmed.eq_ignore_ascii_case("true") {
        return TypedValue::Checkbox { value: true };
    }
    if trimmed.eq_ignore_ascii_case("false") {
        return TypedValue::Checkbox { value: false };
    }
    if let Ok(n) = trimmed.parse::<f64>() {
        if n.is_finite() {
            return TypedValue::Number { value: n };
        }
    }
    if let Some((name, target)) = wikilink_alias_and_target_owned(trimmed) {
        return TypedValue::Link {
            name: Box::new(name),
            path: Box::new(target),
        };
    }
    if is_iso_datetime_string(trimmed) {
        return TypedValue::DateTime {
            value: trimmed.into(),
        };
    }
    if is_iso_date_string(trimmed) {
        return TypedValue::Date {
            value: trimmed.into(),
        };
    }
    TypedValue::Text {
        value: trimmed.into(),
    }
}
