# basalt-kanban — Native Kanban Board (obsidian-kanban Format)

Lossless round-trip engine for the Obsidian kanban-plugin board format
(ADR-042): parse a board note's markdown into a typed model and serialize it
back byte-identical. Self-contained Rust core — no host runtime, no business state,
no vault access; the `features/kanban/` leaf owns the UI and drives this crate
as the board's "StateManager".

Depends on `serde` (derive) only.

## Public API

- `parse_kanban(content: &str) -> KanbanResult<KanbanBoard>` — markdown → board model. Never fails on weird *content* (unmatched lines become verbatim raw entries); only on structure that would make a byte-exact rewrite impossible
- `serialize_kanban(board: &KanbanBoard) -> String` — board model → markdown; `serialize_kanban(parse_kanban(x)) == x` byte-for-byte
- `create_untitled_board() -> String` — Obsidian-default new-board shell: `To Do (0)` / `In Progress (0)` / `Done (0)` lanes + `kanban-plugin: board` frontmatter
- `is_kanban_content(content: &str) -> bool` — marker-authoritative classification: true when frontmatter carries `kanban-plugin: board|list|table` and the note parses structurally; anything else soft-fails to markdown (ADR-042 §2.7)
- `KanbanError` / `KanbanResult` — `UnterminatedFrontmatter`, `ContentAfterArchive`
- `KanbanBoard`, `Lane`, `LaneEntry`, `Card`, `CardMetadata`, `Archive` — typed model

## Modules

| Module | Provides |
| ------ | -------- |
| `parse` | Markdown → model line-walker. Folder split by concern: `line_recognizers` (lane titles + `(n)` WIP suffix, thematic breaks, checkbox card prefixes), `metadata` (trailing `^blockid` extraction, `@date`/`@@time`/`#tags` scanning — no regex dep), `error` (`KanbanError`/`KanbanResult`), `tests` |
| `serialize` | Model → markdown (verbatim emitter) |
| `types` | `KanbanBoard`/`Lane`/`Card`/`CardMetadata`/`Archive` model; `LaneEntry` serialized untagged (`Card` object \| `Raw` string) |

## Key invariants

- **Lossless by construction** — every structural element (frontmatter block,
  heading line, thematic break, `%% kanban:settings` codeblock, stray/blank
  lines) is stored verbatim in position, so parse → serialize is
  byte-identical, including the file's trailing-newline state. The round-trip
  harness over 12 checked-in fixtures (`tests/fixtures/`) gates this contract.
- **`title_raw` is authoritative** — card text (classic `@YYYY-MM-DD` dates,
  `@@HH:MM` times, `#tags`, `[[links]]`, inline `key::` fields, ` ^blockid`)
  stays verbatim; parsed `CardMetadata` is display-only and never written
  back.
- **Soft-fail** — parse errors are structure-only (unterminated frontmatter,
  content after the archive section); callers hand the note back as markdown
  rather than guessing.

## Documentation
- ADR-042: [Native Kanban Board — Obsidian kanban-plugin Format Compatibility](../../docs/adr/native-features/042-native-kanban-board.md)

## Tests

```sh
cargo test -p basalt-kanban   # unit tests + fixture round-trip (15 tests)
```