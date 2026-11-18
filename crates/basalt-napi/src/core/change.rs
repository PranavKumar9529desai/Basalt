//! Vault change publisher (one ingress for file-change notifications).
//!
//! Producers (`Vault` sink, OS watcher) submit changes; one worker coalesces
//! them over 16 ms, assigns a revision under one lock, and emits a single
//! `vault://batch-file-changed` batch. `AppEventBridge` is the only renderer
//! consumer; the editor's external-only topic is derived there.

use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

use crate::host::{AppHandle, Emitter};
use basalt_types::{GenerationToken, VaultChange, VaultChangeBatch, VaultChangeOrigin};

const COALESCE_MS: u64 = 16;
const MAX_CHANGES: usize = 512;

enum Message {
    App(VaultChange),
    External(Vec<VaultChange>),
}

pub struct ChangePublisher {
    tx: mpsc::Sender<Message>,
    app_suspensions: Arc<AtomicUsize>,
}

type BatchEmitter = Arc<dyn Fn(VaultChangeBatch) + Send + Sync>;

impl ChangePublisher {
    pub fn new(token: GenerationToken, revision: Arc<AtomicU64>) -> Self {
        Self::with_emitter(
            token,
            revision,
            Arc::new(|batch| {
                let _ = AppHandle::default().emit("vault://batch-file-changed", batch);
            }),
        )
    }

    fn with_emitter(token: GenerationToken, revision: Arc<AtomicU64>, emit: BatchEmitter) -> Self {
        let (tx, rx) = mpsc::channel::<Message>();
        let app_suspensions = Arc::new(AtomicUsize::new(0));
        let generation = token.id();
        let token_for_worker = token.clone();
        let revision_for_worker = Arc::clone(&revision);
        std::thread::Builder::new()
            .name("vault-change-publisher".to_string())
            .spawn(move || {
                let mut app: Vec<VaultChange> = Vec::new();
                let mut external: Vec<VaultChange> = Vec::new();
                let mut first_at: Option<Instant> = None;
                loop {
                    if first_at.is_some_and(|at| at.elapsed() >= Duration::from_millis(COALESCE_MS))
                    {
                        flush(
                            generation,
                            VaultChangeOrigin::App,
                            &mut app,
                            &revision_for_worker,
                            &token_for_worker,
                            emit.as_ref(),
                        );
                        flush(
                            generation,
                            VaultChangeOrigin::External,
                            &mut external,
                            &revision_for_worker,
                            &token_for_worker,
                            emit.as_ref(),
                        );
                        first_at = None;
                        continue;
                    }
                    let wait = first_at
                        .map(|at| Duration::from_millis(COALESCE_MS).saturating_sub(at.elapsed()))
                        .unwrap_or(Duration::from_millis(COALESCE_MS));
                    match rx.recv_timeout(wait) {
                        Ok(Message::App(change)) => {
                            first_at.get_or_insert_with(Instant::now);
                            app.push(change);
                        }
                        Ok(Message::External(changes)) => {
                            first_at.get_or_insert_with(Instant::now);
                            external.extend(changes);
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) => {
                            flush(
                                generation,
                                VaultChangeOrigin::App,
                                &mut app,
                                &revision_for_worker,
                                &token_for_worker,
                                emit.as_ref(),
                            );
                            flush(
                                generation,
                                VaultChangeOrigin::External,
                                &mut external,
                                &revision_for_worker,
                                &token_for_worker,
                                emit.as_ref(),
                            );
                            first_at = None;
                        }
                        Err(mpsc::RecvTimeoutError::Disconnected) => {
                            flush(
                                generation,
                                VaultChangeOrigin::App,
                                &mut app,
                                &revision_for_worker,
                                &token_for_worker,
                                emit.as_ref(),
                            );
                            flush(
                                generation,
                                VaultChangeOrigin::External,
                                &mut external,
                                &revision_for_worker,
                                &token_for_worker,
                                emit.as_ref(),
                            );
                            break;
                        }
                    }
                }
            })
            .expect("vault change publisher thread");
        Self {
            tx,
            app_suspensions,
        }
    }

    pub fn record_app(&self, change: VaultChange) {
        if self.app_suspensions.load(Ordering::Relaxed) == 0 {
            let _ = self.tx.send(Message::App(change));
        }
    }

    pub fn record_external(&self, changes: Vec<VaultChange>) {
        if !changes.is_empty() {
            let _ = self.tx.send(Message::External(changes));
        }
    }

