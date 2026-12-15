use std::path::Path;
use std::sync::Mutex;

use super::schema::build_schema;
use crate::error::SearchError;
use tantivy::directory::MmapDirectory;
use tantivy::{Index, IndexWriter, ReloadPolicy, TantivyError};

type Result<T, E = SearchError> = std::result::Result<T, E>;

/// Wraps a tantivy index storing `path`, `title`, `body`, `tag_path`,
/// `tag_leaf`, and `leaf_kind` per note. `body` and `leaf_kind` are stored so
/// snippets and result classification come straight from the index — the
/// caller never has to re-read the file to answer a query.
pub struct TantivyIndex {
    index: Index,
    /// Behind a mutex so `commit` (which needs `&mut IndexWriter`) can run
    /// from the `&self` query path: `SearchState` flushes pending writes
    /// itself before searching (ADR-0140 §13), and the caller's session
    /// lock may be a read lock at that point. The mutex also serializes
    /// delete+add pairs against a concurrent commit.
    writer: Mutex<IndexWriter>,
    reader: tantivy::IndexReader,
    pub(crate) path_field: tantivy::schema::Field,
    pub(crate) title_field: tantivy::schema::Field,
    pub(crate) body_field: tantivy::schema::Field,
    pub(crate) tag_path_field: tantivy::schema::Field,
    pub(crate) tag_leaf_field: tantivy::schema::Field,
    pub(crate) tag_text_field: tantivy::schema::Field,
    pub(crate) leaf_kind_field: tantivy::schema::Field,
    pub(crate) has_task_field: tantivy::schema::Field,
}

impl TantivyIndex {
    /// Open existing index at `dir` or create a fresh one.
    ///
    /// ADR-006 self-healing is limited to verified segment corruption: only a
    /// `DataCorruption` from tantivy rebuilds the directory. Lock failures and
    /// other open errors are returned to the caller with the index untouched,
    /// so a second instance cannot erase an index held by the first.
    pub fn open_or_create(dir: &Path) -> Result<Self> {
        match Self::try_open_or_create(dir) {
            Ok(idx) => Ok(idx),
            Err(SearchError::Tantivy(TantivyError::DataCorruption(cause))) => {
                eprintln!(
                    "[search] verified index corruption at {}: {cause:?}; rebuilding cleanly",
                    dir.display()
                );
                std::fs::remove_dir_all(dir)?;
                std::fs::create_dir_all(dir)?;
                Self::try_open_or_create(dir)
            }
            Err(error) => Err(error),
        }
    }

    fn try_open_or_create(dir: &Path) -> Result<Self> {
        std::fs::create_dir_all(dir)?;

        let fields = build_schema();
        let schema = fields.schema.clone();

        let mmap_dir =
            MmapDirectory::open(dir).map_err(|e| SearchError::Io(std::io::Error::other(e)))?;

        let mut index = if Index::exists(&mmap_dir).map_err(TantivyError::from)? {
            Index::open(mmap_dir)?
        } else {
            Index::create_in_dir(dir, schema.clone())?
        };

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

        // `tag_text` is tokenized by name; register the analyzer on the final
        // index instance (the mismatch path above recreates the Index, which
        // has its own tokenizer manager).
        if index.tokenizers().get("basalt_tag").is_none() {
            index.tokenizers().register(
                "basalt_tag",
                tantivy::tokenizer::TextAnalyzer::builder(
                    tantivy::tokenizer::SimpleTokenizer::default(),
                )
                .filter(tantivy::tokenizer::LowerCaser)
                .build(),
            );
        }

        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::OnCommitWithDelay)
            .try_into()?;

        // Memory budget for the in-memory segment indexing buffer (15 MB).
        // Tantivy flushes segments to disk once this buffer fills.
        const INDEX_WRITER_BUFFER_BYTES: usize = 15_000_000;
        let writer = index.writer(INDEX_WRITER_BUFFER_BYTES)?;

