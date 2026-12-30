use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use super::schema::build_schema;
use crate::error::SearchError;
use tantivy::directory::MmapDirectory;
use tantivy::indexer::{LogMergePolicy, NoMergePolicy};
use tantivy::{Index, IndexWriter, ReloadPolicy, TantivyError};

type Result<T, E = SearchError> = std::result::Result<T, E>;

/// Bulk ingest arena budget: 64 MB across the writer threads (each writer
/// thread needs Tantivy's 15 MB minimum arena). Normal small writes reuse the
/// same writer; the policy switch is what bulk mode changes.
const INDEX_WRITER_BUFFER_BYTES: usize = 64_000_000;
const MIN_WRITER_BYTES_PER_THREAD: usize = 15_000_000;
const MAX_TANTIVY_WRITER_THREADS: usize = 8;

/// Wraps a tantivy index storing `path`, `title`, indexed `body`, extracted
/// `stored_body` (non-Markdown only), `tag_path`, `tag_leaf`, `tag_text`,
/// `leaf_kind`, and `has_task` per note.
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
    pub(crate) stored_body_field: tantivy::schema::Field,
    pub(crate) tag_path_field: tantivy::schema::Field,
    pub(crate) tag_leaf_field: tantivy::schema::Field,
    pub(crate) tag_text_field: tantivy::schema::Field,
    pub(crate) leaf_kind_field: tantivy::schema::Field,
    pub(crate) has_task_field: tantivy::schema::Field,
    bulk_ingest: AtomicBool,
    skip_delete_term: AtomicBool,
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

        // Manual reload removes the background meta-watcher thread; commits
        // reload explicitly in `commit()` / `finish_bulk_ingest()`.
        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::Manual)
            .try_into()?;

        // Coordinate writer threads with the host Rayon pool, capped by the
        // 64 MB arena budget / Tantivy's per-thread minimum and Tantivy's
        // 8-thread ceiling.
        let ideal_threads = basalt_vault::indexer::indexing_parallelism()
            .min(MAX_TANTIVY_WRITER_THREADS)
            .clamp(1, INDEX_WRITER_BUFFER_BYTES / MIN_WRITER_BYTES_PER_THREAD);
        let writer = index.writer_with_num_threads(ideal_threads, INDEX_WRITER_BUFFER_BYTES)?;

        Ok(Self {
            index,
            writer: Mutex::new(writer),
            reader,
            path_field: fields.path,
            title_field: fields.title,
            body_field: fields.body,
            stored_body_field: fields.stored_body,
            tag_path_field: fields.tag_path,
            tag_leaf_field: fields.tag_leaf,
            tag_text_field: fields.tag_text,
            leaf_kind_field: fields.leaf_kind,
            has_task_field: fields.has_task,
            bulk_ingest: AtomicBool::new(false),
            skip_delete_term: AtomicBool::new(false),
        })
    }

    /// Enter bulk ingestion mode: disable segment merges until the single
    /// final commit, and skip redundant `delete_term` calls while ingesting
    /// into an empty index.
    pub fn begin_bulk_ingest(&self) {
        {
            let writer = self.writer();
            writer.set_merge_policy(Box::new(NoMergePolicy));
        }
        let fresh = self.reader.searcher().num_docs() == 0;
        self.skip_delete_term.store(fresh, Ordering::Release);
        self.bulk_ingest.store(true, Ordering::Release);
    }

    /// Commit once, restore `LogMergePolicy`, and reload the manual reader.
    /// Always restores `LogMergePolicy` and clears bulk-ingest flags even if
    /// `commit()` fails, so the writer never stays stuck in `NoMergePolicy`.
    pub fn finish_bulk_ingest(&self) -> Result<()> {
        let commit_result = {
            let mut writer = self.writer();
            let result = writer.commit();
            writer.set_merge_policy(Box::new(LogMergePolicy::default()));
            result
        };
        self.skip_delete_term.store(false, Ordering::Release);
        self.bulk_ingest.store(false, Ordering::Release);
        commit_result?;
        self.reader.reload()?;
        Ok(())
    }

    /// Restore normal writer policy without committing (cancelled ingest).
    pub fn abort_bulk_ingest(&self) {
        {
            let writer = self.writer();
            writer.set_merge_policy(Box::new(LogMergePolicy::default()));
        }
        self.skip_delete_term.store(false, Ordering::Release);
        self.bulk_ingest.store(false, Ordering::Release);
    }

    pub fn is_bulk_ingest(&self) -> bool {
        self.bulk_ingest.load(Ordering::Acquire)
    }

    /// Add or replace a document using its canonical vault-relative path. Call after any file save.
    /// `title` is the filename stem. `tags` is space-separated tag tokens.
    ///
    /// Kept as the self-contained writer for tests/benches: it stores the
    /// indexed body too so a bare `TantivyIndex` can answer snippets without a
    /// vault body loader. Production ingestion uses [`Self::update_document_prepared`].
    pub fn update_document(
        &self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        leaf_kind: Option<basalt_types::DocumentKind>,
    ) -> Result<()> {
        self.update_document_prepared(
            path,
            title,
            body,
            tags,
            leaf_kind,
            Some(body_has_task(body)),
            true,
        )
    }

    /// Production update with explicit parsed `has_task` and body-storage
    /// policy. `store_body` is false for raw Markdown (snippets are resolved
    /// from the vault body cache / disk) and true for extracted non-Markdown
    /// text (PDF/Office/Canvas/Drawing/structured notes).
    ///
    /// Always issues `delete_term` before adding so live saves and watcher
    /// updates arriving during a cold bulk ingest never leave duplicate
    /// documents behind.
    #[allow(clippy::too_many_arguments)]
    pub fn update_document_prepared(
        &self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        leaf_kind: Option<basalt_types::DocumentKind>,
        has_task: Option<bool>,
        store_body: bool,
    ) -> Result<()> {
        self.write_document_prepared(path, title, body, tags, leaf_kind, has_task, store_body, false)
    }

    /// Bulk-ingest variant of [`Self::update_document_prepared`]: skips the
    /// redundant `delete_term` while ingesting into a fresh empty index with
    /// no concurrent live mutations.
    #[allow(clippy::too_many_arguments)]
    pub fn bulk_insert_document_prepared(
        &self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        leaf_kind: Option<basalt_types::DocumentKind>,
        has_task: Option<bool>,
        store_body: bool,
    ) -> Result<()> {
        self.write_document_prepared(path, title, body, tags, leaf_kind, has_task, store_body, true)
    }

    #[allow(clippy::too_many_arguments)]
    fn write_document_prepared(
        &self,
        path: &str,
        title: &str,
        body: &str,
        tags: &str,
        leaf_kind: Option<basalt_types::DocumentKind>,
        has_task: Option<bool>,
        store_body: bool,
        allow_skip_delete: bool,
    ) -> Result<()> {
        let mut document = tantivy::TantivyDocument::new();
        document.add_text(self.path_field, path);
        document.add_text(self.title_field, title);
        document.add_text(self.body_field, body);
        if store_body {
            document.add_text(self.stored_body_field, body);
        }
        document.add_text(self.leaf_kind_field, leaf_kind.map_or("", |k| k.as_str()));
        document.add_text(self.tag_text_field, tags);
        let has_task = has_task.unwrap_or_else(|| body_has_task_guarded(body));
        if has_task {
            document.add_text(self.has_task_field, "1");
        }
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
        let skip_delete = if allow_skip_delete {
            self.skip_delete_term.load(Ordering::Acquire)
        } else {
            self.skip_delete_term.store(false, Ordering::Release);
            false
        };
        if !skip_delete {
            let path_term = tantivy::Term::from_field_text(self.path_field, path);
            writer.delete_term(path_term);
        }
        writer.add_document(document)?;

        Ok(())
    }

    fn writer(&self) -> std::sync::MutexGuard<'_, IndexWriter> {
        self.writer.lock().expect("tantivy writer lock poisoned")
    }

    /// Remove a document by its canonical vault-relative path. Call when a file is deleted.
    pub fn remove_document(&self, path: &str) -> Result<()> {
        let writer = self.writer();
        self.skip_delete_term.store(false, Ordering::Release);
        let path_term = tantivy::Term::from_field_text(self.path_field, path);
        writer.delete_term(path_term);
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
    /// every stored field, and `Searcher::doc` deserializes all of it — at 25k
    /// notes that measured 228 ms against 68 ms for the dictionary stream
    /// (55 ms of which is tantivy's own term iteration). The dictionary is
    /// segment metadata, so no body is ever decompressed to read a 40-byte path.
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
        // Bulk ingest commits exactly once in `finish_bulk_ingest`; a query
        // flush arriving mid-feed must not split the batch into extra segments.
        if self.bulk_ingest.load(Ordering::Acquire) {
            return Ok(());
        }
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
        use tantivy::Term;

        let searcher = self.reader.searcher();
        // Resolve each segment's FAST `path` column once; no document-store
        // decompression is needed for candidate paths.
        let path_columns: Vec<_> = searcher
            .segment_readers()
            .iter()
            .map(|segment| segment.fast_fields().str("path").map_err(SearchError::from))
            .collect::<Result<Vec<_>>>()?;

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
                if let Some(col) = &path_columns[doc_address.segment_ord as usize] {
                    if let Some(ord) = col.term_ords(doc_address.doc_id).next() {
                        let mut path = String::new();
                        if col.ord_to_str(ord, &mut path).ok() == Some(true) {
                            candidates.insert(path);
                        }
                    }
                }
            }
        }

        let mut list: Vec<String> = candidates.into_iter().collect();
        list.sort_unstable();
        Ok(list)
    }
}

fn body_has_task_guarded(body: &str) -> bool {
    if !body.contains('[') {
        return false;
    }
    body_has_task(body)
}

fn body_has_task(body: &str) -> bool {
    let mut fence: Option<u8> = None;
    body.lines().any(|line| {
        let trimmed = line.trim_start();
        if let Some(marker) = fence {
            if trimmed.bytes().take_while(|&b| b == marker).count() >= 3 {
                fence = None;
            }
            return false;
        }
        if let Some(&first) = trimmed.as_bytes().first() {
            if (first == b'`' || first == b'~')
                && trimmed.bytes().take_while(|&b| b == first).count() >= 3
            {
                fence = Some(first);
                return false;
            }
        }
        basalt_parser::recognize_task_line(line).is_some()
    })
}

/// Body loader callback used by search result construction: given the paths
/// whose bodies were not stored in Tantivy, return path → body.
pub type BodyBatchLoader<'a> = &'a (dyn Fn(&[String]) -> HashMap<String, Option<String>> + Sync);

mod search;
