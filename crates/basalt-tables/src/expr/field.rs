//! Field resolution: walking dotted paths, indexing into values, and the
//! `file`/page object shapes DataView queries expect.

use std::collections::HashMap;

use basalt_parser::query::FieldRef;
use basalt_types::{DecodedFrontmatterProperty, TypedValue};
use chrono::{Datelike, Duration, NaiveDate};

use crate::page_row::PageRow;
use crate::task_row::TaskRowRef;

use super::value::{DateValue, LinkValue, Value};
use super::{functions, ops, EvalCtx, Scope};

pub(crate) fn resolve_field(field: &FieldRef, ctx: &EvalCtx, scope: &Scope) -> Value {
    let Some(first) = field.0.first() else {
        return Value::Null;
    };
    if let Some(value) = scope.get_ref(first) {
        return walk_path_ref(value, &field.0[1..]);
    }
    // DataView resolves date shorthands at parse time; resolve them here so
    // `date(today)`, `date(tomorrow)`, and `file.day` comparisons work.
    if field.0.len() == 1 {
        if let Some(value) = date_shorthand(first, ctx.today()) {
            return value;
        }
    }

    let rest = &field.0[1..];
    if first == "this" {
        if let Some(this) = ctx.this_target() {
            return match this {
                ThisTarget::Page(page) => walk_path(page_object(page, None), rest),
                ThisTarget::Task(task) => walk_path(task_object(task), rest),
            };
        }
    }
    if let Some((page, key_ids)) = ctx.page_view() {
        return resolve_page_field(field, first, rest, page, key_ids);
    }
    if let Some((task, key_ids)) = ctx.task_view() {
        return resolve_task_field(field, first, rest, task, key_ids);
    }
    let (key, members, group_by_path, key_ids) =
        ctx.group_view().unwrap_or((&TypedValue::Null, &[], None, None));
    if first == "key" && rest.is_empty() {
        return Value::from_typed(key);
    }
    if group_by_path.is_some_and(|path| path == field.0.as_slice()) {
        return Value::from_typed(key);
    }
    let base = match first.as_str() {
        "rows" => Value::List(
            members
                .iter()
                .map(|page| page_object(page, key_ids))
                .collect(),
        ),
        "file" if rest.is_empty() => {
            let Some(member) = members.first() else {
                return Value::Null;
            };
            file_object(member, key_ids)
        }
        // Bare aggregate fields in a group (`count(complete)`) collect the
        // field across members; DataView spells this `rows.x`.
        other => Value::List(
            members
                .iter()
                .map(|member| property_value(member, other, key_ids))
                .collect(),
        ),
    };
    // `rows.<field>` resolves against each group member (DataView swizzling);
    // `walk_path` handles it because `rows` is a list of page objects.
    walk_path(base, rest)
}

fn resolve_page_field(
    field: &FieldRef,
    first: &str,
    rest: &[String],
    page: &PageRow,
    key_ids: Option<&HashMap<String, u32>>,
) -> Value {
    // Hot path: `file.name` and friends resolve without building the full file
    // object (which materializes tags/links/frontmatter).
    if first == "file" {
        if rest.first().is_some_and(|segment| segment == "file") {
            if rest.len() == 1 {
                return file_field_value(page, "link", key_ids);
            }
            return walk_path(file_object(page, key_ids), &rest[1..]);
        }
        if rest.len() == 1 {
            return file_field_value(page, &rest[0], key_ids);
        }
    }
    if first == "frontmatter" && !rest.is_empty() {
        if rest.len() == 1 {
            return property_value(page, &rest[0], key_ids);
        }
        return find_property_joined(page, &rest.join("."), key_ids)
            .map(|property| Value::from_typed(&property.value))
            .unwrap_or(Value::Null);
    }
    // Legacy: a literal frontmatter key may itself contain dots. A
    // single-segment field needs no join allocation.
    if field.0.len() == 1 {
        if let Some(property) = find_property(page, first, key_ids) {
            return Value::from_typed(&property.value);
        }
        return page_base_from_property(page, first, key_ids, None);
    }
    let joined = field.0.join(".");
    if let Some(property) = find_property(page, &joined, key_ids) {
        return Value::from_typed(&property.value);
    }
    walk_path(page_base(page, first, key_ids), rest)
}

