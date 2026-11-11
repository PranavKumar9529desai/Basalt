//! DQL expression evaluation.
//!
//! The evaluator works on its own [`Value`] model (dates with time, durations,
//! objects, closures) and converts to the wire `TypedValue` once at the engine
//! boundary. Field resolution walks dotted paths left to right and indexes into
//! the previous value, which gives DataView's swizzling (`rows.file.link`) for
//! free.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use basalt_parser::query::{DataCommand, Expr, FieldRef, Literal, QueryPlan, QueryType};
use basalt_types::{DecodedFrontmatterProperty, TypedValue};

use crate::page_row::PageRow;

pub(crate) mod functions;
mod ops;
mod scope;
mod value;

pub use value::{DateValue, LinkValue, Value};

use scope::Scope;
use value::Lambda;

/// The evaluation context for a DQL row: a single page (before GROUP BY) or a
/// group of pages (after GROUP BY, where the group key plus its members are
/// in scope).
pub enum EvalCtx<'a> {
    Page(&'a PageRow),
    PageWithKeyIds {
        page: &'a PageRow,
        key_ids: &'a HashMap<String, u32>,
    },
    Group {
        key: &'a TypedValue,
        members: &'a [PageRow],
        /// The field path from the GROUP BY clause (e.g. `["status"]`), when
        /// it was a simple field reference. `None` for computed GROUP BY
        /// expressions where only `key` resolves to the group value.
        group_by_path: Option<&'a [String]>,
    },
    GroupWithKeyIds {
        key: &'a TypedValue,
        members: &'a [PageRow],
        group_by_path: Option<&'a [String]>,
        key_ids: &'a HashMap<String, u32>,
    },
}

type PageView<'a> = (&'a PageRow, Option<&'a HashMap<String, u32>>);
type GroupView<'a> = (
    &'a TypedValue,
    &'a [PageRow],
    Option<&'a [String]>,
    Option<&'a HashMap<String, u32>>,
);

impl EvalCtx<'_> {
    fn page(&self) -> Option<PageView<'_>> {
        match self {
            EvalCtx::Page(page) => Some((page, None)),
            EvalCtx::PageWithKeyIds { page, key_ids } => Some((page, Some(*key_ids))),
            _ => None,
        }
    }

    fn group(&self) -> Option<GroupView<'_>> {
        match self {
            EvalCtx::Group {
                key,
                members,
                group_by_path,
            } => Some((*key, members, *group_by_path, None)),
            EvalCtx::GroupWithKeyIds {
                key,
                members,
                group_by_path,
                key_ids,
            } => Some((*key, members, *group_by_path, Some(*key_ids))),
            _ => None,
        }
    }
}

/// Evaluate a WHERE expression against a row context, returning `true` if it matches.
pub fn eval_expr(expr: &Expr, ctx: &EvalCtx) -> bool {
    eval_scoped(expr, ctx, &Scope::default()).truthy()
}

/// Evaluate an expression to a `TypedValue` (sorting, column output, aggregates).
pub fn eval_to_typed(expr: &Expr, ctx: &EvalCtx) -> TypedValue {
    eval_scoped(expr, ctx, &Scope::default()).to_typed()
}

