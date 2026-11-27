//! Out-of-band IPC span ring buffer for open-path benchmarking.
//!
//! Disabled by default behind a single relaxed atomic load (`is_enabled()`).
//! When enabled by `bench_trace_enable`, instrumented handlers push a
//! `RustIpcSpan` into a fixed-capacity circular buffer drained out-of-band
//! via `bench_trace_drain` after each timed rep finishes.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::LazyLock;

use parking_lot::Mutex;
use serde::Serialize;

const RING_CAPACITY: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct RustIpcSpan {
    pub cmd: &'static str,
    #[ts(type = "\"text\" | \"json\" | \"binary\" | \"cached-binary\"")]
    pub payload_format: &'static str,
    pub payload_bytes: usize,
    #[ts(type = "number")]
    pub lock_wait_us: u64,
    #[ts(type = "number")]
    pub disk_io_us: u64,
    #[ts(type = "number")]
    pub parse_us: u64,
    #[ts(type = "number")]
    pub serialize_us: u64,
    #[ts(type = "number")]
    pub rust_total_us: u64,
}

pub struct TraceRing {
    enabled: AtomicBool,
    ring: Mutex<VecDeque<RustIpcSpan>>,
}

impl TraceRing {
    pub fn new() -> Self {
        Self {
            enabled: AtomicBool::new(false),
            ring: Mutex::new(VecDeque::with_capacity(RING_CAPACITY)),
        }
    }

    #[inline]
    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
        self.ring.lock().clear();
    }

    pub fn push(&self, span: RustIpcSpan) {
        if !self.is_enabled() {
            return;
        }
        let mut ring = self.ring.lock();
        if ring.len() >= RING_CAPACITY {
            ring.pop_front();
        }
        ring.push_back(span);
    }

    pub fn drain(&self) -> Vec<RustIpcSpan> {
        self.ring.lock().drain(..).collect()
    }
}

impl Default for TraceRing {
    fn default() -> Self {
        Self::new()
    }
}

static GLOBAL_TRACE: LazyLock<TraceRing> = LazyLock::new(TraceRing::new);

#[inline]
pub fn is_enabled() -> bool {
    GLOBAL_TRACE.is_enabled()
}

pub fn set_enabled(enabled: bool) {
    GLOBAL_TRACE.set_enabled(enabled);
}

pub fn push(span: RustIpcSpan) {
    GLOBAL_TRACE.push(span);
}

pub fn push_text_span(
    cmd: &'static str,
    payload_bytes: usize,
    start: std::time::Instant,
    mid: std::time::Instant,
) {
    let end = std::time::Instant::now();
    push(RustIpcSpan {
        cmd,
        payload_format: "text",
        payload_bytes,
        lock_wait_us: 0,
        disk_io_us: (mid - start).as_micros() as u64,
        parse_us: 0,
        serialize_us: (end - mid).as_micros() as u64,
        rust_total_us: (end - start).as_micros() as u64,
    });
}

pub fn drain() -> Vec<RustIpcSpan> {
    GLOBAL_TRACE.drain()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_span(cmd: &'static str, payload_bytes: usize) -> RustIpcSpan {
        RustIpcSpan {
            cmd,
            payload_format: "text",
            payload_bytes,
            lock_wait_us: 1,
            disk_io_us: 2,
            parse_us: 3,
            serialize_us: 4,
            rust_total_us: 10,
        }
    }

    #[test]
    fn disabled_push_is_noop() {
        let trace = TraceRing::new();
        trace.push(sample_span("read_file", 128));
        assert!(trace.drain().is_empty());
    }

    #[test]
    fn ring_buffer_caps_at_capacity_and_drains_fifo() {
        let trace = TraceRing::new();
        trace.set_enabled(true);
        for i in 0..(RING_CAPACITY + 10) {
            trace.push(sample_span("read_file", i));
        }
        let drained = trace.drain();
        assert_eq!(drained.len(), RING_CAPACITY);
        assert_eq!(drained[0].payload_bytes, 10);
        assert_eq!(
            drained[RING_CAPACITY - 1].payload_bytes,
            RING_CAPACITY + 9
        );
        assert!(trace.drain().is_empty());
    }

    #[test]
    fn set_enabled_clears_buffer() {
        let trace = TraceRing::new();
        trace.set_enabled(true);
        trace.push(sample_span("open_canvas", 42));
        trace.set_enabled(true);
        assert!(trace.drain().is_empty());
    }
}
