//! Minimal WASM bridge for the YAML frontmatter engine — the synchronous
//! keystroke-path parser, so per-keystroke frontmatter parsing never blocks
//! on a round trip to the main process.
//!
//! Exposes a C-ABI surface consumed by `frontmatter-wasm.ts` via
//! vite-plugin-wasm `?init` (same path as `crates/graph-wasm`). Build with
//! `cargo build --target wasm32-unknown-unknown --release` from this crate's
//! directory (see scripts/build/build-frontmatter-wasm.sh).
//!
//! This is the **synchronous keystroke-path** parser: the editor calls
//! `fm_parse` synchronously inside the decoration state field, so the per-view
//! model is always fresh on the very same transaction that changed the
//! frontmatter. The async IPC parser (`parse_frontmatter` host command) is
//! reserved for the indexer / cold paths (ADR-015 rule 2).
//!
//! ABI failures are error codes, never panics (the artifact is built with
//! `panic = "abort"`, so a panic would trap the whole instance): `fm_parse`
//! returns a negative code and clears any stale result, so the caller can
//! retry with a corrected call on the same instance.

use std::cell::RefCell;

/// `fm_parse` was called before any successful `fm_alloc`.
pub const FM_ERR_NOT_ALLOCATED: i32 = -1;
/// `fm_parse` offset does not match the base of the buffer `fm_alloc` returned.
pub const FM_ERR_OFFSET_MISMATCH: i32 = -2;

/// Largest input `fm_alloc` will reserve in wasm linear memory. A single
/// note's text is orders of magnitude smaller; the cap exists so a bogus
/// capacity cannot force a multi-gigabyte allocation that traps the instance.
pub const FM_MAX_INPUT_BYTES: u32 = 64 * 1024 * 1024;

// Plain comments, not doc comments: items produced by `thread_local!` cannot
// carry rustdoc (unused_doc_comments).
thread_local! {
    // Input buffer written from JS via `fm_alloc` (bytes of the document text
    // as UTF-8). Held in a `thread_local!` (never a `static mut`) so the pointer
    // returned to JS stays valid for the alloc→write→parse sequence.
    static INPUT: RefCell<Option<Vec<u8>>> = RefCell::new(None);
    // Serialized JSON result of the last parse, read back via `fm_ptr` +
    // `fm_len`. One parse result at a time is enough — reads happen on the
    // same synchronous call stack.
    static RESULT: RefCell<Option<Vec<u8>>> = RefCell::new(None);
}

/// Allocate `capacity` bytes of wasm linear memory for the JS side to write
/// the document text into. Returns the buffer offset, or 0 when `capacity`
/// exceeds [`FM_MAX_INPUT_BYTES`] (0 is never a live buffer offset here).
#[no_mangle]
pub extern "C" fn fm_alloc(capacity: u32) -> u32 {
    if capacity > FM_MAX_INPUT_BYTES {
        return 0;
    }
    INPUT.with(|i| {
        let buf = vec![0u8; capacity as usize];
        let ptr = buf.as_ptr() as u32;
        *i.borrow_mut() = Some(buf);
        ptr
    })
}

/// Parse the document text held in the input buffer. `input_offset` is the
/// linear-memory byte offset returned by `fm_alloc`. Returns the byte length
/// of the serialized JSON model at `fm_ptr()`/`fm_len()`, 0 when there is no
/// model (serialization failure), or a negative error code
/// ([`FM_ERR_NOT_ALLOCATED`] / [`FM_ERR_OFFSET_MISMATCH`]) when the call
/// violates the alloc→write→parse sequence. Errors never panic and clear any
/// previous result, so a corrected retry on the same instance succeeds.
#[no_mangle]
pub extern "C" fn fm_parse(input_offset: u32, input_len: u32) -> i32 {
    INPUT.with(|i| {
        let input_buf = i.borrow();
        let Some(input) = input_buf.as_ref() else {
            RESULT.with(|r| *r.borrow_mut() = None);
            return FM_ERR_NOT_ALLOCATED;
        };

        // SAFETY: `input_offset` must equal `input.as_ptr() as u32` (the linear-memory
        // byte address of the buffer we own). We verify this and derive the slice from
        // our Vec — no raw pointer from the caller is ever dereferenced. A mismatch
        // is a caller bug we report as an error code, not an `assert_eq!` panic.
        if input_offset != input.as_ptr() as u32 {
            RESULT.with(|r| *r.borrow_mut() = None);
            return FM_ERR_OFFSET_MISMATCH;
        }

        let len = (input_len as usize).min(input.len());
        let text = String::from_utf8_lossy(&input[..len]).into_owned();
        let model = basalt_parser::frontmatter::parse_frontmatter(&text);
        match serde_json::to_vec(&model) {
            Ok(bytes) => {
                let len = i32::try_from(bytes.len()).unwrap_or(i32::MAX);
                RESULT.with(|r| *r.borrow_mut() = Some(bytes));
                len
            }
            Err(_) => {
                RESULT.with(|r| *r.borrow_mut() = None);
                0
            }
        }
    })
}

/// Offset of the serialized JSON result in wasm linear memory.
#[no_mangle]
pub extern "C" fn fm_ptr() -> u32 {
    RESULT.with(|r| r.borrow().as_ref().map(|b| b.as_ptr() as u32).unwrap_or(0))
}

/// Byte length of the serialized JSON result.
#[no_mangle]
pub extern "C" fn fm_len() -> u32 {
    RESULT.with(|r| r.borrow().as_ref().map(|b| b.len() as u32).unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reset() {
        INPUT.with(|i| *i.borrow_mut() = None);
        RESULT.with(|r| *r.borrow_mut() = None);
    }

    #[test]
    fn parse_before_alloc_is_an_error_code_not_a_panic() {
        reset();
        assert_eq!(fm_parse(0, 0), FM_ERR_NOT_ALLOCATED);
        assert_eq!(fm_ptr(), 0);
        assert_eq!(fm_len(), 0);
    }

    #[test]
    fn offset_mismatch_is_an_error_code_and_the_next_call_recovers() {
        reset();
        let ptr = fm_alloc(4);
        assert_ne!(ptr, 0);
        assert_eq!(fm_parse(ptr + 1, 4), FM_ERR_OFFSET_MISMATCH);
        assert_eq!(fm_ptr(), 0);
        let out = fm_parse(ptr, 0);
        assert!(out > 0, "corrected retry must succeed on the same instance");
        assert_eq!(fm_len() as i32, out);
    }

    #[test]
    fn oversized_alloc_is_refused() {
        reset();
        assert_eq!(fm_alloc(FM_MAX_INPUT_BYTES + 1), 0);
        assert_eq!(fm_parse(0, 0), FM_ERR_NOT_ALLOCATED);
    }
}
