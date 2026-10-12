use std::path::Path;

use super::snippets::{extract_file_matches, extract_regex_matches, TermMatcher};
use tantivy::collector::{Count, TopDocs};
use tantivy::directory::MmapDirectory;
use tantivy::query::{
    BooleanQuery, BoostQuery, FuzzyTermQuery, Occur, Query, RegexQuery, TermQuery,
};
use tantivy::schema::{IndexRecordOption, Value};
use tantivy::{doc, Index, IndexWriter, ReloadPolicy, TantivyDocument, Term};

use basalt_types::FileMatch;

use super::schema::build_schema;
use crate::error::SearchError;

type Result<T> = std::result::Result<T, SearchError>;

/// Wraps a tantivy index storing five fields per note: `path`, `title`,
/// `body`, `tags`, and `leaf_kind`. `body` and `leaf_kind` are stored so
/// snippets and result classification come straight from the index — the
/// caller never has to re-read the file to answer a query.
pub struct TantivyIndex {
    index: Index,
    writer: IndexWriter,
    reader: tantivy::IndexReader,
    pub(crate) path_field: tantivy::schema::Field,
    pub(crate) title_field: tantivy::schema::Field,
    pub(crate) body_field: tantivy::schema::Field,
    pub(crate) tags_field: tantivy::schema::Field,
    pub(crate) leaf_kind_field: tantivy::schema::Field,
}

impl TantivyIndex {
    /// Open existing index at `dir` or create a fresh one.
    ///
    /// Implements ADR-035 self-healing segment file corruption handling:
    /// If an index directory is corrupted (e.g. from a power loss or torn write),
    /// the error is caught, the corrupt directory is wiped and cleanly rebuilt.
    pub fn open_or_create(dir: &Path) -> Result<Self> {
        match Self::try_open_or_create(dir) {
            Ok(idx) => Ok(idx),
            Err(e) => {
                eprintln!(
                    "[search] index open failed or corrupted at {}: {e}; wiping and rebuilding cleanly",
                    dir.display()
                );
                let _ = std::fs::remove_dir_all(dir);
                let _ = std::fs::create_dir_all(dir);
                Self::try_open_or_create(dir)
            }
        }
    }

    fn try_open_or_create(dir: &Path) -> Result<Self> {
        std::fs::create_dir_all(dir)?;

        let (schema, path_field, title_field, body_field, tags_field, leaf_kind_field) =
            build_schema();

        let mmap_dir =
            MmapDirectory::open(dir).map_err(|e| SearchError::Io(std::io::Error::other(e)))?;

        let mut index = Index::open_or_create(mmap_dir, schema.clone())?;

        // Schema mismatch detection: if the on-disk schema differs from the current
        // build_schema(), wipe the directory and recreate from scratch.
        let current_schema = index.schema();
        if current_schema != schema {
            eprintln!(
                "[search] index schema mismatch at {}; wiping and rebuilding",
                dir.display()
            );
            std::fs::remove_dir_all(dir)?;
            std::fs::create_dir_all(dir)?;
            index = Index::create_in_dir(dir, schema)?;
        }

        // Tags fields reference "basalt_tag" by name — must be registered on the
        // FINAL index instance (the schema-mismatch path above recreates the
        // Index, which has its own tokenizer manager) before any doc is
        // added/searched. Whitespace-only split, no stemming: tag identity
        // survives (`project/2026` stays one token, `ideas` stays `ideas`) so
        // the `tag:` operator matches what the author wrote.
        if index.tokenizers().get("basalt_tag").is_none() {
            index.tokenizers().register(
                "basalt_tag",
                tantivy::tokenizer::TextAnalyzer::builder(
                    tantivy::tokenizer::SimpleTokenizer::default(),
                )
                .build(),
            );
        }

        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::OnCommitWithDelay)
            .try_into()?;

        let writer = match index.writer(50_000_000) {
            Ok(w) => w,
            Err(e) => {
                let lockfile = dir.join(".tantivy-writer.lock");
                let meta_lock = dir.join(".tantivy-meta.lock");
                if lockfile.exists() || meta_lock.exists() {
                    eprintln!(
                        "[search] clearing stale tantivy lockfile at {}",
                        dir.display()
                    );
                    let _ = std::fs::remove_file(&lockfile);
                    let _ = std::fs::remove_file(&meta_lock);
                    index.writer(50_000_000)?
                } else {
                    return Err(e.into());
                }
            }
        };

