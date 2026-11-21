//! `.base` formula evaluation.
//!
//! Formulas are lowered through the same expression pipeline as filters, then
//! evaluated per row in dependency order. Results are bound into a scope as
//! `formula.<name>`, so columns, filters, sorts and grouping all see identical
//! values. Cycles are rejected before a single row is evaluated.

use std::collections::{BTreeMap, HashMap, HashSet};

use basalt_parser::query::Expr;
use basalt_tables::{eval_with_scope, EvalCtx, Scope, Value};

use crate::filter::{lower_expression, FilterError};

#[derive(Debug, thiserror::Error)]
pub enum FormulaError {
    #[error(transparent)]
    Filter(#[from] FilterError),
    #[error("circular formula reference involving: {0}")]
    Circular(String),
}

/// Compiled formulas in dependency order.
#[derive(Debug, Clone, Default)]
pub struct FormulaSet {
    ordered: Vec<(String, Expr)>,
}

impl FormulaSet {
    /// Lower and topologically order a `.base` `formulas` map.
    pub fn compile(formulas: &BTreeMap<String, String>) -> Result<Self, FormulaError> {
        let mut expressions = BTreeMap::new();
        for (name, source) in formulas {
            expressions.insert(name.clone(), lower_expression(source)?);
        }

        // Only declared formulas create a dependency edge. `formula.foo` where
        // `foo` is not a formula resolves to Null at runtime (like Obsidian)
        // and must not masquerade as a cycle.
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
                    ordered.push((name.clone(), expression.clone()));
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
                return Err(FormulaError::Circular(stuck.join(", ")));
            }
        }
        Ok(Self { ordered })
    }

    pub fn is_empty(&self) -> bool {
        self.ordered.is_empty()
    }

    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.ordered.iter().map(|(name, _)| name.as_str())
    }

    /// Evaluate every formula for one row. Later formulas can reference
    /// earlier ones through the `formula` namespace.
    pub fn scope(&self, ctx: &EvalCtx) -> Scope {
        let mut values: Vec<(String, Value)> = Vec::with_capacity(self.ordered.len());
        for (name, expression) in &self.ordered {
            let scope = scope_from(&values);
            let value = eval_with_scope(expression, ctx, &scope);
            values.push((name.clone(), value));
        }
        scope_from(&values)
    }
}

fn scope_from(values: &[(String, Value)]) -> Scope {
    // Only the `formula` namespace is bound. Bare names stay note properties:
    // a formula named `status` must not shadow the frontmatter `status` key.
    Scope::bind(
        &Scope::default(),
        &["formula".to_string()],
        &[Value::Object(values.to_vec())],
    )
}

fn collect_formula_refs(expression: &Expr, out: &mut HashSet<String>) {
    match expression {
        Expr::Field(field) => {
            if field.0.first().is_some_and(|part| part == "formula") && field.0.len() > 1 {
                out.insert(field.0[1].clone());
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
}
