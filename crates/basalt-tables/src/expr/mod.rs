//! DQL expression evaluation.
//!
//! The evaluator works on its own [`Value`] model (dates with time, durations,
//! objects, closures) and converts to the wire `TypedValue` once at the engine
//! boundary. Field resolution walks dotted paths left to right and indexes into
//! the previous value, which gives DataView's swizzling (`rows.file.link`) for
//! free.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use basalt_parser::query::{DataCommand, Expr, FieldRef, Literal, QueryPlan, QueryType};
use basalt_types::TypedValue;
pub use chrono::NaiveDate;
use chrono::Local;

pub(crate) mod field;
pub(crate) mod functions;
mod ops;
mod scope;
mod value;

pub use crate::page_row::PageRow;
pub use scope::Scope;
pub use value::{DateValue, Lambda, LinkValue, Value};

pub(crate) use field::extract_iso_date;
use field::{index_value, resolve_field, ThisTarget};
use crate::task_row::TaskRowRef;

/// Current local calendar day. Callers compute this once per query and pass it
/// into every row context so date shorthands never syscall per row.
pub fn current_today() -> NaiveDate {
    Local::now().date_naive()
}

enum CtxView<'a> {
    Page {
        page: &'a PageRow,
        this: Option<&'a PageRow>,
        key_ids: Option<&'a HashMap<String, u32>>,
    },
    Task {
        row: &'a TaskRowRef<'a>,
        key_ids: Option<&'a HashMap<String, u32>>,
    },
    Group {
        key: &'a TypedValue,
        members: &'a [PageRow],
        group_by_path: Option<&'a [String]>,
        key_ids: Option<&'a HashMap<String, u32>>,
    },
}

/// The evaluation context for a DQL row: a single page (before GROUP BY), a
/// borrowed task view, or a group of pages (after GROUP BY).
pub struct EvalCtx<'a> {
    today: NaiveDate,
    view: CtxView<'a>,
}

impl<'a> EvalCtx<'a> {
    /// Construct a page context stamped with the current local day. Hot loops
    /// should compute `today` once and use the `_at` constructors instead.
    pub fn page(page: &'a PageRow) -> Self {
        Self::page_at(page, current_today())
    }

    pub fn page_at(page: &'a PageRow, today: NaiveDate) -> Self {
        Self {
            today,
            view: CtxView::Page {
                page,
                this: None,
                key_ids: None,
            },
        }
    }

    pub fn page_with_key_ids(page: &'a PageRow, key_ids: &'a HashMap<String, u32>) -> Self {
        Self::page_with_key_ids_at(page, key_ids, current_today())
    }

    pub fn page_with_key_ids_at(
        page: &'a PageRow,
        key_ids: &'a HashMap<String, u32>,
        today: NaiveDate,
    ) -> Self {
        Self {
            today,
            view: CtxView::Page {
                page,
                this: None,
                key_ids: Some(key_ids),
            },
        }
    }

    pub fn page_with_this(page: &'a PageRow, this: &'a PageRow) -> Self {
        Self::page_with_this_at(page, this, current_today())
    }

    pub fn page_with_this_at(page: &'a PageRow, this: &'a PageRow, today: NaiveDate) -> Self {
        Self {
            today,
            view: CtxView::Page {
                page,
                this: Some(this),
                key_ids: None,
            },
        }
    }

    pub fn page_with_this_key_ids(
        page: &'a PageRow,
        this: &'a PageRow,
        key_ids: &'a HashMap<String, u32>,
    ) -> Self {
        Self::page_with_this_key_ids_at(page, this, key_ids, current_today())
    }

    pub fn page_with_this_key_ids_at(
        page: &'a PageRow,
        this: &'a PageRow,
        key_ids: &'a HashMap<String, u32>,
        today: NaiveDate,
    ) -> Self {
        Self {
            today,
            view: CtxView::Page {
                page,
                this: Some(this),
                key_ids: Some(key_ids),
            },
        }
    }

    pub fn group(
        key: &'a TypedValue,
        members: &'a [PageRow],
        group_by_path: Option<&'a [String]>,
    ) -> Self {
        Self::group_at(key, members, group_by_path, current_today())
    }

    pub fn group_at(
        key: &'a TypedValue,
        members: &'a [PageRow],
        group_by_path: Option<&'a [String]>,
        today: NaiveDate,
    ) -> Self {
        Self {
            today,
            view: CtxView::Group {
                key,
                members,
                group_by_path,
                key_ids: None,
            },
        }
    }

    pub fn group_with_key_ids(
        key: &'a TypedValue,
        members: &'a [PageRow],
        group_by_path: Option<&'a [String]>,
        key_ids: &'a HashMap<String, u32>,
    ) -> Self {
        Self::group_with_key_ids_at(key, members, group_by_path, key_ids, current_today())
    }

