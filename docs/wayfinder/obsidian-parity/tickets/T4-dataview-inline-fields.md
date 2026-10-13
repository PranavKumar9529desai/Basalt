# T4: Dataview — Inline Metadata Fields (`Key:: Value`) & `CALENDAR` Query Support

Part of #31

- **Type**: task
- **Status**: closed
- **Blocked by**: none

## Question

Close the two structural gaps between Basalt's DQL engine and `blacksmithgu/obsidian-dataview` (5.12M downloads): (1) inline body metadata (`Key:: Value`, `[Key:: Value]`, `(Key:: Value)`) invisible to queries; (2) `CALENDAR` query type unparseable.

## Context

**Upstream behavior.** Dataview builds its index from BOTH YAML frontmatter AND inline fields written directly in note bodies (`Basic Field:: Value`, `**Bold Field**:: Nice!`, `[field:: inline]`, hide-key `(field3:: key)`). Four query modes: DQL (`TABLE`/`LIST`/`TASK`/`CALENDAR`), inline expressions (`` `= this.file.name` ``), DataviewJS (`dv.pages()`, `dv.table()`, `dv.taskList()`), inline JS (`` `$= dv.current().file.mtime` ``).

**Basalt reality (verified 2026-10-12).** Strong DQL core, zero inline support:
- Parser `crates/basalt-parser/src/query/` (nom: `plan.rs`, `expr.rs`, `source.rs`, `ast.rs`): `QueryType` enum has ONLY `Table | List | Task` (see `ast.rs:1-7`). `CALENDAR` fails at parse.
- Engine `crates/basalt-tables/src/engine.rs`: `execute_query_with_root` pipeline (projection push-down → WHERE/SORT/GROUP BY/FLATTEN/LIMIT → TABLE/LIST emit; TASK early-dispatched). `MAX_EXPANDED_ROWS = 50_000` guard.
- Scanner `crates/basalt-parser/src/metadata.rs`: zero-AST byte scanner extracts frontmatter, wikilinks, tags, headings, block IDs, tasks. NO `::` inline-field pass — a note with `Author:: Herbert` indexes nothing queryable.
- `dataviewjs` / inline expressions: no JS execution environment anywhere in the codebase (grep `dataviewjs` = zero hits).

## Architecture — new files, not bloat

Do NOT sprinkle `::` handling through `metadata.rs`. Isolate the scanner + wire its output through the existing metadata types:

```
crates/basalt-parser/src/metadata/
  inline_fields.rs   # NEW: scan_inline_fields(line) -> Vec<(String, String)>; bare/bracket/paren forms
crates/basalt-types/src/
  metadata.rs        # EXTEND FileMetadata with inline_fields (decide Vec vs Map in-ticket; Vec preserves order+dups)
crates/basalt-tables/src/
  page_row.rs        # EXTEND PageRow materialization: inline fields join frontmatter in field resolution (frontmatter wins on collision — document it)
  output.rs          # EXTEND TABLE/LIST emitters if new field path needed
crates/basalt-parser/src/query/
  ast.rs + plan.rs   # EXTEND QueryType with Calendar + CALENDAR emitter (day-bucketed file.day grid)
```

Explicit non-goal (record in Resolution if challenged): `dataviewjs` / inline-JS execution — arbitrary JS in queries is a security + sandboxing epic of its own, NOT this ticket.

## What exactly needs to be done

- [x] `scan_inline_fields()`: streaming byte scan per line; key = text before `::` back to whitespace/`[`/`(`/line-start (trimmed); value = text after `::` to `]`/`)`/EOL (trimmed); skip empty key/value; no regex dep (house style: memchr byte scan).
- [x] Ingestion: call scanner from the metadata pass; store on `FileMetadata.inline_fields`; reindex path (`basalt-vault`) carries them without schema break.
- [x] Field resolution: `WHERE Author = "Herbert"`, `TABLE Author`, `SORT rating` resolve inline fields alongside frontmatter keys; define + document precedence (frontmatter > inline).
- [x] `CALENDAR` queries: `parse_query` accepts `CALENDAR <date-expr> FROM <source>`; emitter buckets notes by day for the viewed month (mirror Dataview's `file.day` semantics against daily-note filenames/frontmatter dates).
- [x] Characterization tests: bare/bold/bracket/paren forms, multi-field line, empty-key rejection, frontmatter-vs-inline precedence, CALENDAR bucketing fixture.

## References (primary sources — read before coding)

- Plugin repo: https://github.com/blacksmithgu/obsidian-dataview
- README (data model + 4 query modes): https://raw.githubusercontent.com/blacksmithgu/obsidian-dataview/master/README.md
- Full reference: https://blacksmithgu.github.io/obsidian-dataview/
- Query structure: https://github.com/blacksmithgu/obsidian-dataview/blob/master/docs/docs/queries/structure.md
- DQL vs JS vs inline: https://github.com/blacksmithgu/obsidian-dataview/blob/master/docs/docs/queries/dql-js-inline.md
- JS API reference: https://github.com/blacksmithgu/obsidian-dataview/blob/master/docs/docs/api/code-reference.md
- Basalt seams: `crates/basalt-parser/src/query/ast.rs`, `crates/basalt-parser/src/query/plan.rs`, `crates/basalt-parser/src/metadata.rs`, `crates/basalt-tables/src/engine.rs`, `crates/basalt-tables/src/page_row.rs`, `crates/basalt-tables/src/output.rs`

## Search terms for the agent

- `blacksmithgu obsidian-dataview inline fields Key Value syntax`
- `obsidian dataview file.day calendar query`
- `dataview TABLE LIST TASK CALENDAR query types`
- `dataview inline expression backtick equals this.file`
- `dataviewjs dv.pages dv.table API`

## Acceptance

- `Author:: Herbert` / `[rating:: 5]` indexed and queryable via WHERE/TABLE/SORT; precedence documented + tested; `CALENDAR` parses and buckets; frontmatter-only vaults byte-identical behavior; full `basalt-parser` + `basalt-tables` suites green; no index-time regression on 25k-note bench.

## Resolution

Implemented `scan_inline_fields` in `crates/basalt-parser/src/metadata/inline_fields.rs` with `memchr::memmem` fast-exit, fenced/inline code skipping, and list/checkbox prefix stripping. Extended `FileMetadata` with `inline_fields: Vec<(String, String)>` (`#[serde(default)]`). Added `inline_str_to_typed` in `basalt-types` and `merge_inline_fields` in `crates/basalt-tables/src/page_row.rs` (YAML frontmatter wins over both raw and canonical Dataview keys; duplicate inline keys collapse into `TypedValue::List`). Extended `QueryType::Calendar(Option<Box<Expr>>)` in `basalt-parser` and added `file.day` resolution + day-bucketed `execute_calendar_query` in `basalt-tables`. `dataviewjs` / arbitrary JS execution remains explicitly out of scope for security/sandboxing.
