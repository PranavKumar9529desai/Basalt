//! Minimal WASM bridge for the synchronous frontmatter parser and the
//! canonical wikilink subpath/outline recognizer (ADR-0145) — keystroke-path
//! work that must not block on a round trip to the main process.
//!
//! Exposes a C-ABI surface consumed by `frontmatter-wasm.ts` and
//! `wikilink-wasm.ts` via vite-plugin-wasm `?init` (same path as
//! `crates/graph-wasm`). Build with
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

use basalt_parser::SpanCursor;

/// `fm_parse` was called before any successful `fm_alloc`.
pub const FM_ERR_NOT_ALLOCATED: i32 = -1;
/// `fm_parse` offset does not match the base of the buffer `fm_alloc` returned.
pub const FM_ERR_OFFSET_MISMATCH: i32 = -2;
/// A subpath call ran before `wl_alloc_selector`.
pub const WL_ERR_SELECTOR_NOT_ALLOCATED: i32 = -3;
/// A subpath call's selector offset does not match its owned buffer.
pub const WL_ERR_SELECTOR_OFFSET_MISMATCH: i32 = -4;
/// A link-rule call received a payload that is not valid JSON/shape.
pub const WL_ERR_BAD_PAYLOAD: i32 = -5;
/// A document-item result could not be serialized to JSON.
pub const FM_ERR_SERIALIZE: i32 = -6;
/// The subpath selected nothing in the document.
pub const WL_NO_MATCH: i32 = 0;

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
    static INPUT: RefCell<Option<Vec<u8>>> = const { RefCell::new(None) };
    // Serialized JSON result of the last parse, read back via `fm_ptr` +
    // `fm_len`. One parse result at a time is enough — reads happen on the
    // same synchronous call stack.
    static RESULT: RefCell<Option<Vec<u8>>> = const { RefCell::new(None) };
    // The subpath selector written by `wl_alloc_selector` (UTF-8). Separate
    // from INPUT because a resolve needs the document text and the selector
    // alive at the same time.
    static SELECTOR: RefCell<Option<Vec<u8>>> = const { RefCell::new(None) };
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

fn fail(code: i32) -> i32 {
    RESULT.with(|r| *r.borrow_mut() = None);
    code
}

fn publish(bytes: Vec<u8>) -> i32 {
    let len = i32::try_from(bytes.len()).unwrap_or(i32::MAX);
    RESULT.with(|r| *r.borrow_mut() = Some(bytes));
    len
}

/// Read the document text from the `fm_alloc` buffer, validating the offset.
fn document_text(offset: u32, len: u32) -> Result<String, i32> {
    INPUT.with(|input| {
        let input = input.borrow();
        let Some(buf) = input.as_ref() else {
            return Err(FM_ERR_NOT_ALLOCATED);
        };
        if offset != buf.as_ptr() as u32 {
            return Err(FM_ERR_OFFSET_MISMATCH);
        }
        Ok(String::from_utf8_lossy(&buf[..(len as usize).min(buf.len())]).into_owned())
    })
}

/// Allocate the selector (subpath) buffer for `wl_resolve`. Returns 0 above
/// [`FM_MAX_INPUT_BYTES`].
#[no_mangle]
pub extern "C" fn wl_alloc_selector(capacity: u32) -> u32 {
    if capacity > FM_MAX_INPUT_BYTES {
        return 0;
    }
    SELECTOR.with(|selector| {
        let buf = vec![0u8; capacity as usize];
        let ptr = buf.as_ptr() as u32;
        *selector.borrow_mut() = Some(buf);
        ptr
    })
}

fn selector_text(offset: u32, len: u32) -> Result<String, i32> {
    SELECTOR.with(|selector| {
        let selector = selector.borrow();
        let Some(buf) = selector.as_ref() else {
            return Err(WL_ERR_SELECTOR_NOT_ALLOCATED);
        };
        if offset != buf.as_ptr() as u32 {
            return Err(WL_ERR_SELECTOR_OFFSET_MISMATCH);
        }
        Ok(String::from_utf8_lossy(&buf[..(len as usize).min(buf.len())]).into_owned())
    })
}

