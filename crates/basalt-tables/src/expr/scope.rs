//! Lexical scope for lambda parameters.

use std::sync::Arc;

use super::value::Value;

/// A persistent scope chain: lambda application pushes a frame, lookups walk
/// parents, and cloned closures keep captured values alive.
#[derive(Clone, Debug, Default)]
pub struct Scope {
    parent: Option<Arc<Scope>>,
    vars: Vec<(String, Value)>,
}

impl Scope {
    pub fn child(parent: &Scope) -> Self {
        Self {
            parent: Some(Arc::new(parent.clone())),
            vars: Vec::new(),
        }
    }

    /// A root scope built directly from owned bindings, without cloning.
    pub fn from_vars(vars: Vec<(String, Value)>) -> Self {
        Self { parent: None, vars }
    }

    /// A root scope with one owned binding (`formula`, `values`, ...).
    pub fn root_var(name: impl Into<String>, value: Value) -> Self {
        Self {
            parent: None,
            vars: vec![(name.into(), value)],
        }
    }

    /// A child scope that binds `params` to `args`.
    pub fn bind(parent: &Scope, params: &[String], args: &[Value]) -> Self {
        let mut scope = Self::child(parent);
        for (name, value) in params.iter().zip(args.iter()) {
            scope.vars.push((name.clone(), value.clone()));
        }
        scope
    }

    /// A root scope binding `params` to owned `args` without an extra clone.
    pub fn bind_root(params: &[String], args: &[Value]) -> Self {
        let vars = params
            .iter()
            .zip(args.iter())
            .map(|(name, value)| (name.clone(), value.clone()))
            .collect();
        Self { parent: None, vars }
    }

    pub fn get(&self, name: &str) -> Option<Value> {
        if let Some((_, value)) = self.vars.iter().rev().find(|(n, _)| n == name) {
            return Some(value.clone());
        }
        self.parent.as_ref().and_then(|parent| parent.get(name))
    }

    /// Borrowing lookup for callers that only need to read the value.
    pub fn get_ref(&self, name: &str) -> Option<&Value> {
        if let Some((_, value)) = self.vars.iter().rev().find(|(n, _)| n == name) {
            return Some(value);
        }
        self.parent.as_ref().and_then(|parent| parent.get_ref(name))
    }
}
