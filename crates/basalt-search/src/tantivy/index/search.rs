use super::super::query::ParsedQuery;
use super::super::snippets::{
    extract_file_matches, extract_regex_matches, retain_whole_word_highlights, TermMatcher,
    DEFAULT_CONTEXT_LINES,
};
use super::{BodyBatchLoader, Result, TantivyIndex};
use basalt_types::{FileMatch, LineMatch, SearchOptions};
use std::collections::{HashMap, HashSet};
use tantivy::collector::{Count, TopDocs};
use tantivy::query::{BooleanQuery, BoostQuery, Occur, RegexQuery};
use tantivy::schema::Value;
use tantivy::{DocAddress, TantivyDocument};

/// Max line-level matches extracted per file in a snippet.
const MAX_MATCHES_PER_FILE: usize = 30;

impl TantivyIndex {
    /// Extract the stemmed root using the index's cached English tokenizer.
    fn stem_word(&self, word: &str) -> Option<String> {
        let mut analyzer = self
            .index
            .tokenizers()
            .get(super::super::analyzer::BASALT_EN_STEM)?;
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
        opts: SearchOptions,
    ) -> Result<(Vec<FileMatch>, u64)> {
        self.search_with_options_loader_and_context(
            query_str,
            limit,
            opts,
            None,
            DEFAULT_CONTEXT_LINES,
            &|| false,
        )
    }

    /// Builder + query path with an external body resolver for documents whose
    /// body was not stored in Tantivy (raw Markdown notes). Default context lines.
    pub fn search_with_options_loader(
        &self,
        query_str: &str,
        limit: usize,
        opts: SearchOptions,
        body_loader: Option<BodyBatchLoader<'_>>,
    ) -> Result<(Vec<FileMatch>, u64)> {
        self.search_with_options_loader_and_context(
            query_str,
            limit,
            opts,
            body_loader,
            DEFAULT_CONTEXT_LINES,
            &|| false,
        )
    }

    /// Same as [`Self::search_with_options`], with explicit snippet context lines.
    pub fn search_with_options_and_context(
        &self,
        query_str: &str,
        limit: usize,
        opts: SearchOptions,
        context_lines: usize,
    ) -> Result<(Vec<FileMatch>, u64)> {
        self.search_with_options_loader_and_context(
            query_str,
            limit,
            opts,
            None,
            context_lines,
            &|| false,
        )
    }

