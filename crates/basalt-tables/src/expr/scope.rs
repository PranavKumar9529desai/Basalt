//! Lexical scope for lambda parameters.

use std::rc::Rc;

use super::value::Value;

/// A persistent scope chain: lambda application pushes a frame, lookups walk
/// parents, and cloned closures keep captured values alive.
#[derive(Clone, Debug, Default)]
pub struct Scope {
    parent: Option<Rc<Scope>>,
    vars: Vec<(String, Value)>,
}

impl Scope {
    pub fn child(parent: &Scope) -> Self {
        Self {
            parent: Some(Rc::new(parent.clone())),
            vars: Vec::new(),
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

    pub fn get(&self, name: &str) -> Option<Value> {
        if let Some((_, value)) = self.vars.iter().rev().find(|(n, _)| n == name) {
            return Some(value.clone());
        }
        self.parent.as_ref().and_then(|parent| parent.get(name))
    }
}
