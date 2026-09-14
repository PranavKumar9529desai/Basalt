# basalt-drawing — Native Drawing File Format (Excalidraw)

Parses and serializes `.excalidraw.md` shell files (Obsidian Excalidraw
plugin format) and raw `.excalidraw` JSON scene files (ADR-047). Basalt
always writes plain `json` scene blocks; the LZString
`compressed-json` variant is supported for reading.

The crate is self-contained: no Tauri, no business state.

Depends on `basalt-types`.

## Public API

- `parse_drawing_content(content) -> DrawingPayload` — detect shell vs raw
  format and extract the scene
- `serialize_drawing_content(data_json, existing_markdown) -> String` —
  emit a `.excalidraw.md` shell (marker-authoritative, round-trip safe)
- `is_drawing_content(content) -> bool` — marker sniff
- `extract_text_elements_from_json(data_json) -> Vec<String>` — plain-text
  extraction for search indexing
- `create_drawing_file`, `serialize_obsidian_markdown` — new-file emitter
- `atomic_write_file(path, content)` — temp + rename write

## Modules

| Module | Provides |
| ------ | -------- |
| `obsidian` | `.excalidraw.md` shell handling. Folder split by concern: `parse` (scene extraction + block-ref slicing), `serialize` (shell emission, chrono timestamps), `lzstring` (decompress base64 `compressed-json`), `tests` (round-trip harness over real fixtures) |
| `*` | Raw `.excalidraw` JSON path + marker routing live in `lib.rs` |

## Documentation
- ADR-047: [Native Drawing and Infinite Whiteboard Integration](../../docs/adr/047-native-drawing-infinite-canvas.md)

## Tests

```sh
cargo test -p basalt-drawing   # round-trip over 13 real fixtures
```