    /// Full query path with body resolver, snippet context lines, and cooperative
    /// cancellation checked every 16 documents during extraction.
    pub fn search_with_options_loader_and_context(
        &self,
        query_str: &str,
        limit: usize,
        opts: SearchOptions,
        body_loader: Option<BodyBatchLoader<'_>>,
        context_lines: usize,
        is_superseded: &dyn Fn() -> bool,
    ) -> Result<(Vec<FileMatch>, u64)> {
        if limit == 0 {
            return Ok((vec![], 0));
        }
        let searcher = self.reader.searcher();
        if searcher.num_docs() == 0 {
            return Ok((vec![], 0));
        }

        // Regex mode: one pattern across all text fields, no word splitting.
        // The case and whole-word toggles are enforced snippet-side inside
        // search_regex — the index tokens stay lowercased either way.
        if opts.regex {
            return self.search_regex_with_context(
                query_str,
                limit,
                &searcher,
                opts.case_sensitive,
                opts.whole_word,
                body_loader,
                context_lines,
                is_superseded,
            );
        }

        let parsed = ParsedQuery::parse(query_str);
        if !parsed.valid || parsed.is_empty() {
            return Ok((vec![], 0));
        }

        let fields = crate::tantivy::scoring::SchemaFields {
            title: self.title_field,
            body: self.body_field,
            tag_path: self.tag_path_field,
            tag_leaf: self.tag_leaf_field,
            tag_text: self.tag_text_field,
            leaf_kind: self.leaf_kind_field,
            has_task: self.has_task_field,
        };

        let Some(tiered) =
            crate::tantivy::scoring::build_search_query(fields, &parsed, &opts, |w| {
                self.stem_word(w)
            })
        else {
            return Ok((vec![], 0));
        };

        // Body scopes need the stored body re-read; text toggles post-filter
        // snippets. Both must process every matching candidate for accurate
        // counts/limits; plain queries use TopDocs(limit) + Count.
        let needs_body_scan = parsed.has_body_scopes();
        let filter_text_toggles = parsed.has_positive_terms();
        let toggle_filter = filter_text_toggles && (opts.case_sensitive || opts.whole_word);
        let exhaustive = needs_body_scan || toggle_filter;
        let retrieval_limit = if exhaustive {
            searcher.num_docs() as usize
        } else {
            limit
        };

        let mut terms: Vec<&str> = Vec::new();
        let mut raw_terms: Vec<&str> = Vec::new();
        for (lowered, raw) in &parsed.terms {
            terms.push(lowered.as_str());
            raw_terms.push(raw.as_str());
        }
        let matcher = if opts.case_sensitive {
            TermMatcher::new_case(&raw_terms, true)
        } else {
            TermMatcher::new_case(&terms, false)
        };

        let matches_fn = |body: &str| {
            let mut matches = match &matcher {
                Some(m) => extract_file_matches(body, m, MAX_MATCHES_PER_FILE, context_lines),
                None => vec![],
            };
            if opts.whole_word {
                retain_whole_word_highlights(&mut matches);
            }
            matches
        };
        let body_filter = |body: &str| parsed.matches(body, opts.case_sensitive, opts.whole_word);
        let body_filter_ref = if needs_body_scan {
            Some(&body_filter as &dyn Fn(&str) -> bool)
        } else {
            None
        };

        let (primary_docs, primary_total) = searcher.search(
            &*tiered.primary,
            &(TopDocs::with_limit(retrieval_limit), Count),
        )?;
        if is_superseded() {
            return Ok((vec![], 0));
        }
        let primary_addrs: HashSet<DocAddress> =
            primary_docs.iter().map(|(_, address)| *address).collect();
        let primary_results = self.build_file_matches(
            &searcher,
            primary_docs,
            &matches_fn,
            opts.case_sensitive,
            opts.whole_word,
            filter_text_toggles,
            body_filter_ref,
            body_loader,
            is_superseded,
        )?;
        let Some(mut results) = primary_results else {
            return Ok((vec![], 0));
        };
        let mut total_docs = primary_total as u64;

        if results.len() < limit {
            if let Some(fuzzy_query) = tiered.fuzzy.as_ref() {
                let (fuzzy_docs, fuzzy_total) = searcher.search(
                    &**fuzzy_query,
                    &(TopDocs::with_limit(retrieval_limit), Count),
                )?;
                if is_superseded() {
                    return Ok((vec![], 0));
                }
                let extra_docs: Vec<_> = fuzzy_docs
                    .into_iter()
                    .filter(|(_, address)| !primary_addrs.contains(address))
                    .collect();
                let extra = self.build_file_matches(
                    &searcher,
                    extra_docs,
                    &matches_fn,
                    opts.case_sensitive,
                    opts.whole_word,
                    filter_text_toggles,
                    body_filter_ref,
                    body_loader,
                    is_superseded,
                )?;
                let Some(extra) = extra else {
                    return Ok((vec![], 0));
                };
                results.extend(extra);
                total_docs = (fuzzy_total as u64).max(total_docs);
            }
        }

        if exhaustive {
            let total = results.len() as u64;
            results.truncate(limit);
            Ok((results, total))
        } else {
            results.truncate(limit);
            Ok((results, total_docs))
        }
    }

