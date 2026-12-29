//! Search expression parsing and scoped-clause evaluation (ADR-109).

mod parse;
mod scoped;

pub(crate) use scoped::{ParsedQuery, QueryExpr, ScopeKind, ScopedClause};