/// Resolve `[[Note#subpath]]` against the document text in the `fm_alloc`
/// buffer. Returns the byte length of `{kind, from, to, label, dedent, marker,
/// text}` with UTF-16 offsets, [`WL_NO_MATCH`] when the subpath selects
/// nothing, or a negative ABI error code.
#[no_mangle]
pub extern "C" fn wl_resolve(
    input_offset: u32,
    input_len: u32,
    selector_offset: u32,
    selector_len: u32,
) -> i32 {
    let text = match document_text(input_offset, input_len) {
        Ok(text) => text,
        Err(code) => return fail(code),
    };
    let subpath = match selector_text(selector_offset, selector_len) {
        Ok(subpath) => subpath,
        Err(code) => return fail(code),
    };
    let Some(matched) = basalt_parser::subpath::resolve_subpath(&text, &subpath) else {
        return fail(WL_NO_MATCH);
    };
    let mut cursor = SpanCursor::new();
    cursor.advance_to(matched.from, &text);
    let from = cursor.utf16_idx;
    let marker = matched.marker.map(|(start, end)| {
        cursor.advance_to(start, &text);
        let start = cursor.utf16_idx;
        cursor.advance_to(end, &text);
        (start, cursor.utf16_idx)
    });
    cursor.advance_to(matched.to, &text);
    let to = cursor.utf16_idx;
    let kind = match matched.kind {
        basalt_parser::SubpathKind::Heading => "heading",
        basalt_parser::SubpathKind::Block => "block",
        basalt_parser::SubpathKind::Footnote => "footnote",
    };
    let rendered = basalt_parser::subpath_text(&text, &matched);
    publish(
        serde_json::to_vec(&serde_json::json!({
            "kind": kind,
            "from": from,
            "to": to,
            "label": matched.label,
            "dedent": matched.dedent,
            "marker": marker,
            "text": rendered,
        }))
        .unwrap_or_default(),
    )
}

/// Scan the document text in the `fm_alloc` buffer for headings and block ids.
/// Returns the byte length of `{headings, blocks}` JSON or a negative error.
#[no_mangle]
pub extern "C" fn wl_outline(input_offset: u32, input_len: u32) -> i32 {
    let text = match document_text(input_offset, input_len) {
        Ok(text) => text,
        Err(code) => return fail(code),
    };
    let outline = basalt_parser::subpath::scan_outline(&text);
    let headings: Vec<_> = outline
        .headings
        .into_iter()
        .map(|heading| {
            serde_json::json!({
                "text": heading.text,
                "level": heading.level,
                "line": heading.line,
            })
        })
        .collect();
    publish(
        serde_json::to_vec(&serde_json::json!({
            "headings": headings,
            "blocks": outline.blocks,
        }))
        .unwrap_or_default(),
    )
}

/// Scan the document text in the `fm_alloc` buffer for heading items in
/// document order. Returns the byte length of
/// `{"items": [{kind, label, depth, line}]}` JSON or a negative error.
#[no_mangle]
pub extern "C" fn wl_document_items(input_offset: u32, input_len: u32) -> i32 {
    let text = match document_text(input_offset, input_len) {
        Ok(text) => text,
        Err(code) => return fail(code),
    };
    let items: Vec<_> = basalt_parser::scan_document_items(&text)
        .into_iter()
        .map(|item| {
            serde_json::json!({
                "kind": item.kind.as_str(),
                "label": item.label,
                "depth": item.depth,
                "line": item.line,
            })
        })
        .collect();
    match serde_json::to_vec(&serde_json::json!({ "items": items })) {
        Ok(bytes) => publish(bytes),
        Err(_) => fail(FM_ERR_SERIALIZE),
    }
}

/// Clean heading text for writing inside `[[#...]]`: JSON string result.
#[no_mangle]
pub extern "C" fn wl_heading_link(input_offset: u32, input_len: u32) -> i32 {
    let text = match document_text(input_offset, input_len) {
        Ok(text) => text,
        Err(code) => return fail(code),
    };
    let cleaned = basalt_parser::subpath::heading_link_text(&text);
    publish(serde_json::to_vec(&cleaned).unwrap_or_default())
}

/// Canonical link lookup for the renderer's tree index and unresolved-link
/// creation. INPUT holds the raw link text; SELECTOR holds the source note path
/// (length 0 = unknown). Publishes JSON
/// `{text, key, scope, path}`: `text` is case-preserving canonical target text,
/// `key` the lowercase lookup key, `scope` one of `source|exact|key` and `path`
/// the case-preserving path the link names.
#[no_mangle]
pub extern "C" fn wl_link_lookup(
    input_offset: u32,
    input_len: u32,
    source_offset: u32,
    source_len: u32,
) -> i32 {
    let raw = match document_text(input_offset, input_len) {
        Ok(text) => text,
        Err(code) => return fail(code),
    };
    let source = if source_len == 0 {
        None
    } else {
        match selector_text(source_offset, source_len) {
            Ok(text) => Some(text),
            Err(code) => return fail(code),
        }
    };
    let text = basalt_types::link_key::canonical_link_target(&raw);
    let (scope, key, path) = match basalt_types::link_key::link_lookup(&raw, source.as_deref()) {
        basalt_types::link_key::LinkLookup::SourceNote => {
            ("source", String::new(), source.clone().unwrap_or_default())
        }
        basalt_types::link_key::LinkLookup::ExactPath(key) => {
            let path = if let Some(rooted) = text.strip_prefix('/') {
                rooted.trim_start_matches('/').to_string()
            } else {
                basalt_types::link_key::relative_path_from(source.as_deref().unwrap_or(""), &text)
            };
            ("exact", key, path)
        }
        basalt_types::link_key::LinkLookup::Key(key) => ("key", key, text.clone()),
    };
    publish(
        serde_json::to_vec(&serde_json::json!({
            "text": text,
            "key": key,
            "scope": scope,
            "path": path,
        }))
        .unwrap_or_default(),
    )
}

