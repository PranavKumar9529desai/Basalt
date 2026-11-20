//! Clause builders for exact, prefix, phrase, and tag query tiers.

use basalt_types::SearchOptions;
use tantivy::query::{BoostQuery, FuzzyTermQuery, Occur, PhraseQuery, Query, TermQuery};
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
    pub tag_path: Field,
    pub tag_leaf: Field,
    pub tag_text: Field,
    pub leaf_kind: Field,
    pub has_task: Field,
}

/// Build multi-tiered clauses for a single full-text query word:
/// - Tier 1: Exact whole-term matches on title and body (elevated boost)
/// - Tier 2: Search-as-you-type prefix match (with typo tolerance for 4+ char words)
/// - Tier 3: Stemmed variant fallback
pub fn build_word_clauses(
    fields: SchemaFields,
    word: &str,
    opts: &SearchOptions,
    stemmed_root: Option<&str>,
) -> Box<dyn Query> {
    let title_term = Term::from_field_text(fields.title, word);
    let body_term = Term::from_field_text(fields.body, word);
    let tag_text_term = Term::from_field_text(fields.tag_text, word);

    let mut field_clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();

    // 1-letter prefix explosion prevention (ADR-006) or explicit whole-word toggle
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
                tag_text_term,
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
        // Typo tolerance: 4+ char words get edit distance 1 (e.g. "borow" -> "borrow")
        let dist = if word.chars().count() >= 4 { 1 } else { 0 };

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
            Box::new(FuzzyTermQuery::new_prefix(tag_text_term, dist, true)),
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
    stem_fn: &impl Fn(&str) -> Option<String>,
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

/// Compile one tag operand. Operands match whole segments — `tag:a/b` covers
/// `a/b` and its children but not `a/bc` (ADR-109).
pub fn build_tag_query(fields: SchemaFields, pattern: &basalt_types::TagPattern) -> Box<dyn Query> {
    match pattern {
        basalt_types::TagPattern::Subtree(key) => {
            let exact = Term::from_field_text(fields.tag_path, key.as_str());
            let child_prefix = Term::from_field_text(fields.tag_path, &format!("{key}/"));
            Box::new(tantivy::query::BooleanQuery::new(vec![
                (
                    Occur::Should,
                    Box::new(TermQuery::new(exact, IndexRecordOption::Basic)),
                ),
                (
                    Occur::Should,
                    Box::new(FuzzyTermQuery::new_prefix(child_prefix, 0, false)),
                ),
            ]))
        }
        basalt_types::TagPattern::Descendants(key) => {
            let child_prefix = Term::from_field_text(fields.tag_path, &format!("{key}/"));
            Box::new(FuzzyTermQuery::new_prefix(child_prefix, 0, false))
        }
        basalt_types::TagPattern::Leaf(leaf) => {
            let term = Term::from_field_text(fields.tag_leaf, leaf.as_str());
            Box::new(TermQuery::new(term, IndexRecordOption::Basic))
        }
    }
}

/// Build a quoted phrase as a required match: title or body, adjacency 0.
///
/// The index is stemmed, so a phrase matches stemmed terms; one word degrades
/// to the exact term (quotes around a single word are an exactness request,
/// not a phrase).
pub fn build_exact_phrase(
    fields: SchemaFields,
    words: &[&str],
    stem_fn: &impl Fn(&str) -> Option<String>,
) -> Box<dyn Query> {
    let stemmed: Vec<String> = words
        .iter()
        .map(|word| stem_fn(word).unwrap_or_else(|| (*word).to_string()))
        .collect();
    if stemmed.len() < 2 {
        let word = stemmed.first().map_or("", String::as_str);
        let title = Term::from_field_text(fields.title, word);
        let body = Term::from_field_text(fields.body, word);
        return Box::new(tantivy::query::BooleanQuery::new(vec![
            (
                Occur::Should,
                Box::new(TermQuery::new(
                    title,
                    IndexRecordOption::WithFreqsAndPositions,
                )),
            ),
            (
                Occur::Should,
                Box::new(TermQuery::new(
                    body,
                    IndexRecordOption::WithFreqsAndPositions,
                )),
            ),
        ]));
    }

    let title_terms: Vec<Term> = stemmed
        .iter()
        .map(|word| Term::from_field_text(fields.title, word))
        .collect();
    let body_terms: Vec<Term> = stemmed
        .iter()
        .map(|word| Term::from_field_text(fields.body, word))
        .collect();
    Box::new(tantivy::query::BooleanQuery::new(vec![
        (Occur::Should, Box::new(PhraseQuery::new(title_terms))),
        (Occur::Should, Box::new(PhraseQuery::new(body_terms))),
    ]))
}
