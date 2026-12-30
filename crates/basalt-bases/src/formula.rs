//! `.base` formula evaluation.
//!
//! Formulas are lowered through the same expression pipeline as filters, then
//! evaluated per row in dependency order. Results are bound into a scope as
//! `formula.<name>`, so columns, filters, sorts and grouping all see identical
//! values. Cycles are rejected before a single row is evaluated.

use std::collections::{BTreeMap, HashMap, HashSet};

use basalt_parser::query::{Expr, Literal};
use basalt_tables::{eval_with_scope, EvalCtx, Scope, Value};

use crate::filter::{lower_expression, FilterError};

const MAX_FORMULA_EVAL_DEPTH: usize = 32;

#[derive(Debug, thiserror::Error)]
pub enum FormulaError {
    #[error(transparent)]
    Filter(#[from] FilterError),
    #[error("circular formula reference involving: {0}")]
    Circular(String),
}

/// Non-fatal per-cell formula evaluation or compilation error payload.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
pub struct FormulaCellError {
    pub formula: String,
    pub message: String,
}

/// Output of evaluating a [`FormulaSet`] with non-fatal per-cell error tracking.
#[derive(Debug, Clone)]
pub struct FormulaEvalOutput {
    pub scope: Scope,
    pub errors: BTreeMap<String, FormulaCellError>,
}

/// Compiled formulas in dependency order.
#[derive(Debug, Clone, Default)]
pub struct FormulaSet {
    ordered: Vec<CompiledFormula>,
}

#[derive(Debug, Clone)]
struct CompiledFormula {
    name: String,
    expression: Expr,
    has_html: bool,
    /// Indices into `FormulaSet::ordered` for direct formula references. All
    /// entries precede the dependent formula (topological order).
    dep_indices: Vec<usize>,
}

impl FormulaSet {
    /// Lower and topologically order a `.base` `formulas` map.
    pub fn compile(formulas: &BTreeMap<String, String>) -> Result<Self, FormulaError> {
        let mut expressions = BTreeMap::new();
        for (name, source) in formulas {
            expressions.insert(name.clone(), lower_expression(source)?);
        }
        topo_order(expressions, None)
    }

    /// Lower and order all valid, non-cyclic formulas; record syntax and cycle
    /// errors per formula without aborting the base.
    pub fn compile_lenient(
        formulas: &BTreeMap<String, String>,
    ) -> (Self, BTreeMap<String, FormulaCellError>) {
        let mut errors = BTreeMap::new();
        let mut expressions = BTreeMap::new();
        for (name, source) in formulas {
            match lower_expression(source) {
                Ok(expr) => {
                    expressions.insert(name.clone(), expr);
                }
                Err(error) => {
                    errors.insert(
                        name.clone(),
                        FormulaCellError {
                            formula: name.clone(),
                            message: error.to_string(),
                        },
                    );
                }
            }
        }
        let set = topo_order(expressions, Some(&mut errors)).unwrap_or_default();
        (set, errors)
    }

    pub fn is_empty(&self) -> bool {
        self.ordered.is_empty()
    }

    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.ordered.iter().map(|formula| formula.name.as_str())
    }

    pub(crate) fn expressions(&self) -> impl Iterator<Item = &Expr> {
        self.ordered.iter().map(|formula| &formula.expression)
    }

    /// Evaluate every formula for one row. Later formulas can reference
    /// earlier ones through the `formula` namespace.
    pub fn scope(&self, ctx: &EvalCtx) -> Scope {
        self.scope_with_errors(ctx).scope
    }

