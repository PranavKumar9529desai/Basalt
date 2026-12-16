# frontmatter-wasm — Keystroke-Path Frontmatter WASM Bridge

A minimal **standalone** WASM bridge for the synchronous YAML frontmatter
parser (ADR-015). It exposes a raw **C-ABI** surface (`alloc`/`parse`/`ptr`/`len`)
consumed from the editor's decoration state field so per-keystroke parsing
never blocks the UI thread.

It is **standalone** (its own `<workspace>`) so
`cargo build --target wasm32-unknown-unknown` here does not pull the whole repo
workspace (which cannot build for wasm). `cdylib` + `rlib`; the committed
artifact uses `[profile.wasm]` (`opt-level = 3`, fat LTO, stripped, aborting
panics) plus a pinned Binaryen `-Oz` pass. Consumed via `vite-plugin-wasm` `?init`.

The opt-level was chosen by measurement (ADR-0140 decision 34): over a
25,000-document parse pass (alloc→write→parse per document, interleaved
rounds, median of two runs on a loaded machine), `opt-level = 3` was ~1.8×
faster than `"z"` (2.9–3.2s vs 5.4–5.8s per pass). Post-Binaryen sizes:
292,212 B (O3) vs 236,409 B (`"z"`). Parsing sits on the keystroke path, so
the latency win outweighs the ~56 KB size cost. Re-measure the same way
before changing `[profile.wasm]`.

## Public API (C-ABI)

All functions are `#[no_mangle]` `extern "C"`:

| Function       | Purpose                                            |
| -------------- | -------------------------------------------------- |
| `fm_alloc(cap)` | Allocate the input buffer in wasm linear memory; returns 0 when `cap` exceeds the 64 MiB input cap |
| `fm_parse(ptr, len)` | Parse the frontmatter at `ptr`/`len`; returns the JSON byte length, 0 = no model, or a negative error code (below); JSON is read via `fm_ptr()` |
| `fm_ptr()`     | Get the output JSON pointer (wasm-linear-memory offset); 0 when there is no result |
| `fm_len()`     | Get the output JSON byte length                     |

`fm_parse` error codes (ADR-0140 decision 33 — errors, never panics, since
the artifact aborts on panic): `-1` = called before any successful
`fm_alloc`; `-2` = `ptr` is not the base offset `fm_alloc` returned. An
error clears any previous result (`fm_ptr()`/`fm_len()` read 0), and a
corrected call on the same instance succeeds.

`fm_parse` returns a JSON-serialized `FrontmatterModel`
(from `basalt-types`). `thread_local!` buffers hold the input document and
JSON result so the JS side can copy them in/out via `fm_ptr`/`fm_len`.

## Build & verify

`scripts/build/build-frontmatter-wasm.sh` builds with `--profile wasm`, runs the
Binaryen size pass, copies the artifact into the editor feature and calls
`verify.mjs` on that committed copy. The guard parses a fixed fixture and
asserts the same model the pre-pass artifact produced (314 JSON bytes), and
probes the ABI error codes above.

Freshness gate (ADR-0140 decision 32): `scripts/build/check-frontmatter-wasm.sh`
rebuilds and hash-compares against the committed artifact — stale fails,
fresh passes. It runs from `bun run lint` only when frontmatter Rust paths
changed in the working tree, and in CI via the path-filtered
`wasm-freshness` workflow with the pinned toolchain from
`rust-toolchain.toml`. After changing any frontmatter Rust, run
`bun run build:wasm:frontmatter` and commit the artifact.

## Usage (frontend)

The editor's frontmatter decoration state invokes this synchronously on each
keystroke, pulls the JSON `FrontmatterModel`, and renders the frontmatter
widget without a round-trip to the main process. See
`apps/desktop/src/renderer/features/editor/lib/frontmatter-wasm.ts`.

## Documentation

- ADR-015: [Frontmatter Engine — Structured, Typed, First-Class Properties](../../../docs/adr/editor/0015-frontmatter-engine.md)
- ADR-012: [Editor Decoration Pipeline — Single-Pass Architecture](../../../docs/adr/editor/0012-editor-performance.md)
