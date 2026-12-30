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

use std::cell::RefCell;
use std::collections::HashMap;

use basalt_types::SearchOptions;
use tantivy::query::{AllQuery, BooleanQuery, Occur, Query};
use tantivy::schema::IndexRecordOption;
use tantivy::Term;

use crate::tantivy::query::{ParsedQuery, QueryExpr, ScopeKind};

/// Shared per-query stem cache: each unique query word is stemmed once.
pub(super) struct StemCache<'a> {
    stem_fn: &'a dyn Fn(&str) -> Option<String>,
    cache: RefCell<HashMap<String, Option<String>>>,
}

impl<'a> StemCache<'a> {
    fn new(stem_fn: &'a dyn Fn(&str) -> Option<String>) -> Self {
        Self {
            stem_fn,
            cache: RefCell::new(HashMap::new()),
        }
    }

    fn get(&self, word: &str) -> Option<String> {
        if let Some(cached) = self.cache.borrow().get(word) {
            return cached.clone();
        }
        let stemmed = (self.stem_fn)(word);
        self.cache
            .borrow_mut()
            .insert(word.to_string(), stemmed.clone());
        stemmed
    }
}

/// A compiled node: a positive query, or the query for its complement.
///
/// Tantivy can only express negation as a `MustNot` inside a conjunction, so a
/// complement bubbles up until an enclosing AND (or the root) can consume it.
enum Compiled {
    Pos(Box<dyn Query>),
    Neg(Box<dyn Query>),
}

/// Two-tier compiled query: exact + prefix clauses run first; the `dist = 1`
/// fuzzy expansion runs only when primary results fall short of `limit`.
pub(crate) struct TieredQuery {
    pub primary: Box<dyn Query>,
    pub fuzzy: Option<Box<dyn Query>>,
}

/// Build a fully-ranked, multi-tiered Tantivy query from the parsed expression.
/// `None` means the query cannot match anything.
pub(crate) fn build_search_query(
    fields: SchemaFields,
    parsed: &ParsedQuery,
    opts: &SearchOptions,
    stem_fn: impl Fn(&str) -> Option<String>,
) -> Option<TieredQuery> {
    if parsed.is_empty() {
        return None;
    }
    let stems = StemCache::new(&stem_fn);
    let (primary, _) = build_variant(fields, parsed, opts, &stems, false);
    let (fuzzy_query, fuzzy_used) = build_variant(fields, parsed, opts, &stems, true);
    Some(TieredQuery {
        primary,
        fuzzy: fuzzy_used.then_some(fuzzy_query),
    })
}

fn build_variant(
    fields: SchemaFields,
    parsed: &ParsedQuery,
    opts: &SearchOptions,
    stems: &StemCache<'_>,
    allow_fuzzy: bool,
) -> (Box<dyn Query>, bool) {
    let mut clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();
    let mut fuzzy_used = false;

    if let Some(kind) = parsed.leaf_filter {
        let leaf_term = Term::from_field_text(fields.leaf_kind, kind.as_str());
        clauses.push((
            Occur::Must,
            Box::new(tantivy::query::TermQuery::new(
                leaf_term,
                IndexRecordOption::Basic,
            )),
        ));
    }
    if parsed.has_task_filter {
        clauses.push((Occur::Must, has_task_query(fields)));
    }

    match compile(
        &parsed.expr,
        fields,
        opts,
        stems,
        allow_fuzzy,
        &mut fuzzy_used,
    ) {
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
        clauses.extend(clauses::build_phrase_clauses(fields, &words, &|word| {
            stems.get(word)
        }));
    }

    (Box::new(BooleanQuery::new(clauses)), fuzzy_used)
}

fn has_task_query(fields: SchemaFields) -> Box<dyn Query> {
    let task_term = Term::from_field_text(fields.has_task, "1");
    Box::new(tantivy::query::TermQuery::new(
        task_term,
        IndexRecordOption::Basic,
    ))
}