    /// Evaluate every formula for one row, returning both the bound `Scope` and
    /// any non-fatal per-cell runtime errors.
    pub fn scope_with_errors(&self, ctx: &EvalCtx) -> FormulaEvalOutput {
        if self.ordered.is_empty() {
            return FormulaEvalOutput {
                scope: Scope::default(),
                errors: BTreeMap::new(),
            };
        }
        let mut values: Vec<(String, Value)> = Vec::with_capacity(self.ordered.len());
        let mut errors = BTreeMap::new();
        for formula in &self.ordered {
            // Only direct dependencies are bound while evaluating this
            // formula: a formula with no references needs no scope at all,
            // and a chain of single-dependency formulas stays O(F) instead
            // of cloning every earlier result into every later scope.
            let dep_scope = if formula.dep_indices.is_empty() {
                None
            } else {
                let pairs: Vec<(String, Value)> = formula
                    .dep_indices
                    .iter()
                    .map(|&index| {
                        let (name, value) = &values[index];
                        (name.clone(), value.clone())
                    })
                    .collect();
                Some(Scope::root_var("formula", Value::Object(pairs)))
            };
            let empty_scope = Scope::default();
            let scope = dep_scope.as_ref().unwrap_or(&empty_scope);
            let value = match eval_formula_guarded(
                &formula.expression,
                ctx,
                scope,
                formula.has_html,
                0,
            ) {
                Ok(val) => val,
                Err(msg) => {
                    errors.insert(
                        formula.name.clone(),
                        FormulaCellError {
                            formula: formula.name.clone(),
                            message: msg,
                        },
                    );
                    Value::Null
                }
            };
            values.push((formula.name.clone(), value));
        }
        FormulaEvalOutput {
            scope: scope_from_owned(values),
            errors,
        }
    }
}

fn topo_order(
    expressions: BTreeMap<String, Expr>,
    mut lenient_errors: Option<&mut BTreeMap<String, FormulaCellError>>,
) -> Result<FormulaSet, FormulaError> {
    let mut dependencies: HashMap<String, HashSet<String>> = HashMap::new();
    for (name, expression) in &expressions {
        let mut references = HashSet::new();
        collect_formula_refs(expression, &mut references);
        references.retain(|reference| expressions.contains_key(reference));
        dependencies.insert(name.clone(), references);
    }

    let mut ordered = Vec::with_capacity(expressions.len());
    let mut done: HashSet<String> = HashSet::new();
    while ordered.len() < expressions.len() {
        let mut progressed = false;
        for (name, expression) in &expressions {
            if done.contains(name) {
                continue;
            }
            let ready = dependencies
                .get(name)
                .is_none_or(|deps| deps.iter().all(|dep| done.contains(dep)));
            if ready {
                ordered.push((
                    name.clone(),
                    CompiledFormula {
                        name: name.clone(),
                        has_html: contains_html_call(expression),
                        expression: expression.clone(),
                        dep_indices: Vec::new(),
                    },
                ));
                done.insert(name.clone());
                progressed = true;
            }
        }
        if !progressed {
            let stuck: Vec<String> = expressions
                .keys()
                .filter(|name| !done.contains(*name))
                .cloned()
                .collect();
            if let Some(err_map) = lenient_errors.as_mut() {
                let msg = format!("circular formula reference involving: {}", stuck.join(", "));
                for name in stuck {
                    err_map.insert(
                        name.clone(),
                        FormulaCellError {
                            formula: name,
                            message: msg.clone(),
                        },
                    );
                }
                break;
            }
            return Err(FormulaError::Circular(stuck.join(", ")));
        }
    }
    let index_by_name: HashMap<String, usize> = ordered
        .iter()
        .enumerate()
        .map(|(index, (name, _))| (name.clone(), index))
        .collect();
    for (_, formula) in &mut ordered {
        let dep_indices = dependencies
            .get(&formula.name)
            .map(|deps| {
                deps.iter()
                    .filter_map(|dep| index_by_name.get(dep).copied())
                    .collect()
            })
            .unwrap_or_default();
        formula.dep_indices = dep_indices;
    }
    let ordered = ordered.into_iter().map(|(_, formula)| formula).collect();
    Ok(FormulaSet { ordered })
}

/// Whether `expr` reads any `formula.*` binding. Used to decide whether a
/// filter has to run after formulas or can prefilter rows first.
pub(crate) fn expr_references_formula(expr: &Expr) -> bool {
    let mut refs = HashSet::new();
    collect_formula_refs(expr, &mut refs);
    !refs.is_empty()
}

fn eval_formula_guarded(
    expr: &Expr,
    ctx: &EvalCtx,
    scope: &Scope,
    has_html: bool,
    depth: usize,
) -> Result<Value, String> {
    if depth > MAX_FORMULA_EVAL_DEPTH {
        return Err("formula evaluation exceeded maximum recursion depth".into());
    }
    if !has_html {
        return Ok(eval_with_scope(expr, ctx, scope));
    }
    eval_with_html(expr, ctx, scope, depth)
}

