use std::sync::atomic::{AtomicBool, Ordering};

use parking_lot::RwLock;
use tantivy::indexer::{LogMergePolicy, NoMergePolicy};
use tantivy::{Index, IndexWriter, TantivyDocument};

use crate::error::SearchError;

type Result<T, E = SearchError> = std::result::Result<T, E>;

const MIN_WRITER_BYTES_PER_THREAD: usize = 15_000_000;
const STEADY_WRITER_THREADS: usize = 1;
const STEADY_WRITER_BUFFER_BYTES: usize = MIN_WRITER_BYTES_PER_THREAD;
const MAX_TANTIVY_WRITER_THREADS: usize = 8;

fn open_steady(index: &Index) -> Result<IndexWriter> {
    let writer: IndexWriter =
        index.writer_with_num_threads(STEADY_WRITER_THREADS, STEADY_WRITER_BUFFER_BYTES)?;
    writer.set_merge_policy(Box::new(LogMergePolicy::default()));
    Ok(writer)
}

fn open_bulk(index: &Index) -> Result<IndexWriter> {
    let threads =
        basalt_vault::indexer::indexing_parallelism().clamp(1, MAX_TANTIVY_WRITER_THREADS);
    let budget = threads * MIN_WRITER_BYTES_PER_THREAD;
    let writer: IndexWriter = index.writer_with_num_threads(threads, budget)?;
    writer.set_merge_policy(Box::new(NoMergePolicy));
    Ok(writer)
}

/// A Tantivy writer slot shared by concurrent bulk feeds and live mutations.
/// Reads admit parallel `add_document` calls; exclusive operations serialize
/// commits and bulk/steady writer transitions.
pub(super) struct WriterSlot {
    index: Index,
    writer: RwLock<Option<IndexWriter>>,
    bulk_ingest: AtomicBool,
    skip_delete_term: AtomicBool,
    live_mutation: AtomicBool,
}

impl WriterSlot {
    pub(super) fn new(index: &Index) -> Result<Self> {
        let writer = open_steady(index)?;
        Ok(Self {
            index: index.clone(),
            writer: RwLock::new(Some(writer)),
            bulk_ingest: AtomicBool::new(false),
            skip_delete_term: AtomicBool::new(false),
            live_mutation: AtomicBool::new(false),
        })
    }

    pub(super) fn is_bulk_ingest(&self) -> bool {
        self.bulk_ingest.load(Ordering::Acquire)
    }