    pub fn group_with_key_ids_at(
        key: &'a TypedValue,
        members: &'a [PageRow],
        group_by_path: Option<&'a [String]>,
        key_ids: &'a HashMap<String, u32>,
        today: NaiveDate,
    ) -> Self {
        Self {
            today,
            view: CtxView::Group {
                key,
                members,
                group_by_path,
                key_ids: Some(key_ids),
            },
        }
    }

    pub(crate) fn task_row_at(
        row: &'a TaskRowRef<'_>,
        key_ids: Option<&'a HashMap<String, u32>>,
        today: NaiveDate,
    ) -> Self {
        Self {
            today,
            view: CtxView::Task { row, key_ids },
        }
    }

    pub fn with_today(mut self, today: NaiveDate) -> Self {
        self.today = today;
        self
    }

    pub fn today(&self) -> NaiveDate {
        self.today
    }

    pub(crate) fn current_page(&self) -> Option<&'a PageRow> {
        match &self.view {
            CtxView::Page { page, .. } => Some(page),
            CtxView::Task { row, .. } => Some(row.page()),
            CtxView::Group { .. } => None,
        }
    }

    pub(crate) fn page_view(&self) -> Option<(&'a PageRow, Option<&'a HashMap<String, u32>>)> {
        match &self.view {
            CtxView::Page { page, key_ids, .. } => Some((page, *key_ids)),
            _ => None,
        }
    }

    pub(crate) fn task_view(
        &self,
    ) -> Option<(&'a TaskRowRef<'_>, Option<&'a HashMap<String, u32>>)> {
        match &self.view {
            CtxView::Task { row, key_ids } => Some((row, *key_ids)),
            _ => None,
        }
    }

    /// The document `this` resolves to: an explicit Bases context when one is
    /// installed, otherwise the row itself (DQL's historical behavior).
    pub(crate) fn this_target(&self) -> Option<ThisTarget<'_>> {
        match &self.view {
            CtxView::Page { page, this, .. } => Some(ThisTarget::Page(this.unwrap_or(page))),
            CtxView::Task { row, .. } => Some(ThisTarget::Task(row)),
            CtxView::Group { .. } => None,
        }
    }

    #[allow(clippy::type_complexity)]
    pub(crate) fn group_view(
        &self,
    ) -> Option<(
        &'a TypedValue,
        &'a [PageRow],
        Option<&'a [String]>,
        Option<&'a HashMap<String, u32>>,
    )> {
        match &self.view {
            CtxView::Group {
                key,
                members,
                group_by_path,
                key_ids,
            } => Some((key, members, *group_by_path, *key_ids)),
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
        Expr::Lambda { params, body } => Value::Function(Arc::new(Lambda {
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

pub(crate) fn apply_function(lambda: Arc<Lambda>, args: &[Value], ctx: &EvalCtx) -> Value {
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

fn project_field(
    field: FieldRef,
    projected_keys: &mut HashSet<String>,
    needs_tags: &mut bool,
    needs_links: &mut bool,
) {
    if field.0.is_empty() {
        return;
    }
    let first = &field.0[0];
    if first == "file" || first == "this" {
        if field.0.len() == 2 {
            match field.0[1].as_str() {
                "tags" | "etags" => *needs_tags = true,
                "links" | "outlinks" | "inlinks" => *needs_links = true,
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
                *needs_tags = true;
            } else if sub == "links" || sub == "outlinks" {
                *needs_links = true;
            } else {
                projected_keys.insert(field.0[1..].join("."));
            }
        }
    } else {
        match first.as_str() {
            "tags" => *needs_tags = true,
            "links" => *needs_links = true,
            _ => {}
        }
        projected_keys.insert(field.0.join("."));
    }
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
        project_field(field, &mut projected_keys, &mut needs_tags, &mut needs_links);
    }

    (Some(projected_keys), needs_tags, needs_links)
}

/// Projection analysis for the leading WHERE block only, kept separate from
/// the select projection so tag/link flags reflect each stage's needs.
pub(crate) fn collect_filter_projection(
    expressions: &[&Expr],
) -> (HashSet<String>, bool, bool) {
    let mut fields = Vec::new();
    for expression in expressions {
        collect_expr_fields(expression, &mut fields);
    }
    let mut projected_keys = HashSet::new();
    let mut needs_tags = false;
    let mut needs_links = false;
    for field in fields {
        project_field(field, &mut projected_keys, &mut needs_tags, &mut needs_links);
    }
    (projected_keys, needs_tags, needs_links)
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
        eval_to_typed(expr, &EvalCtx::page(&vault_page)).into()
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
        let ctx = EvalCtx::group(&key, &members, None);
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