fn resolve_task_field(
    field: &FieldRef,
    first: &str,
    rest: &[String],
    task: &TaskRowRef<'_>,
    key_ids: Option<&HashMap<String, u32>>,
) -> Value {
    if first == "file" {
        if rest.first().is_some_and(|segment| segment == "file") {
            if rest.len() == 1 {
                return file_field_value(task.page(), "link", key_ids);
            }
            return walk_path(task_file_object(task, key_ids), &rest[1..]);
        }
        if rest.len() == 1 {
            return task_file_field_value(task, &rest[0], key_ids);
        }
        return walk_path(task_file_object(task, key_ids), rest);
    }
    if first == "frontmatter" && !rest.is_empty() {
        let key = if rest.len() == 1 {
            rest[0].as_str()
        } else {
            return task
                .property_value(&rest.join("."), key_ids)
                .map(|value| Value::from_typed(&value))
                .unwrap_or(Value::Null);
        };
        return task
            .property_value(key, key_ids)
            .map(|value| Value::from_typed(&value))
            .unwrap_or(Value::Null);
    }
    if field.0.len() == 1 {
        if let Some(value) = task.property_value(first, key_ids) {
            return Value::from_typed(&value);
        }
        return task_page_base(task, first, key_ids);
    }
    let joined = field.0.join(".");
    if let Some(value) = task.property_value(&joined, key_ids) {
        return Value::from_typed(&value);
    }
    walk_path(task_page_base(task, first, key_ids), rest)
}

fn task_page_base(task: &TaskRowRef<'_>, name: &str, key_ids: Option<&HashMap<String, u32>>) -> Value {
    match name {
        "file" => task_file_object(task, key_ids),
        "this" => task_object(task),
        "tags" => tags_value(task.page()),
        "links" => links_value(task.page()),
        _ => task
            .property_value(name, key_ids)
            .map(|value| Value::from_typed(&value))
            .unwrap_or(Value::Null),
    }
}

fn walk_path(mut value: Value, segments: &[String]) -> Value {
    for segment in segments {
        value = index_value(&value, &Value::Text(segment.clone()));
    }
    value
}

fn walk_path_ref(value: &Value, segments: &[String]) -> Value {
    let mut current = value.clone();
    for segment in segments {
        current = index_value(&current, &Value::Text(segment.clone()));
    }
    current
}

pub(super) fn index_value(target: &Value, index: &Value) -> Value {
    match (target, index) {
        (Value::Null, _) | (_, Value::Null) => Value::Null,
        (Value::Object(_), Value::Text(key)) => target.get(key),
        (Value::List(items), Value::Number(n)) => {
            if !n.is_finite() || *n < 0.0 {
                return Value::Null;
            }
            items.get(*n as usize).cloned().unwrap_or(Value::Null)
        }
        (Value::List(items), Value::Text(key)) => Value::List(
            items
                .iter()
                .map(|item| index_value(item, &Value::Text(key.clone())))
                .collect(),
        ),
        (Value::Text(text), Value::Number(n)) => {
            if !n.is_finite() || *n < 0.0 {
                return Value::Null;
            }
            text.chars()
                .nth(*n as usize)
                .map(|c| Value::Text(c.to_string()))
                .unwrap_or(Value::Null)
        }
        (Value::Date(date), Value::Text(unit)) => functions::date::date_unit(date, unit),
        (Value::Duration(duration), Value::Text(unit)) => {
            functions::date::duration_unit(duration, unit)
        }
        (Value::Link(link), Value::Text(key)) => ops::link_meta(link).get(key),
        _ => Value::Null,
    }
}

