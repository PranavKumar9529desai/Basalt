//! Rust → renderer event transport (ADR-091 Invariant 4, ADR-0153).
//!
//! All Rust-originated renderer events are framed v5 event messages
//! (`DirectFrameKind::Event`) carrying the current `(coreInstanceId,
//! vaultEpoch)` pair. Producers (watcher, indexer, plugin host) are **never**
//! blocked.
//!
//! While no direct port is attached, events are retained in a bounded 64-frame
//! pre-attach buffer. The latest `vault::stage` frame is tracked separately so
//! it is replayed on attach even if evicted; overflow records one
//! `vault:reset{reason:"event-overflow"}` replay marker. When a port attaches,
//! the reset marker (if any), latest stage (when not already buffered), and
//! buffered frames replay in order.
//!
//! Main receives a separate lightweight lifecycle sink for `active-vault` and
//! `indexing-complete`; plugin topics additionally ride a legacy preload relay
//! because the unowned plugin bridge still subscribes on the IPC surface. The
//! legacy envelope sink (`set_event_emitter`) stays installed for the standalone
//! `scripts/bench/core-report.mjs` harness.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender, TrySendError};
use std::sync::{LazyLock, OnceLock};

use napi::bindgen_prelude::Buffer;
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use parking_lot::Mutex;
use serde_json::{json, Value};

use crate::ipc::frame::{
    encode_event_frame, encode_event_frame_with_limits, FrameLimits,
};

/// Maximum envelopes buffered between a producer and the renderer.
///
/// Contract value from ADR-091 Invariant 4. Batch coalescing happens upstream
/// (`basalt-vault` watcher: 100 ms debounce, 400 ms max batch latency), so this
/// only absorbs renderer backpressure, never a normal file-system burst.
pub const MAX_QUEUE: usize = 64;

static SENDER: OnceLock<SyncSender<Value>> = OnceLock::new();
static DROPPED: AtomicU64 = AtomicU64::new(0);
static FRAME_SINK: OnceLock<ThreadsafeFunction<Buffer>> = OnceLock::new();
static LIFECYCLE_SINK: OnceLock<ThreadsafeFunction<Value>> = OnceLock::new();
static PLUGIN_SINK: OnceLock<ThreadsafeFunction<Value>> = OnceLock::new();
static PENDING: LazyLock<Mutex<PendingFrames>> = LazyLock::new(|| Mutex::new(PendingFrames::default()));

#[derive(Default)]
struct PendingFrames {
    attached: bool,
    frames: VecDeque<Vec<u8>>,
    latest_stage: Option<Vec<u8>>,
    overflowed: bool,
    dropped: u64,
}

impl PendingFrames {
    /// Record an emitted event frame. Returns true when the caller should hand
    /// the frame straight to the attached sink (the buffer is bypassed).
    fn record(&mut self, event: &str, frame: Vec<u8>) -> RecordOutcome {
        if event == "vault::stage" {
            self.latest_stage = Some(frame.clone());
        }
        if self.attached {
            return RecordOutcome::SendNow(frame);
        }
        if self.frames.len() >= MAX_QUEUE {
            self.frames.pop_front();
            self.overflowed = true;
            self.dropped = self.dropped.saturating_add(1);
        }
        self.frames.push_back(frame);
        RecordOutcome::Buffered
    }

    /// Mark attached and return the ordered replay: optional overflow reset,
    /// the latest stage when it is no longer among the buffered frames, then
    /// the buffered frames in arrival order.
    fn attach(&mut self, reset_frame: impl FnOnce() -> Vec<u8>) -> Vec<Vec<u8>> {
        self.attached = true;
        let mut replay = Vec::with_capacity(self.frames.len() + 2);
        if self.overflowed {
            self.overflowed = false;
            replay.push(reset_frame());
        }
        let buffered: Vec<Vec<u8>> = self.frames.drain(..).collect();
        if let Some(stage) = self.latest_stage.as_ref() {
            if !buffered.iter().any(|frame| frame == stage) {
                replay.push(stage.clone());
            }
        }
        replay.extend(buffered);
        replay
    }

    fn detach(&mut self) {
        self.attached = false;
    }
}

enum RecordOutcome {
    SendNow(Vec<u8>),
    Buffered,
}

pub fn is_installed() -> bool {
    SENDER.get().is_some()
}

pub fn frame_sink_installed() -> bool {
    FRAME_SINK.get().is_some()
}

/// Number of envelopes dropped because the renderer was not draining.
pub fn dropped_count() -> u64 {
    DROPPED.load(Ordering::Relaxed)
}

/// Pre-attach buffer health for behavioral probes.
pub fn buffer_stats() -> (usize, bool, u64) {
    let state = PENDING.lock();
    (state.frames.len(), state.overflowed, state.dropped)
}