        Ok(Self {
            index,
            writer,
            reader,
            path_field,
            title_field,
            body_field,
            tags_field,
            leaf_kind_field,
        })
    }

    /// Add or replace a document. Call after any file save.
    /// `title` is the filename stem. `tags` is space-separated tag tokens.
    ///
    /// `leaf_kind` is the classification of the file ON DISK, produced by
    /// `classify_leaf` in `basalt-vault`. It is a required argument rather
    /// than a default because `body` is the *extracted* text: re-deriving the
    /// kind from it at query time cannot see the frontmatter that decides it
    /// (ADR-044 §2.1 (One classifier, one ordering rule, one place) — content wins over filename).
    pub fn update_document(
        &mut self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        leaf_kind: &basalt_types::LeafKind,
    ) -> Result<()> {
        let path_term = tantivy::Term::from_field_text(self.path_field, path);
        self.writer.delete_term(path_term);

        self.writer.add_document(doc!(
            self.path_field     => path,
            self.title_field    => title,
            self.body_field     => body,
            self.tags_field     => tags,
            self.leaf_kind_field => leaf_kind.as_str(),
        ))?;

        Ok(())
    }

    /// Remove a document by path. Call when a file is deleted.
    pub fn remove_document(&mut self, path: &str) -> Result<()> {
        let path_term = tantivy::Term::from_field_text(self.path_field, path);
        self.writer.delete_term(path_term);
        Ok(())
    }

    /// Every distinct path that has a term in the index's `path` field.
    ///
    /// Lets a caller that knows the complete set of live paths reconcile the
    /// index against it: paths this returns that are not in the live set are
    /// ghosts left by a document deleted while the app was closed, on a boot
    /// path that had no mtime map to consult. Read-only — no commit needed.
    ///
    /// Read from the term dictionary, NOT the document store. The store holds
    /// every field including the whole indexed `body`, and `Searcher::doc`
    /// deserializes all of it — at 25k notes that measured 228 ms against
    /// 68 ms for the dictionary stream (55 ms of which is tantivy's own term
    /// iteration). The dictionary is segment metadata, so no body is ever
    /// decompressed to read a 40-byte path.
    ///
    /// A path whose document was already deleted keeps its term until a
    /// segment merge rewrites the dictionary, so this is a SUPERSET of the
    /// live documents. That is what the caller wants — `remove_document` on
    /// an already-deleted path is a no-op, so the reconciliation stays correct
    /// without paying to filter.
    pub fn indexed_paths(&self) -> Result<Vec<String>> {
        let searcher = self.reader.searcher();
        let mut paths = Vec::new();
        for segment_reader in searcher.segment_readers() {
            let inverted_index = segment_reader
                .inverted_index(self.path_field)
                .map_err(SearchError::from)?;
            let mut stream = inverted_index.terms().stream()?;
            while stream.advance() {
                // The dictionary is keyed by `Term::serialized_value_bytes()`
                // (see `get_term_info`), so for a STRING field the key IS the
                // UTF-8 path — no field id, no type, no length prefix.
                paths.push(String::from_utf8_lossy(stream.key()).into_owned());
            }
        }
        Ok(paths)
    }

    /// Flush pending adds/deletes to the index so they become visible to searchers.
    /// Call once after a batch of `update_document`/`remove_document` calls.
    pub fn commit(&mut self) -> Result<()> {
        self.writer.commit()?;
        self.reader.reload()?;
        Ok(())
    }

    /// Number of non-deleted documents currently visible to the reader.
    /// Returns 0 on a freshly created index.
    pub fn doc_count(&self) -> u64 {
        self.reader.searcher().num_docs()
    }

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
    /// Returns the top `limit` documents with line-level matches built from the
    /// stored `body` field (a cheap in-process mmap read — no filesystem access)
    /// plus the total number of matching documents via tantivy's `Count` collector.
    /// Per-query cost is therefore O(limit), independent of how many files match.
    pub fn search(&self, query_str: &str, limit: usize) -> Result<(Vec<FileMatch>, u64)> {
        self.search_with_options(query_str, limit, basalt_types::SearchOptions::default())
    }

    /// Search with query-time flags (whole-word, case-sensitive, regex).
    /// Default path stays prefix + typo-tolerant + case-insensitive.
    pub fn search_with_options(
        &self,
        query_str: &str,
        limit: usize,
        opts: basalt_types::SearchOptions,
    ) -> Result<(Vec<FileMatch>, u64)> {
        let searcher = self.reader.searcher();

        // Regex mode: one pattern across all text fields, no word splitting.
        if opts.regex {
            return self.search_regex(query_str, limit, &searcher);
        }

        let words: Vec<String> = query_str
            .split_whitespace()
            .map(|w| w.to_lowercase())
            .collect();

        if words.is_empty() {
            return Ok((vec![], 0));
        }

        // `tag:x` words scope to the tags field; everything else keeps the
        // cross-field full-text behavior. Split before building clauses.
        let (tag_words, fulltext): (Vec<&String>, Vec<&String>) =
            words.iter().partition(|w| w.starts_with("tag:"));

        let mut clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();

        for tag_word in &tag_words {
            let Some(tag) = tag_word.strip_prefix("tag:") else {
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
        for word in &fulltext {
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

        if clauses.is_empty() {
            // Only empty `tag:` words — nothing to match.
            return Ok((vec![], 0));
        }

        let query = BooleanQuery::new(clauses);
        // Single pass: collect the top `limit` docs for display AND the exact
        // match count. Counting happens during the same traversal, so `Count`
        // adds ~nothing over a plain TopDocs search.
        let (top_docs, total_docs) =
            searcher.search(&query, &(TopDocs::with_limit(limit), Count))?;
        let total_docs = total_docs as u64;

        // Excerpt matching uses the words WITHOUT the `tag:` prefix — the
        // tag itself is what should highlight in the body snippet.
        let mut terms: Vec<&str> = Vec::new();
        for tag_word in &tag_words {
            terms.push(tag_word.strip_prefix("tag:").unwrap_or(tag_word));
        }
        for w in &fulltext {
            terms.push(w);
        }
        // Build the matcher once for the whole query, then reuse it across
        // every result doc (avoids rebuilding the AhoCorasick automaton per
        // document — ADR-023 §2.5). `case_sensitive` narrows highlights to
        // exact-case matches; the index itself stays lowercased.
        let matcher = TermMatcher::new_case(&terms, opts.case_sensitive);
        const MAX_MATCHES_PER_FILE: usize = 30;
        const CONTEXT_LINES: usize = 4;

        let mut results = Vec::with_capacity(top_docs.len());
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
            // Body is stored in the index for snippet extraction, but is not
            // sent with every result. The selected preview fetches its body
            // on demand through the existing open_file command.
            let body = doc
                .get_first(self.body_field)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let matches = match &matcher {
                Some(m) if !body.is_empty() => {
                    extract_file_matches(&body, m, MAX_MATCHES_PER_FILE, CONTEXT_LINES)
                }
                _ => vec![],
            };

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

        Ok((results, total_docs))
    }

    /// Regex mode: the whole query is one pattern matched against title (3×
    /// boost), body, and tags via tantivy `RegexQuery` per field, OR'd. No
    /// word splitting — `bor+ow` matches the token "borrow" and nothing else.
    ///
    /// Index terms are lowercased by the `en_stem` tokenizer, so the query
    /// pattern is made case-insensitive (`(?i)`) and the stored-body snippet
    /// regex is built with `case_insensitive(true)` — both sides agree.
    /// Invalid patterns (e.g. `[`) return no results rather than an error:
    /// the user keeps typing until the pattern compiles.
    ///
    /// ponytail: regex snippets stay case-insensitive even when the `Aa`
    /// toggle is on — a case-sensitive regex mode would need a post-filter
    /// pass over each matched body; add when a user actually asks.
    pub fn search_regex(
        &self,
        pattern: &str,
        limit: usize,
        searcher: &tantivy::Searcher,
    ) -> Result<(Vec<FileMatch>, u64)> {
        // Snippet-side regex doubles as the validity gate. tantivy's fst
        // automaton rejects a few constructs the `regex` crate accepts; both
        // error paths return empty results.
        let snippet_re = match regex::RegexBuilder::new(pattern)
            .case_insensitive(true)
            .build()
        {
            Ok(re) => re,
            Err(_) => return Ok((vec![], 0)),
        };

        let query_pattern = format!("(?i){pattern}");
        let title_q = RegexQuery::from_pattern(&query_pattern, self.title_field);
        let body_q = RegexQuery::from_pattern(&query_pattern, self.body_field);
        let tags_q = RegexQuery::from_pattern(&query_pattern, self.tags_field);
        let (Ok(title_q), Ok(body_q), Ok(tags_q)) = (title_q, body_q, tags_q) else {
            return Ok((vec![], 0));
        };
        let query = BooleanQuery::new(vec![
            (Occur::Should, Box::new(BoostQuery::new(Box::new(title_q), 3.0))),
            (Occur::Should, Box::new(body_q)),
            (Occur::Should, Box::new(tags_q)),
        ]);

        let (top_docs, total_docs) =
            searcher.search(&query, &(TopDocs::with_limit(limit), Count))?;
        let total_docs = total_docs as u64;

        const MAX_MATCHES_PER_FILE: usize = 30;
        const CONTEXT_LINES: usize = 4;

        let mut results = Vec::with_capacity(top_docs.len());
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
            let body = doc
                .get_first(self.body_field)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let matches = if body.is_empty() {
                vec![]
            } else {
                extract_regex_matches(&body, &snippet_re, MAX_MATCHES_PER_FILE, CONTEXT_LINES)
            };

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

        Ok((results, total_docs))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_open_create_and_index() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/hello.md",
            "hello",
            "Hello World",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, _) = idx.search("hello", 10).unwrap();
        assert!(!results.is_empty(), "expected at least one result");
        assert_eq!(results[0].path, "/vault/hello.md");
    }

    #[test]
    fn test_partial_word_match() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/package.md",
            "package manager",
            "Install packages with cargo",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, _) = idx.search("packag", 10).unwrap();
        assert!(
            !results.is_empty(),
            "partial word 'packag' should match 'package'"
        );
        let (results, _) = idx.search("pack", 10).unwrap();
        assert!(
            !results.is_empty(),
            "partial word 'pack' should match 'package'"
        );
    }

    /// The contract the ghost reconciliation depends on: every indexed path is
    /// reported (a false negative would silently keep a ghost), and removal
    /// makes the path unsearchable. Whether a removed path's term lingers in
    /// the dictionary until a segment merge rewrites it is an implementation
    /// detail of tantivy, so it is NOT asserted — `remove_document` is
    /// idempotent, so a lingering term only costs a redundant delete.
    #[test]
    fn test_indexed_paths_reports_every_indexed_path() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        for path in ["/vault/a.md", "/vault/b.md"] {
            idx.update_document(
                path,
                "title",
                "body text",
                "",
                &basalt_types::LeafKind::Markdown,
            )
            .unwrap();
        }
        idx.commit().unwrap();

        let mut reported = idx.indexed_paths().unwrap();
        reported.sort();
        assert_eq!(
            reported,
            vec!["/vault/a.md".to_string(), "/vault/b.md".to_string()],
            "every indexed path must be reported"
        );

        idx.remove_document("/vault/a.md").unwrap();
        idx.commit().unwrap();
        assert!(
            idx.indexed_paths()
                .unwrap()
                .contains(&"/vault/b.md".to_string()),
            "the live doc must still be reported"
        );
        let (results, _) = idx.search("body", 10).unwrap();
        assert!(
            results.iter().all(|r| r.path != "/vault/a.md"),
            "the removed doc must not answer a query"
        );
    }

    #[test]
    fn test_remove_document() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/a.md",
            "alpha",
            "Alpha note body",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();
        idx.remove_document("/vault/a.md").unwrap();
        idx.commit().unwrap();
        let (results, _) = idx.search("alpha", 10).unwrap();
        assert!(
            results.is_empty(),
            "removed doc should not appear in results"
        );
    }

    /// Three docs sharing tag words in different combinations: the `tag:`
    /// operator must scope to the tags field and AND across words.
    fn indexed_tag_fixture() -> (tempfile::TempDir, TantivyIndex) {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/project.md",
            "project plan",
            "Build the plan",
            "project",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.update_document(
            "/vault/ideas.md",
            "ideas",
            "project ideas here",
            "project ideas",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.update_document(
            "/vault/other.md",
            "other",
            "unrelated note",
            "misc",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();
        (dir, idx)
    }

    #[test]
    fn test_tag_operator_scopes_to_tag_field() {
        let (dir, idx) = indexed_tag_fixture();
        // `tag:project` matches tagged docs even though "project" also appears
        // in ideas.md's BODY — scoping must exclude the plain-text hit.
        let (results, _) = idx.search("tag:project", 10).unwrap();
        let mut paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        // BM25 order is score-based, not insertion — compare as sets.
        paths.sort_unstable();
        assert_eq!(paths, vec!["/vault/ideas.md", "/vault/project.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_requires_tag_not_body() {
        let (dir, idx) = indexed_tag_fixture();
        // ideas.md's body contains "project" but only project.md carries the
        // `ideas` TAG. Looking up tag:ideas must NOT return other.md.
        let (results, _) = idx.search("tag:ideas", 10).unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["/vault/ideas.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_ands_with_fulltext() {
        let (dir, idx) = indexed_tag_fixture();
        let (results, _) = idx.search("tag:project plan", 10).unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["/vault/project.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_multiple_tags_are_and() {
        let (dir, idx) = indexed_tag_fixture();
        let (results, _) = idx.search("tag:project tag:ideas", 10).unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["/vault/ideas.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_prefix_and_case() {
        let (dir, idx) = indexed_tag_fixture();
        let (results, _) = idx.search("TAG:Proj", 10).unwrap();
        let mut paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        paths.sort_unstable();
        assert_eq!(paths, vec!["/vault/ideas.md", "/vault/project.md"]);
        let _ = dir;
    }

    #[test]
    fn test_single_char_query_no_prefix_explosion() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/note1.md",
            "note1",
            "A fast runner and an apple.",
            "a",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.update_document(
            "/vault/note2.md",
            "note2",
            "Another person entirely.",
            "b",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();

        // Single-character word query "a" should match exact "a", not prefix-expand to "another", "apple", "and".
        let (results, _) = idx.search("a", 10).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "/vault/note1.md");
    }

    #[test]
    fn test_segment_corruption_auto_recovery() {
        let dir = tempdir().unwrap();
        {
            let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
            idx.update_document(
                "/vault/initial.md",
                "initial",
                "Initial text",
                "",
                &basalt_types::LeafKind::Markdown,
            )
            .unwrap();
            idx.commit().unwrap();
        }

        // Simulate file corruption: overwrite files in dir with random/garbage bytes.
        for entry in std::fs::read_dir(dir.path()).unwrap().flatten() {
            if entry.file_type().is_ok_and(|ft| ft.is_file()) {
                let _ = std::fs::write(entry.path(), b"GARBAGE_CORRUPTED_BYTES_HERE");
            }
        }

        // Reopening should catch corruption, wipe directory, and create a fresh healthy index.
        let mut recovered_idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        assert_eq!(recovered_idx.doc_count(), 0);

        // Verify index is fully functional after recovery.
        recovered_idx
            .update_document(
                "/vault/new.md",
                "new",
                "Fresh content after recovery",
                "",
                &basalt_types::LeafKind::Markdown,
            )
            .unwrap();
        recovered_idx.commit().unwrap();

        let (results, total) = recovered_idx.search("fresh", 10).unwrap();
        assert_eq!(total, 1);
        assert_eq!(results[0].path, "/vault/new.md");
    }

    #[test]
    fn test_search_reports_leaf_kind() {
        use basalt_types::LeafKind;

        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/drawing.excalidraw",
            "drawing",
            "Architecture diagram with camera node",
            "",
            &LeafKind::Drawing,
        )
        .unwrap();
        idx.update_document(
            "/vault/board.canvas",
            "board",
            "Canvas board with cards and ideas",
            "",
            &LeafKind::Canvas,
        )
        .unwrap();
        idx.update_document(
            "/vault/tasks.md",
            "tasks",
            "---\nkanban-plugin: board\n---\n\n## In Progress\n- [ ] Fix auth bug",
            "",
            &LeafKind::Kanban,
        )
        .unwrap();
        idx.update_document(
            "/vault/standard.md",
            "standard",
            "Plain markdown note with camera review",
            "",
            &LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();

        let (results, _) = idx.search("camera", 10).unwrap();
        assert_eq!(results.len(), 2);
        let drawing_res = results
            .iter()
            .find(|r| r.path.ends_with(".excalidraw"))
            .unwrap();
        assert_eq!(drawing_res.leaf_kind, LeafKind::Drawing);
        let md_res = results
            .iter()
            .find(|r| r.path.ends_with("standard.md"))
            .unwrap();
        assert_eq!(md_res.leaf_kind, LeafKind::Markdown);

        let (kanban_results, _) = idx.search("auth", 10).unwrap();
        assert_eq!(kanban_results.len(), 1);
        assert_eq!(kanban_results[0].leaf_kind, LeafKind::Kanban);

        let (canvas_results, _) = idx.search("ideas", 10).unwrap();
        assert_eq!(canvas_results.len(), 1);
        assert_eq!(canvas_results[0].leaf_kind, LeafKind::Canvas);
    }

    /// The bug this field exists to prevent: a drawing's indexed `body` is its
    /// extracted text elements, with the `excalidraw-plugin` frontmatter
    /// stripped out. Re-deriving the kind from that body yields `markdown`, so
    /// `previewRegistry.get("markdown")` misses and DrawingPreview never
    /// renders. The kind is written at index time and read back verbatim.
    #[test]
    fn stored_leaf_kind_survives_body_that_no_longer_classifies() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        // Body is the text-element extraction: no frontmatter, nothing that
        // `classify_leaf` would read as a drawing.
        idx.update_document(
            "/vault/diagram.excalidraw.md",
            "diagram",
            "Architecture diagram with camera node",
            "",
            &basalt_types::LeafKind::Drawing,
        )
        .unwrap();
        idx.commit().unwrap();

        let (results, _) = idx.search("camera", 10).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].leaf_kind, basalt_types::LeafKind::Drawing);
    }

    #[test]
    fn test_stale_lockfile_auto_recovery() {
        let dir = tempdir().unwrap();
        {
            let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
            idx.update_document(
                "/vault/test.md",
                "test",
                "hello world",
                "",
                &basalt_types::LeafKind::Markdown,
            )
            .unwrap();
            idx.commit().unwrap();
        }

        // Simulate abrupt process exit leaving stale lockfile behind
        std::fs::write(dir.path().join(".tantivy-writer.lock"), b"stale-lock").unwrap();

        // Reopening should auto-clear the lock and retain existing documents
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        assert_eq!(idx.doc_count(), 1);
        let (results, _) = idx.search("hello", 10).unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn test_typo_tolerance_dist_one() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/borrow.md",
            "borrow",
            "The borrow checker enforces ownership rules.",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();

        // "borow" is one edit from "borrow"; 4+ chars → distance 1 applies.
        let (results, total) = idx.search("borow", 10).unwrap();
        assert_eq!(total, 1);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "/vault/borrow.md");
    }

    #[test]
    fn test_whole_word_excludes_prefix_and_stem_matches() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/pack.md",
            "pack",
            "Pack the bags.",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.update_document(
            "/vault/package.md",
            "package",
            "The package arrived.",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();

        let opts = basalt_types::SearchOptions {
            whole_word: true,
            ..Default::default()
        };
        let (results, _) = idx.search_with_options("pack", 10, opts).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "/vault/pack.md");

        // Default mode still prefix-matches both.
        let (results, _) = idx.search("pack", 10).unwrap();
        assert_eq!(results.len(), 2);
    }

    #[test]
    fn test_regex_mode_matches_and_rejects_bad_pattern() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/borrow.md",
            "borrow",
            "The borrow checker enforces rules.",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.update_document(
            "/vault/other.md",
            "other",
            "Nothing relevant here.",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();

        let opts = basalt_types::SearchOptions {
            regex: true,
            ..Default::default()
        };

        // "bor+ow" matches the token "borrow" and nothing else.
        let (results, total) = idx.search_with_options("bor+ow", 10, opts).unwrap();
        assert_eq!(total, 1);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "/vault/borrow.md");
        // Snippets are highlighted by the regex on the stored body.
        assert!(results[0]
            .matches
            .iter()
            .any(|m| !m.highlights.is_empty()));

        // Invalid pattern → empty results, not an error.
        let (bad_results, bad_total) = idx.search_with_options("[", 10, opts).unwrap();
        assert_eq!(bad_total, 0);
        assert!(bad_results.is_empty());
    }
}

