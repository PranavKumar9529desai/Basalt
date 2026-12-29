//! Vault change publisher (one ingress for file-change notifications).
//!
//! Producers (`Vault` sink, OS watcher) submit changes; one worker coalesces
//! them over 16 ms, assigns a revision under one lock, and emits a single
//! `vault://batch-file-changed` batch. the renderer's
//! `App` hub ingress is the only consumer; the editor's external-only topic
//! is derived there.

use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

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
                crate::events::emit("vault://batch-file-changed", batch);
            }),
        )
    }

    fn with_emitter(token: GenerationToken, revision: Arc<AtomicU64>, emit: BatchEmitter) -> Self {
        let (publisher, _handle) =
            Self::with_emitter_and_probe(token, revision, emit, Arc::new(AtomicUsize::new(0)));
        publisher
    }

    fn with_emitter_and_probe(
        token: GenerationToken,
        revision: Arc<AtomicU64>,
        emit: BatchEmitter,
        loop_iterations: Arc<AtomicUsize>,
    ) -> (Self, std::thread::JoinHandle<()>) {
        let (tx, rx) = mpsc::channel::<Message>();
        let app_suspensions = Arc::new(AtomicUsize::new(0));
        let generation = token.id();
        let token_for_worker = token.clone();
        let revision_for_worker = Arc::clone(&revision);
        let handle = std::thread::Builder::new()
            .name("vault-change-publisher".to_string())
            .spawn(move || {
                let mut app: Vec<VaultChange> = Vec::new();
                let mut external: Vec<VaultChange> = Vec::new();
                let mut first_at: Option<Instant> = None;
                loop {
                    loop_iterations.fetch_add(1, Ordering::Relaxed);
                    let Some(at) = first_at else {
                        // True idle blocking: no pending changes, so do not arm
                        // the 16 ms coalescing timer until the first change arrives.
                        match rx.recv() {
                            Ok(Message::App(change)) => {
                                first_at = Some(Instant::now());
                                app.push(change);
                            }
                            Ok(Message::External(changes)) => {
                                first_at = Some(Instant::now());
                                external.extend(changes);
                            }
                            Err(mpsc::RecvError) => break,
                        }
                        continue;
                    };
                    let wait = Duration::from_millis(COALESCE_MS).saturating_sub(at.elapsed());
                    if wait.is_zero() {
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
                    match rx.recv_timeout(wait) {
                        Ok(Message::App(change)) => app.push(change),
                        Ok(Message::External(changes)) => external.extend(changes),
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
        (
            Self {
                tx,
                app_suspensions,
            },
            handle,
        )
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

    #[test]
    fn idle_publisher_blocks_with_zero_wakeups_and_flushes_on_drop() {
        let source = GenerationSource::new(1);
        let (tx, rx) = mpsc::channel();
        let loop_iterations = Arc::new(AtomicUsize::new(0));
        let (publisher, handle) = ChangePublisher::with_emitter_and_probe(
            source.token(),
            Arc::new(AtomicU64::new(0)),
            Arc::new(move |batch| {
                let _ = tx.send(batch);
            }),
            Arc::clone(&loop_iterations),
        );

        // Give the worker thread a moment to enter `rx.recv()`.
        std::thread::sleep(Duration::from_millis(20));
        let after_start = loop_iterations.load(Ordering::Relaxed);
        assert_eq!(after_start, 1, "worker should enter idle recv once");

        // Stay idle well past several 16ms coalescing windows.
        std::thread::sleep(Duration::from_millis(100));
        assert_eq!(
            loop_iterations.load(Ordering::Relaxed),
            1,
            "idle publisher must not wake up while no changes are pending"
        );
        assert!(rx.try_recv().is_err(), "no batches emitted while idle");

        // Send a burst: wakes, coalesces into one batch, then returns to idle.
        publisher.record_app(change("first.md"));
        publisher.record_app(change("second.md"));
        let batch = rx.recv_timeout(Duration::from_millis(500)).unwrap();
        assert_eq!(batch.changes.len(), 2);
        assert_eq!(batch.changes[0].path, "first.md");
        assert_eq!(batch.changes[1].path, "second.md");
        assert_eq!(batch.revision, 1);

        std::thread::sleep(Duration::from_millis(20));
        let after_flush = loop_iterations.load(Ordering::Relaxed);
        std::thread::sleep(Duration::from_millis(100));
        assert_eq!(
            loop_iterations.load(Ordering::Relaxed),
            after_flush,
            "publisher must return to idle blocking after flushing"
        );

        // Drop with a buffered change: flushes pending batch and exits cleanly.
        publisher.record_app(change("on-drop.md"));
        drop(publisher);
        handle.join().expect("worker exits cleanly on drop");
        let final_batch = rx.recv_timeout(Duration::from_millis(100)).unwrap();
        assert_eq!(final_batch.changes.len(), 1);
        assert_eq!(final_batch.changes[0].path, "on-drop.md");
        assert_eq!(final_batch.revision, 2);
    }

    #[test]
    fn idle_publisher_shuts_down_cleanly_on_drop() {
        let source = GenerationSource::new(1);
        let (tx, rx) = mpsc::channel();
        let (publisher, handle) = ChangePublisher::with_emitter_and_probe(
            source.token(),
            Arc::new(AtomicU64::new(0)),
            Arc::new(move |batch| {
                let _ = tx.send(batch);
            }),
            Arc::new(AtomicUsize::new(0)),
        );
        std::thread::sleep(Duration::from_millis(20));
        drop(publisher);
        handle.join().expect("idle worker exits cleanly on drop");
        assert!(rx.try_recv().is_err());
    }
}