fn eval_scoped(expr: &Expr, ctx: &EvalCtx, scope: &Scope) -> Value {
    match expr {
        Expr::Field(field) => resolve_field(field, ctx, scope),
        Expr::Literal(literal) => literal_value(literal),
        Expr::Comparison { left, op, right } => {
            let left = eval_scoped(left, ctx, scope);
            let right = eval_scoped(right, ctx, scope);
            Value::Bool(ops::compare(*op, &left, &right))
        }
        Expr::Not(inner) => Value::Bool(!eval_scoped(inner, ctx, scope).truthy()),
        Expr::And(left, right) => Value::Bool(
            eval_scoped(left, ctx, scope).truthy() && eval_scoped(right, ctx, scope).truthy(),
        ),
        Expr::Or(left, right) => Value::Bool(
            eval_scoped(left, ctx, scope).truthy() || eval_scoped(right, ctx, scope).truthy(),
        ),
        Expr::Binary { left, op, right } => {
            let left = eval_scoped(left, ctx, scope);
            let right = eval_scoped(right, ctx, scope);
            ops::binary(*op, &left, &right)
        }
        Expr::Negate(inner) => match eval_scoped(inner, ctx, scope) {
            Value::Number(n) => Value::Number(-n),
            Value::Duration(d) => Value::Duration(basalt_parser::query::DurationLit {
                years: -d.years,
                months: -d.months,
                weeks: -d.weeks,
                days: -d.days,
                hours: -d.hours,
                minutes: -d.minutes,
                seconds: -d.seconds,
                milliseconds: -d.milliseconds,
            }),
            _ => Value::Null,
        },
        Expr::Func { name, args } => {
            let args: Vec<Value> = args
                .iter()
                .map(|arg| eval_scoped(arg, ctx, scope))
                .collect();
            functions::call(name, args, ctx, scope).unwrap_or(Value::Null)
        }
        Expr::Call { target, args } => {
            let target = eval_scoped(target, ctx, scope);
            let args: Vec<Value> = args
                .iter()
                .map(|arg| eval_scoped(arg, ctx, scope))
                .collect();
            match target {
                Value::Function(lambda) => apply_function(lambda, &args, ctx),
                _ => Value::Null,
            }
        }
        Expr::Index { target, index } => {
            let target = eval_scoped(target, ctx, scope);
            let index = eval_scoped(index, ctx, scope);
            index_value(&target, &index)
        }
        Expr::Lambda { params, body } => Value::Function(Rc::new(Lambda {
            params: params.clone(),
            body: (**body).clone(),
            scope: scope.clone(),
        })),
        Expr::Object { entries } => Value::Object(
            entries
                .iter()
                .map(|(key, value)| (key.clone(), eval_scoped(value, ctx, scope)))
                .collect(),
        ),
        Expr::List { items } => Value::List(
            items
                .iter()
                .map(|item| eval_scoped(item, ctx, scope))
                .collect(),
        ),
    }
}

pub(crate) fn apply_function(lambda: Rc<Lambda>, args: &[Value], ctx: &EvalCtx) -> Value {
    let bound = Scope::bind(&lambda.scope, &lambda.params, args);
    eval_scoped(&lambda.body, ctx, &bound)
}

fn literal_value(literal: &Literal) -> Value {
    match literal {
        Literal::Text(text) => Value::Text(text.clone()),
        Literal::Number(n) => Value::Number(*n),
        Literal::Bool(b) => Value::Bool(*b),
        Literal::Null => Value::Null,
        Literal::List(items) => Value::List(items.iter().map(literal_value).collect()),
        Literal::Date(iso) => DateValue::parse(iso)
            .map(Value::Date)
            .unwrap_or_else(|| Value::Text(iso.clone())),
        Literal::Duration(duration) => Value::Duration(*duration),
        Literal::Link(link) => {
            // DataView stores block ids without the `^` sigil.
            let (subpath, kind) = match &link.subpath {
                Some(sub) if sub.starts_with('^') => (
                    Some(sub[1..].to_string()),
                    basalt_parser::query::LinkType::Block,
                ),
                Some(sub) => (Some(sub.clone()), basalt_parser::query::LinkType::Header),
                None => (None, basalt_parser::query::LinkType::File),
            };
            Value::Link(LinkValue {
                path: link.path.clone(),
                display: link.display.clone(),
                subpath,
                embed: link.embed,
                kind,
            })
        }
        Literal::Tag(tag) => Value::Text(tag.clone()),
    }
}

// ---------------------------------------------------------------------------
// Field resolution
// ---------------------------------------------------------------------------

