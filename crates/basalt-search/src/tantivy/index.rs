use std::path::Path;

use super::schema::build_schema;
use crate::error::SearchError;
use tantivy::directory::MmapDirectory;
use tantivy::{doc, Index, IndexWriter, ReloadPolicy};

type Result<T, E = SearchError> = std::result::Result<T, E>;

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

        // Full-text analyzer: CamelCase decomposition + Lowercase + English stemmer
        if index.tokenizers().get("basalt_text").is_none() {
            index.tokenizers().register(
                "basalt_text",
                tantivy::tokenizer::TextAnalyzer::builder(
                    tantivy::tokenizer::SimpleTokenizer::default(),
                )
                .filter(super::CamelCaseFilter)
                .filter(tantivy::tokenizer::LowerCaser)
                .filter(tantivy::tokenizer::Stemmer::new(tantivy::tokenizer::Language::English))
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

    /// Add or replace a document using its canonical vault-relative path. Call after any file save.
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

    /// Remove a document by its canonical vault-relative path. Call when a file is deleted.
    pub fn remove_document(&mut self, path: &str) -> Result<()> {
        let path_term = tantivy::Term::from_field_text(self.path_field, path);
        self.writer.delete_term(path_term);
        Ok(())
    }

    /// Every distinct canonical vault-relative path that has a term in the index's `path` field.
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
    /// Find candidate canonical vault-relative document paths containing all words in any of
    /// the query terms, using Tantivy's indexed text fields.
    pub fn candidate_paths_for_terms(&self, terms: &[String]) -> Result<Vec<String>> {
        use std::collections::HashSet;
        use tantivy::collector::DocSetCollector;
        use tantivy::query::{BooleanQuery, FuzzyTermQuery, Occur, Query};
        use tantivy::schema::Value;
        use tantivy::{TantivyDocument, Term};

        let searcher = self.reader.searcher();
        let mut candidates = HashSet::new();

        for term in terms {
            let words: Vec<&str> = term
                .split(|c: char| !c.is_alphanumeric() && c != '_' && c != '-')
                .filter(|w| !w.is_empty())
                .collect();
            if words.is_empty() {
                continue;
            }

            let mut word_clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();
            for word in words {
                let lowered = word.to_lowercase();
                let mut field_clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();
                for &field in &[self.title_field, self.body_field, self.tags_field] {
                    let term_obj = Term::from_field_text(field, &lowered);
                    field_clauses.push((
                        Occur::Should,
                        Box::new(FuzzyTermQuery::new_prefix(term_obj, 0, true)),
                    ));
                }
                word_clauses.push((Occur::Must, Box::new(BooleanQuery::new(field_clauses))));
            }

            let query = BooleanQuery::new(word_clauses);
            let doc_set = searcher.search(&query, &DocSetCollector)?;
            for doc_address in doc_set {
                let doc: TantivyDocument = searcher.doc(doc_address)?;
                if let Some(path_val) = doc.get_first(self.path_field).and_then(|v| v.as_str()) {
                    candidates.insert(path_val.to_string());
                }
            }
        }

        let mut list: Vec<String> = candidates.into_iter().collect();
        list.sort_unstable();
        Ok(list)
    }
}

mod search;
