//! Rust → renderer event transport (ADR-091 Invariant 4).
//!
//! Shape: producers (watcher, indexer, plugin host) are **never** blocked; the
//! renderer being slow degrades into dropped notifications, not into unbounded
//! memory growth or a stalled indexing pipeline.
//!
//! ```text
//! producer thread ── try_send ──▶ bounded channel (MAX_QUEUE)
//!                                      │
//!                        dispatcher thread (Blocking call)
//!                                      ▼
//!                            ThreadsafeFunction → JS sink
//! ```
//!
//! `MAX_QUEUE` bounds buffered envelopes. The dispatcher uses
//! `ThreadsafeFunctionCallMode::Blocking`, so end-to-end buffering is bounded by
//! `MAX_QUEUE + (N-API queue)`, and a stalled renderer stops draining the
//! channel instead of growing it. Producers never touch the N-API queue
//! directly, which is what the previous design did (unbounded `NonBlocking`
//! calls from every watcher thread).

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender, TrySendError};
use std::sync::OnceLock;

use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};

/// Maximum envelopes buffered between a producer and the renderer.
///
/// Contract value from ADR-091 Invariant 4. Batch coalescing happens upstream
/// (`basalt-vault` watcher: 100 ms debounce, 400 ms max batch latency), so this
/// only absorbs renderer backpressure, never a normal file-system burst.
pub const MAX_QUEUE: usize = 64;

static SENDER: OnceLock<SyncSender<serde_json::Value>> = OnceLock::new();
static DROPPED: AtomicU64 = AtomicU64::new(0);

pub fn is_installed() -> bool {
    SENDER.get().is_some()
}

/// Number of envelopes dropped because the renderer was not draining.
pub fn dropped_count() -> u64 {
    DROPPED.load(Ordering::Relaxed)
}

/// Install the renderer-facing sink. Idempotent; the first registration wins.
///
/// Called once from Electron main with a callback that forwards each envelope
/// to `webContents.send`.
pub fn install(tsfn: ThreadsafeFunction<serde_json::Value>) {
    if SENDER.get().is_some() {
        return;
    }
    let (tx, rx) = sync_channel::<serde_json::Value>(MAX_QUEUE);
    if SENDER.set(tx).is_err() {
        return;
    }
    let spawned = std::thread::Builder::new()
        .name("basalt-events".to_string())
        .spawn(move || {
            while let Ok(envelope) = rx.recv() {
                // Blocking: the renderer's queue depth is the only place work
                // can accumulate, and that queue drains on the JS thread.
                let _ = tsfn.call(Ok(envelope), ThreadsafeFunctionCallMode::Blocking);
            }
        });
    if spawned.is_err() {
        eprintln!("[events] dispatcher thread failed to spawn; events disabled");
    }
}

/// Deliver one event. Never blocks, never grows memory: drops when the bounded
/// channel is full and counts the drop.
pub fn emit<S: serde::Serialize>(event: &str, payload: S) {
    let Some(tx) = SENDER.get() else {
        return;
    };
    let payload = serde_json::to_value(payload).unwrap_or(serde_json::Value::Null);
    let envelope = serde_json::json!({ "event": event, "payload": payload });
    match tx.try_send(envelope) {
        Ok(()) => {}
        Err(TrySendError::Full(_)) => {
            let n = DROPPED.fetch_add(1, Ordering::Relaxed) + 1;
            // Rate-limited: a stalled renderer must not turn into a log flood.
            if n % 100 == 1 {
                eprintln!(
                    "[events] renderer is not draining; dropped {n} envelope(s) (cap {MAX_QUEUE})"
                );
            }
        }
        Err(TrySendError::Disconnected(_)) => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_instead_of_growing_when_sink_is_absent() {
        // Without `install` nothing is buffered at all: emits are no-ops.
        assert!(!is_installed());
        emit("vault://test", serde_json::json!({ "a": 1 }));
        assert_eq!(dropped_count(), 0);
    }

    #[test]
    fn capacity_matches_the_contract() {
        assert_eq!(MAX_QUEUE, 64);
    }
}
