//! Clause builders for exact, prefix, phrase, and tag query tiers.

use basalt_types::SearchOptions;
use tantivy::query::{
    BoostQuery, FuzzyTermQuery, Occur, PhraseQuery, Query, TermQuery,
};
use tantivy::schema::{Field, IndexRecordOption};
use tantivy::Term;

use super::weights::{
    EXACT_BODY_BOOST, EXACT_TITLE_BOOST, PHRASE_BODY_BOOST, PHRASE_SLOP, PHRASE_TITLE_BOOST,
    PREFIX_BODY_BOOST, PREFIX_TITLE_BOOST,
};

/// The Tantivy schema fields needed to assemble search clauses.
#[derive(Clone, Copy)]
pub struct SchemaFields {
    pub title: Field,
    pub body: Field,
    pub tags: Field,
    pub leaf_kind: Field,
}
/// Algolia / Meilisearch dynamic typo tolerance rule:
/// - 1 to 4 chars (e.g. "cr", "arc", "rust"): 0 typos allowed (strict prefix matching).
///   Prevents 2-letter queries from matching half the dictionary.
/// - 5 to 8 chars (e.g. "cropia", "fastapi"): 1 typo allowed (Levenshtein distance 1).
/// - 9+ chars (e.g. "architecture"): 2 typos allowed (Levenshtein distance 2).
#[inline]
pub fn typo_distance_for_word(word_len: usize) -> u8 {
    match word_len {
        0..=4 => 0,
        5..=8 => 1,
        _ => 2,
    }
}

/// Build multi-tiered clauses for a single full-text query word:
/// - Tier 1: Exact whole-term matches on title and body (elevated boost)
/// - Tier 2: Search-as-you-type prefix match (with typo tolerance scaled to word length)
/// - Tier 3: Stemmed variant fallback
pub fn build_word_clauses(
    fields: SchemaFields,
    word: &str,
    opts: &SearchOptions,
    stemmed_root: Option<&str>,
) -> Box<dyn Query> {
    let title_term = Term::from_field_text(fields.title, word);
    let body_term = Term::from_field_text(fields.body, word);
    let tags_term = Term::from_field_text(fields.tags, word);

    let mut field_clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();

    // 1-letter prefix explosion prevention (ADR-035) or explicit whole-word toggle
    if opts.whole_word || word.chars().count() < 2 {
        // Strict exact-word matching only
        field_clauses.push((
            Occur::Should,
            Box::new(BoostQuery::new(
                Box::new(TermQuery::new(
                    title_term,
                    IndexRecordOption::WithFreqsAndPositions,
                )),
                EXACT_TITLE_BOOST,
            )),
        ));
        field_clauses.push((
            Occur::Should,
            Box::new(BoostQuery::new(
                Box::new(TermQuery::new(
                    body_term,
                    IndexRecordOption::WithFreqsAndPositions,
                )),
                EXACT_BODY_BOOST,
            )),
        ));
        field_clauses.push((
            Occur::Should,
            Box::new(TermQuery::new(
                tags_term,
                IndexRecordOption::WithFreqsAndPositions,
            )),
        ));
    } else {
        // TIER 1: Exact term boost (ensures exact word matches always beat partial prefixes!)
        field_clauses.push((
            Occur::Should,
            Box::new(BoostQuery::new(
                Box::new(TermQuery::new(
                    title_term.clone(),
                    IndexRecordOption::WithFreqsAndPositions,
                )),
                EXACT_TITLE_BOOST,
            )),
        ));
        field_clauses.push((
            Occur::Should,
            Box::new(BoostQuery::new(
                Box::new(TermQuery::new(
                    body_term.clone(),
                    IndexRecordOption::WithFreqsAndPositions,
                )),
                EXACT_BODY_BOOST,
            )),
        ));

        // TIER 2: Search-as-you-type prefix match
        // Dynamic typo tolerance: 1-4 chars = 0 typos; 5-8 chars = 1 typo; 9+ chars = 2 typos.
        let dist = typo_distance_for_word(word.chars().count());
        field_clauses.push((
            Occur::Should,
            Box::new(BoostQuery::new(
                Box::new(FuzzyTermQuery::new_prefix(title_term, dist, true)),
                PREFIX_TITLE_BOOST,
            )),
        ));
        field_clauses.push((
            Occur::Should,
            Box::new(BoostQuery::new(
                Box::new(FuzzyTermQuery::new_prefix(body_term, dist, true)),
                PREFIX_BODY_BOOST,
            )),
        ));
        field_clauses.push((
            Occur::Should,
            Box::new(FuzzyTermQuery::new_prefix(tags_term, dist, true)),
        ));

        // TIER 3: Stemmed root matching if word stems to a shorter or different root
        if let Some(stemmed) = stemmed_root {
            let stemmed_title_term = Term::from_field_text(fields.title, stemmed);
            let stemmed_body_term = Term::from_field_text(fields.body, stemmed);

            field_clauses.push((
                Occur::Should,
                Box::new(BoostQuery::new(
                    Box::new(FuzzyTermQuery::new_prefix(stemmed_title_term, dist, true)),
                    PREFIX_TITLE_BOOST,
                )),
            ));
            field_clauses.push((
                Occur::Should,
                Box::new(BoostQuery::new(
                    Box::new(FuzzyTermQuery::new_prefix(stemmed_body_term, dist, true)),
                    PREFIX_BODY_BOOST,
                )),
            ));
        }
    }

    Box::new(tantivy::query::BooleanQuery::new(field_clauses))
}