fn resolve_field(field: &FieldRef, ctx: &EvalCtx, scope: &Scope) -> Value {
    let Some(first) = field.0.first() else {
        return Value::Null;
    };
    if let Some(value) = scope.get(first) {
        return walk_path(value, &field.0[1..]);
    }

    let rest = &field.0[1..];
    let base = match ctx.page() {
        Some((page, key_ids)) => {
            if first == "frontmatter" && !rest.is_empty() {
                return find_property(page, &rest.join("."), key_ids)
                    .map(|property| Value::from_typed(&property.value))
                    .unwrap_or(Value::Null);
            }
            // Legacy: a literal frontmatter key may itself contain dots.
            let joined = field.0.join(".");
            if let Some(property) = find_property(page, &joined, key_ids) {
                return Value::from_typed(&property.value);
            }
            page_base(page, first, key_ids)
        }
        None => {
            let (key, members, group_by_path, key_ids) =
                ctx.group().unwrap_or((&TypedValue::Null, &[], None, None));
            if first == "key" && rest.is_empty() {
                return Value::from_typed(key);
            }
            if group_by_path.is_some_and(|path| path == field.0.as_slice()) {
                return Value::from_typed(key);
            }
            match first.as_str() {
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
                // Bare aggregate fields in a group (`count(complete)`) collect
                // the field across members; DataView spells this `rows.x`.
                other => Value::List(
                    members
                        .iter()
                        .map(|member| {
                            find_property(member, other, key_ids)
                                .map(|property| Value::from_typed(&property.value))
                                .unwrap_or(Value::Null)
                        })
                        .collect(),
                ),
            }
        }
    };
    // `rows.<field>` resolves against each group member (DataView swizzling);
    // `walk_path` handles it because `rows` is a list of page objects.
    walk_path(base, rest)
}

fn walk_path(mut value: Value, segments: &[String]) -> Value {
    for segment in segments {
        value = index_value(&value, &Value::Text(segment.clone()));
    }
    value
}

fn index_value(target: &Value, index: &Value) -> Value {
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
    match key_ids.and_then(|ids| ids.get(key)) {
        Some(id) => page
            .frontmatter
            .iter()
            .find(|property| property.key_id == Some(*id)),
        None => page.frontmatter.iter().find(|property| property.key == key),
    }
}

