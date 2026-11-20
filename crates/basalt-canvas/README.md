# basalt-canvas — JSON Canvas Format (`.canvas` files)

Parses, serializes, and validates [JSON Canvas v1.0](https://jsoncanvas.org/spec/1.0)
`.canvas` files — the open infinite-canvas format used by Obsidian (ADR-028).
Nodes render in array order by z-index (first = bottom, last = top); groups are
nodes whose content renders behind other nodes.

The crate is self-contained: no host runtime, no `basalt-types`, no business state.
It is the contract between `.canvas` files on disk and every canvas feature,
and doubles as the interoperability surface for files written by Obsidian or
any other JSON Canvas implementation.

Depends only on `serde`, `serde_json`, `thiserror`.

## Public API

- `extract_text_from_json(data_json: &str) -> Vec<String>` — plain-text
  extraction from canvas text nodes, consumed by `basalt-vault`'s indexing
  pass so canvas bodies reach the full-text index
- `parse(json: &str) -> Result<CanvasDocument, CanvasError>` — parse JSON
  text into a document, running semantic validation on top of serde's
  structural checks
- `serialize(doc: &CanvasDocument) -> Result<String, CanvasError>` — emit
  compact JSON (no pretty-printing, matching Obsidian's own serializer) after
  validation, so byte-level diffs against Obsidian-written files stay minimal
- `validate(doc: &CanvasDocument) -> Result<(), CanvasError>` — semantic
  checks beyond serde structure
- `CanvasError` — typed errors: `Json` (malformed JSON), `DuplicateNodeId`,
  `DuplicateEdgeId`, `UnknownNode`, `BadSubpath`, plus reserved
  `NestedGroup` / `TooLarge` variants

## Types

| Type | Role |
| ---- | ---- |
| `CanvasDocument` | `{ nodes, edges }`; both optional per spec — empty `{}` is valid |
| `CanvasNode` | Discriminated enum over `Text` / `File` / `Link` / `Group`, serde-tagged on `"type"` |
| `TextNode` | Markdown text card (`text`) |
| `FileNode` | Vault file/attachment reference (`file`, optional `subpath`) |
| `LinkNode` | URL reference (`url`) |
| `GroupNode` | Visual container rendered behind contained nodes (`label`, `background`, `background_style`) |
| `NodeBase` | Flattened `id` / `x` / `y` / `width` / `height` / optional `color` shared by all node kinds |
| `CanvasEdge` | `id`, `from_node` / `to_node` (+ optional sides/ends), optional `color` / `label` |
| `CanvasColor` | Transparent `String` wrapper: hex `#RRGGBB` or spec preset `"1"`…`"6"`; helpers `is_preset`, `preset() -> Option<u8>`, `is_hex` |
| `Side` | `Top` / `Right` / `Bottom` / `Left` edge attachment |
| `EndShape` | `None` / `Arrow` endpoint shape |
| `BackgroundStyle` | `Cover` (default) / `Ratio` / `Repeat` |

## Validation guarantees

`validate` (called by both `parse` and `serialize`) enforces:

- node `id`s are unique; edge `id`s are unique
- every edge `from_node` / `to_node` references an existing node
- `FileNode::subpath`, when present, starts with `#` (heading/block subpath)

Unknown `type` values and malformed JSON fail with the structural
`Json` error. The `NestedGroup` and `TooLarge` error variants are declared
for future checks but are not yet emitted. Group nesting and size limits are
not currently enforced.

## Documentation

- ADR-028: [Infinite Canvas — Spatial Note Layout](../../docs/adr/spatial-views/0028-canvas-and-drawing.md)

## Tests

```sh
cargo test -p basalt-canvas   # round-trip, empty canvas, duplicate ids, dangling edges, all node kinds
```