    /// Shared result tail for every search mode: walk the top docs, pull the
    /// stored `path`/`title`/`body`/`leaf_kind` fields, and build the
    /// `matches` via `matches_fn` over the stored body. Returns `None` when
    /// superseded during extraction.
    #[allow(clippy::too_many_arguments)]
    fn build_file_matches(
        &self,
        searcher: &tantivy::Searcher,
        top_docs: Vec<(tantivy::Score, tantivy::DocAddress)>,
        matches_fn: &dyn Fn(&str) -> Vec<LineMatch>,
        case_sensitive: bool,
        whole_word: bool,
        filter_text_toggles: bool,
        body_filter: Option<&dyn Fn(&str) -> bool>,
        body_loader: Option<BodyBatchLoader<'_>>,
        is_superseded: &dyn Fn() -> bool,
    ) -> Result<Option<Vec<FileMatch>>> {
        struct Candidate {
            score: tantivy::Score,
            path: String,
            title: String,
            leaf_kind: Option<basalt_types::DocumentKind>,
            stored_body: Option<String>,
        }

        let mut candidates = Vec::with_capacity(top_docs.len());
        let mut missing_paths: Vec<String> = Vec::new();
        let mut missing_seen: HashSet<String> = HashSet::new();
        for (doc_index, (score, doc_address)) in top_docs.into_iter().enumerate() {
            if doc_index.is_multiple_of(16) && is_superseded() {
                return Ok(None);
            }
            let doc: TantivyDocument = searcher.doc(doc_address)?;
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
            let leaf_kind = doc
                .get_first(self.leaf_kind_field)
                .and_then(|v| v.as_str())
                .and_then(basalt_types::DocumentKind::from_wire);
            let stored_body = doc
                .get_first(self.stored_body_field)
                .and_then(|v| v.as_str())
                .map(str::to_string);
            if stored_body.is_none() && missing_seen.insert(path.clone()) {
                missing_paths.push(path.clone());
            }
            candidates.push(Candidate {
                score,
                path,
                title,
                leaf_kind,
                stored_body,
            });
        }

        if is_superseded() {
            return Ok(None);
        }
        let mut loaded: HashMap<String, Option<String>> = if missing_paths.is_empty() {
            HashMap::new()
        } else if let Some(loader) = body_loader {
            loader(&missing_paths)
        } else {
            HashMap::new()
        };
        if is_superseded() {
            return Ok(None);
        }

        let mut results = Vec::with_capacity(candidates.len());
        for (hit_index, hit) in candidates.into_iter().enumerate() {
            if hit_index.is_multiple_of(16) && is_superseded() {
                return Ok(None);
            }
            let body_owned = hit
                .stored_body
                .or_else(|| loaded.remove(&hit.path).flatten())
                .unwrap_or_default();
            let body = body_owned.as_str();
            if body_filter.is_some_and(|filter| !filter(body)) {
                continue;
            }
            let path = hit.path;
            let title = hit.title;
            let mut matches = matches_fn(body);

            let body_title_idx = matches.iter().position(|m| {
                let clean = m.text.trim_start_matches('#').trim();
                clean.eq_ignore_ascii_case(title.trim())
                    || (m.text.trim_start().starts_with("title:")
                        && m.text.trim_start()[6..]
                            .trim()
                            .eq_ignore_ascii_case(title.trim()))
            });

            if let Some(idx) = body_title_idx {
                if idx > 0 {
                    let m = matches.remove(idx);
                    matches.insert(0, m);
                }
            } else {
                let title_matches = matches_fn(&title);
                if let Some(mut title_match) = title_matches.into_iter().next() {
                    title_match.line_number = 0;
                    title_match.heading = Some("Title".to_string());
                    title_match.anchor = Some(basalt_types::SearchAnchor::Title);
                    matches.insert(0, title_match);
                }
            }

            results.push(FileMatch {
                path,
                title,
                leaf_kind: hit.leaf_kind,
                score: hit.score,
                matches,
            });
        }

        if filter_text_toggles && (case_sensitive || whole_word) {
            results.retain(|fm| !fm.matches.is_empty() || !matches_fn(&fm.title).is_empty());
        }

        Ok(Some(results))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn search_regex(
        &self,
        pattern: &str,
        limit: usize,
        searcher: &tantivy::Searcher,
        case_sensitive: bool,
        whole_word: bool,
        body_loader: Option<BodyBatchLoader<'_>>,
    ) -> Result<(Vec<FileMatch>, u64)> {
        self.search_regex_with_context(
            pattern,
            limit,
            searcher,
            case_sensitive,
            whole_word,
            body_loader,
            DEFAULT_CONTEXT_LINES,
            &|| false,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn search_regex_with_context(
        &self,
        pattern: &str,
        limit: usize,
        searcher: &tantivy::Searcher,
        case_sensitive: bool,
        whole_word: bool,
        body_loader: Option<BodyBatchLoader<'_>>,
        context_lines: usize,
        is_superseded: &dyn Fn() -> bool,
    ) -> Result<(Vec<FileMatch>, u64)> {
        if limit == 0 || searcher.num_docs() == 0 {
            return Ok((vec![], 0));
        }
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
        let has_searchable = effective_pattern
            .chars()
            .any(|c| c.is_alphanumeric() || c == '_' || c == '-');
        if !has_searchable {
            return Ok((vec![], 0));
        }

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
        let tag_q = RegexQuery::from_pattern(&query_pattern, self.tag_text_field);
        let (Ok(title_q), Ok(body_q), Ok(tag_q)) = (title_q, body_q, tag_q) else {
            return Ok((vec![], 0));
        };
        let query = BooleanQuery::new(vec![
            (
                Occur::Should,
                Box::new(BoostQuery::new(Box::new(title_q), 3.0)),
            ),
            (Occur::Should, Box::new(body_q)),
            (Occur::Should, Box::new(tag_q)),
        ]);

        let toggle_filter = case_sensitive || whole_word;
        let retrieval_limit = if toggle_filter {
            searcher.num_docs() as usize
        } else {
            limit
        };
        let (top_docs, total_docs) =
            searcher.search(&query, &(TopDocs::with_limit(retrieval_limit), Count))?;
        if is_superseded() {
            return Ok((vec![], 0));
        }

        let matches_fn = |body: &str| {
            let mut matches =
                extract_regex_matches(body, &snippet_re, MAX_MATCHES_PER_FILE, context_lines);
            if whole_word {
                retain_whole_word_highlights(&mut matches);
            }
            matches
        };

        let results = self.build_file_matches(
            searcher,
            top_docs,
            &matches_fn,
            case_sensitive,
            whole_word,
            true,
            None,
            body_loader,
            is_superseded,
        )?;
        let Some(results) = results else {
            return Ok((vec![], 0));
        };
        if toggle_filter {
            let total = results.len() as u64;
            Ok((results.into_iter().take(limit).collect(), total))
        } else {
            Ok((results, total_docs as u64))
        }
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