fn page_base(page: &PageRow, name: &str, key_ids: Option<&HashMap<String, u32>>) -> Value {
    match name {
        "file" => file_object(page, key_ids),
        "this" => page_object(page, key_ids),
        "tags" => tags_value(page, true),
        "links" => links_value(page),
        _ => find_property(page, name, key_ids)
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
    entries.push(("tags".to_string(), tags_value(page, true)));
    Value::Object(entries)
}

fn file_object(page: &PageRow, key_ids: Option<&HashMap<String, u32>>) -> Value {
    let tags = tags_value(page, true);
    Value::Object(vec![
        ("name".to_string(), Value::Text(page.name().to_string())),
        ("path".to_string(), Value::Text(page.path.clone())),
        ("folder".to_string(), Value::Text(page.folder().to_string())),
        (
            "ext".to_string(),
            Value::Text(
                page.path
                    .rsplit_once('.')
                    .map(|(_, ext)| ext.to_string())
                    .unwrap_or_default(),
            ),
        ),
        (
            "link".to_string(),
            Value::Link(LinkValue {
                path: page.path.clone(),
                display: Some(page.name().to_string()),
                subpath: None,
                embed: false,
                kind: basalt_parser::query::LinkType::File,
            }),
        ),
        ("tags".to_string(), tags.clone()),
        ("etags".to_string(), tags),
        ("outlinks".to_string(), links_value(page)),
        ("inlinks".to_string(), Value::Null),
        ("cday".to_string(), Value::Null),
        ("ctime".to_string(), Value::Null),
        ("mday".to_string(), Value::Null),
        ("mtime".to_string(), Value::Null),
        ("size".to_string(), Value::Null),
        ("day".to_string(), file_day(page, key_ids)),
        ("lists".to_string(), Value::Null),
        ("tasks".to_string(), Value::Null),
        (
            "frontmatter".to_string(),
            Value::Object(
                page.frontmatter
                    .iter()
                    .map(|property| (property.key.clone(), Value::from_typed(&property.value)))
                    .collect(),
            ),
        ),
        ("aliases".to_string(), Value::Null),
    ])
}

fn tags_value(page: &PageRow, hash_prefix: bool) -> Value {
    Value::List(
        page.tags
            .iter()
            .map(|tag| {
                Value::Text(if hash_prefix && !tag.starts_with('#') {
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

/// Traverse an expression tree and collect all referenced field paths.
pub fn collect_expr_fields(expr: &Expr, fields: &mut Vec<FieldRef>) {
    match expr {
        Expr::Field(f) => fields.push(f.clone()),
        Expr::Comparison { left, right, .. }
        | Expr::And(left, right)
        | Expr::Or(left, right)
        | Expr::Binary { left, right, .. } => {
            collect_expr_fields(left, fields);
            collect_expr_fields(right, fields);
        }
        Expr::Not(inner) | Expr::Negate(inner) => collect_expr_fields(inner, fields),
        Expr::Func { args, .. } => {
            for arg in args {
                collect_expr_fields(arg, fields);
            }
        }
        Expr::Call { target, args } => {
            collect_expr_fields(target, fields);
            for arg in args {
                collect_expr_fields(arg, fields);
            }
        }
        Expr::Index { target, index } => {
            collect_expr_fields(target, fields);
            collect_expr_fields(index, fields);
        }
        Expr::Lambda { body, .. } => collect_expr_fields(body, fields),
        Expr::Object { entries } => {
            for (_, value) in entries {
                collect_expr_fields(value, fields);
            }
        }
        Expr::List { items } => {
            for item in items {
                collect_expr_fields(item, fields);
            }
        }
        Expr::Literal(_) => {}
    }
}

/// Frontmatter keys needed by WHERE expressions that can run before row transforms.
pub(crate) fn collect_filter_frontmatter_keys(expressions: &[&Expr]) -> HashSet<String> {
    let mut fields = Vec::new();
    for expression in expressions {
        collect_expr_fields(expression, &mut fields);
    }
    let mut keys = HashSet::new();
    for field in fields {
        match field.0.first().map(String::as_str) {
            Some("frontmatter") if field.0.len() > 1 => {
                keys.insert(field.0[1..].join("."));
            }
            Some("file") if field.0.get(1).is_some_and(|key| key == "day") => {
                keys.insert("date".to_string());
                keys.insert("day".to_string());
            }
            Some("file" | "rows") => {}
            Some(_) => {
                keys.insert(field.0.join("."));
            }
            None => {}
        }
    }
    keys
}

/// Analyze the full QueryPlan to determine the minimal projection needed from the vault:
/// 1. Referenced frontmatter keys (returns None if wildcard/unprojected).
/// 2. Whether note tags are needed (`file.tags` / `tags` in query).
/// 3. Whether note links are needed (`file.links` / `links` / `file.outlinks` in query).
pub fn collect_query_projection(plan: &QueryPlan) -> (Option<HashSet<String>>, bool, bool) {
    let mut fields: Vec<FieldRef> = Vec::new();

    for f in &plan.fields {
        collect_expr_fields(&f.expr, &mut fields);
    }
    if let QueryType::Calendar(Some(expr)) = &plan.query_type {
        collect_expr_fields(expr, &mut fields);
    }

    for cmd in &plan.commands {
        match cmd {
            DataCommand::Where(expr) => collect_expr_fields(expr, &mut fields),
            DataCommand::Sort(sort_fields) => {
                for sf in sort_fields {
                    collect_expr_fields(&sf.expr, &mut fields);
                }
            }
            DataCommand::GroupBy { expr, .. } => collect_expr_fields(expr, &mut fields),
            DataCommand::Flatten { expr, .. } => collect_expr_fields(expr, &mut fields),
            DataCommand::Limit(_) => {}
        }
    }

    let mut projected_keys = HashSet::new();
    let mut needs_tags = false;
    let mut needs_links = false;

    if matches!(plan.query_type, QueryType::Calendar(None)) {
        projected_keys.insert("date".to_string());
        projected_keys.insert("day".to_string());
    }
    for field in fields {
        if field.0.is_empty() {
            continue;
        }
        let first = &field.0[0];
        if first == "file" || first == "this" {
            if field.0.len() == 2 {
                match field.0[1].as_str() {
                    "tags" | "etags" => needs_tags = true,
                    "links" | "outlinks" | "inlinks" => needs_links = true,
                    "day" => {
                        projected_keys.insert("date".to_string());
                        projected_keys.insert("day".to_string());
                    }
                    _ => {}
                }
            }
        } else if first == "frontmatter" {
            if field.0.len() > 1 {
                projected_keys.insert(field.0[1..].join("."));
            }
        } else if first == "rows" {
            if field.0.len() > 1 {
                let sub = &field.0[1];
                if sub == "tags" || sub == "etags" {
                    needs_tags = true;
                } else if sub == "links" || sub == "outlinks" {
                    needs_links = true;
                } else {
                    projected_keys.insert(field.0[1..].join("."));
                }
            }
        } else {
            match first.as_str() {
                "tags" => needs_tags = true,
                "links" => needs_links = true,
                _ => {}
            }
            projected_keys.insert(field.0.join("."));
        }
    }

    (Some(projected_keys), needs_tags, needs_links)
}

/// Render a duration literal for display/column names.
pub(crate) fn duration_display(duration: &basalt_parser::query::DurationLit) -> String {
    value::duration_to_text(duration)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page() -> PageRow {
        PageRow {
            path: "notes/alpha.md".to_string(),
            tags: vec!["work".to_string()],
            links: vec!["[[beta]]".to_string()],
            frontmatter: Vec::new(),
        }
    }

    fn eval(source: &str) -> Value {
        let plan = basalt_parser::parse_query(&format!("TABLE ({source})")).expect("parse");
        let basalt_parser::query::QueryType::Table = plan.query_type else {
            panic!("expected table");
        };
        let expr = &plan.fields[0].expr;
        let vault_page = page();
        eval_to_typed(expr, &EvalCtx::Page(&vault_page)).into()
    }

    impl From<TypedValue> for Value {
        fn from(value: TypedValue) -> Self {
            Value::from_typed(&value)
        }
    }

    #[test]
    fn arithmetic_and_string_ops() {
        assert!(matches!(eval("1 + 2 * 3"), Value::Number(n) if n == 7.0));
        assert_eq!(eval("\"a\" + 12").to_text(), "a12");
        assert_eq!(eval("\"ab\" * 3").to_text(), "ababab");
    }

    #[test]
    fn lambdas_and_lists() {
        let value = eval("map([1, 2, 3], (k) => k + 4)");
        assert!(matches!(&value, Value::List(items) if items.len() == 3));
        assert_eq!(value.to_text(), "5, 6, 7");
    }

    #[test]
    fn field_swizzling() {
        let page = page();
        let plan = basalt_parser::parse_query("TABLE rows.file.name").expect("parse");
        let expr = &plan.fields[0].expr;
        let key = TypedValue::Text {
            value: "work".into(),
        };
        let members = vec![page.clone(), page];
        let ctx = EvalCtx::Group {
            key: &key,
            members: &members,
            group_by_path: None,
        };
        let value = eval_scoped(expr, &ctx, &Scope::default());
        assert_eq!(value.to_text(), "alpha, alpha");
    }

    #[test]
    fn date_arithmetic() {
        let value = eval("date(2021-05-04) - date(1997-05-17)");
        assert_eq!(value.to_text(), "23 years, 11 months, 17 days");
    }
}
