# basalt-drawing — Native Drawing File Format (Excalidraw)

Parses and serializes `.excalidraw.md` shell files (Obsidian Excalidraw
plugin format) and raw `.excalidraw` JSON scene files (ADR-039). Basalt
always writes plain `json` scene blocks; the LZString
`compressed-json` variant is supported for reading only. Drawings render as
embeds in every surface per ADR-027.

The crate is self-contained: no host runtime, no business state.

Depends on `basalt-types` (the `## Drawing` fence marker), `serde`,
`serde_json`, `chrono`, and `thiserror`.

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
| `*` | Raw `.excalidraw` JSON path, marker routing, and frontmatter timestamp extraction live in `lib.rs` |

## Tests

```sh
cargo test -p basalt-drawing
```

The crate's inline unit tests cover drawing parsing, serialization,
Obsidian-shell handling, and text extraction. There is no `tests/` directory
and none is required for CI. (Atomic writes are the app layer's concern —
`commands/kanban.rs::atomic_write_file` is the canonical one.)

## Documentation
- ADR-039: [Native Drawing and Infinite Whiteboard Integration](../../docs/adr/spatial-views/039-native-drawing-infinite-canvas.md)
- ADR-027: [Embed Rendering — Real Media in Every Surface](../../docs/adr/editor/027-embed-rendering.md)
