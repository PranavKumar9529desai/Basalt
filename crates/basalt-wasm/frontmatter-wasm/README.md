# frontmatter-wasm — Keystroke-Path Frontmatter WASM Bridge

A minimal **standalone** WASM bridge for the synchronous YAML frontmatter
parser (ADR-015). It exposes a raw **C-ABI** surface (`alloc`/`parse`/`ptr`/`len`)
consumed from the editor's decoration state field so per-keystroke parsing
never blocks the UI thread.

It is **standalone** (its own `<workspace>`) so
`cargo build --target wasm32-unknown-unknown` here does not pull the whole repo
workspace (which cannot build for wasm). `cdylib` + `rlib`; the committed
artifact uses `[profile.wasm]` (`opt-level="z"`, fat LTO, stripped, aborting
panics) plus a pinned Binaryen `-Oz` pass. Consumed via `vite-plugin-wasm` `?init`.

## Public API (C-ABI)

All functions are `#[no_mangle]` `extern "C"`:

| Function       | Purpose                                            |
| -------------- | -------------------------------------------------- |
| `fm_alloc(cap)` | Allocate the input buffer in wasm linear memory     |
| `fm_parse(ptr, len)` | Parse the frontmatter at `ptr`/`len`; returns the JSON byte length (0 = failure); JSON is read via `fm_ptr()` |
| `fm_ptr()`     | Get the output JSON pointer (wasm-linear-memory offset) |
| `fm_len()`     | Get the output JSON byte length                     |

`fm_parse` returns a JSON-serialized `FrontmatterModel`
(from `basalt-types`). `thread_local!` buffers hold the input document and
JSON result so the JS side can copy them in/out via `fm_ptr`/`fm_len`.

## Build & verify

`scripts/build/build-frontmatter-wasm.sh` builds with `--profile wasm`, runs the
Binaryen size pass, copies the artifact into the editor feature and calls
`verify.mjs` on that committed copy. The guard parses a fixed fixture and
asserts the same model the pre-pass artifact produced (314 JSON bytes).

## Usage (frontend)

The editor's frontmatter decoration state invokes this synchronously on each
keystroke, pulls the JSON `FrontmatterModel`, and renders the frontmatter
widget without a round-trip to the main process. See
`apps/desktop/src/renderer/features/editor/lib/frontmatter-wasm.ts`.

## Documentation

- ADR-015: [Frontmatter Engine — Structured, Typed, First-Class Properties](../../../docs/adr/editor/0015-frontmatter-engine.md)
- ADR-012: [Editor Decoration Pipeline — Single-Pass Architecture](../../../docs/adr/editor/0012-editor-performance.md)