fn compile(
    expr: &QueryExpr,
    fields: SchemaFields,
    opts: &SearchOptions,
    stems: &StemCache<'_>,
    allow_fuzzy: bool,
    fuzzy_used: &mut bool,
) -> Compiled {
    match expr {
        QueryExpr::Term { lowered, .. } => {
            let stemmed = stems.get(lowered);
            let (query, used) =
                clauses::build_word_clauses(fields, lowered, opts, stemmed.as_deref(), allow_fuzzy);
            *fuzzy_used |= used;
            Compiled::Pos(query)
        }
        QueryExpr::Phrase(words) => {
            let lowered: Vec<&str> = words.iter().map(|word| word.lowered.as_str()).collect();
            Compiled::Pos(clauses::build_exact_phrase(fields, &lowered, &|word| {
                stems.get(word)
            }))
        }
        QueryExpr::Tag(pattern) => Compiled::Pos(clauses::build_tag_query(fields, pattern)),
        QueryExpr::Scope(clause) => {
            Compiled::Pos(build_scope_prefilter(fields, clause, opts, stems))
        }
        QueryExpr::And(items) => {
            if items.is_empty() {
                // Filter-only query (`:c`, `:t`): the filter clauses are the
                // whole query, so the body contributes no constraint.
                return Compiled::Pos(Box::new(AllQuery));
            }
            let mut inner = Vec::with_capacity(items.len());
            let mut has_positive = false;
            for item in items {
                match compile(item, fields, opts, stems, allow_fuzzy, fuzzy_used) {
                    Compiled::Pos(query) => {
                        has_positive = true;
                        inner.push((Occur::Must, query));
                    }
                    Compiled::Neg(query) => inner.push((Occur::MustNot, query)),
                }
            }
            if !has_positive {
                inner.push((Occur::Must, Box::new(AllQuery)));
            }
            Compiled::Pos(Box::new(BooleanQuery::new(inner)))
        }
        QueryExpr::Or(items) => {
            let compiled: Vec<Compiled> = items
                .iter()
                .map(|item| compile(item, fields, opts, stems, allow_fuzzy, fuzzy_used))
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
        QueryExpr::Not(inner) => {
            // Never expand negated clauses with fuzzy distance: `-world` must
            // not exclude 1-edit neighbors (`words`, `would`) or trigger a
            // spurious fuzzy fallback pass.
            let mut negated_fuzzy = false;
            match compile(inner, fields, opts, stems, false, &mut negated_fuzzy) {
                Compiled::Pos(query) => Compiled::Neg(query),
                Compiled::Neg(query) => Compiled::Pos(query),
            }
        }
    }
}

/// Push a scoped clause into the inverted index as an AND pre-filter over its
/// term tokens (plus `has_task:"1"` for task scopes). The exact scope boundary
/// (same line/block/section/task) still runs in the body post-filter, but the
/// candidate set is now the matching postings instead of every document.
fn build_scope_prefilter(
    fields: SchemaFields,
    clause: &crate::tantivy::query::ScopedClause,
    opts: &SearchOptions,
    stems: &StemCache<'_>,
) -> Box<dyn Query> {
    let mut inner: Vec<(Occur, Box<dyn Query>)> = Vec::new();
    if matches!(clause.kind, ScopeKind::Task(_)) {
        inner.push((Occur::Must, has_task_query(fields)));
    }
    // Index pre-filter must be a superset of the body matcher: relax
    // whole-word to prefix matching (the body filter enforces the toggle).
    let relaxed = SearchOptions {
        whole_word: false,
        case_sensitive: false,
        regex: false,
    };
    for term in &clause.terms {
        let parts = term
            .lowered
            .split(|c: char| !c.is_alphanumeric())
            .filter(|part| !part.is_empty());
        for part in parts {
            if part.chars().count() < 2 && !opts.whole_word {
                // Single-char body matching is prefix-based; there is no
                // sound non-explosive index clause, so leave it to the body filter.
                continue;
            }
            let stemmed = stems.get(part);
            let (query, _) =
                clauses::build_word_clauses(fields, part, &relaxed, stemmed.as_deref(), false);
            inner.push((Occur::Must, query));
        }
    }
    if inner.is_empty() {
        Box::new(AllQuery)
    } else {
        Box::new(BooleanQuery::new(inner))
    }
}