fn find_property<'a>(
    page: &'a PageRow,
    key: &str,
    key_ids: Option<&HashMap<String, u32>>,
) -> Option<&'a DecodedFrontmatterProperty> {
    // Most note rows carry a handful of keys; a linear string compare beats
    // hashing the key into the compiled id map on those hot paths.
    if page.frontmatter.len() <= 8 {
        return page.frontmatter.iter().find(|property| property.key == key);
    }
    match key_ids.and_then(|ids| ids.get(key)) {
        Some(id) => page
            .frontmatter
            .iter()
            .find(|property| property.key_id == Some(*id) || (property.key_id.is_none() && property.key == key)),
        None => page.frontmatter.iter().find(|property| property.key == key),
    }
}

fn find_property_joined<'a>(
    page: &'a PageRow,
    key: &str,
    key_ids: Option<&HashMap<String, u32>>,
) -> Option<&'a DecodedFrontmatterProperty> {
    find_property(page, key, key_ids)
}

fn property_value(
    page: &PageRow,
    key: &str,
    key_ids: Option<&HashMap<String, u32>>,
) -> Value {
    find_property(page, key, key_ids)
        .map(|property| Value::from_typed(&property.value))
        .unwrap_or(Value::Null)
}

fn page_base(page: &PageRow, name: &str, key_ids: Option<&HashMap<String, u32>>) -> Value {
    match name {
        "file" => file_object(page, key_ids),
        "this" => page_object(page, key_ids),
        "tags" => tags_value(page),
        "links" => links_value(page),
        _ => property_value(page, name, key_ids),
    }
}

fn page_base_from_property(
    page: &PageRow,
    name: &str,
    key_ids: Option<&HashMap<String, u32>>,
    property: Option<&DecodedFrontmatterProperty>,
) -> Value {
    match name {
        "file" => file_object(page, key_ids),
        "this" => page_object(page, key_ids),
        "tags" => tags_value(page),
        "links" => links_value(page),
        _ => property
            .map(|property| Value::from_typed(&property.value))
            .unwrap_or(Value::Null),
    }
}

fn page_object(page: &PageRow, key_ids: Option<&HashMap<String, u32>>) -> Value {
    let mut entries: Vec<(String, Value)> = page
        .frontmatter
        .iter()
        .map(|property| (property.key.clone(), Value::from_typed(&property.value)))
        .collect();
    entries.push(("file".to_string(), file_object(page, key_ids)));
    entries.push(("tags".to_string(), tags_value(page)));
    Value::Object(entries)
}

fn task_object(task: &TaskRowRef<'_>) -> Value {
    let key_ids = None;
    let mut entries: Vec<(String, Value)> = task
        .merged_properties()
        .iter()
        .map(|property| (property.key.clone(), Value::from_typed(&property.value)))
        .collect();
    entries.push(("file".to_string(), task_file_object(task, key_ids)));
    entries.push(("tags".to_string(), tags_value(task.page())));
    Value::Object(entries)
}

const FILE_KEYS: &[&str] = &[
    "name",
    "basename",
    "fullname",
    "path",
    "folder",
    "ext",
    "link",
    "tags",
    "etags",
    "outlinks",
    "inlinks",
    "backlinks",
    "embeds",
    "cday",
    "ctime",
    "mday",
    "mtime",
    "size",
    "day",
    "lists",
    "tasks",
    "frontmatter",
    "aliases",
];

fn file_object(page: &PageRow, key_ids: Option<&HashMap<String, u32>>) -> Value {
    Value::Object(
        FILE_KEYS
            .iter()
            .map(|key| ((*key).to_string(), file_field_value(page, key, key_ids)))
            .collect(),
    )
}

fn task_file_object(task: &TaskRowRef<'_>, key_ids: Option<&HashMap<String, u32>>) -> Value {
    Value::Object(
        FILE_KEYS
            .iter()
            .map(|key| {
                (
                    (*key).to_string(),
                    task_file_field_value(task, key, key_ids),
                )
            })
            .collect(),
    )
}

