//! Lower a `.base` filter tree into the shared DQL expression AST.
//!
//! Bases filters and Dataview queries end up as the same [`Expr`] tree: the
//! evaluator, comparison rules, and function registry are never duplicated.
//! Three translations are specific to Bases:
//!
//! - `note.x` de-canonicalizes to `x` (stored files use short keys);
//! - `file.hasTag`/`hasProperty`/`inFolder` method calls become named DQL
//!   functions (`hastag`, `hasproperty`, `infolder`);
//! - `not: [a, b]` is NOR ("none of a, b"), not a plain per-child negation.

use basalt_parser::query::{Expr, FieldRef, Literal};
use serde_yaml_ng::Value;

/// A failure while lowering a filter tree.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum FilterError {
    #[error("invalid filter expression `{expression}`: {message}")]
    Parse { expression: String, message: String },
    #[error("invalid filter: {0}")]
    Shape(String),
    #[error("unsupported filter method `{0}`")]
    UnsupportedMethod(String),
}

/// Lower a standalone expression string (used by view sorting).
pub fn lower_expression(source: &str) -> Result<Expr, FilterError> {
    let expr =
        basalt_parser::query::parse_expression(source).map_err(|error| FilterError::Parse {
            expression: source.to_string(),
            message: error.to_string(),
        })?;
    normalize(expr)
}

/// Lower one YAML filter value (a string expression or a conjunction object)
/// into a single DQL expression.
pub fn lower_filter(value: &Value) -> Result<Expr, FilterError> {
    match value {
        Value::String(source) => lower_expression(source),
        Value::Mapping(mapping) => {
            if mapping.len() != 1 {
                return Err(FilterError::Shape(
                    "a filter object must contain exactly one of `and`, `or`, or `not`".into(),
                ));
            }
            let (key, children) = mapping.iter().next().expect("length checked");
            let key = key
                .as_str()
                .ok_or_else(|| FilterError::Shape("filter keys must be strings".into()))?;
            let children = children.as_sequence().ok_or_else(|| {
                FilterError::Shape(format!("`{key}` must be an array of filters"))
            })?;
            match key {
                "and" => conjunction(Expr::And, children, true),
                "or" => conjunction(Expr::Or, children, false),
                // NOR: the node is false when any child is true. For one child
                // this collapses to ordinary negation.
                "not" => {
                    let lowered = lower_all(children)?;
                    Ok(Expr::Not(Box::new(fold(Expr::Or, lowered, false))))
                }
                other => Err(FilterError::Shape(format!(
                    "unknown filter conjunction `{other}`"
                ))),
            }
        }
        _ => Err(FilterError::Shape(
            "a filter must be an expression string or an object".into(),
        )),
    }
}

fn lower_all(children: &[Value]) -> Result<Vec<Expr>, FilterError> {
    children.iter().map(lower_filter).collect()
}

fn conjunction(
    op: fn(Box<Expr>, Box<Expr>) -> Expr,
    children: &[Value],
    is_and: bool,
) -> Result<Expr, FilterError> {
    Ok(fold(op, lower_all(children)?, is_and))
}

/// Combine expressions left-to-right; empty conjunctions are the identity
/// element (true for `and`, false for `or`).
fn fold(op: fn(Box<Expr>, Box<Expr>) -> Expr, mut items: Vec<Expr>, is_and: bool) -> Expr {
    match items.len() {
        0 => Expr::Literal(Literal::Bool(is_and)),
        1 => items.pop().expect("length checked"),
        _ => {
            let mut iter = items.into_iter();
            let first = iter.next().expect("length checked");
            iter.fold(first, |acc, expr| op(Box::new(acc), Box::new(expr)))
        }
    }
}

/// Recursively rewrite a parsed expression into Bases field/method spellings.
fn normalize(expr: Expr) -> Result<Expr, FilterError> {
    Ok(match expr {
        Expr::Field(field) => Expr::Field(decanonicalize(field)),
        Expr::Literal(_) => expr,
        Expr::Comparison { left, op, right } => Expr::Comparison {
            left: Box::new(normalize(*left)?),
            op,
            right: Box::new(normalize(*right)?),
        },
        Expr::Not(inner) => Expr::Not(Box::new(normalize(*inner)?)),
        Expr::And(left, right) => {
            Expr::And(Box::new(normalize(*left)?), Box::new(normalize(*right)?))
        }
        Expr::Or(left, right) => {
            Expr::Or(Box::new(normalize(*left)?), Box::new(normalize(*right)?))
        }
        Expr::Binary { left, op, right } => Expr::Binary {
            left: Box::new(normalize(*left)?),
            op,
            right: Box::new(normalize(*right)?),
        },
        Expr::Negate(inner) => Expr::Negate(Box::new(normalize(*inner)?)),
        Expr::Func { name, args } => {
            // Bases overloads `contains*` by value class; the shared evaluator
            // keeps Dataview's names, so route Bases expressions to the Bases
            // implementations.
            Expr::Func {
                name: base_function_name(&name),
                args: normalize_all(args)?,
            }
        }
        Expr::Call { target, args } => {
            let target = normalize(*target)?;
            let args = normalize_all(args)?;
            if let Expr::Field(field) = &target {
                // Bases spells the file predicates as methods with no receiver
                // argument (`file.hasTag("x")`). Keep those on the canonical
                // named-function path.
                if let Some(name) = file_method(&field.0) {
                    Expr::Func {
                        name: name.to_string(),
                        args,
                    }
                } else {
                    // Every other method is chainable sugar: `x.method(a)` →
                    // `method(x, a)`. This is the shape Obsidian's formula
                    // language compiles to and lets one registry serve both.
                    let mut parts = field.0.clone();
                    let method = parts.pop().unwrap_or_default().to_ascii_lowercase();
                    let mut all = Vec::with_capacity(args.len() + 1);
                    all.push(Expr::Field(FieldRef(parts)));
                    all.extend(args);
                    Expr::Func {
                        name: base_function_name(&method),
                        args: all,
                    }
                }
            } else {
                return Err(FilterError::Shape(
                    "a chained method needs a property as its receiver".into(),
                ));
            }
        }
        Expr::Index { target, index } => Expr::Index {
            target: Box::new(normalize(*target)?),
            index: Box::new(normalize(*index)?),
        },
        Expr::Lambda { params, body } => Expr::Lambda {
            params,
            body: Box::new(normalize(*body)?),
        },
        Expr::Object { entries } => Expr::Object {
            entries: entries
                .into_iter()
                .map(|(key, value)| Ok((key, normalize(value)?)))
                .collect::<Result<_, FilterError>>()?,
        },
        Expr::List { items } => Expr::List {
            items: normalize_all(items)?,
        },
    })
}