    fn ensure_writer<'a>(&self, slot: &'a mut Option<IndexWriter>) -> Result<&'a IndexWriter> {
        if slot.is_none() {
            let writer = if self.bulk_ingest.load(Ordering::Acquire) {
                open_bulk(&self.index)?
            } else {
                open_steady(&self.index)?
            };
            *slot = Some(writer);
        }
        Ok(slot.as_ref().expect("writer initialized above"))
    }

    pub(super) fn with_read_writer<T>(
        &self,
        action: impl FnOnce(&IndexWriter) -> Result<T>,
    ) -> Result<T> {
        {
            let guard = self.writer.read();
            if let Some(writer) = guard.as_ref() {
                return action(writer);
            }
        }
        let mut guard = self.writer.write();
        let writer = self.ensure_writer(&mut guard)?;
        action(writer)
    }

    fn with_write_writer<T>(&self, action: impl FnOnce(&IndexWriter) -> Result<T>) -> Result<T> {
        let mut guard = self.writer.write();
        let writer = self.ensure_writer(&mut guard)?;
        action(writer)
    }

    pub(super) fn add_bulk_document(
        &self,
        delete_term: tantivy::Term,
        document: TantivyDocument,
    ) -> Result<()> {
        self.with_read_writer(|writer| {
            if !self.skip_delete_term.load(Ordering::Acquire) {
                writer.delete_term(delete_term);
            }
            writer.add_document(document)?;
            Ok(())
        })
    }

    pub(super) fn upsert_live_document(
        &self,
        delete_term: tantivy::Term,
        document: TantivyDocument,
    ) -> Result<()> {
        self.with_write_writer(|writer| {
            self.skip_delete_term.store(false, Ordering::Release);
            self.live_mutation.store(true, Ordering::Release);
            writer.delete_term(delete_term);
            writer.add_document(document)?;
            Ok(())
        })
    }

    pub(super) fn remove_document(&self, delete_term: tantivy::Term) -> Result<()> {
        self.with_write_writer(|writer| {
            self.skip_delete_term.store(false, Ordering::Release);
            self.live_mutation.store(true, Ordering::Release);
            writer.delete_term(delete_term);
            Ok(())
        })
    }

    pub(super) fn commit_if_not_bulk(&self) -> Result<bool> {
        let mut guard = self.writer.write();
        if self.bulk_ingest.load(Ordering::Acquire) {
            return Ok(false);
        }
        let Some(writer) = guard.as_mut() else {
            return Ok(false);
        };
        writer.commit()?;
        Ok(true)
    }

    pub(super) fn begin_bulk(&self, fresh_index: bool) -> Result<()> {
        let mut guard = self.writer.write();
        if self.bulk_ingest.load(Ordering::Acquire) {
            return Ok(());
        }
        if let Some(mut previous) = guard.take() {
            if let Err(error) = previous.commit() {
                eprintln!("[search] pre-bulk commit failed: {error}");
            }
            if let Err(error) = previous.wait_merging_threads() {
                eprintln!("[search] pre-bulk writer shutdown failed: {error}");
            }
        }
        let bulk_writer = match open_bulk(&self.index) {
            Ok(writer) => writer,
            Err(error) => {
                self.skip_delete_term.store(false, Ordering::Release);
                self.live_mutation.store(false, Ordering::Release);
                if let Ok(steady) = open_steady(&self.index) {
                    *guard = Some(steady);
                }
                return Err(error);
            }
        };
        *guard = Some(bulk_writer);
        self.skip_delete_term.store(fresh_index, Ordering::Release);
        self.live_mutation.store(false, Ordering::Release);
        self.bulk_ingest.store(true, Ordering::Release);
        Ok(())
    }

    pub(super) fn finish_bulk(&self) -> Result<()> {
        let mut guard = self.writer.write();
        let previous = guard.take();
        self.skip_delete_term.store(false, Ordering::Release);
        self.live_mutation.store(false, Ordering::Release);
        self.bulk_ingest.store(false, Ordering::Release);
        let mut result: Result<()> = Ok(());
        if let Some(mut previous) = previous {
            if let Err(error) = previous.commit() {
                result = Err(error.into());
            }
            drop(previous);
        }
        self.restore_steady(&mut guard, result)
    }

    pub(super) fn abort_bulk(&self) -> Result<()> {
        let mut guard = self.writer.write();
        let previous = guard.take();
        let preserve_live = self.live_mutation.swap(false, Ordering::AcqRel);
        self.skip_delete_term.store(false, Ordering::Release);
        self.bulk_ingest.store(false, Ordering::Release);
        let mut result: Result<()> = Ok(());
        if let Some(mut previous) = previous {
            if preserve_live {
                if let Err(error) = previous.commit() {
                    result = Err(error.into());
                }
            }
            drop(previous);
        }
        self.restore_steady(&mut guard, result)
    }

    fn restore_steady(&self, slot: &mut Option<IndexWriter>, mut result: Result<()>) -> Result<()> {
        match open_steady(&self.index) {
            Ok(writer) => *slot = Some(writer),
            Err(error) => {
                if let Err(commit_error) = &result {
                    eprintln!(
                        "[search] restore steady writer failed: {error} (prior: {commit_error})"
                    );
                }
                if result.is_ok() {
                    result = Err(error);
                }
            }
        }
        result
    }
}