fn contains_html_call(expr: &Expr) -> bool {
    match expr {
        Expr::Func { name, args } => name == "html" || args.iter().any(contains_html_call),
        Expr::Call { target, args } => {
            contains_html_call(target) || args.iter().any(contains_html_call)
        }
        Expr::Comparison { left, right, .. }
        | Expr::Binary { left, right, .. }
        | Expr::And(left, right)
        | Expr::Or(left, right) => contains_html_call(left) || contains_html_call(right),
        Expr::Not(inner) | Expr::Negate(inner) | Expr::Lambda { body: inner, .. } => {
            contains_html_call(inner)
        }
        Expr::Index { target, index } => contains_html_call(target) || contains_html_call(index),
        Expr::Object { entries } => entries.iter().any(|(_, v)| contains_html_call(v)),
        Expr::List { items } => items.iter().any(contains_html_call),
        Expr::Field(_) | Expr::Literal(_) => false,
    }
}

fn eval_with_html(
    expr: &Expr,
    ctx: &EvalCtx,
    scope: &Scope,
    depth: usize,
) -> Result<Value, String> {
    match expr {
        Expr::Func { name, args } if name == "html" => {
            let val = match args.first() {
                Some(arg) => eval_html_arg(arg, ctx, scope, depth + 1)?,
                None => Value::Null,
            };
            Ok(Value::Text(sanitize_html(&val.to_text())))
        }
        Expr::Func { name, args } if name == "if" && args.len() >= 2 => {
            let cond = eval_html_arg(&args[0], ctx, scope, depth + 1)?;
            if cond.truthy() {
                eval_html_arg(&args[1], ctx, scope, depth + 1)
            } else if let Some(else_arm) = args.get(2) {
                eval_html_arg(else_arm, ctx, scope, depth + 1)
            } else {
                Ok(Value::Null)
            }
        }
        Expr::List { items } => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                out.push(eval_html_arg(item, ctx, scope, depth + 1)?);
            }
            Ok(Value::List(out))
        }
        _ => Ok(eval_with_scope(expr, ctx, scope)),
    }
}

fn eval_html_arg(
    expr: &Expr,
    ctx: &EvalCtx,
    scope: &Scope,
    depth: usize,
) -> Result<Value, String> {
    if depth > MAX_FORMULA_EVAL_DEPTH {
        return Err("formula evaluation exceeded maximum recursion depth".into());
    }
    if !contains_html_call(expr) {
        return Ok(eval_with_scope(expr, ctx, scope));
    }
    eval_with_html(expr, ctx, scope, depth)
}

/// Sanitize HTML returned by `html()` formulas against XSS (scripts, event
/// handlers, and `javascript:`/`vbscript:`/`data:text/html` URLs).
pub fn sanitize_html(raw: &str) -> String {
    const DROP_WITH_BODY: &[&str] = &["script", "style", "iframe", "object", "embed"];
    const DROP_TAG_ONLY: &[&str] = &[
        "link", "meta", "base", "form", "input", "textarea", "select", "button",
    ];

    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(lt) = rest.find('<') {
        out.push_str(&rest[..lt]);
        let after_lt = &rest[lt + 1..];
        let Some(gt) = find_tag_end(after_lt) else {
            break;
        };
        let tag_inner = &after_lt[..gt];
        rest = &after_lt[gt + 1..];

        let trimmed = tag_inner.trim();
        let is_closing = trimmed.starts_with('/');
        let name_src = trimmed.trim_start_matches('/');
        let tag_name = name_src
            .split(|c: char| c.is_ascii_whitespace() || c == '/')
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();

        if tag_name.is_empty() || tag_name.starts_with('!') {
            continue;
        }
        if !is_closing && DROP_WITH_BODY.contains(&tag_name.as_str()) {
            let close_pat = format!("</{tag_name}");
            if let Some(close_idx) = rest.to_ascii_lowercase().find(&close_pat) {
                if let Some(close_gt) = rest[close_idx..].find('>') {
                    rest = &rest[close_idx + close_gt + 1..];
                    continue;
                }
            }
            break;
        }
        if DROP_WITH_BODY.contains(&tag_name.as_str()) || DROP_TAG_ONLY.contains(&tag_name.as_str())
        {
            continue;
        }
        if is_closing {
            out.push_str(&format!("</{tag_name}>"));
            continue;
        }
        let self_closing = trimmed.ends_with('/');
        let attrs_raw = name_src[tag_name.len()..].trim_end_matches('/').trim();
        let clean_attrs = sanitize_attributes(attrs_raw);
        out.push('<');
        out.push_str(&tag_name);
        if !clean_attrs.is_empty() {
            out.push(' ');
            out.push_str(&clean_attrs);
        }
        if self_closing {
            out.push_str(" /");
        }
        out.push('>');
    }
    out.push_str(rest);
    out
}

