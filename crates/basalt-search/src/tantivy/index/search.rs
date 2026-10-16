use super::super::scoped_query::ParsedQuery;
use super::super::snippets::{
    extract_file_matches, extract_regex_matches, retain_whole_word_highlights, TermMatcher,
};
use super::{Result, TantivyIndex};
use basalt_types::{FileMatch, LineMatch};
use tantivy::collector::{Count, TopDocs};
use tantivy::query::{
    AllQuery, BooleanQuery, BoostQuery, FuzzyTermQuery, Occur, Query, RegexQuery, TermQuery,
};
use tantivy::schema::{IndexRecordOption, Value};
use tantivy::{TantivyDocument, Term};

/// Max line-level matches extracted per file in a snippet.
const MAX_MATCHES_PER_FILE: usize = 30;

/// Context lines captured before/after each match in a snippet.
const CONTEXT_LINES: usize = 4;

impl TantivyIndex {
    /// Extract the stemmed root using the index's "en_stem" tokenizer.
    fn stem_word(&self, word: &str) -> Option<String> {
        let mut analyzer = self.index.tokenizers().get("en_stem")?;
        let mut stream = analyzer.token_stream(word);
        if stream.advance() {
            let stemmed = stream.token().text.clone();
            if !stemmed.is_empty() && stemmed != word {
                return Some(stemmed);
            }
        }
        None
    }

