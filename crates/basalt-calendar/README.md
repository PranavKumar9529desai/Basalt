# basalt-calendar — Core Calendar Note Format (Marker Markdown Notes)

The calendar's "StateManager": parse a calendar note's markdown into a typed
model and serialize it back (ADR-051). A dedicated crate mirroring the house
layout (`basalt-kanban`, `basalt-task`, `basalt-drawing`) — self-contained
Rust core, no host runtime, no business state, no vault access. The
`features/calendar/` leaf owns the UI and drives this crate.

Storage is an `.md` file: `calendar-plugin: calendar` frontmatter plus one
fenced ` ```ics ` block holding the `VCALENDAR` text. The `VEVENT` engine is
the former calendar plugin's ICS subset moved verbatim — the storage decision
is what changed (ADR-051 §1).

Depends on `serde` (derive) + `serde_json` only.

## Public API

- `parse_calendar(content: &str) -> CalendarResult<CalendarModel>` — markdown → model. Fails on structure only (see `CalendarError`); a note that fails is handed back to the router as plain markdown
- `serialize_calendar(model: &CalendarModel) -> String` — model → markdown, round-trip fidelity for frontmatter, shell lines, prefix/suffix
- `is_calendar_content(content: &str) -> bool` — marker-authoritative classification: true when frontmatter carries `calendar-plugin: calendar` **and** the note parses structurally; anything else soft-fails to markdown (ADR-042 §2.7 precedent)
- `frontmatter_has_calendar_marker(frontmatter: &str) -> bool` — the marker check on its own
- `parse_vevents(raw: &str) -> Vec<CalendarEvent>` — bare `VCALENDAR` text → events, no frontmatter contract
- `create_untitled_calendar() -> String` — new-note shell (marker frontmatter + empty `VCALENDAR`)
- `wrap_raw_vcalendar(raw: &str) -> String` — wrap a raw `.ics` asset into a marker note (the `import_calendar` path; explicit-only, never automatic)
- `preserve_unknown_lines(model: &mut CalendarModel, existing: &str)` — carry lines the model doesn't model (`RRULE`, `ATTENDEE`, `VTIMEZONE`) through a rewrite
- `CalendarError` — `MissingFrontmatter`, `UnterminatedFrontmatter`, `MissingMarker`, `MissingIcsBlock`, `MalformedVcalendar`
- `CalendarModel`, `CalendarEvent` — typed model

## Modules

| Module | Provides |
| ------ | -------- |
| `parse` | Markdown → model. Frontmatter fence split, marker check, fenced-block extraction, `VEVENT` line parser, `tests` |
| `serialize` | Model → markdown (verbatim emitter), unknown-line preservation, untitled shell, raw wrap |
| `types` | `CalendarModel` / `CalendarEvent`, `frontmatter_has_calendar_marker`, `has_calendar_marker()`, `tests` |

## Key invariants

- **Lossless by construction** — frontmatter block, `VCALENDAR` shell lines
  outside any `VEVENT`, and the text before/after the fenced block all ride the
  model verbatim (`shell_lines`, `prefix`, `suffix`), so parse → serialize
  keeps foreign ICS content intact instead of dropping what it doesn't model.
- **Marker-authoritative** — the frontmatter marker gates everything. A plain
  note, malformed frontmatter, or missing block opens as markdown, never as a
  half-parsed calendar.
- **Display text is unescaped in the model** — `CalendarEvent.title` /
  `description` are unescaped; the raw ICS escaping is re-applied on serialize,
  so the leaf never handles escape sequences.
- **Non-standard fields round-trip on purpose** — `X-BASALT-COLOR` paints the
  event chip; other ICS readers ignore it, we keep it.

## Documentation
- ADR-051: [Core Calendar — Marker Markdown Notes, Not the `.ics` Plugin](../../docs/adr/native-features/051-core-calendar-markdown-notes.md)
- ADR-042 (marker-route precedent): [Native Kanban Board](../../docs/adr/native-features/042-native-kanban-board.md)

## Tests

```sh
cargo test -p basalt-calendar   # inline unit tests (11 tests)
```