fn find_tag_end(s: &str) -> Option<usize> {
    let mut quote: Option<u8> = None;
    for (idx, b) in s.bytes().enumerate() {
        match quote {
            Some(q) if b == q => quote = None,
            Some(_) => {}
            None if b == b'"' || b == b'\'' => quote = Some(b),
            None if b == b'>' => return Some(idx),
            None => {}
        }
    }
    None
}

fn sanitize_attributes(raw: &str) -> String {
    let mut kept = Vec::new();
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let name_start = i;
        while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'=' {
            i += 1;
        }
        let name = &raw[name_start..i];
        let name_lower = name.to_ascii_lowercase();
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let mut val_slice: Option<&str> = None;
        if i < bytes.len() && bytes[i] == b'=' {
            i += 1;
            while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            if i < bytes.len() && (bytes[i] == b'"' || bytes[i] == b'\'') {
                let q = bytes[i];
                i += 1;
                let v_start = i;
                while i < bytes.len() && bytes[i] != q {
                    i += 1;
                }
                val_slice = Some(&raw[v_start..i]);
                if i < bytes.len() {
                    i += 1;
                }
            } else {
                let v_start = i;
                while i < bytes.len() && !bytes[i].is_ascii_whitespace() {
                    i += 1;
                }
                val_slice = Some(&raw[v_start..i]);
            }
        }
        if name_lower.starts_with("on") || name_lower == "srcdoc" {
            continue;
        }
        if let Some(val) = val_slice {
            if is_url_attr(&name_lower) && is_unsafe_url(val) {
                continue;
            }
            let escaped = val.replace('"', "&quot;");
            kept.push(format!("{name_lower}=\"{escaped}\""));
        } else {
            kept.push(name_lower);
        }
    }
    kept.join(" ")
}

fn is_url_attr(name: &str) -> bool {
    matches!(
        name,
        "href" | "src" | "action" | "formaction" | "xlink:href"
    )
}

fn is_unsafe_url(val: &str) -> bool {
    let compact: String = val
        .chars()
        .filter(|c| !c.is_ascii_whitespace() && !c.is_control())
        .collect::<String>()
        .to_ascii_lowercase();
    compact.starts_with("javascript:")
        || compact.starts_with("vbscript:")
        || compact.starts_with("data:text/html")
}

fn scope_from_owned(values: Vec<(String, Value)>) -> Scope {
    // Only the `formula` namespace is bound. Bare names stay note properties:
    // a formula named `status` must not shadow the frontmatter `status` key.
    Scope::root_var("formula", Value::Object(values))
}

