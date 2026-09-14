# basalt-kanban — Native Kanban Board (obsidian-kanban Format)

Parses and serializes the obsidian-kanban plugin's markdown format
(ADR-050): lossless round-trip of cards, lanes, archived items, and
`%%cardMetadata%%` inline metadata.

Depends on `basalt-types`.

## Public API

- `parse_kanban(content) -> KanbanResult<KanbanBoard>` — markdown → board model
- `serialize_kanban(board) -> String` — board model → markdown
- `create_untitled_board() -> KanbanBoard` — new-board scaffolding
- `is_kanban_content(content) -> bool` — format sniff
- `KanbanBoard`, `Lane`, `LaneEntry`, `Card`, `CardMetadata`, `Archive` —
  data model

## Modules

| Module | Provides |
| ------ | -------- |
| `parse` | Markdown → model. Folder split by concern: `line_recognizers` (lane titles, thematic breaks, card prefixes), `metadata` (block ids, `%%…%%` metadata, fixed fields, dates), `error` (`KanbanError`/`KanbanResult`), `tests` (8 unit tests + fixtures) |
| `serialize` | Model → markdown (lossless emitter) |
| `types` | `KanbanBoard`/`Lane`/`Card`/`CardMetadata`/`Archive` model |

## Documentation
- ADR-050: [Native Kanban Board — Obsidian kanban-plugin Format Compatibility](../../docs/adr/050-native-kanban-board.md)

## Tests

```sh
cargo test -p basalt-kanban   # lossless round-trip (15 tests)
```