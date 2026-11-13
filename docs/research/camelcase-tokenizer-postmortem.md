# CamelCase Tokenizer Postmortem & Reconstruction Guide

> **Status:** Reverted to standard `en_stem` / `SimpleTokenizer` pipeline.  
> **Target Subsystem:** `crates/basalt-search` (Tantivy full-text index).  
> **Root Incident:** Vault indexing hung indefinitely at `0 / 1,015 notes (0%)`, causing full UI lockups on note open and search.

---

## 1. What the CamelCase Tokenizer Was Supposed to Do

In Obsidian and developer workspaces, notes frequently contain CamelCase, PascalCase, and mixed-alphanumeric identifiers:
- `CroPia` -> should match queries for `cro` or `pia`
- `FastAPI` -> should match `fast` or `api`
- `RwLock` -> should match `rw` or `lock`
- `Agent2` -> should match `agent`

### The Problem With Standard Tantivy
Tantivy's `SimpleTokenizer` only splits text on whitespace and non-alphanumeric punctuation. Under `SimpleTokenizer`:
- `FastAPI` is indexed as a single token: `fastapi` (after lowercasing and stemming).
- A search query for `"api"` or `"lock"` produces zero full-text matches unless the user manually writes wildcard queries or prefix searches on the exact beginning of the identifier.

### The Objective
Introduce a custom `CamelCaseFilter` into the Tantivy text analyzer pipeline (`"basalt_text"`):
```text
Raw Text -> SimpleTokenizer -> CamelCaseFilter -> LowerCaser -> Stemmer -> Inverted Index
```
The filter was designed to decompose compound tokens into their constituent sub-words and inject both the original word and its sub-words into the token stream.

---

## 2. Why It Was Reverted (The Root Cause of the Freeze)

When deployed in commit `83688611`, the application froze immediately after vault selection or cache clearing. The index progress toast stalled at:
```text
Indexing vault... 0 / 1,015 notes (0%)
```

### The Breakdown Chain
```mermaid
flowchart TD
    A["feed_tantivy acquires search_slot.write()"] --> B["Tantivy IndexWriter.add_document()"]
    B --> C["CamelCaseFilter processes Note 0 body text"]
    C --> D["TokenStream position/offset invariant violation or buffer stall"]
    D --> E["IndexWriter worker thread hangs / never advances"]
    E --> F["search_slot.write() lock never released"]
    F --> G["Any file open (open_note) or search query hangs waiting for search lock"]
    G --> H["pre-Electron Chromium host frontend freezes completely waiting for IPC"]
```

### Technical Root Causes in `crates/basalt-search/src/tantivy/tokenizer/camel_case.rs`

#### 1. Tokenizer Wrapper Statefulness Violation
In Tantivy, tokenizers are registered once and cloned or shared across threads by `IndexWriter`:
```rust
// BUGGY PATTERN:
#[derive(Clone)]
pub struct CamelCaseFilterWrapper<T> {
    inner: T,
    parts: Vec<Token>, // <- Stateful buffer stored on the wrapper!
}

impl<T: Tokenizer> Tokenizer for CamelCaseFilterWrapper<T> {
    type TokenStream<'a> = CamelCaseTokenStream<'a, T::TokenStream<'a>>;

    fn token_stream<'a>(&'a mut self, text: &'a str) -> Self::TokenStream<'a> {
        self.parts.clear();
        CamelCaseTokenStream {
            tail: self.inner.token_stream(text),
            parts: &mut self.parts, // <- Borrows wrapper's heap buffer!
        }
    }
}
```
Tantivy's `IndexWriter` uses an internal thread pool for multi-segment indexing. Storing reusable buffers inside the `Tokenizer` struct rather than encapsulating state strictly inside the `TokenStream` creates re-entrancy and cross-stream aliasing hazards during concurrent document ingestion.

#### 2. Position and Offset Invariant Breaches
In `CamelCaseTokenStream::advance`:
```rust
if sub_words.len() > 1 {
    let orig = self.tail.token().clone();
    for sub in sub_words.into_iter().rev() {
        if sub != token_lower {
            let mut t = orig.clone();
            t.text = sub;
            self.parts.push(t);
        }
    }
}
```
Every sub-word pushed into `self.parts` inherited:
- The exact same `orig.position`.
- The exact same `orig.offset_from` and `orig.offset_to`.

In Tantivy's inverted index format:
- Tokens must have valid, monotonically increasing positions unless explicitly designated as synonyms using `position_length`.
- Emitting multiple tokens with identical full-span byte offsets and identical positions causes the downstream Tantivy postings writer to stall or trigger internal indexing assertions during segment construction.

#### 3. Write-Lock Choke Point
`feed_tantivy` in `crates/basalt-napi/src/core/indexing.rs` processes batches of notes under a write lock:
```rust
let mut search_guard = search_slot.write();
if let Some(search) = &mut *search_guard {
    for note in &prepared_batch {
        let _ = search.update_document_tantivy_only(...);
    }
}
```
Because the Tantivy worker hung during token processing on the very first document, the `search_slot.write()` lock was held indefinitely. Any frontend action that needed the search state (such as search queries or file-opening hooks) queued behind this lock and froze the app.

---

## 3. How a Future Agent Can Properly Rebuild It

If re-implementing CamelCase sub-word search in the future, follow one of these two safe architectures:

### Safe Pattern A: Fully Self-Contained TokenStream with Valid Offsets

1. **Keep `TokenFilterWrapper` stateless:**
   ```rust
   pub struct CamelCaseTokenStream<T> {
       tail: T,
       buffered_tokens: Vec<Token>, // Owned entirely by the stream instance
   }
   ```
2. **Calculate real byte offsets for sub-words:**
   Do not clone `orig.offset_from` and `orig.offset_to`. Use the character index from `s.char_indices()` so each sub-token carries its true byte range within the source text:
   ```rust
   t.offset_from = orig.offset_from + sub_start;
   t.offset_to = orig.offset_from + sub_end;
   ```
3. **Handle positions monotonically:**
   Increment `t.position` monotonically for sequential sub-tokens, or set `position_length` accurately if emitting them as position-sharing synonym tokens.

### Safe Pattern B: Pre-Tokenizer String Decomposition (Recommended)

Instead of intercepting Tantivy's low-level token stream during indexing:
1. In `crates/basalt-search/src/search_state.rs` (`prepare_document_search_body`):
   When extracting document text for search indexing, run `split_camel_case` directly on the input string to append decomposed sub-words at the end of the text body.
2. Let Tantivy's built-in, battle-tested `SimpleTokenizer` + `LowerCaser` + `Stemmer` (`"en_stem"`) index the resulting clean text.
3. **Advantage:** Zero custom unsafe `TokenStream` state logic, zero risk of locking the `IndexWriter`, and 100% compatibility with Tantivy's multi-threaded segment writers.

---

## 4. Verification Gate Required Before Future Re-introduction

Any PR or commit adding custom Tantivy tokenizers MUST include a multi-threaded stress test:
```rust
#[test]
fn test_multithreaded_bulk_indexing() {
    // 1. Create ram index with custom analyzer
    // 2. Spawn 4 threads indexing 1,000 real markdown documents with code snippets
    // 3. Commit and query both original and sub-word tokens
    // 4. Verify completion within <500ms without thread starvation or deadlocks
}
```