/// Compare two link candidates with the canonical Rust ordering. INPUT holds
/// the source note path; SELECTOR holds JSON `[aPath, aRank, bPath, bRank]`.
/// Publishes `-1 | 0 | 1`.
#[no_mangle]
pub extern "C" fn wl_compare_candidates(
    input_offset: u32,
    input_len: u32,
    selector_offset: u32,
    selector_len: u32,
) -> i32 {
    let source = match document_text(input_offset, input_len) {
        Ok(text) => text,
        Err(code) => return fail(code),
    };
    let payload = match selector_text(selector_offset, selector_len) {
        Ok(text) => text,
        Err(code) => return fail(code),
    };
    let Ok((a_path, a_rank, b_path, b_rank)) =
        serde_json::from_str::<(String, u8, String, u8)>(&payload)
    else {
        return fail(WL_ERR_BAD_PAYLOAD);
    };
    let (Some(a_rank), Some(b_rank)) = (
        basalt_types::link_key::LinkRank::from_wire(a_rank),
        basalt_types::link_key::LinkRank::from_wire(b_rank),
    ) else {
        return fail(WL_ERR_BAD_PAYLOAD);
    };
    let order = basalt_types::link_key::compare_link_candidates(
        &source,
        (&a_path, a_rank),
        (&b_path, b_rank),
    );
    let value = match order {
        std::cmp::Ordering::Less => -1,
        std::cmp::Ordering::Equal => 0,
        std::cmp::Ordering::Greater => 1,
    };
    publish(serde_json::to_vec(&value).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reset() {
        INPUT.with(|i| *i.borrow_mut() = None);
        SELECTOR.with(|s| *s.borrow_mut() = None);
        RESULT.with(|r| *r.borrow_mut() = None);
    }

    fn write(buf: &mut [u8], bytes: &[u8]) {
        // SAFETY: `buf` is the live allocation the ABI just returned and
        // `bytes` fits inside it; wasm linear memory is the only target.
        unsafe { std::ptr::copy_nonoverlapping(bytes.as_ptr(), buf.as_mut_ptr(), bytes.len()) }
    }

    fn read_result() -> String {
        RESULT.with(|r| {
            r.borrow()
                .as_ref()
                .map(|bytes| String::from_utf8_lossy(bytes).into_owned())
                .unwrap_or_default()
        })
    }

    #[test]
    fn resolve_returns_utf16_range_and_rendered_text() {
        reset();
        let doc = "Intro\n# Héad\nbody ^blk\n";
        let doc_bytes = doc.as_bytes();
        let input = fm_alloc(doc_bytes.len() as u32);
        INPUT.with(|i| write(i.borrow_mut().as_mut().unwrap(), doc_bytes));
        let selector = wl_alloc_selector(6);
        SELECTOR.with(|s| write(s.borrow_mut().as_mut().unwrap(), b"^BLK"));

        let len = wl_resolve(input, doc_bytes.len() as u32, selector, 4);
        assert!(len > 0);
        assert_eq!(fm_len() as i32, len);
        let json: serde_json::Value = serde_json::from_str(&read_result()).unwrap();
        assert_eq!(json["kind"], "block");
        assert_eq!(json["text"], "body");
        assert_eq!(json["from"], 13);
        assert_eq!(json["to"], 17);
    }

    #[test]
    fn resolve_misses_are_zero_and_abi_errors_are_negative() {
        reset();
        assert_eq!(wl_resolve(0, 0, 0, 0), FM_ERR_NOT_ALLOCATED);
        let input = fm_alloc(4);
        INPUT.with(|i| write(i.borrow_mut().as_mut().unwrap(), b"# A\n"));
        assert_eq!(wl_resolve(input, 4, 0, 0), WL_ERR_SELECTOR_NOT_ALLOCATED);
        let selector = wl_alloc_selector(4);
        SELECTOR.with(|s| write(s.borrow_mut().as_mut().unwrap(), b"nope"));
        assert_eq!(
            wl_resolve(input, 4, selector + 1, 4),
            WL_ERR_SELECTOR_OFFSET_MISMATCH
        );
        assert_eq!(wl_resolve(input, 4, selector, 4), WL_NO_MATCH);
        assert_eq!(fm_ptr(), 0);
    }

    #[test]
    fn outline_and_heading_link_use_the_canonical_recognizer() {
        reset();
        let doc = "# Real\n\nPara ^id\n";
        let input = fm_alloc(doc.len() as u32);
        INPUT.with(|i| write(i.borrow_mut().as_mut().unwrap(), doc.as_bytes()));
        assert!(wl_outline(input, doc.len() as u32) > 0);
        let json: serde_json::Value = serde_json::from_str(&read_result()).unwrap();
        assert_eq!(json["headings"][0]["text"], "Real");
        assert_eq!(json["blocks"][0], "id");

        let raw = "A: B # C";
        let input = fm_alloc(raw.len() as u32);
        INPUT.with(|i| write(i.borrow_mut().as_mut().unwrap(), raw.as_bytes()));
        assert!(wl_heading_link(input, raw.len() as u32) > 0);
        assert_eq!(read_result(), "\"A B C\"");
    }

    #[test]
    fn document_items_publishes_plain_heading_labels() {
        reset();
        assert_eq!(wl_document_items(0, 0), FM_ERR_NOT_ALLOCATED);

        let doc = "---\ntitle: t\n---\n# **`Head`**\n\nplain paragraph\n\n## Sub `head`\n```\n# fenced\n```\n";
        let input = fm_alloc(doc.len() as u32);
        INPUT.with(|i| write(i.borrow_mut().as_mut().unwrap(), doc.as_bytes()));
        assert_eq!(wl_document_items(input + 1, doc.len() as u32), FM_ERR_OFFSET_MISMATCH);

        let len = wl_document_items(input, doc.len() as u32);
        assert!(len > 0);
        assert_eq!(fm_len() as i32, len);
        let json: serde_json::Value = serde_json::from_str(&read_result()).unwrap();
        assert_eq!(
            json["items"],
            serde_json::json!([
                { "kind": "heading", "label": "Head", "depth": 1, "line": 4 },
                { "kind": "heading", "label": "Sub head", "depth": 2, "line": 8 },
            ])
        );
    }

    #[test]
    fn link_lookup_and_compare_use_the_canonical_rules() {
        reset();
        let write_input = |text: &str| {
            let bytes = text.as_bytes();
            let ptr = fm_alloc(bytes.len() as u32);
            INPUT.with(|i| write(i.borrow_mut().as_mut().unwrap(), bytes));
            (ptr, bytes.len() as u32)
        };
        let write_selector = |text: &str| {
            let bytes = text.as_bytes();
            let ptr = wl_alloc_selector(bytes.len() as u32);
            SELECTOR.with(|s| write(s.borrow_mut().as_mut().unwrap(), bytes));
            (ptr, bytes.len() as u32)
        };
        let read_json =
            || -> serde_json::Value { serde_json::from_str(&read_result()).expect("json result") };

        let (input, input_len) = write_input(" ../Up ");
        let (selector, selector_len) = write_selector("Notes/Sub/A.md");
        assert!(wl_link_lookup(input, input_len, selector, selector_len) > 0);
        let json = read_json();
        assert_eq!(json["text"], "../Up");
        assert_eq!(json["key"], "notes/up");
        assert_eq!(json["scope"], "exact");
        assert_eq!(json["path"], "Notes/Up");

        let (input, input_len) = write_input("Missing\\|Alias");
        let (selector, selector_len) = write_selector("");
        assert!(wl_link_lookup(input, input_len, selector, selector_len) > 0);
        let json = read_json();
        assert_eq!(json["text"], "Missing");
        assert_eq!(json["key"], "missing");
        assert_eq!(json["scope"], "key");
        assert_eq!(json["path"], "Missing");

        let (input, input_len) = write_input("notes\\sub");
        let (selector, selector_len) = write_selector("");
        assert!(wl_link_lookup(input, input_len, selector, selector_len) > 0);
        assert_eq!(read_json()["key"], "notes/sub");

        let (input, input_len) = write_input("#Heading");
        let (selector, selector_len) = write_selector("a.md");
        assert!(wl_link_lookup(input, input_len, selector, selector_len) > 0);
        assert_eq!(read_json()["scope"], "source");

        let (input, input_len) = write_input("projects/Source.md");
        let (selector, selector_len) =
            write_selector(r#"["projects/plan.md",3,"archive/plan.md",3]"#);
        assert!(wl_compare_candidates(input, input_len, selector, selector_len) > 0);
        assert_eq!(read_result(), "-1");

        let (selector, selector_len) = write_selector("not json");
        assert_eq!(
            wl_compare_candidates(input, input_len, selector, selector_len),
            WL_ERR_BAD_PAYLOAD
        );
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