/// Build multi-word contiguous phrase boost clauses (`PhraseQuery`).
///
/// When a query has 2+ words (e.g. "fastapi runs your code"), documents where the words
/// appear adjacent to each other receive a massive relevance surge.
pub fn build_phrase_clauses(
    fields: SchemaFields,
    words: &[&str],
    stem_fn: impl Fn(&str) -> Option<String>,
) -> Vec<(Occur, Box<dyn Query>)> {
    if words.len() < 2 {
        return Vec::new();
    }

    let title_terms: Vec<Term> = words
        .iter()
        .map(|w| {
            let s = stem_fn(w).unwrap_or_else(|| w.to_string());
            Term::from_field_text(fields.title, &s)
        })
        .collect();
    let body_terms: Vec<Term> = words
        .iter()
        .map(|w| {
            let s = stem_fn(w).unwrap_or_else(|| w.to_string());
            Term::from_field_text(fields.body, &s)
        })
        .collect();

    let mut title_phrase = PhraseQuery::new(title_terms);
    title_phrase.set_slop(PHRASE_SLOP);

    let mut body_phrase = PhraseQuery::new(body_terms);
    body_phrase.set_slop(PHRASE_SLOP);

    vec![
        (
            Occur::Should,
            Box::new(BoostQuery::new(Box::new(title_phrase), PHRASE_TITLE_BOOST)),
        ),
        (
            Occur::Should,
            Box::new(BoostQuery::new(Box::new(body_phrase), PHRASE_BODY_BOOST)),
        ),
    ]
}

/// Build scoped tag query clauses for `tag:xyz` terms.
pub fn build_tag_clauses(
    tags_field: Field,
    tag_words: &[&(String, String)],
    whole_word: bool,
) -> Vec<(Occur, Box<dyn Query>)> {
    let mut clauses = Vec::new();
    for tag_word in tag_words {
        let Some(tag) = tag_word.0.strip_prefix("tag:") else {
            continue;
        };
        if tag.is_empty() {
            continue;
        }
        let tags_term = Term::from_field_text(tags_field, tag);
        let tag_q: Box<dyn Query> = if whole_word || tag.chars().count() < 2 {
            Box::new(TermQuery::new(
                tags_term,
                IndexRecordOption::WithFreqsAndPositions,
            ))
        } else {
            let dist = if tag.chars().count() >= 4 { 1 } else { 0 };
            Box::new(FuzzyTermQuery::new_prefix(tags_term, dist, true))
        };
        clauses.push((Occur::Must, tag_q));
    }
    clauses
}
