use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

use basalt_types::{is_note_path, mtime_secs};
use basalt_vault::{indexer::incremental_reindex, prepare_note_batch, PreparedNote, VaultCache};
use ignore::WalkBuilder;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::app_state::AppState;
use crate::cache::cache_path;

const COMMIT_INTERVAL_DOCS: usize = 2500;
const YIELD_SLEEP_MS: u64 = 5;
/// Index batch size derived from the machine's parallelism: 32 files per
/// available core, folded into [64, 1024]. Weak machines get smaller batches
/// (bounded peak memory, more frequent IPC slots); big machines amortize
/// per-batch lock/emit overhead. It is a lock-hold-time budget in disguise,
/// not a throughput formula — per-file insert cost under the write locks is
/// what bounds reader stalls.
pub(crate) fn index_batch_size() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .saturating_mul(32)
        .clamp(64, 1024)
}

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

const PROGRESS_THROTTLE_MS: u64 = 100;

/// Throttles `vault://indexing-progress` events to at most once per 100ms (or on completion)
/// to prevent saturating the WebKitGTK IPC socket during 25k vault indexing.
pub(crate) fn emit_indexing_progress_throttled(
    app_handle: &AppHandle,
    last_emit: &mut Instant,
    total: usize,
    indexed: usize,
    phase: &str,
) {
    if last_emit.elapsed() >= Duration::from_millis(PROGRESS_THROTTLE_MS) || indexed >= total {
        let percentage = ((indexed as f64 / total as f64) * 100.0).min(100.0);
        let _ = app_handle.emit(
            "vault://indexing-progress",
            IndexingProgressPayload {
                total,
                indexed,
                percentage: (percentage * 10.0).round() / 10.0,
                phase: phase.to_string(),
            },
        );
        *last_emit = Instant::now();
    }
}