fn normalize_all(items: Vec<Expr>) -> Result<Vec<Expr>, FilterError> {
    items.into_iter().map(normalize).collect()
}

fn file_method(parts: &[String]) -> Option<&'static str> {
    if parts.len() != 2 || parts[0] != "file" {
        return None;
    }
    match parts[1].to_ascii_lowercase().as_str() {
        "hastag" => Some("hastag"),
        "hasproperty" => Some("hasproperty"),
        "haslink" => Some("haslink"),
        "infolder" => Some("infolder"),
        _ => None,
    }
}

fn base_function_name(name: &str) -> String {
    match name.to_ascii_lowercase().as_str() {
        "contains" => "basecontains".to_string(),
        "containsany" => "basecontainsany".to_string(),
        "containsall" => "basecontainsall".to_string(),
        other => other.to_string(),
    }
}

/// Stored Bases files use short keys for plain note properties (`status`, not
/// `note.status`). Restore the short spelling for evaluation; `note.file`,
/// `note.formula`, and `note.note` are intentional namespaces and stay intact.
pub fn decanonicalize(field: FieldRef) -> FieldRef {
    let mut parts = field.0;
    if parts.len() > 1
        && parts[0] == "note"
        && !matches!(parts[1].as_str(), "file" | "formula" | "note")
    {
        parts.remove(0);
    }
    FieldRef(parts)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_yaml_ng::from_str;

    fn parse(source: &str) -> Expr {
        lower_filter(&from_str(source).expect("yaml")).expect("lower")
    }

    #[test]
    fn decanonicalizes_note_properties_but_keeps_namespaces() {
        assert_eq!(
            decanonicalize(FieldRef(vec!["note".into(), "status".into()])).0,
            ["status"]
        );
        assert_eq!(
            decanonicalize(FieldRef(vec!["note".into(), "file".into(), "name".into()])).0,
            ["note", "file", "name"]
        );
    }

    #[test]
    fn lowers_method_calls_to_named_functions() {
        let expr = parse(r#"'file.hasTag("work")'"#);
        assert!(matches!(
            expr,
            Expr::Func { name, .. } if name == "hastag"
        ));
    }

    #[test]
    fn not_is_nor() {
        let expr = parse("not:\n  - 'note.a'\n  - 'note.b'");
        assert!(matches!(expr, Expr::Not(inner) if matches!(*inner, Expr::Or(_, _))));
    }

    #[test]
    fn not_empty_is_true_and_nested_nor_evaluates_correctly() {
        let empty_not = parse("not: []");
        assert!(matches!(
            empty_not,
            Expr::Not(ref inner) if matches!(**inner, Expr::Literal(Literal::Bool(false)))
        ));

        let page = basalt_tables::PageRow::default();
        let ctx = basalt_tables::EvalCtx::page(&page);
        assert!(basalt_tables::eval_expr(&empty_not, &ctx));

        let nor = parse("not:\n  - '1 == 2'\n  - '2 == 3'");
        assert!(basalt_tables::eval_expr(&nor, &ctx));

        let nor_false = parse("not:\n  - '1 == 1'\n  - '2 == 3'");
        assert!(!basalt_tables::eval_expr(&nor_false, &ctx));
    }

    #[test]
    fn lowers_has_link_to_named_function() {
        let expr = parse(r#"'file.hasLink("Textbook")'"#);
        assert!(matches!(
            expr,
            Expr::Func { name, .. } if name == "haslink"
        ));
    }

    #[test]
    fn desugars_chainable_methods_to_named_functions() {
        let expr = parse(r#"'price.toFixed(2)'"#);
        assert!(matches!(
            expr,
            Expr::Func { name, ref args, .. }
                if name == "tofixed" && matches!(args.first(), Some(Expr::Field(field)) if field.0 == ["price"])
        ));
    }
}
