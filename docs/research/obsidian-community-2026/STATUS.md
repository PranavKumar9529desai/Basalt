# Implementation Status — Community Research Feature Directions

> **Purpose:** Living supply-side companion to reports `01`–`04`. The reports record
> what Obsidian users ask for; this file records what Basalt has actually shipped,
> verified against code. Future discussions start here instead of re-deriving state.
>
> **Last verified:** 2026-12-20, on `feat/533-inline-fields` (#533 + #534).
> `bun run lint`, desktop typecheck, and targeted Rust tests pass (named below).

Legend: ✅ done · ◐ partial · ❌ not done (deliberately deferred or unstarted)

---

## Category A — Databases / Bases / DQL

### A1. Sub-file & inline data in Bases

| # | Capability | Status |
| :--- | :--- | :--- |
| A1.1 | Inline `- [ ]` tasks as rows — `source: tasks` | ✅ Done |
| A1.2 | Inline tasks as derived columns on file rows | ✅ Done |
| A1.3 | Inline `key:: value` fields queryable like frontmatter | ✅ Done |
| A1.4 | Inline `key:: value` fields **editable** like frontmatter | ✅ Done |
| A1.5 | Inline table editing + write-back | ✅ Done for file rows, task rows, and inline fields |

**Verdict:** the sub-file data direction is shipped: tasks as rows, derived task
aggregates, and editable inline fields on both the Files source (note-body inline
fields) and the Tasks source (task-line inline fields). Per-note single-scan
mutation batching remains deferred follow-up work [derived] (scope decision in
#532; the per-mutation loop is preserved).

#### A1.1 Tasks as rows (`source: tasks`) — ✅ Done

- `BaseSource::{Files, Tasks}` parsed from the top-level `.base` `source:` key
  (`crates/basalt-bases/src/config.rs`, `enum BaseSource`), mirrored to the renderer
  as `BaseResult.source`.
- `collect_task_rows` (`crates/basalt-bases/src/query.rs`) calls
  `basalt_tables::build_task_rows_collecting` → one row per inline checkbox across
  the vault. Row identity is `path#line` (`task_row_id`), with a stale-line
  description token so edits refuse a shifted line rather than rewriting the wrong
  task.
- Both the stateless slice and the cached `BaseQuerySession` path use the same
  producer, including per-note deltas.
- UI: `BaseSourcePicker.tsx` (Files | Tasks segmented control) wired through the
  toolbar; `patch_base` in Rust seeds the task default column order
  (`description`, `status`, `due`, `priority`, …) when switching source (ADR-0135).
- Tests (passing):
  `query::tests::tasks_source_yields_one_row_per_task`,
  `query::tests::tasks_source_without_order_resolves_task_default_columns`,
  `query::tests::tasks_source_syncs_per_note_delta`,
  `mutate_base_properties_task_row_rewrites_only_that_line` (NAPI),
  `BasesToolbar.test.tsx` "switches the base source between files and tasks".

#### A1.2 Inline tasks as derived columns on file rows — ✅ Done

- `insert_task_aggregates` (`query.rs`) materializes `tasks.total`, `tasks.done`,
  and `tasks.open` on every file row from the note's inline tasks. Real frontmatter
  of the same name wins on collision (author-defined key kept verbatim).
- Catalog descriptors in `crates/basalt-bases/src/catalog/defs.rs`
  (`TASK_AGGREGATE_DEFS`): read-only Number columns in the File group, so they are
  pickable in the Properties UI only once discovered.
- Cached sessions keep aggregates up to date across file deltas.
- Tests (passing):
  `query::tests::file_rows_carry_derived_task_aggregates`,
  `query::tests::session_delta_keeps_task_aggregates`.
- Note: counts only — a percentage/progress formula is expressed through ordinary
  Base formulas over `tasks.done` / `tasks.total` (no dedicated percentage column).

#### A1.3 Inline `key:: value` queryable — ✅ Done

- Parser extracts `key:: value` (including `[key:: value]` and `(key:: value)`) into
  `FileMetadata.inline_fields` (`crates/basalt-parser/src/metadata/inline_fields.rs`);
  task-scoped inline fields are parsed in `task_scan.rs` and exposed through
  `TaskData.inline_fields()`.
- Note-body inline fields are merged into page rows in
  `crates/basalt-tables/src/page_row.rs::merge_inline_fields` (frontmatter wins on
  exact key collision; repeated inline keys collapse to a list; canonical-key
  aliases are also emitted). Task-row inline fields are merged in
  `crates/basalt-tables/src/task_row.rs` and override signifier-derived dates.
- Therefore inline fields participate in DQL and Bases filters/sort/columns like
  frontmatter.
- Test (passing): `basalt-tables` `query_execution::inline_fields_queryable_and_frontmatter_wins_on_collision`.

#### A1.4 Inline `key:: value` editable — ✅ Done

- `crates/basalt-parser/src/metadata/inline_fields.rs` adds an offset-aware
  `locate_inline_fields` alongside the value-only scanner. It shares the scanner's
  rules for bare `key:: value`, `[key:: value]`, `(key:: value)`, list prefixes,
  wrappers, code fences, inline code, and task-line slices, returning exact byte
  ranges without persisting spans in `FileMetadata` (the 80-byte layout invariant is
  untouched) [derived] (`crates/basalt-types/src/metadata.rs` layout test;
  `basalt-parser` locator tests).
- `crates/basalt-bases/src/catalog.rs`: note-body inline properties carry
  `PropertyOrigin::InlineField` and task-line inline properties carry
  `PropertyOrigin::InlineTask`; both are `editable: true` in their existing groups
  with unchanged icons/presentation. `file.*`, `formula.*`, `tasks.total|done|open`,
  task internal keys, and `fullyCompleted` stay read-only.
- `crates/basalt-tables/src/page_row.rs` and `task_row.rs` record projected inline
  provenance; task-line inline fields win over signifier-derived fields and the
  containing note's frontmatter, and repeated inline keys collapse into a list.
- `crates/basalt-bases/src/mutator.rs` (+ `mutator/frontmatter.rs`, `mutator/inline.rs`, `mutator/inline/edit.rs`, `mutator/task.rs`) routes each row/key from current text:
  - **Task row:** task-line inline field first (including signifier-date overrides
    and parent-frontmatter shadows), then the built-in task grammar serializer, then
    containing-note frontmatter; internal keys remain read-only.
  - **File row:** exact frontmatter key first, then note-body inline occurrence, then
    create/update frontmatter.
  - Key matching is exact raw key first, then canonical lowercase/hyphen; inline
    `Set`/`Clear`/empty `Set`/`ListAdd`/`ListRemove` preserve non-target bytes and
    LF/CRLF, collapse repeated occurrences on scalar `Set`, refuse multi-item list
    `Set`, and reject control characters. Clearing a bare task field keeps the
    checkbox line; clearing a delimited token removes one adjacent space.
- The optional `target` hint (`frontmatter | inlineBody | inlineTask`) is carried on
  `NotePropertyMutation` and `PropertyUndoPayload`; undo/redo returns cleared inline
  fields to the inline target, and the renderer forwards it through the existing
  `usePropertyEditor` seam. Generated TypeScript includes `PropertyOrigin`'s
  `inlinefield`, `PropertyTarget`, and updated mutation/undo payload types.
- Tests (passing): `catalog::tests::dynamic_merge_inline_and_collision_rules`,
  `catalog::tests::files_inline_fields_are_editable_inline_origin_without_changing_presentation`,
  `query::tests::files_catalog_marks_projected_inline_fields_origin_without_hiding_frontmatter_winners`,
  `query::tests::tasks_catalog_exposes_editable_inline_task_fields_and_projection_winner`,
  `mutator::tests::inline::inline_fields_edit_all_forms_and_preserve_non_target_bytes`,
  `mutator::tests::task_inline::task_inline_fields_edit_forms_and_preserve_prose_and_crlf`,
  `mutator::tests::task_inline::task_inline_precedence_grammar_fallback_and_readonly_matrix`,
  `mutator::tests::task_inline::task_inline_list_operations_target_hint_undo_and_stale_guard`,
  NAPI `mutate_base_properties_edits_inline_fields_on_disk_and_requeries`,
  `mutate_base_properties_edits_inline_task_fields_and_requeries`,
  `mutate_base_properties_task_inline_bare_clear_undo_and_skip_codes`, and renderer
  `usePropertyEditor inline-field target hints`.
- **Deferred follow-up:** batch all mutations targeting one buffered note into one
  locator scan + single rewrite pass. Current correctness keeps the per-mutation
  path [derived] (story 38 of #532 defers single-scan batching; per-mutation tests
  cover the shipped behavior); no new external crates, ropes, or Markdown AST
  rewrite crates were added [derived] (Cargo manifest diff; `basalt-paste` reuses
  the shared `basalt-types` line-ending splitter).

#### A1.5 Inline table editing + write-back — ✅ Done for file rows, task rows, and inline fields

- **File rows → YAML frontmatter:** cell edits go through the single mutator
  `mutate_frontmatter_property` (`basalt-bases/src/mutator/frontmatter.rs`) via the
  batched NAPI command `mutate_base_properties`
  (`crates/basalt-napi/src/commands/bases/write.rs`, which calls
  `mutate_row_property_request` with a `RowPropertyRequest`). It preserves comments/unrelated keys,
  supports all seven property types, creates frontmatter when missing, removes keys
  on clear, and returns key-scoped undo metadata. The renderer gates editable cells on
  the catalog's `editable` flag (`editablePropertyIds` in `useBasesController`,
  `usePropertyEditor`, `BaseTableGrid`, `BulkEditBar`).
  Tests (passing): `mutator::tests::frontmatter::sets_text_property_preserving_comments_and_unrelated_keys`,
  `supports_all_seven_property_types_and_roundtrips_through_parser`,
  `creates_frontmatter_when_missing_and_removes_key_on_empty_or_last_list_remove`,
  `key_scoped_undo_preserves_concurrent_unrelated_edits`,
  NAPI `mutate_base_properties_batch_updates_notes_vault_and_returns_key_scoped_undo`.
- **Task rows → the checkbox line:** `mutate_row_property_guarded` splits `path#line`,
  parses the line with `basalt-task`, and rewrites only that line through the canonical
  task serializer while preserving every unnamed signifier. Supported writable fields:
  `description` (alias `text`), `status`, `checked`/`completed`, `priority`,
  `due`/`created`/`start`/`scheduled`/`completion`, `recurrence`, `tags`, plus
  task-line inline fields. `fullyCompleted` is derived and read-only.
  Parent-frontmatter keys deliberately edit the containing note; internal keys
  (`line`, `path`, `task`, `annotated`, `outlinks`, `section`, `id`, `dependsOn`) are
  read-only. Stale-line guard requires/exact-matches the projected description, and
  NAPI rejects task mutations without an `expected_line` guard.
  Tests (passing): `task_status_set_rewrites_only_that_line` (run),
  `task_due_set_preserves_other_signifiers`, `task_description_and_priority_clear`,
  `task_tags_list_add_and_remove`, `stale_guard_refuses_shifted_task_line`,
  `parent_frontmatter_key_delegates_and_internal_key_is_read_only`,
  NAPI `mutate_base_properties_task_row_rewrites_only_that_line`,
  `mutate_base_properties_task_row_refuses_stale_line`.
- **Inline `key:: value` lines:** the canonical mutator now rewrites note-body inline
  fields and task-line inline fields through the same batch command and write choke
  point, returns target-hinted undo payloads, and preserves all non-target bytes.
  NAPI task-row tests also cover skipping stale lines, internal keys, and invalid
  inline values (multi-item list `Set`, control characters).

---

## Remaining work around A1 (follow-ups)

1. **Deferred: per-note single-scan mutation batching.** Each mutation currently
   re-locates/parses the buffered note text separately. A later optimization can
   gather all mutations for one buffered note and apply them in one scan/rewrite pass
   without changing the mutation contract or skip semantics.
2. **Out-of-scope follow-ups:** quoting/escaping for inline-field values, byte-exact
   undo of removed delimited tokens/prose spacing, multi-item list `Set`, and
   structured inline-field editing in the raw Markdown editor or Properties panel.

Other Category A recommendations from the research breakdown (not started; keep for
future discussion, not part of this completed feature):

- **A2. Relational databases:** visual two-way Relation builder, point-and-click
  Rollups, optional single-file table/CSV data source. (No relation/rollup
  implementation found in `basalt-bases`.)
- **A3. Bases table ergonomics:** auto-wrapping row heights beyond the existing
  `rowHeight` presets, frozen first column, number formatting, reusable global
  formulas, custom non-alphabetical group order, conditional cell colours, static
  export serialization.
