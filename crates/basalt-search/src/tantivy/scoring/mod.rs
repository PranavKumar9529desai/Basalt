//! Modular relevance scoring and query construction for Tantivy search.
//!
//! Organizes query clauses into tiered ranking priorities:
//! 1. Exact full-term match boost (highest priority)
//! 2. Phrase proximity bonus (`PhraseQuery` with slop)
//! 3. Search-as-you-type prefix matching with typo tolerance
//! 4. Scoped tag clauses (`tag:x`)

pub mod clauses;
pub mod weights;

pub use clauses::SchemaFields;
pub use weights::*;

use basalt_types::SearchOptions;
use tantivy::query::{AllQuery, BooleanQuery, Occur, Query};

/// Build a fully-ranked, multi-tiered Tantivy `BooleanQuery` from parsed terms.
pub fn build_search_query(
    fields: SchemaFields,
    word_pairs: &[(String, String)],
    opts: &SearchOptions,
    has_scopes: bool,
    leaf_filter: Option<basalt_types::DocumentKind>,
    stem_fn: impl Fn(&str) -> Option<String>,
) -> Option<Box<dyn Query>> {
    if word_pairs.is_empty() && !has_scopes {
        return None;
    }

    type WordRefs<'a> = Vec<&'a (String, String)>;
    let (tag_words, fulltext): (WordRefs<'_>, WordRefs<'_>) = word_pairs
        .iter()
        .partition(|(lowered, _)| lowered.starts_with("tag:"));

    let mut clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();

    // 1. Scoped leaf_kind filter (e.g. :d for drawings, :c for canvas, :b for boards)
    if let Some(kind) = leaf_filter {
        let leaf_term = tantivy::Term::from_field_text(fields.leaf_kind, kind.as_str());
        clauses.push((
            Occur::Must,
            Box::new(tantivy::query::TermQuery::new(
                leaf_term,
                tantivy::schema::IndexRecordOption::Basic,
            )),
        ));
    }

    // 2. Scoped tag clauses
    let tag_clauses = clauses::build_tag_clauses(fields.tags, &tag_words, opts.whole_word);
    clauses.extend(tag_clauses);
    // 2. Full-text word clauses: AND each word, OR across fields (with exact + prefix tiers)
    let mut words_for_phrase: Vec<&str> = Vec::new();

    for pair in &fulltext {
        let word = pair.0.as_str();
        words_for_phrase.push(word);

        let stemmed = stem_fn(word);
        let word_query = clauses::build_word_clauses(
            fields,
            word,
            opts,
            stemmed.as_deref(),
        );

        clauses.push((Occur::Must, word_query));
    }

    // 3. Multi-word contiguous phrase bonus: if 2+ words, reward notes where words appear adjacent
    if !opts.whole_word && words_for_phrase.len() >= 2 {
        let phrase_clauses = clauses::build_phrase_clauses(fields, &words_for_phrase, &stem_fn);
        clauses.extend(phrase_clauses);
    }

    // 4. Fallback for scope-only queries (e.g. `tag:project`)
    if clauses.is_empty() && has_scopes {
        clauses.push((Occur::Must, Box::new(AllQuery)));
    }

    if clauses.is_empty() {
        return None;
    }

    Some(Box::new(BooleanQuery::new(clauses)))
}
