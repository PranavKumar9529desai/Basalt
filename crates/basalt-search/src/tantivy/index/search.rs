use super::super::query::ParsedQuery;
use super::super::snippets::{
    extract_file_matches, extract_regex_matches, retain_whole_word_highlights, TermMatcher,
};
use super::{BodyBatchLoader, Result, TantivyIndex};
use basalt_types::{FileMatch, LineMatch};
use std::collections::HashMap;
use tantivy::collector::{Count, TopDocs};
use tantivy::query::{BooleanQuery, BoostQuery, Occur, RegexQuery};
use tantivy::schema::Value;
use tantivy::TantivyDocument;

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
        self.search_with_options_loader(query_str, limit, opts, None)
    }

    /// Builder + query path with an external body resolver for documents whose
    /// body was not stored in Tantivy (raw Markdown notes).
    pub fn search_with_options_loader(
        &self,
        query_str: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
        body_loader: Option<BodyBatchLoader<'_>>,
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
                body_loader,
            );
        }

        // The parsed expression keeps lowered and raw forms: the lowered form
        // drives the index queries (the tokenizer lowercases at index time);
        // the raw form drives case-sensitive snippet matching so the `Aa`
        // toggle filters on what the user actually typed.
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

        let Some(query) =
            crate::tantivy::scoring::build_search_query(fields, &parsed, &opts, |w| {
                self.stem_word(w)
            })
        else {
            return Ok((vec![], 0));
        };
        // Only line/block/section/task clauses need the stored body re-read.
        // Tag patterns and leaf-kind filters are index-exact, so they keep
        // `limit` retrieval and the Count collector's total.
        // ponytail: exact counts read every broad candidate; add unit-level
        // postings if 25k-vault measurements warrant it.
        let needs_body_scan = parsed.has_body_scopes();
        let retrieval_limit = if needs_body_scan {
            searcher.num_docs() as usize
        } else {
            limit
        };
        let (top_docs, total_docs) =
            searcher.search(&query, &(TopDocs::with_limit(retrieval_limit), Count))?;

        // Tag operands never reach the term list, so snippet matching uses the
        // words the user typed; `raw_terms` keeps their casing for the `Aa`
        // toggle while `terms` stays lowered for the default matcher.
        let mut terms: Vec<&str> = Vec::new();
        let mut raw_terms: Vec<&str> = Vec::new();
        for (lowered, raw) in &parsed.terms {
            terms.push(lowered.as_str());
            raw_terms.push(raw.as_str());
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
            parsed.has_positive_terms(),
            if needs_body_scan {
                Some(&body_filter as &dyn Fn(&str) -> bool)
            } else {
                None
            },
            body_loader,
        )?;

        if needs_body_scan {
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
    #[allow(clippy::too_many_arguments)]
    fn build_file_matches<F>(
        &self,
        searcher: &tantivy::Searcher,
        top_docs: Vec<(tantivy::Score, tantivy::DocAddress)>,
        matches_fn: F,
        case_sensitive: bool,
        whole_word: bool,
        filter_text_toggles: bool,
        body_filter: Option<&dyn Fn(&str) -> bool>,
        body_loader: Option<BodyBatchLoader<'_>>,
    ) -> Result<Vec<FileMatch>>
    where
        F: Fn(&str) -> Vec<LineMatch>,
    {
        struct Candidate {
            score: tantivy::Score,
            path: String,
            title: String,
            leaf_kind: Option<basalt_types::DocumentKind>,
            stored_body: Option<String>,
        }

        let mut candidates = Vec::with_capacity(top_docs.len());
        let mut missing_paths: Vec<String> = Vec::new();
        for (score, doc_address) in top_docs {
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
            // Read the kind stored at index time. Re-classifying here would
            // use the extracted body, not the file, and miss the frontmatter
            // that marks a `.excalidraw.md` note as a drawing.
            let leaf_kind = doc
                .get_first(self.leaf_kind_field)
                .and_then(|v| v.as_str())
                .and_then(basalt_types::DocumentKind::from_wire);
            let stored_body = doc
                .get_first(self.stored_body_field)
                .and_then(|v| v.as_str())
                .map(str::to_string);
            if stored_body.is_none() && !missing_paths.contains(&path) {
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

        // Resolve every un-stored Markdown body in one batch (the host loads
        // cache misses in parallel via Rayon).
        let mut loaded: HashMap<String, Option<String>> = if missing_paths.is_empty() {
            HashMap::new()
        } else if let Some(loader) = body_loader {
            loader(&missing_paths)
        } else {
            HashMap::new()
        };

        let mut results = Vec::with_capacity(candidates.len());
        for hit in candidates {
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

            // Check if the body already contains a match corresponding to the note title.
            // If present, promote it to index 0 with its genuine line number and highlights.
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
                // When the title is not in the body (e.g. drawings, canvases, or title-only notes),
                // prepend a title match entry if the title matches query terms.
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
        body_loader: Option<BodyBatchLoader<'_>>,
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
            body_loader,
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
