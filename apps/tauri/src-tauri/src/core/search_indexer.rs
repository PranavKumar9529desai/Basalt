use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use basalt_vault::{prepare_note_batch, PreparedNote};

use crate::app_state::AppState;
use crate::core::indexing::index_batch_size;

const COMMIT_INTERVAL_DOCS: usize = 2500;
const YIELD_SLEEP_MS: u64 = 5;

#[derive(Serialize, Clone, Debug)]
pub struct IndexingProgressPayload {
    pub total: usize,
    pub indexed: usize,
    pub percentage: f64,
    pub phase: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct IndexingCompletePayload {
    pub total: usize,
    pub duration_ms: u64,
}

/// Spawns a background thread to batch-index stale or unindexed documents into Tantivy.
///
/// Key design properties:
/// 1. Completely detached from boot/command paths — startup returns in <100ms.
/// 2. Fine-grained locking: `vault.read()` is acquired for microseconds only to pull tags,
///    and `search.write()` is acquired only per small batch.
/// 3. Lock-yielding: sleeps 5ms between batches so concurrent commands and UI queries
///    never experience lock starvation.
/// 4. Cancel-safe: increments `indexing_generation` so any prior active indexing loop
///    stops cleanly when switching vaults.
/// 5. Live UX feedback: emits `vault://indexing-progress` and `vault://indexing-complete`
///    events to power the Obsidian-parity non-blocking toast.
pub fn start_background_indexing(state: &AppState, app: &AppHandle, stale_paths: Vec<String>) {
    if stale_paths.is_empty() {
        return;
    }

    let generation = state.indexing_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let generation_arc = Arc::clone(&state.indexing_generation);
    let vault_arc = Arc::clone(&state.vault);
    let search_arc = Arc::clone(&state.search);
    let app_handle = app.clone();

    std::thread::Builder::new()
        .name("search-indexer".to_string())
        .spawn(move || {
            let total = stale_paths.len();
            let start_time = Instant::now();

            let _ = app_handle.emit(
                "vault://indexing-progress",
                IndexingProgressPayload {
                    total,
                    indexed: 0,
                    percentage: 0.0,
                    phase: "indexing".to_string(),
                },
            );

            let mut indexed = 0;
            let mut docs_since_commit = 0;

            // Double-buffer: parse batch N+1 on the Rayon pool while batch N's
            // docs are written to Tantivy (bounded pipeline, depth 2).
            let mut chunks = stale_paths.chunks(index_batch_size());
            let mut pending: Option<Vec<PreparedNote>> = chunks.next().map(prepare_note_batch);

            while let Some(prepared_docs) = pending.take() {
                // If a new indexing run was triggered (e.g. vault switched), abort immediately.
                if generation_arc.load(Ordering::Relaxed) != generation {
                    return;
                }

                let batch_start = Instant::now();
                let next_chunk = chunks.next();

                let next_parsed = rayon::join(
                    || next_chunk.map(prepare_note_batch),
                    // 3. Brief search write lock to feed tantivy writer
                    || {
                        if let Ok(mut search_guard) = search_arc.write() {
                            if let Some(search) = &mut *search_guard {
                                for note in &prepared_docs {
                                    let _ = search.update_document_tantivy_only(
                                        &note.path,
                                        &note.title,
                                        &note.content,
                                        &note.tags,
                                    );
                                }
                                docs_since_commit += prepared_docs.len();
                                if docs_since_commit >= COMMIT_INTERVAL_DOCS {
                                    let _ = search.commit();
                                    docs_since_commit = 0;
                                }
                            }
                        }
                    },
                )
                .0;
                pending = next_parsed;

                indexed += prepared_docs.len();
                let percentage = ((indexed as f64 / total as f64) * 100.0).min(100.0);
                let _ = app_handle.emit(
                    "vault://indexing-progress",
                    IndexingProgressPayload {
                        total,
                        indexed,
                        percentage: (percentage * 10.0).round() / 10.0,
                        phase: "indexing".to_string(),
                    },
                );

                // Adaptive yield: bound batch iterations at ~1 per 5ms so
                // concurrent UI queries get a slot; never sleep longer than
                // the work already took.
                let elapsed = batch_start.elapsed();
                let floor = Duration::from_millis(YIELD_SLEEP_MS);
                if elapsed < floor {
                    std::thread::sleep(floor - elapsed);
                }
            }

            // Final commit to ensure all remaining documents are searchable
            if let Ok(mut search_guard) = search_arc.write() {
                if let Some(search) = &mut *search_guard {
                    let _ = search.commit();
                }
            }

            let _ = app_handle.emit(
                "vault://indexing-complete",
                IndexingCompletePayload {
                    total,
                    duration_ms: start_time.elapsed().as_millis() as u64,
                },
            );
        })
        .expect("failed to spawn search indexer thread");
}