        Ok(Self {
            index,
            writer: Mutex::new(writer),
            reader,
            path_field: fields.path,
            title_field: fields.title,
            body_field: fields.body,
            tag_path_field: fields.tag_path,
            tag_leaf_field: fields.tag_leaf,
            tag_text_field: fields.tag_text,
            leaf_kind_field: fields.leaf_kind,
            has_task_field: fields.has_task,
        })
    }

    /// Add or replace a document using its canonical vault-relative path. Call after any file save.
    /// `title` is the filename stem. `tags` is space-separated tag tokens.
    ///
    /// `leaf_kind` is the classification of the file ON DISK, produced by
    /// `classify_document` in `basalt-vault`. `None` means no document surface. It is a required argument rather
    /// than a default because `body` is the *extracted* text: re-deriving the
    /// kind from it at query time cannot see the frontmatter that decides it
    /// (ADR-044 §2.1 (One classifier, one ordering rule, one place) — content wins over filename).
    pub fn update_document(
        &self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        leaf_kind: Option<basalt_types::DocumentKind>,
    ) -> Result<()> {
        let mut document = tantivy::TantivyDocument::new();
        document.add_text(self.path_field, path);
        document.add_text(self.title_field, title);
        document.add_text(self.body_field, body);
        document.add_text(self.leaf_kind_field, leaf_kind.map_or("", |k| k.as_str()));
        document.add_text(self.tag_text_field, tags);
        document.add_text(
            self.has_task_field,
            if body_has_task(body) { "1" } else { "0" },
        );
        // One term per ancestor path plus the tag itself makes subtree lookup
        // an exact term and descendant lookup a `a/b/` prefix (ADR-109). A
        // token that cannot be a tag is skipped, matching the scanner's rules.
        for raw in tags.split_whitespace() {
            let Ok(key) = basalt_types::TagKey::parse(raw) else {
                continue;
            };
            for ancestor in key.ancestors() {
                document.add_text(self.tag_path_field, ancestor);
            }
            document.add_text(self.tag_path_field, key.as_str());
            document.add_text(self.tag_leaf_field, key.last_segment());
        }
        let writer = self.writer();
        let path_term = tantivy::Term::from_field_text(self.path_field, path);
        writer.delete_term(path_term);
        writer.add_document(document)?;

        Ok(())
    }

    fn writer(&self) -> std::sync::MutexGuard<'_, IndexWriter> {
        self.writer.lock().expect("tantivy writer lock poisoned")
    }

    /// Remove a document by its canonical vault-relative path. Call when a file is deleted.
    pub fn remove_document(&self, path: &str) -> Result<()> {
        let path_term = tantivy::Term::from_field_text(self.path_field, path);
        self.writer().delete_term(path_term);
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
    /// Takes `&self` (writer behind a mutex) so the query path can flush
    /// pending writes before searching without a write upgrade on the
    /// caller's lock (ADR-0140 §13).
    pub fn commit(&self) -> Result<()> {
        let mut writer = self.writer();
        writer.commit()?;
        drop(writer);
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
        use tantivy::collector::TopDocs;
        use tantivy::query::{BooleanQuery, FuzzyTermQuery, Occur, Query};
        use tantivy::schema::Value;
        use tantivy::{TantivyDocument, Term};

        let searcher = self.reader.searcher();
        let mut candidates = HashSet::new();
        const MAX_CANDIDATES: usize = 50;

        for term in terms {
            if candidates.len() >= MAX_CANDIDATES {
                break;
            }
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
                for &field in &[self.title_field, self.body_field, self.tag_text_field] {
                    let term_obj = Term::from_field_text(field, &lowered);
                    field_clauses.push((
                        Occur::Should,
                        Box::new(FuzzyTermQuery::new_prefix(term_obj, 0, true)),
                    ));
                }
                word_clauses.push((Occur::Must, Box::new(BooleanQuery::new(field_clauses))));
            }

            let query = BooleanQuery::new(word_clauses);
            let needed = MAX_CANDIDATES.saturating_sub(candidates.len());
            let top_docs = searcher.search(&query, &TopDocs::with_limit(needed))?;
            for (_score, doc_address) in top_docs {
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

fn body_has_task(body: &str) -> bool {
    body.lines().any(|line| {
        let trimmed = line.trim_start();
        let rest = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
            .or_else(|| trimmed.strip_prefix("+ "))
            .or_else(|| {
                let digits = trimmed.bytes().take_while(u8::is_ascii_digit).count();
                let after = trimmed.get(digits..)?;
                (digits > 0)
                    .then(|| {
                        after
                            .strip_prefix(". ")
                            .or_else(|| after.strip_prefix(") "))
                    })
                    .flatten()
            });
        rest.is_some_and(|value| {
            value.starts_with("[ ]") || value.starts_with("[x]") || value.starts_with("[X]")
        })
    })
}

mod search;