fn task_file_field_value(
    task: &TaskRowRef<'_>,
    key: &str,
    key_ids: Option<&HashMap<String, u32>>,
) -> Value {
    match key {
        "frontmatter" => Value::Object(
            task.merged_properties()
                .iter()
                .map(|property| (property.key.clone(), Value::from_typed(&property.value)))
                .collect(),
        ),
        "day" => task_file_day(task, key_ids),
        _ => file_field_value(task.page(), key, key_ids),
    }
}

/// Resolve one `file.*` field. The single source of truth for both the fast
/// path (`file.name`) and the object form (`file.frontmatter.x`, `this.file`).
fn file_field_value(page: &PageRow, key: &str, key_ids: Option<&HashMap<String, u32>>) -> Value {
    match key {
        "name" | "basename" => Value::Text(page.name().to_string()),
        "fullname" => Value::Text(page.file_name().to_string()),
        "path" => Value::Text(page.path.clone()),
        "folder" => Value::Text(page.folder().to_string()),
        "ext" => Value::Text(
            page.path
                .rsplit_once('.')
                .map(|(_, ext)| ext.to_string())
                .unwrap_or_default(),
        ),
        "link" => Value::Link(LinkValue {
            path: page.path.clone(),
            display: Some(page.name().to_string()),
            subpath: None,
            embed: false,
            kind: basalt_parser::query::LinkType::File,
        }),
        "tags" | "etags" => tags_value(page),
        "outlinks" | "links" => links_value(page),
        "day" => file_day(page, key_ids),
        "frontmatter" => Value::Object(
            page.frontmatter
                .iter()
                .map(|property| (property.key.clone(), Value::from_typed(&property.value)))
                .collect(),
        ),
        "size" => page
            .size
            .map(|size| Value::Number(size as f64))
            .unwrap_or(Value::Null),
        "mtime" => timestamp_value(page.mtime, true),
        "ctime" => timestamp_value(page.ctime, true),
        "mday" => timestamp_value(page.mtime, false),
        "cday" => timestamp_value(page.ctime, false),
        "backlinks" => Value::List(
            page.backlinks
                .iter()
                .map(|path| Value::Text(path.clone()))
                .collect(),
        ),
        "embeds" => Value::List(
            page.embeds
                .iter()
                .map(|target| Value::Text(target.clone()))
                .collect(),
        ),
        "inlinks" | "lists" | "tasks" | "aliases" => Value::Null,
        _ => Value::Null,
    }
}

fn timestamp_value(seconds: Option<u64>, has_time: bool) -> Value {
    seconds
        .and_then(|seconds| chrono::DateTime::from_timestamp(seconds as i64, 0))
        .map(|datetime| {
            Value::Date(DateValue {
                datetime: datetime.naive_utc(),
                has_time,
            })
        })
        .unwrap_or(Value::Null)
}

fn tags_value(page: &PageRow) -> Value {
    Value::List(
        page.tags
            .iter()
            .map(|tag| {
                Value::Text(if !tag.starts_with('#') {
                    format!("#{tag}")
                } else {
                    tag.clone()
                })
            })
            .collect(),
    )
}

fn links_value(page: &PageRow) -> Value {
    Value::List(
        page.links
            .iter()
            .map(|link| Value::Text(link.clone()))
            .collect(),
    )
}

fn file_day(page: &PageRow, key_ids: Option<&HashMap<String, u32>>) -> Value {
    if let Some(date) = extract_iso_date(page.name()) {
        return DateValue::parse(&date)
            .map(Value::Date)
            .unwrap_or(Value::Null);
    }
    for key in ["date", "day"] {
        if let Some(property) = find_property(page, key, key_ids) {
            let value = Value::from_typed(&property.value);
            if let Value::Date(date) = value {
                return Value::Date(DateValue {
                    datetime: date.datetime.date().and_time(chrono::NaiveTime::MIN),
                    has_time: false,
                });
            }
        }
    }
    Value::Null
}