    /// BM25 full-text search with search-as-you-type prefix matching.
    ///
    /// Each word in the query is treated as a prefix via `FuzzyTermQuery::new_prefix`
    /// — "packag" finds "package", "ne" finds "new"/"next"/"note" etc. All words
    /// must appear (AND), each word is OR'd across title (3× boost), body, and tags.
    ///
    /// A `tag:`-prefixed word (lowercase or not) is scoped to the tags field
    /// only — `tag:proj` finds notes tagged `project` without matching body
    /// text. Tag words AND with each other and with any plain words.
    ///
    /// Returns the top `limit` documents with canonical vault-relative paths and line-level
    /// matches built from the stored `body` field (a cheap in-process mmap read — no filesystem access)
    /// plus the total number of matching documents via tantivy's `Count` collector.
    /// Per-query cost is therefore O(limit), independent of how many files match.
    ///
    /// Query-time flags (whole-word, case-sensitive, regex) go through `opts`.
    /// The default path stays prefix + typo-tolerant + case-insensitive.
    pub fn search_with_options(
        &self,
        query_str: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
    ) -> Result<(Vec<FileMatch>, u64)> {
        let searcher = self.reader.searcher();

        // Regex mode: one pattern across all text fields, no word splitting.
        // The case and whole-word toggles are enforced snippet-side inside
        // search_regex — the index tokens stay lowercased either way.
        if opts.regex {
            return self.search_regex(
                query_str,
                limit,
                &searcher,
                opts.case_sensitive,
                opts.whole_word,
            );
        }

        // (lowered, raw) pairs: the lowered form drives the index queries
        // (the tokenizer lowercases at index time); the raw form drives
        // case-sensitive snippet matching so the `Aa` toggle filters on
        // what the user actually typed.
        let mut parsed = ParsedQuery::parse(query_str);
        if !parsed.valid {
            return Ok((vec![], 0));
        }
        let word_pairs = std::mem::take(&mut parsed.terms);

        if word_pairs.is_empty() && !parsed.has_scopes() {
            return Ok((vec![], 0));
        }

        // `tag:x` words scope to the tags field; everything else keeps the
        // cross-field full-text behavior. Split before building clauses.
        type WordRefs<'a> = Vec<&'a (String, String)>;
        let (tag_words, fulltext): (WordRefs<'_>, WordRefs<'_>) = word_pairs
            .iter()
            .partition(|(lowered, _)| lowered.starts_with("tag:"));

        let mut clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();

        for tag_word in &tag_words {
            let Some(tag) = tag_word.0.strip_prefix("tag:") else {
                continue;
            };
            if tag.is_empty() {
                continue;
            }
            let tags_term = Term::from_field_text(self.tags_field, tag);
            // 1-letter prefix explosion prevention (ADR-035):
            let tag_q: Box<dyn Query> = if opts.whole_word || tag.chars().count() < 2 {
                Box::new(TermQuery::new(
                    tags_term,
                    IndexRecordOption::WithFreqsAndPositions,
                ))
            } else {
                // Typo tolerance for 4+ char tags (distance 1); shorter tags
                // stay exact-prefix to avoid term explosion on huge vaults.
                let dist = if tag.chars().count() >= 4 { 1 } else { 0 };
                Box::new(FuzzyTermQuery::new_prefix(tags_term, dist, true))
            };
            clauses.push((Occur::Must, tag_q));
        }

        // For each full-text word: build a prefix query per field (or TermQuery if < 2 chars),
        // OR across fields, AND words together.
        for pair in &fulltext {
            let word = pair.0.as_str();
            let title_term = Term::from_field_text(self.title_field, word);
            let body_term = Term::from_field_text(self.body_field, word);
            let tags_term = Term::from_field_text(self.tags_field, word);

            // 1-letter prefix explosion prevention (ADR-035):
            let mut field_clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();
            // Whole-word mode shares the exact-TermQuery path with the
            // 1-letter explosion guard (ADR-035): no prefix, no fuzz, no stems.
            if opts.whole_word || word.chars().count() < 2 {
                field_clauses.push((
                    Occur::Should,
                    Box::new(BoostQuery::new(
                        Box::new(TermQuery::new(
                            title_term,
                            IndexRecordOption::WithFreqsAndPositions,
                        )),
                        3.0,
                    )),
                ));
                field_clauses.push((
                    Occur::Should,
                    Box::new(TermQuery::new(
                        body_term,
                        IndexRecordOption::WithFreqsAndPositions,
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
                // Typo tolerance: 4+ char words get edit distance 1 (matches
                // "borow" → "borrow"); shorter words stay exact-prefix to keep
                // the term dictionary from exploding (ADR-035).
                let dist = if word.chars().count() >= 4 { 1 } else { 0 };
                field_clauses.push((
                    Occur::Should,
                    Box::new(BoostQuery::new(
                        Box::new(FuzzyTermQuery::new_prefix(title_term, dist, true)),
                        3.0,
                    )),
                ));
                field_clauses.push((
                    Occur::Should,
                    Box::new(FuzzyTermQuery::new_prefix(body_term, dist, true)),
                ));
                field_clauses.push((
                    Occur::Should,
                    Box::new(FuzzyTermQuery::new_prefix(tags_term, dist, true)),
                ));

                // If word stems to a shorter or different root, also match the stemmed root
                if let Some(stemmed) = self.stem_word(word) {
                    let stemmed_title_term = Term::from_field_text(self.title_field, &stemmed);
                    let stemmed_body_term = Term::from_field_text(self.body_field, &stemmed);
                    field_clauses.push((
                        Occur::Should,
                        Box::new(BoostQuery::new(
                            Box::new(FuzzyTermQuery::new_prefix(stemmed_title_term, dist, true)),
                            3.0,
                        )),
                    ));
                    field_clauses.push((
                        Occur::Should,
                        Box::new(FuzzyTermQuery::new_prefix(stemmed_body_term, dist, true)),
                    ));
                }
            }

            let field_or: Box<dyn Query> = Box::new(BooleanQuery::new(field_clauses));

            clauses.push((Occur::Must, field_or));
        }

        if clauses.is_empty() && parsed.has_scopes() {
            clauses.push((Occur::Must, Box::new(AllQuery)));
        }

        if clauses.is_empty() {
            // Only empty `tag:` words — nothing to match.
            return Ok((vec![], 0));
        }

        let query = BooleanQuery::new(clauses);
        // Exact scoped counts require filtering all broad Tantivy candidates.
        // ponytail: exact counts read every broad candidate; add unit-level
        // postings if 25k-vault measurements warrant it.
        let scoped = parsed.has_scopes();
        let retrieval_limit = if scoped {
            searcher.num_docs() as usize
        } else {
            limit
        };
        let (top_docs, total_docs) =
            searcher.search(&query, &(TopDocs::with_limit(retrieval_limit), Count))?;

        // Excerpt matching uses the words WITHOUT the `tag:` prefix — the
        // tag itself is what should highlight in the body snippet.
        // `raw_terms` keeps the typed casing for the `Aa` toggle; `terms`
        // stays lowered for the default case-insensitive matcher.
        let mut terms: Vec<&str> = Vec::new();
        let mut raw_terms: Vec<&str> = Vec::new();
        for tag_word in &tag_words {
            terms.push(tag_word.0.strip_prefix("tag:").unwrap_or(&tag_word.0));
            raw_terms.push(tag_word.1.strip_prefix("tag:").unwrap_or(&tag_word.1));
        }
        for w in &fulltext {
            terms.push(&w.0);
            raw_terms.push(&w.1);
        }
        // Build the matcher once for the whole query, then reuse it across
        // every result doc (avoids rebuilding the AhoCorasick automaton per
        // document — ADR-023 §2.5). With `Aa` on, the matcher marks exact
        // case only; the index itself stays lowercased.
        let matcher = if opts.case_sensitive {
            TermMatcher::new_case(&raw_terms, true)
        } else {
            TermMatcher::new_case(&terms, false)
        };

        // Whole-word mode bounds highlights to whole words: the index matches
        // stemmed tokens ("packs" stems to "pack"), so an unbounded snippet
        // would highlight "pack" inside "Packs".
        let matches_fn = |body: &str| {
            let mut matches = match &matcher {
                Some(m) => extract_file_matches(body, m, MAX_MATCHES_PER_FILE, CONTEXT_LINES),
                None => vec![],
            };
            if opts.whole_word {
                retain_whole_word_highlights(&mut matches);
            }
            matches
        };

        let body_filter = |body: &str| parsed.matches(body, opts.case_sensitive, opts.whole_word);
        let results = self.build_file_matches(
            &searcher,
            top_docs,
            matches_fn,
            opts.case_sensitive,
            opts.whole_word,
            !word_pairs.is_empty(),
            if scoped {
                Some(&body_filter as &dyn Fn(&str) -> bool)
            } else {
                None
            },
        )?;

        if scoped {
            let total = results.len() as u64;
            Ok((results.into_iter().take(limit).collect(), total))
        } else {
            Ok((results, total_docs as u64))
        }
    }

    /// Shared result tail for every search mode: walk the top docs, pull the
    /// stored `path`/`title`/`body`/`leaf_kind` fields, and build the
    /// `matches` via `matches_fn` over the stored body. Both the term and
    /// regex paths funnel through here so the shape never drifts.
    ///
    /// Toggle enforcement lives here too: the `Aa`/whole-word rules are only
    /// checkable against stored text (index tokens are lowercased and
    /// stemmed), so a file survives with a surviving body highlight — or a
    /// title hit under the same rules, which keeps its empty `matches`
    /// exactly like the untoggled default (snippets only scan the body).
    fn build_file_matches<F>(
        &self,
        searcher: &tantivy::Searcher,
        top_docs: Vec<(tantivy::Score, tantivy::DocAddress)>,
        matches_fn: F,
        case_sensitive: bool,
        whole_word: bool,
        filter_text_toggles: bool,
        body_filter: Option<&dyn Fn(&str) -> bool>,
    ) -> Result<Vec<FileMatch>>
    where
        F: Fn(&str) -> Vec<LineMatch>,
    {
        let mut results = Vec::with_capacity(top_docs.len());
        for (score, doc_address) in top_docs {
            let doc: TantivyDocument = searcher.doc(doc_address)?;
            let body = doc
                .get_first(self.body_field)
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if body_filter.is_some_and(|filter| !filter(body)) {
                continue;
            }
            let path = doc
                .get_first(self.path_field)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let title = doc
                .get_first(self.title_field)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let matches = matches_fn(body);

            // Read the kind stored at index time. Re-classifying here would
            // use the extracted body, not the file, and miss the frontmatter
            // that marks a `.excalidraw.md` note as a drawing.
            let leaf_kind = basalt_types::LeafKind::from_str(
                doc.get_first(self.leaf_kind_field)
                    .and_then(|v| v.as_str())
                    .unwrap_or("markdown"),
            );

            results.push(FileMatch {
                path,
                title,
                leaf_kind,
                score,
                matches,
            });
        }

        if filter_text_toggles && (case_sensitive || whole_word) {
            results.retain(|fm| !fm.matches.is_empty() || !matches_fn(&fm.title).is_empty());
        }

        Ok(results)
    }

    /// Regex mode: the whole query is one pattern matched against title (3×
    /// boost), body, and tags via tantivy `RegexQuery` per field, OR'd. No
    /// word splitting — `bor+ow` matches the token "borrow" and nothing else.
    ///
    /// Index terms are lowercased by the `en_stem` tokenizer, so the index
    /// query is always case-insensitive (`(?i)`); case sensitivity is
    /// enforced on the snippet side. With the `Aa` toggle on, the snippet
    /// regex matches exact case only, and files with no exact-case hit
    /// (body or title) drop out. Whole-word mode additionally bounds regex
    /// highlights to whole words, the same bound the term path applies.
    /// Invalid patterns (e.g. `[`) return no results rather than an error:
    /// the user keeps typing until the pattern compiles.
    pub fn search_regex(
        &self,
        pattern: &str,
        limit: usize,
        searcher: &tantivy::Searcher,
        case_sensitive: bool,
        whole_word: bool,
    ) -> Result<(Vec<FileMatch>, u64)> {
        // Handle glob-style wildcards: users frequently type `*txt` or `*pr*`
        // expecting wildcard matching, where raw regex would fail on a
        // dangling repeat operator. Normalize raw `*` to `.*`.
        let mut effective_pattern = pattern.to_string();
        if effective_pattern.starts_with('*') {
            effective_pattern = format!(".{effective_pattern}");
        }
        if effective_pattern.ends_with('*')
            && !effective_pattern.ends_with(".*")
            && !effective_pattern.ends_with(r"\*")
        {
            if let Some(last_idx) = effective_pattern.rfind('*') {
                effective_pattern.insert(last_idx, '.');
            }
        }
        // Guard against all-wildcard scans (e.g. `.*`, `*`, `.+`, `^$`) that
        // match every term in the index FST and freeze the worker thread.
        // Require at least one literal character.
        let has_searchable = effective_pattern
            .chars()
            .any(|c| c.is_alphanumeric() || c == '_' || c == '-');
        if !has_searchable {
            return Ok((vec![], 0));
        }

        // Snippet-side regex doubles as the validity gate. tantivy's fst
        // automaton rejects a few constructs the `regex` crate accepts; both
        // error paths return empty results.
        let snippet_re = match regex::RegexBuilder::new(&effective_pattern)
            .case_insensitive(!case_sensitive)
            .build()
        {
            Ok(re) => re,
            Err(_) => return Ok((vec![], 0)),
        };

        let query_pattern = format!("(?i){effective_pattern}");
        let title_q = RegexQuery::from_pattern(&query_pattern, self.title_field);
        let body_q = RegexQuery::from_pattern(&query_pattern, self.body_field);
        let tags_q = RegexQuery::from_pattern(&query_pattern, self.tags_field);
        let (Ok(title_q), Ok(body_q), Ok(tags_q)) = (title_q, body_q, tags_q) else {
            return Ok((vec![], 0));
        };
        let query = BooleanQuery::new(vec![
            (
                Occur::Should,
                Box::new(BoostQuery::new(Box::new(title_q), 3.0)),
            ),
            (Occur::Should, Box::new(body_q)),
            (Occur::Should, Box::new(tags_q)),
        ]);

        let (top_docs, total_docs) =
            searcher.search(&query, &(TopDocs::with_limit(limit), Count))?;
        let total_docs = total_docs as u64;

        let matches_fn = |body: &str| {
            let mut matches =
                extract_regex_matches(body, &snippet_re, MAX_MATCHES_PER_FILE, CONTEXT_LINES);
            if whole_word {
                retain_whole_word_highlights(&mut matches);
            }
            matches
        };

        // Toggle enforcement mirrors the term path: a file survives `Aa` /
        // whole-word mode only with a surviving body highlight, or a title
        // hit under the same rules (checked through the same snippet regex).
        let results = self.build_file_matches(
            searcher,
            top_docs,
            matches_fn,
            case_sensitive,
            whole_word,
            true,
            None,
        )?;

        Ok((results, total_docs))
    }
}

#[cfg(test)]
#[path = "search/lifecycle_tests.rs"]
mod lifecycle_tests;

#[cfg(test)]
#[path = "search/query_tests.rs"]
mod query_tests;

#[cfg(test)]
#[path = "search/result_tests.rs"]
mod result_tests;
