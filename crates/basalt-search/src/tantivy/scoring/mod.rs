//! Modular relevance scoring and query construction for Tantivy search.
//!
//! Tier order (a matching document is ranked by the boosts):
//! 1. Exact full-term match boost (highest priority)
//! 2. Phrase proximity bonus (`PhraseQuery` with slop)
//! 3. Search-as-you-type prefix matching with typo tolerance
//! 4. Tag patterns (`tag:` operands, compiled by shape)
//!
//! The expression tree decides matching (ADR-109); these builders only turn
//! leaves into clauses.

pub mod clauses;
pub mod weights;

pub use clauses::SchemaFields;
pub use weights::*;

use basalt_types::SearchOptions;
use tantivy::query::{AllQuery, BooleanQuery, Occur, Query};

use crate::tantivy::query::{ParsedQuery, QueryExpr};

/// A compiled node: a positive query, or the query for its complement.
///
/// Tantivy can only express negation as a `MustNot` inside a conjunction, so a
/// complement bubbles up until an enclosing AND (or the root) can consume it.
enum Compiled {
    Pos(Box<dyn Query>),
    Neg(Box<dyn Query>),
}

/// Build a fully-ranked, multi-tiered Tantivy `BooleanQuery` from the parsed
/// expression. `None` means the query cannot match anything.
pub(crate) fn build_search_query(
    fields: SchemaFields,
    parsed: &ParsedQuery,
    opts: &SearchOptions,
    stem_fn: impl Fn(&str) -> Option<String>,
) -> Option<Box<dyn Query>> {
    if parsed.is_empty() {
        return None;
    }

    let mut clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();

    // Scoped leaf_kind filter (e.g. :d for drawings, :c for canvas, :b for boards)
    if let Some(kind) = parsed.leaf_filter {
        let leaf_term = tantivy::Term::from_field_text(fields.leaf_kind, kind.as_str());
        clauses.push((
            Occur::Must,
            Box::new(tantivy::query::TermQuery::new(
                leaf_term,
                tantivy::schema::IndexRecordOption::Basic,
            )),
        ));
    }
    if parsed.has_task_filter {
        let task_term = tantivy::Term::from_field_text(fields.has_task, "1");
        clauses.push((
            Occur::Must,
            Box::new(tantivy::query::TermQuery::new(
                task_term,
                tantivy::schema::IndexRecordOption::Basic,
            )),
        ));
    }

    match compile(&parsed.expr, fields, opts, &stem_fn) {
        Compiled::Pos(query) => clauses.push((Occur::Must, query)),
        Compiled::Neg(query) => {
            // A query that is only a negation still needs a positive base.
            clauses.push((Occur::Must, Box::new(AllQuery)));
            clauses.push((Occur::MustNot, query));
        }
    }

    // Multi-word proximity bonus: adjacent words in title/body rank higher.
    // The terms list is document order, scoped-clause terms included, so the
    // bonus keeps the coverage the flat parser had.
    if !opts.whole_word && parsed.terms.len() >= 2 {
        let words: Vec<&str> = parsed
            .terms
            .iter()
            .map(|(lowered, _)| lowered.as_str())
            .collect();
        clauses.extend(clauses::build_phrase_clauses(fields, &words, &stem_fn));
    }

    Some(Box::new(BooleanQuery::new(clauses)))
}

fn compile(
    expr: &QueryExpr,
    fields: SchemaFields,
    opts: &SearchOptions,
    stem_fn: &impl Fn(&str) -> Option<String>,
) -> Compiled {
    match expr {
        QueryExpr::Term { lowered, .. } => {
            let stemmed = stem_fn(lowered);
            Compiled::Pos(clauses::build_word_clauses(
                fields,
                lowered,
                opts,
                stemmed.as_deref(),
            ))
        }
        QueryExpr::Phrase(words) => {
            let lowered: Vec<&str> = words.iter().map(|word| word.lowered.as_str()).collect();
            Compiled::Pos(clauses::build_exact_phrase(fields, &lowered, stem_fn))
        }
        QueryExpr::Tag(pattern) => Compiled::Pos(clauses::build_tag_query(fields, pattern)),
        QueryExpr::Scope(_) => Compiled::Pos(Box::new(AllQuery)),
        QueryExpr::And(items) => {
            if items.is_empty() {
                // Filter-only query (`:c`, `:t`): the filter clauses are the
                // whole query, so the body contributes no constraint.
                return Compiled::Pos(Box::new(AllQuery));
            }
            let mut inner = Vec::with_capacity(items.len());
            let mut has_positive = false;
            for item in items {
                match compile(item, fields, opts, stem_fn) {
                    Compiled::Pos(query) => {
                        has_positive = true;
                        inner.push((Occur::Must, query));
                    }
                    Compiled::Neg(query) => inner.push((Occur::MustNot, query)),
                }
            }
            if !has_positive {
                // A conjunction of only negations has no positive scorer, and
                // Tantivy's BooleanWeight matches nothing in that shape.
                inner.push((Occur::Must, Box::new(AllQuery)));
            }
            Compiled::Pos(Box::new(BooleanQuery::new(inner)))
        }
        QueryExpr::Or(items) => {
            let compiled: Vec<Compiled> = items
                .iter()
                .map(|item| compile(item, fields, opts, stem_fn))
                .collect();
            if compiled.iter().all(|node| matches!(node, Compiled::Pos(_))) {
                let shoulds = compiled
                    .into_iter()
                    .filter_map(|node| match node {
                        Compiled::Pos(query) => Some((Occur::Should, query)),
                        Compiled::Neg(_) => None,
                    })
                    .collect();
                Compiled::Pos(Box::new(BooleanQuery::new(shoulds)))
            } else {
                // `a OR -b` is `¬(¬a ∧ b)`: compile the flipped conjunction and
                // let the enclosing AND place it as a MustNot.
                let mut inner = Vec::with_capacity(compiled.len());
                for node in compiled {
                    match node {
                        Compiled::Pos(query) => inner.push((Occur::MustNot, query)),
                        Compiled::Neg(query) => inner.push((Occur::Must, query)),
                    }
                }
                Compiled::Neg(Box::new(BooleanQuery::new(inner)))
            }
        }
        QueryExpr::Not(inner) => match compile(inner, fields, opts, stem_fn) {
            Compiled::Pos(query) => Compiled::Neg(query),
            Compiled::Neg(query) => Compiled::Pos(query),
        },
    }
}