/// Install the legacy renderer-facing envelope sink. Idempotent; the first
/// registration wins.
///
/// Kept for the standalone core benchmark harness, which reads envelopes
/// directly from the addon.
pub fn install(tsfn: ThreadsafeFunction<Value>) {
    if SENDER.get().is_some() {
        return;
    }
    let (tx, rx) = sync_channel::<Value>(MAX_QUEUE);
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

/// Install the direct-port framed event sink (Core forwards the buffers).
pub fn install_frame_sink(tsfn: ThreadsafeFunction<Buffer>) {
    if FRAME_SINK.set(tsfn).is_err() {
        return;
    }
    // A port may already be attached when the sink arrives; flush in order.
    let mut state = PENDING.lock();
    if state.attached {
        let sink = FRAME_SINK.get();
        if let Some(sink) = sink {
            flush_replay(&mut state, sink);
        }
    }
}

/// Install the lightweight Main lifecycle sink (`active-vault`,
/// `indexing-complete`).
pub fn install_lifecycle_sink(tsfn: ThreadsafeFunction<Value>) {
    let _ = LIFECYCLE_SINK.set(tsfn);
}

/// Install the legacy plugin-event relay sink.
pub fn install_plugin_sink(tsfn: ThreadsafeFunction<Value>) {
    let _ = PLUGIN_SINK.set(tsfn);
}

fn send_sink(sink: &ThreadsafeFunction<Buffer>, frame: Vec<u8>) {
    let _ = sink.call(
        Ok(Buffer::from(frame)),
        ThreadsafeFunctionCallMode::NonBlocking,
    );
}

fn flush_replay(state: &mut PendingFrames, sink: &ThreadsafeFunction<Buffer>) {
    let epoch = crate::get_state().session_epoch();
    let replay = state.attach(|| {
        encode_event_frame(
            epoch.core_instance_id,
            epoch.vault_epoch,
            "vault:reset",
            &json!({ "reason": "event-overflow" }),
        )
    });
    for frame in replay {
        send_sink(sink, frame);
    }
}

/// Core calls this when a direct port attaches/detaches (including HMR port
/// replacement). Attaching replays the bounded pre-attach buffer in order.
pub fn set_core_port_attached(attached: bool) {
    let mut state = PENDING.lock();
    if !attached {
        state.detach();
        return;
    }
    let Some(sink) = FRAME_SINK.get() else {
        // Keep buffering until the frame sink exists.
        state.attached = true;
        return;
    };
    if state.attached && state.frames.is_empty() && !state.overflowed {
        // Idempotent attach: still replay the latest stage for a replacement
        // port that needs the current boot state.
        if let Some(stage) = state.latest_stage.clone() {
            send_sink(sink, stage);
        }
        return;
    }
    flush_replay(&mut state, sink);
}

fn legacy_send(envelope: &Value) {
    let Some(tx) = SENDER.get() else {
        return;
    };
    match tx.try_send(envelope.clone()) {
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

fn lifecycle_notice(event: &str, payload: &Value) -> Option<Value> {
    match event {
        "lifecycle::active-vault" => Some(json!({
            "kind": "active-vault",
            "path": payload.get("path").and_then(Value::as_str),
        })),
        "vault://indexing-complete" => Some(json!({ "kind": "indexing-complete" })),
        _ => None,
    }
}

fn send_lifecycle(notice: Value) {
    #[cfg(test)]
    LIFECYCLE_NOTICES.with(|log| log.borrow_mut().push(notice.clone()));
    if let Some(sink) = LIFECYCLE_SINK.get() {
        let _ = sink.call(Ok(notice), ThreadsafeFunctionCallMode::NonBlocking);
    }
}

#[cfg(test)]
std::thread_local! {
    static LIFECYCLE_NOTICES: std::cell::RefCell<Vec<Value>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

/// Drain the lifecycle notices emitted on the current test thread.
#[cfg(test)]
pub(crate) fn take_lifecycle_notices() -> Vec<Value> {
    LIFECYCLE_NOTICES.with(|log| log.borrow_mut().drain(..).collect())
}

fn send_plugin(envelope: Value) {
    if let Some(sink) = PLUGIN_SINK.get() {
        let _ = sink.call(Ok(envelope), ThreadsafeFunctionCallMode::NonBlocking);
    }
}

/// Deliver one event. Never blocks, never grows memory: drops the oldest
/// pre-attach frame on overflow and records one reset marker.
///
/// The event payload is serialized directly into the v5 frame buffer; a
/// `serde_json::Value` DOM is built only when a legacy envelope/plugin relay
/// or lifecycle notice actually needs field access.
pub fn emit<S: serde::Serialize>(event: &str, payload: S) {
    let needs_value = SENDER.get().is_some()
        || event == "lifecycle::active-vault"
        || event == "vault://indexing-complete"
        || (event.starts_with("plugin://") && PLUGIN_SINK.get().is_some());
    if !needs_value {
        encode_and_dispatch(event, &payload);
        return;
    }
    let payload = serde_json::to_value(payload).unwrap_or(Value::Null);
    if SENDER.get().is_some() {
        legacy_send(&json!({ "event": event, "payload": &payload }));
    }
    if event == "lifecycle::active-vault" {
        if let Some(notice) = lifecycle_notice(event, &payload) {
            send_lifecycle(notice);
        }
        return;
    }
    if event == "vault://indexing-complete" {
        if let Some(notice) = lifecycle_notice(event, &payload) {
            send_lifecycle(notice);
        }
    }
    if event.starts_with("plugin://") && PLUGIN_SINK.get().is_some() {
        send_plugin(json!({ "event": event, "payload": &payload }));
    }
    encode_and_dispatch(event, &payload);
}

fn encode_and_dispatch<S: serde::Serialize + ?Sized>(event: &str, payload: &S) {
    let epoch = crate::get_state().session_epoch();
    let frame = match encode_event_frame_with_limits(
        epoch.core_instance_id,
        epoch.vault_epoch,
        event,
        payload,
        FrameLimits::DEFAULT,
    ) {
        Ok(frame) => frame,
        Err(error) => {
            let n = DROPPED.fetch_add(1, Ordering::Relaxed) + 1;
            if n % 100 == 1 {
                eprintln!(
                    "[events] dropped oversized event '{event}': {error} (dropped {n})"
                );
            }
            return;
        }
    };

    let mut state = PENDING.lock();
    if let RecordOutcome::SendNow(frame) = state.record(event, frame) {
        if let Some(sink) = FRAME_SINK.get() {
            send_sink(sink, frame);
        }
        // No sink yet: keep the frame buffered so it is not lost.
        else {
            if state.frames.len() >= MAX_QUEUE {
                state.frames.pop_front();
                state.overflowed = true;
                state.dropped = state.dropped.saturating_add(1);
            }
            state.frames.push_back(frame);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(tag: &str) -> Vec<u8> {
        tag.as_bytes().to_vec()
    }

    #[test]
    fn drops_instead_of_growing_when_sink_is_absent() {
        // Without `install` the legacy queue is inactive: emits are no-ops for it.
        assert!(!is_installed());
        emit("vault://test", json!({ "a": 1 }));
        assert_eq!(dropped_count(), 0);
    }

    #[test]
    fn capacity_matches_the_contract() {
        assert_eq!(MAX_QUEUE, 64);
    }

    #[test]
    fn pre_attach_buffer_is_bounded_and_replays_reset_then_stage_in_order() {
        let mut state = PendingFrames::default();
        for i in 0..MAX_QUEUE {
            assert!(matches!(
                state.record("vault://batch-file-changed", frame(&format!("b{i}"))),
                RecordOutcome::Buffered
            ));
        }
        assert_eq!(state.frames.len(), MAX_QUEUE);
        assert!(!state.overflowed);

        // Stage arrives, then enough later events evict it from the ring while
        // latest_stage keeps it for replay.
        let _ = state.record("vault::stage", frame("stage-2"));
        for i in 0..MAX_QUEUE {
            let _ = state.record(
                "vault://indexing-progress",
                frame(&format!("progress-{i}")),
            );
        }
        assert_eq!(state.frames.len(), MAX_QUEUE);
        assert!(state.overflowed);
        assert_eq!(state.dropped, MAX_QUEUE as u64 + 1);
        assert!(!state.frames.iter().any(|f| f == &frame("stage-2")));

        let replay = state.attach(|| frame("RESET"));
        assert_eq!(replay.first().unwrap(), &frame("RESET"));
        assert_eq!(replay.get(1).unwrap(), &frame("stage-2"));
        assert_eq!(replay.get(2).unwrap(), &frame("progress-0"));
        assert_eq!(replay.last().unwrap(), &frame("progress-63"));
        assert_eq!(replay.len(), MAX_QUEUE + 2);
        assert!(!state.overflowed);
        assert!(state.frames.is_empty());
        // Only one reset marker for one overflow episode.
        assert!(!state
            .attach(|| frame("RESET-AGAIN"))
            .iter()
            .any(|f| f == &frame("RESET-AGAIN")));
    }

    #[test]
    fn attach_without_overflow_keeps_buffered_stage_once() {
        let mut state = PendingFrames::default();
        let _ = state.record("vault::stage", frame("stage"));
        let _ = state.record("vault://indexing-complete", frame("complete"));
        let replay = state.attach(|| panic!("no reset needed"));
        assert_eq!(
            replay,
            vec![frame("stage"), frame("complete")],
            "stage stays at its original position, not duplicated"
        );
    }

    #[test]
    fn attached_events_are_sent_immediately_without_buffering() {
        let mut state = PendingFrames::default();
        let attached = state.attach(|| panic!("no reset needed"));
        assert!(attached.is_empty());
        assert!(matches!(
            state.record("vault://indexing-progress", frame("p")),
            RecordOutcome::SendNow(f) if f == frame("p")
        ));
        assert!(state.frames.is_empty());
    }
}
