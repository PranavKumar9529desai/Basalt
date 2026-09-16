# basalt-drawing — Native Drawing File Format (Excalidraw)

Parses and serializes `.excalidraw.md` shell files (Obsidian Excalidraw
plugin format) and raw `.excalidraw` JSON scene files (ADR-047). Basalt
always writes plain `json` scene blocks; the LZString
`compressed-json` variant is supported for reading only. Drawings render as
embeds in every surface per ADR-034.

The crate is self-contained: no Tauri, no business state.

Depends on `serde`, `serde_json`, `chrono`, `tempfile`, `thiserror`
(no `basalt-types`).

## Public API

- `parse_drawing_content(content: &str) -> DrawingPayload` — detect shell vs
  raw format and extract the scene (decompressing `compressed-json` sources)
- `serialize_drawing_content(data_json: &str, existing_markdown: Option<&str>)
  -> String` — writer dispatch on what exists on disk: `None` (or a non-shell
  file) → `create_drawing_file`; an existing Obsidian shell →
  `serialize_obsidian_markdown` (surgical in-place update, only the
  `## Drawing` fenced block changes)
- `is_drawing_content(content: &str) -> bool` — classification authority:
  marker sniff over Obsidian shell, raw JSON, or compressed scene block
- `extract_text_elements_from_json(data_json: &str) -> Vec<String>` —
  plain-text extraction from active text elements for search indexing
- `create_drawing_file(data_json: &str) -> String` — canonical new
  `.excalidraw.md` shell (frontmatter, `EXCALIDRAW VIEW` notice,
  `# Excalidraw Data` + `## Text Elements` mirror, fenced `## Drawing`)
- `serialize_obsidian_markdown(data_json: &str, existing: &str) -> String` —
  in-place `## Drawing` block replacement, other sections preserved
  byte-for-byte; synthesizes a missing hull/`## Text Elements` section
- `atomic_write_file(path: &Path, content: &str) -> std::io::Result<()>` —
  temp-file-in-same-dir + rename write, no partial files
- `EMPTY_DRAWING_JSON: &str` — fallback empty Excalidraw scene (transparent
  canvas so the editor surface colour shows through)
- `DrawingPayload` — `data_json` (raw scene string, decompressed when the
  source was compressed), `text_elements`, `raw_markdown`, and `created` /
  `updated` (`Option<String>` ISO-8601 frontmatter timestamps)
- `obsidian::is_obsidian_excalidraw_format(content: &str) -> bool` — shell
  sniff (`# Excalidraw Data`, `excalidraw-plugin: parsed`, `` ```compressed-json ``)
- `obsidian::decompress_from_base64(input: &str) -> Option<String>` — LZString
  `decompressFromBase64` for read-only `compressed-json` support

## Modules

| Module | Provides |
| ------ | -------- |
| `obsidian` | `.excalidraw.md` shell handling. Split by concern: `parse` (scene extraction + block-ref slicing), `serialize` (shell emission, chrono timestamps), `lzstring` (decompress base64 `compressed-json`), `tests` (unit tests with an inline compressed fixture) |
| `*` | Raw `.excalidraw` JSON path, marker routing, frontmatter timestamp extraction, and atomic writes live in `lib.rs` |

## Tests

```sh
cargo test -p basalt-drawing
```

The round-trip harness lives in `tests/round_trip.rs` (integration, ADR-047
§9 verification gate): every real vault fixture must parse → serialize →
re-parse to a byte-identical scene landing in the Obsidian shell. Fixtures
are discovered at runtime in the repo-root `Excalidraw/` directory — 12
fixture files today (13 entries incl. one asset dir, `Fixing Bugs of
Table.excalidraw/`, which the harness excludes). Missing directory (CI
checkout) → the test skips; it is a harness, not a unit-test gate.

## Documentation
- ADR-047: [Native Drawing and Infinite Whiteboard Integration](../../docs/adr/047-native-drawing-infinite-canvas.md)
- ADR-034: [Embed Rendering — Real Media in Every Surface](../../docs/adr/034-embed-rendering.md)