    /// Suspend app-origin recording until the returned guard drops. A count,
    /// not a bool, keeps overlapping index/watcher suspensions correct.
    pub fn suspend_app(self: &Arc<Self>) -> AppPublishGuard {
        self.app_suspensions.fetch_add(1, Ordering::Relaxed);
        AppPublishGuard {
            publisher: Arc::clone(self),
        }
    }
}

fn build_batch(
    generation: u64,
    revision: u64,
    origin: VaultChangeOrigin,
    changes: Vec<VaultChange>,
    truncated: bool,
) -> VaultChangeBatch {
    VaultChangeBatch {
        generation,
        revision,
        origin,
        needs_tree_refresh: changes.iter().any(|change| change.structural),
        needs_link_refresh: changes
            .iter()
            .any(|change| change.tags_changed || change.links_changed),
        needs_assets_refresh: changes.iter().any(|change| change.assets_changed),
        changes,
        truncated,
    }
}

fn flush(
    generation: u64,
    origin: VaultChangeOrigin,
    changes: &mut Vec<VaultChange>,
    revision: &AtomicU64,
    token: &basalt_types::GenerationToken,
    emit: &dyn Fn(VaultChangeBatch),
) {
    if changes.is_empty() {
        return;
    }
    let truncated = changes.len() > MAX_CHANGES;
    if truncated {
        changes.truncate(MAX_CHANGES);
    }
    if !token.is_current() {
        changes.clear();
        return;
    }
    let batch = build_batch(
        generation,
        revision.fetch_add(1, Ordering::SeqCst) + 1,
        origin,
        std::mem::take(changes),
        truncated,
    );
    emit(batch);
}

pub struct AppPublishGuard {
    publisher: Arc<ChangePublisher>,
}

impl Drop for AppPublishGuard {
    fn drop(&mut self) {
        self.publisher
            .app_suspensions
            .fetch_sub(1, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::{GenerationSource, VaultChangeKind};
    use std::sync::mpsc;

    fn change(path: &str) -> VaultChange {
        VaultChange {
            path: path.to_string(),
            old_path: None,
            kind: VaultChangeKind::Modified,
            mtime: None,
            tags_changed: false,
            links_changed: false,
            assets_changed: false,
            structural: false,
        }
    }

    #[test]
    fn app_changes_coalesce_into_one_batch() {
        let source = GenerationSource::new(1);
        let (tx, rx) = mpsc::channel();
        let publisher = ChangePublisher::with_emitter(
            source.token(),
            Arc::new(AtomicU64::new(0)),
            Arc::new(move |batch| {
                let _ = tx.send(batch);
            }),
        );

        publisher.record_app(change("a.md"));
        publisher.record_app(change("b.md"));
        publisher.record_app(change("c.md"));

        let batch = rx.recv_timeout(Duration::from_millis(500)).unwrap();
        assert_eq!(batch.changes.len(), 3);
        assert_eq!(batch.revision, 1);
        assert_eq!(batch.origin, VaultChangeOrigin::App);
    }

    #[test]
    fn a_stale_token_drops_the_batch() {
        let source = GenerationSource::new(1);
        let token = source.token();
        let (tx, rx) = mpsc::channel();
        let publisher = ChangePublisher::with_emitter(
            token,
            Arc::new(AtomicU64::new(0)),
            Arc::new(move |batch| {
                let _ = tx.send(batch);
            }),
        );
        source.bump();

        publisher.record_app(change("a.md"));
        assert!(rx.recv_timeout(Duration::from_millis(100)).is_err());
    }

    #[test]
    fn suspensions_nest() {
        let source = GenerationSource::new(1);
        let publisher = Arc::new(ChangePublisher::new(
            source.token(),
            Arc::new(AtomicU64::new(0)),
        ));
        let first = publisher.suspend_app();
        let second = publisher.suspend_app();
        drop(first);
        assert_eq!(publisher.app_suspensions.load(Ordering::Relaxed), 1);
        drop(second);
        assert_eq!(publisher.app_suspensions.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn truncation_caps_changes_and_sets_the_flag() {
        let source = GenerationSource::new(1);
        let token = source.token();
        let revision = Arc::new(AtomicU64::new(0));
        let (tx, rx) = mpsc::channel();
        let emit = move |batch| {
            let _ = tx.send(batch);
        };
        let mut changes: Vec<VaultChange> = (0..MAX_CHANGES + 1)
            .map(|index| change(&format!("{index}.md")))
            .collect();

        flush(
            1,
            VaultChangeOrigin::External,
            &mut changes,
            &revision,
            &token,
            &emit,
        );

        let batch = rx.recv_timeout(Duration::from_millis(100)).unwrap();
        assert!(batch.truncated);
        assert_eq!(batch.changes.len(), MAX_CHANGES);
        assert_eq!(batch.revision, 1);
    }
}