/// Start fused single-pass indexing (Mode 2: Cold boot or full reindex).
///
/// Properties (ADR-046 Tier 2):
/// 1. Runs completely on a detached thread; boot returns in <50ms.
/// 2. Parse once, feed both: reads file content and parses metadata once with Rayon,
///    feeding both `state.vault` (NoteGraph) and Tantivy.
/// 3. Progressive mutation: updates `state.vault` batch-by-batch under short write locks.
/// 4. Cooperative yielding: sleeps 5ms between batches so UI/IPC event loops maintain 60 FPS.
/// 5. Generation-counted: cancels cleanly if user switches vaults.
/// 6. Saves `.bincode` cache atomically upon completion.
pub fn start_fused_indexing(
    state: &AppState,
    app: &AppHandle,
    vault_path: String,
    paths: Vec<String>,
) {
    if paths.is_empty() {
        return;
    }

    let generation = state.indexing_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let generation_arc = Arc::clone(&state.indexing_generation);
    let vault_arc = Arc::clone(&state.vault);
    let search_arc = Arc::clone(&state.search);
    let app_handle = app.clone();

    std::thread::Builder::new()
        .name("fused-indexer".to_string())
        .spawn(move || {
            let total = paths.len();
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
            let mut last_emit = Instant::now();

            // Double-buffer: parse batch N+1 on the pool while batch N is
            // inserted; depth 2 preserves the bounded pipeline.
            let mut chunks = paths.chunks(index_batch_size());
            let mut pending: Option<Vec<PreparedNote>> =
                chunks.next().map(prepare_note_batch);

            while let Some(prepared_batch) = pending.take() {
                if generation_arc.load(Ordering::Relaxed) != generation {
                    return;
                }

                let batch_start = Instant::now();
                let next_chunk = chunks.next();

                let next_parsed = rayon::join(
                    // Phase 1 (next batch): parallel disk read + zero-AST
                    // metadata extraction, no locks held — shared kernel from
                    // basalt-vault.
                    || next_chunk.map(prepare_note_batch),
                    // Phases 2+3 (current batch): serial writes under short
                    // locks, overlapping the next batch's parse on the pool.
                    || {
                        if let Ok(mut vault_guard) = vault_arc.write() {
                            for note in &prepared_batch {
                                if let Some(m) = &note.meta {
                                    vault_guard.add_note_metadata(&note.path, m.clone());
                                } else {
                                    vault_guard.add_note(&note.path, "");
                                }
                            }
                        }

                        if let Ok(mut search_guard) = search_arc.write() {
                            if let Some(search) = &mut *search_guard {
                                for note in &prepared_batch {
                                    let _ = search.update_document_tantivy_only(
                                        &note.path,
                                        &note.title,
                                        &note.content,
                                        &note.tags,
                                    );
                                }
                                docs_since_commit += prepared_batch.len();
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

                indexed += prepared_batch.len();
                emit_indexing_progress_throttled(
                    &app_handle,
                    &mut last_emit,
                    total,
                    indexed,
                    "indexing",
                );

                // Adaptive yield: keep batch iterations bounded at ~1 per 5ms
                // so concurrent IPC/UI reads always get a slot, but never sleep
                // longer than the work already took — slow machines waste
                // nothing on top of real work.
                let elapsed = batch_start.elapsed();
                let floor = Duration::from_millis(YIELD_SLEEP_MS);
                if elapsed < floor {
                    std::thread::sleep(floor - elapsed);
                }
            }

            // Final search commit
            if let Ok(mut search_guard) = search_arc.write() {
                if let Some(search) = &mut *search_guard {
                    let _ = search.commit();
                }
            }

            // Prune orphan tags and persist the complete .bincode cache
            if generation_arc.load(Ordering::Relaxed) == generation {
                let vault_clone = {
                    if let Ok(mut vault_guard) = vault_arc.write() {
                        vault_guard.prune_orphan_tags();
                        Some(vault_guard.clone())
                    } else {
                        None
                    }
                };

                if let Some(vault) = vault_clone {
                    let cache = VaultCache::build(&vault_path, vault);
                    let cache_file = cache_path(&app_handle, &vault_path);
                    if let Err(e) = cache.save(&cache_file) {
                        eprintln!("[cache] fused-index save failed: {e}");
                    }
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
        .expect("failed to spawn fused indexer thread");
}

/// Asynchronously reconciles disk mtimes against the cached vault in the background.
///
/// Called after a Mode-1 warm boot. Since the cached vault is already loaded in <20ms,
/// this worker checks for any changes that occurred while the app was closed.
/// If no files were modified, it exits in milliseconds with zero disk writes.
pub fn start_background_mtime_sync(
    state: &AppState,
    app: &AppHandle,
    vault_path: String,
    cached_mtimes: HashMap<String, u64>,
) {
    let generation = state.indexing_generation.load(Ordering::Relaxed);
    let generation_arc = Arc::clone(&state.indexing_generation);
    let vault_arc = Arc::clone(&state.vault);
    let search_arc = Arc::clone(&state.search);
    let app_handle = app.clone();

    std::thread::Builder::new()
        .name("mtime-sync".to_string())
        .spawn(move || {
            let vault_root = Path::new(&vault_path);
            if !vault_root.is_dir() {
                return;
            }

            // Fast parallel mtime check using WalkBuilder
            let mut disk_mtimes: HashMap<String, u64> = HashMap::new();
            let mut stale_paths: Vec<String> = Vec::new();
            let walker = WalkBuilder::new(vault_root).build();

            for entry in walker.flatten() {
                if generation_arc.load(Ordering::Relaxed) != generation {
                    return;
                }
                if entry.file_type().is_some_and(|ft| ft.is_file()) {
                    let path = entry.path();
                    if let Some(path_str) = path.to_str() {
                        if is_note_path(path) {
                            let current_mtime = mtime_secs(path).unwrap_or(0);
                            let cached_mtime = cached_mtimes.get(path_str).copied().unwrap_or(0);
                            disk_mtimes.insert(path_str.to_string(), current_mtime);

                            if current_mtime > cached_mtime {
                                stale_paths.push(path_str.to_string());
                            }
                        }
                    }
                }
            }

            let has_deletions = cached_mtimes.keys().any(|k| !disk_mtimes.contains_key(k));

            // If no notes were added, modified, or deleted, we are completely in sync!
            if stale_paths.is_empty() && !has_deletions {
                return;
            }

            // Changes detected: patch vault & search index in background
            if let Ok(mut vault_guard) = vault_arc.write() {
                let _ = incremental_reindex(vault_root, &mut vault_guard, &cached_mtimes);
            }

            // Re-index stale paths in Tantivy
            if !stale_paths.is_empty() {
                if let Ok(mut search_guard) = search_arc.write() {
                    if let Some(ref mut search) = *search_guard {
                        for note in basalt_vault::prepare_note_batch(&stale_paths) {
                            let _ = search.update_document_tantivy_only(
                                &note.path,
                                &note.title,
                                &note.content,
                                &note.tags,
                            );
                        }
                        let _ = search.commit();
                    }
                }
            }

            // Re-save binary cache with fresh mtimes
            if generation_arc.load(Ordering::Relaxed) == generation {
                if let Ok(vault_guard) = vault_arc.read() {
                    let cache = VaultCache::build(&vault_path, vault_guard.clone());
                    let cache_file = cache_path(&app_handle, &vault_path);
                    if let Err(e) = cache.save(&cache_file) {
                        eprintln!("[cache] mtime-sync save failed: {e}");
                    }
                }
            }
        })
        .expect("failed to spawn mtime sync thread");
}