fn task_file_day(task: &TaskRowRef<'_>, key_ids: Option<&HashMap<String, u32>>) -> Value {
    let page = task.page();
    if let Some(date) = extract_iso_date(page.name()) {
        return DateValue::parse(&date)
            .map(Value::Date)
            .unwrap_or(Value::Null);
    }
    for key in ["date", "day"] {
        if let Some(
            TypedValue::Date { value: date } | TypedValue::DateTime { value: date },
        ) = task.property_value(key, key_ids)
        {
            if let Some(parsed) = DateValue::parse(&date) {
                return Value::Date(DateValue {
                    datetime: parsed.datetime.date().and_time(chrono::NaiveTime::MIN),
                    has_time: false,
                });
            }
        }
    }
    Value::Null
}

/// Extract the first `YYYY-MM-DD` date substring from `s`, if present.
pub(crate) fn extract_iso_date(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    if bytes.len() < 10 {
        return None;
    }
    for window in bytes.windows(10) {
        if window[4] == b'-'
            && window[7] == b'-'
            && window[0..4].iter().all(|b| b.is_ascii_digit())
            && window[5..7].iter().all(|b| b.is_ascii_digit())
            && window[8..10].iter().all(|b| b.is_ascii_digit())
        {
            if let Ok(sub) = std::str::from_utf8(window) {
                if basalt_types::parse_date_ts(sub).is_some() {
                    return Some(sub.to_string());
                }
            }
        }
    }
    None
}

// ---------------------------------------------------------------------------
// Projection analysis
// ---------------------------------------------------------------------------

/// DataView date shorthands (`today`, `tomorrow`, `start-of-week`, ...).
fn date_shorthand(name: &str, today: NaiveDate) -> Option<Value> {
    let date: NaiveDate = if name.eq_ignore_ascii_case("today") || name.eq_ignore_ascii_case("now")
    {
        today
    } else if name.eq_ignore_ascii_case("yesterday") {
        today.pred_opt()?
    } else if name.eq_ignore_ascii_case("tomorrow") {
        today.succ_opt()?
    } else if name.eq_ignore_ascii_case("sow") || name.eq_ignore_ascii_case("start-of-week") {
        today - Duration::days(today.weekday().num_days_from_monday() as i64)
    } else if name.eq_ignore_ascii_case("eow") || name.eq_ignore_ascii_case("end-of-week") {
        today + Duration::days(6 - today.weekday().num_days_from_monday() as i64)
    } else if name.eq_ignore_ascii_case("soy") || name.eq_ignore_ascii_case("start-of-year") {
        NaiveDate::from_ymd_opt(today.year(), 1, 1)?
    } else if name.eq_ignore_ascii_case("eoy") || name.eq_ignore_ascii_case("end-of-year") {
        NaiveDate::from_ymd_opt(today.year(), 12, 31)?
    } else if name.eq_ignore_ascii_case("som") || name.eq_ignore_ascii_case("start-of-month") {
        NaiveDate::from_ymd_opt(today.year(), today.month(), 1)?
    } else if name.eq_ignore_ascii_case("eom") || name.eq_ignore_ascii_case("end-of-month") {
        let next = if today.month() == 12 {
            NaiveDate::from_ymd_opt(today.year() + 1, 1, 1)
        } else {
            NaiveDate::from_ymd_opt(today.year(), today.month() + 1, 1)
        };
        next?.pred_opt()?
    } else {
        return None;
    };
    Some(Value::Date(DateValue {
        datetime: date.and_time(chrono::NaiveTime::MIN),
        has_time: false,
    }))
}

pub(crate) enum ThisTarget<'a> {
    Page(&'a PageRow),
    Task(&'a TaskRowRef<'a>),
}
