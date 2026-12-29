//! Transport counters for the renderer↔core seam.
//!
//! These are the numbers the data-plane probes assert on: how many commands
//! crossed, how many bytes they carried, and how many buffers were handed to
//! V8 without a copy. Byte accounting is opt-in (`set_enabled`) because
//! serialising every payload just to measure it would cost more than the
//! measurement is worth on the success path.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

static ENABLED: AtomicBool = AtomicBool::new(false);

pub static REQUESTS: AtomicU64 = AtomicU64::new(0);
pub static BINARY_REQUESTS: AtomicU64 = AtomicU64::new(0);
pub static BYTES_IN: AtomicU64 = AtomicU64::new(0);
pub static BYTES_OUT: AtomicU64 = AtomicU64::new(0);
pub static BOUNDARY_COPIES: AtomicU64 = AtomicU64::new(0);
pub static BOUNDARY_BYTES: AtomicU64 = AtomicU64::new(0);
pub static CACHE_CLONES: AtomicU64 = AtomicU64::new(0);

#[inline]
pub fn set_enabled(enabled: bool) {
    ENABLED.store(enabled, Ordering::Relaxed);
}

#[inline]
pub fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

/// Count one command. Payload bytes are measured only while accounting is on.
pub fn record_call(payload: &serde_json::Value, binary: bool) {
    REQUESTS.fetch_add(1, Ordering::Relaxed);
    if binary {
        BINARY_REQUESTS.fetch_add(1, Ordering::Relaxed);
    }
    if enabled() {
        let len = serde_json::to_vec(payload).map(|v| v.len()).unwrap_or(0) as u64;
        BYTES_IN.fetch_add(len, Ordering::Relaxed);
    }
}

/// Count one raw-slice command without reserializing its arguments.
pub fn record_call_raw(raw_len: usize, binary: bool) {
    REQUESTS.fetch_add(1, Ordering::Relaxed);
    if binary {
        BINARY_REQUESTS.fetch_add(1, Ordering::Relaxed);
    }
    if enabled() {
        BYTES_IN.fetch_add(raw_len as u64, Ordering::Relaxed);
    }
}

pub fn record_result(len: usize) {
    BYTES_OUT.fetch_add(len as u64, Ordering::Relaxed);
}

/// One copy at the Rust→V8 boundary.
///
/// Electron's V8 memory cage rejects external buffers, so napi-rs copies the
/// bytes into a V8-owned buffer even on the `from_external` path
/// (<https://www.electronjs.org/blog/v8-memory-cage>). Counting it keeps the
/// copy budget honest instead of claiming a zero-copy path the runtime cannot
/// provide.
pub fn record_boundary_copy(len: usize) {
    BOUNDARY_COPIES.fetch_add(1, Ordering::Relaxed);
    BOUNDARY_BYTES.fetch_add(len as u64, Ordering::Relaxed);
}

/// A snapshot that had to be cloned out of its cache before crossing the seam.
pub fn record_cache_clone(len: usize) {
    CACHE_CLONES.fetch_add(1, Ordering::Relaxed);
    BYTES_OUT.fetch_add(len as u64, Ordering::Relaxed);
}

pub fn snapshot_json() -> String {
    serde_json::json!({
        "enabled": enabled(),
        "requests": REQUESTS.load(Ordering::Relaxed),
        "binaryRequests": BINARY_REQUESTS.load(Ordering::Relaxed),
        "bytesIn": BYTES_IN.load(Ordering::Relaxed),
        "bytesOut": BYTES_OUT.load(Ordering::Relaxed),
        "boundaryCopies": BOUNDARY_COPIES.load(Ordering::Relaxed),
        "boundaryBytes": BOUNDARY_BYTES.load(Ordering::Relaxed),
        "cacheClones": CACHE_CLONES.load(Ordering::Relaxed),
    })
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_boundary_copies_separately_from_cache_clones() {
        let before = BOUNDARY_COPIES.load(Ordering::Relaxed);
        record_boundary_copy(10);
        record_cache_clone(20);
        assert_eq!(BOUNDARY_COPIES.load(Ordering::Relaxed), before + 1);
        assert!(BOUNDARY_BYTES.load(Ordering::Relaxed) >= 10);
    }
}
