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
use basalt_types::TypedValue;

pub(crate) mod field;
pub(crate) mod functions;
mod ops;
mod scope;
mod value;

pub use crate::page_row::PageRow;
pub use scope::Scope;
pub use value::{DateValue, Lambda, LinkValue, Value};

pub(crate) use field::extract_iso_date;
use field::{index_value, resolve_field};

/// The evaluation context for a DQL row: a single page (before GROUP BY) or a
/// group of pages (after GROUP BY, where the group key plus its members are
/// in scope).
pub enum EvalCtx<'a> {
    Page(&'a PageRow),
    PageWithKeyIds {
        page: &'a PageRow,
        key_ids: &'a HashMap<String, u32>,
    },
    /// A Bases row with an explicit `this` document in scope. `this` resolves
    /// to the base file (or the embedding note later), never to the row.
    PageWithThis {
        page: &'a PageRow,
        this: &'a PageRow,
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
            EvalCtx::PageWithThis { page, .. } => Some((page, None)),
            _ => None,
        }
    }

    /// The document `this` resolves to: an explicit Bases context when one is
    /// installed, otherwise the row itself (DQL's historical behavior).
    fn this_page(&self) -> Option<&PageRow> {
        match self {
            EvalCtx::PageWithThis { this, .. } => Some(this),
            _ => self.page().map(|(page, _)| page),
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

/// Evaluate an expression to the richer evaluator value, for callers that need
/// its ordering or emptiness semantics (Bases sorting).
pub fn eval_to_value(expr: &Expr, ctx: &EvalCtx) -> Value {
    eval_scoped(expr, ctx, &Scope::default())
}

/// Evaluate with an explicit lexical scope. Bases uses this to put computed
/// formula values in scope as `formula.<name>` for columns, filters and sorts.
pub fn eval_with_scope(expr: &Expr, ctx: &EvalCtx, scope: &Scope) -> Value {
    eval_scoped(expr, ctx, scope)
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
        // Bases' `if` is lazy: only the taken branch is evaluated. The registry
        // is eager, so keep this one in the evaluator.
        Expr::Func { name, args } if name.eq_ignore_ascii_case("if") => {
            let condition = args
                .first()
                .map(|arg| eval_scoped(arg, ctx, scope))
                .unwrap_or(Value::Null);
            let branch = if condition.truthy() {
                args.get(1)
            } else {
                args.get(2)
            };
            branch
                .map(|arg| eval_scoped(arg, ctx, scope))
                .unwrap_or(Value::Null)
        }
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
            ..PageRow::default()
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
    fn date_shorthands_resolve() {
        assert!(matches!(eval("date(today)"), Value::Date(_)));
        assert!(matches!(
            eval("date(today) - date(today)"),
            Value::Duration(_)
        ));
        assert!(matches!(
            eval("date(tomorrow) > date(today)"),
            Value::Bool(true)
        ));
    }

    #[test]
    fn date_arithmetic() {
        let value = eval("date(2021-05-04) - date(1997-05-17)");
        assert_eq!(value.to_text(), "23 years, 11 months, 17 days");
    }
}