fn collect_formula_refs(expression: &Expr, out: &mut HashSet<String>) {
    match expression {
        Expr::Field(field) => {
            if field.0.first().is_some_and(|part| part == "formula") && field.0.len() > 1 {
                out.insert(field.0[1].clone());
            } else if field.0.len() > 2 && field.0[0] == "note" && field.0[1] == "formula" {
                out.insert(field.0[2].clone());
            }
        }
        Expr::Literal(_) => {}
        Expr::Comparison { left, right, .. }
        | Expr::Binary { left, right, .. }
        | Expr::And(left, right)
        | Expr::Or(left, right) => {
            collect_formula_refs(left, out);
            collect_formula_refs(right, out);
        }
        Expr::Not(inner) | Expr::Negate(inner) | Expr::Lambda { body: inner, .. } => {
            collect_formula_refs(inner, out);
        }
        Expr::Func { args, .. } | Expr::Call { args, .. } => {
            if let Expr::Call { target, .. } = expression {
                collect_formula_refs(target, out);
            }
            for argument in args {
                collect_formula_refs(argument, out);
            }
        }
        Expr::Index { target, index } => {
            if let (Expr::Field(f), Expr::Literal(Literal::Text(name))) = (&**target, &**index) {
                if f.0.as_slice() == ["formula"] || f.0.as_slice() == ["note", "formula"] {
                    out.insert(name.clone());
                }
            }
            collect_formula_refs(target, out);
            collect_formula_refs(index, out);
        }
        Expr::Object { entries } => {
            for (_, value) in entries {
                collect_formula_refs(value, out);
            }
        }
        Expr::List { items } => {
            for item in items {
                collect_formula_refs(item, out);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn formulas(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(name, source)| ((*name).to_string(), (*source).to_string()))
            .collect()
    }

    #[test]
    fn orders_formula_dependencies() {
        let set = FormulaSet::compile(&formulas(&[
            ("total", "score + bonus"),
            ("score", "rating * 2"),
        ]))
        .unwrap();
        let names: Vec<_> = set.names().collect();
        assert_eq!(names, ["score", "total"]);
    }

    #[test]
    fn unknown_formula_reference_is_not_a_cycle() {
        let set = FormulaSet::compile(&formulas(&[("label", "formula.missing")])).unwrap();
        assert_eq!(set.names().collect::<Vec<_>>(), ["label"]);
    }

    #[test]
    fn rejects_cycles_before_evaluation() {
        let error =
            FormulaSet::compile(&formulas(&[("a", "formula.b + 1"), ("b", "formula.a + 2")]))
                .unwrap_err();
        assert!(matches!(error, FormulaError::Circular(_)), "{error:?}");
    }

    #[test]
    fn detects_bracket_and_note_prefixed_formula_cycles() {
        let err = FormulaSet::compile(&formulas(&[
            ("a", "note.formula.b + 1"),
            ("b", "formula[\"a\"] + 2"),
        ]))
        .unwrap_err();
        assert!(matches!(err, FormulaError::Circular(_)), "{err:?}");
    }

    #[test]
    fn html_function_sanitizes_dangerous_markup_and_preserves_safe_tags() {
        let set = FormulaSet::compile(&formulas(&[(
            "badge",
            r#"html("<b onclick=\"alert(1)\">ok</b><script>evil()</script><a href=\"javascript:alert(2)\">bad</a><a href=\"https://example.com\">good</a>")"#,
        )]))
        .unwrap();
        let page = basalt_tables::PageRow::default();
        let ctx = EvalCtx::page(&page);
        let out = set.scope_with_errors(&ctx);
        assert!(out.errors.is_empty());
        let rendered = eval_with_scope(
            &lower_expression("formula.badge").unwrap(),
            &ctx,
            &out.scope,
        )
        .to_text();
        assert!(rendered.contains("<b>ok</b>"), "{rendered}");
        assert!(!rendered.contains("<script"), "{rendered}");
        assert!(!rendered.contains("evil()"), "{rendered}");
        assert!(!rendered.contains("onclick"), "{rendered}");
        assert!(!rendered.contains("javascript:"), "{rendered}");
        assert!(rendered.contains("https://example.com"), "{rendered}");
    }

    #[test]
    fn compile_lenient_and_runtime_cycle_produce_non_fatal_cell_errors() {
        let (set, compile_errors) = FormulaSet::compile_lenient(&formulas(&[
            ("ok", "1 + 2"),
            ("bad_syntax", "1 +"),
            ("cyc_a", "formula.cyc_b + 1"),
            ("cyc_b", "formula.cyc_a + 1"),
        ]));
        assert_eq!(set.names().collect::<Vec<_>>(), ["ok"]);
        assert!(compile_errors.contains_key("bad_syntax"));
        assert!(compile_errors.contains_key("cyc_a"));
        assert!(compile_errors.contains_key("cyc_b"));

        let page = basalt_tables::PageRow::default();
        let ctx = EvalCtx::page(&page);
        let out = set.scope_with_errors(&ctx);
        let ok_val = eval_with_scope(&lower_expression("formula.ok").unwrap(), &ctx, &out.scope);
        assert!(matches!(ok_val, Value::Number(n) if (n - 3.0).abs() < f64::EPSILON));
        assert!(out.errors.is_empty());
    }
}
