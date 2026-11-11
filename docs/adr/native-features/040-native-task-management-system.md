# ADR-040: Native Task Management System

**Decision (TL;DR):** Native tasks: Rust scanner + signifiers + `tasks` queries (Obsidian Tasks-parity)

**Status:** Accepted (2026-09-10)
**Date:** 2026-09-10
**Extends:** ADR-020 (DQL Query Engine), ADR-021 (DQL Aggregation), ADR-034 (Zero-AST Scanner + SIMD), ADR-037 (DQL Execution & Optimization), ADR-029 (Core Plugin Architecture)

---

## 1. Context & Motivation

### The Obsidian Tasks Plugin Gap

The [Obsidian Tasks plugin](https://github.com/obsidian-tasks-group/obsidian-tasks) (4.1M downloads, v8.2.2) is the fourth most popular community plugin. It transforms standard markdown checkboxes (`- [ ] ...`) into a structured task management system with dates, priorities, recurrence, dependencies, and a query language. It is the de facto task management layer for Obsidian power users.

**Obsidian Tasks runs entirely in JavaScript.** Every vault open triggers a regex scan of every `.md` file to extract task metadata. On a 25k-note vault, this takes 2–5 seconds and invalidates on every file save. The query engine, date parsing, recurrence calculation, and urgency scoring are all JS — no SIMD, no parallel parsing, no compiled optimization.

**Basalt already has the foundational pieces to build a strictly superior native implementation:**

| Obsidian Tasks Capability | Basalt Existing Piece                                                                   | Gap                                                     |
| ------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Regex task scanning       | ADR-034 SIMD metadata scanner (`basalt-parser/src/metadata.rs`)                         | Scanner does not parse `- [ ]` lines today              |
| Query language (custom)   | DQL engine (`basalt-tables`) with `DataCommand::Task` + `execute_task_query`            | No task-specific WHERE/SORT/GROUP predicates            |
| Code block rendering      | DQL widget (`packages/editor/src/block-widgets/dql-widget.ts`) detects `tasks` lang tag | No dedicated task query widget with task-specific UX    |
| Checkbox toggle           | `task-list.ts` (`packages/editor/src/input/`) renders and toggles checkboxes            | No status cycle, no signifier parsing, no date handling |
| Settings                  | Zustand settings store (`features/settings/settings-data.ts`) + declarative sections    | No task-specific settings                               |
| Dock panels               | View registry (`app-shell/registrations.ts`) + SideDock pattern                         | No Tasks board view                                     |

**The opportunity:** build a native task management system that is architecturally identical to Obsidian Tasks (same emoji signifiers, same query semantics, same user expectations) but runs 10–50× faster due to Rust scanning, and extends it with a kanban board view, native date pickers, and zero-plugin-load-time integration.

### What This ADR Defines

A complete native task management feature for Basalt, covering:

1. **Data model** — `TaskData` struct parsed from markdown checkbox lines
2. **Scanner extension** — ADR-034 scanner parses task signifiers during the existing SIMD pass
3. **Query language** — ` ```tasks ``` ` blocks with Obsidian Tasks-compatible filter/sort/group syntax
4. **Editor enhancements** — Priority badges, date chips, status cycling, enhanced checkbox widget
5. **Create/Edit modal** — Form UI for task creation with all fields
6. **Task Board dock** — Kanban view over tasks (like Obsidian's Tasks Overview plugin)
7. **Settings** — Global filter, status sequence, date behavior, recurrence options
8. **Commands + keybindings** — Palette commands, toggle hotkey, board view shortcut

---

## 2. Task Data Model

### 2.1 Markdown Line Format

A task line follows the Obsidian Tasks convention:

```markdown
- [x] Buy groceries 🔺 🔁 every week on Monday 🛫 2024-01-01 📅 2024-01-07 ⏳ 2024-01-05 ➕ 2024-01-01
```

The line is decomposed into:

| Component            | Position                               | Example                                                               |
| -------------------- | -------------------------------------- | --------------------------------------------------------------------- |
| List marker          | Start                                  | `- `, `* `, `1. `                                                     |
| Checkbox             | After marker                           | `[x]`                                                                 |
| Description          | After checkbox, before first signifier | `Buy groceries`                                                       |
| Priority signifier   | Inline, any position                   | `🔺` (highest), `⏫` (high), `🔼` (medium), `🔽` (low), `⏬` (lowest) |
| Recurrence signifier | Inline, any position                   | `🔁 every week on Monday`                                             |
| Start date           | Inline, any position                   | `🛫 2024-01-01`                                                       |
| Due date             | Inline, any position                   | `📅 2024-01-07`                                                       |
| Scheduled date       | Inline, any position                   | `⏳ 2024-01-05`                                                       |
| Created date         | Inline, any position                   | `➕ 2024-01-01`                                                       |
| Done date            | Inline, any position                   | `✅ 2024-01-07`                                                       |
| Cancelled date       | Inline, any position                   | `❌ 2024-01-06`                                                       |
| Task ID              | Inline, any position                   | `🆔 task-1`                                                           |
| Depends-on           | Inline, any position                   | `⛔ task-1`                                                           |
| On-completion        | Inline, any position                   | `🏁 delete` or `🏁 keep`                                              |
| Tags                 | Inline, any position                   | `#work`, `#urgent`                                                    |

**Order of signifiers does not matter.** The scanner processes them greedily left-to-right, consuming each emoji + its value.

### 2.2 Status Types

The checkbox character determines the status type:

| Character   | Status Type   | Matches `not done`? | Behavior                             |
| ----------- | ------------- | ------------------- | ------------------------------------ |
| ` ` (space) | `NON_TASK`    | No                  | Not a task — ignored by queries      |
| ` ` (empty) | `TODO`        | Yes                 | Default task state                   |
| `/`         | `IN_PROGRESS` | Yes                 | Currently being worked on            |
| `?`         | `ON_HOLD`     | Yes                 | Paused / awaiting input              |
| `x`         | `DONE`        | No                  | Completed — auto-adds done date      |
| `X`         | `DONE`        | No                  | Completed (alternate symbol)         |
| `-`         | `CANCELLED`   | No                  | Cancelled — auto-adds cancelled date |

**Unknown symbols** (any character not in the above set) are treated as `TODO` with status name `Unknown` and next symbol `x`.

### 2.3 Priority Levels

| Emoji    | Name    | Numeric Rank | Display            |
| -------- | ------- | ------------ | ------------------ |
| `🔺`     | Highest | 0            | Red badge          |
| `⏫`     | High    | 1            | Orange badge       |
| `🔼`     | Medium  | 2            | Yellow badge       |
| _(none)_ | None    | 3            | No badge (default) |
| `🔽`     | Low     | 4            | Blue badge         |
| `⏬`     | Lowest  | 5            | Gray badge         |

### 2.4 Recurrence Rules

After the `🔁` signifier, the recurrence rule text starts with `every`:

```
every 3 days
every weekday                    → Mon–Fri
every week on Monday
every week on Tuesday, Friday
every 2 weeks
every 3 weeks on Friday
every 2 months
every month on the 1st
every month on the last
every month on the last Friday
every month on the 2nd last Friday
every 6 months on the 2nd Wednesday
every January on the 15th
every year
```

Optional suffix: `when done` — next occurrence calculated from completion date instead of original date.

**Recurrence rule parsing:** The rule text is stored verbatim. On task completion, the Rust recurrence engine calculates the next occurrence date using the `rrule` crate (RFC 5545 compliant). This is a Phase 2 concern — Phase 1 stores the rule text and renders it; recurrence expansion on completion is deferred.

### 2.5 Date Priority for Recurrence

When calculating the next occurrence, the reference date is chosen in priority order:

1. Due date (`📅`)
2. Scheduled date (`⏳`) — unless `removeScheduledOnRecurrence` is enabled
3. Start date (`🛫`)

When `removeScheduledOnRecurrence` is enabled:

1. Due date
2. Start date
3. Scheduled date

### 2.6 `TaskData` Struct

`TaskData` (Rust, in `crates/basalt-types/src/task.rs`) holds all fields from the line format tables above: `line` (u32), `description` (String), `status` (TaskStatus enum), `priority` (TaskPriority enum), six `Option<NaiveDate>` fields for dates, `recurrence` (Option<String>), `recurrence_when_done` (bool), `tags` (Vec<String>), `id`, `depends_on`, `on_completion`, and `span_start`/`span_end` (u32) for CM6 positioning. It derives `Serialize`/`Deserialize` for bincode caching. The `FileMetadata` struct (`basalt-types/src/metadata.rs`) gains a `tasks: Vec<TaskData>` field with `#[serde(default)]` for backward-compatible deserialization of old caches.

---

## 3. Scanner Extension (ADR-034 Integration)

### 3.1 Design Principle

The ADR-034 scanner already performs a zero-AST byte scan of every markdown file in two tiers:

- **Tier 1 (ASCII fast-path):** `memchr3` + single-byte comparisons, zero allocations, O(1) spans.
- **Tier 2 (Unicode fallback):** `SpanCursor` for multi-byte characters.

Task line parsing slots into `scan_body_tokens_ascii()` / `scan_body_tokens_unicode()` as a new scan case, triggered when bytes match `- [` or `* [` or a digit + `. [`.

**No extra I/O.** Task parsing runs during the same `extract_metadata()` call that already scans for tags, links, headings, and block IDs. The scanner is called once per file during indexing (ADR-052 parallel map) and during incremental reindex (background mtime sync).

---

## 4. Task Query Language

The ` ```tasks ``` ` code block uses a **line-based declarative syntax** (not DQL). Each line is one instruction. Lines are processed in order. This matches Obsidian Tasks semantics exactly.

### 4.1 Filters (AND-combined)

| Category     | Examples                                                                                                             |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| Status       | `not done`, `done`, `status is in progress`, `status.name includes "custom"`                                         |
| Dates        | `due before tomorrow`, `due on 2024-01-07`, `due this week`, `happens before next week`, `no due date`, `due exists` |
| Priority     | `priority above medium`, `priority below high`, `priority is highest`                                                |
| Text         | `description includes "buy"`, `description regex matches /buy\|shop/i`, `heading includes "Shopping"`                |
| Tags         | `tags include #work`                                                                                                 |
| File scope   | `path includes Projects/`, `folder includes "Daily Notes"`, `filename includes "2024"`                               |
| Recurrence   | `is recurring`, `is not recurring`, `recurrence includes "weekly"`                                                   |
| Dependencies | `is blocked`, `is not blocked`, `is blocking`                                                                        |
| Boolean      | `(not done) OR (done)`, `(path includes Projects) AND NOT (tags include #archive)`                                   |
| Custom       | `filter by function task.description.includes("urgent")`                                                             |

### 4.2 Sort

`sort by <field> [reverse]` — fields: `due`, `priority`, `urgency`, `status.type`, `description`, `path`, `filename`, `heading`, `tag`, `created`, `scheduled`, `start`, `done`, `happens`, `random`, `function <JS expression>`.

### 4.3 Default Sort Order

When no `sort by` is present, these are appended (matching Obsidian Tasks):

```
sort by status.type
sort by urgency
sort by due
sort by priority
sort by path
```

When any `sort by` is present, the user's sort takes priority and defaults are NOT appended.

### 4.4 Group

`group by <field>` — fields: `status`, `status.name`, `status.type`, `due`, `done`, `scheduled`, `start`, `created`, `priority`, `urgency`, `recurring`, `tags`, `path`, `root`, `folder`, `filename`, `heading`, `backlink`, `function <JS expression>`.

### 4.5 Display & Limits

`short mode` / `full mode`, hide/show individual fields (`hide priority`, `hide backlink`, `hide due date`, etc.), `limit 100`, `limit groups 5`, `explain` (debug).

### 4.6 DQL TASK queries

Two query surfaces exist and must not be conflated:

- **`get_tasks` (this ADR)** — the Tasks-plugin-style typed API
  (`TaskQuery`/`TaskFilter`/`TaskSort`) used by the task panel widget. It owns
  urgency, dependency, and recurrence filtering and keeps the 13-column wire
  contract (`File, Description, Status, Priority, Due, Scheduled, Tags,
  Urgency, Path, Line, Start, Created, Recurrence`).
- **DQL `TASK` (ADR-020)** — a row source for the shared query engine. Every
  task becomes a row (task fields merged over the page's fields), then the
  normal WHERE/SORT/GROUP BY/FLATTEN pipeline runs. Output is the DataView task
  list shape (`File`, `Task`, plus `Group` when grouped). There is no second
  DQL semantics: the former `from_dql` predicate bridge was removed.

Task fields exposed to DQL come from the scan: `text`/`description`, `status`,
`checked`, `completed`, `fullyCompleted`, `priority`, `line`, `path`,
`section`, `tags`, `created`, `due`, `completion`, `start`, `scheduled`,
`recurrence`, `annotated`, plus inline fields on the task line. `section` and
`fullyCompleted` are computed in the scanner's finalize pass; inline fields are
task-scoped. `TaskData` keeps the extra DataView-facing fields boxed
(`TaskViewData`) so it stays within its 160-byte budget.

### 4.7 Urgency Calculation

Urgency is a composite score combining priority rank (0–25 points, highest = 25), due date proximity (overdue: 20–50, due today: 15, within 3 days: 10, within a week: 5), scheduled date (today or past: +5), and a recurring task boost (+2).

---

## 9. Settings

### 9.1 Settings Keys

| Key                                 | Default                                      | Description                                                                   |
| ----------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------- |
| `tasks.globalFilter`                | `''`                                         | Only tasks whose line contains this tag/text appear in queries                |
| `tasks.defaultPriority`             | `'none'`                                     | Default priority for new tasks: highest / high / medium / none / low / lowest |
| `tasks.doneDateAutoAdd`             | `true`                                       | Auto-add ✅ when status → DONE                                                |
| `tasks.cancelledDateAutoAdd`        | `true`                                       | Auto-add ❌ when status → CANCELLED                                           |
| `tasks.createdDateAutoAdd`          | `false`                                      | Auto-add ➕ on new task creation                                              |
| `tasks.statusSequence`              | `['/', 'x']`                                 | Status cycle order when toggling                                              |
| `tasks.newTaskPosition`             | `'above'`                                    | Where to insert the next recurring task relative to the completed one         |
| `tasks.removeScheduledOnRecurrence` | `false`                                      | Remove ⏳ from the next recurrence occurrence                                 |
| `tasks.boardColumns`                | `['todo', 'in_progress', 'on_hold', 'done']` | Board column status types and order                                           |
| `tasks.iconRendering`               | `'svg'`                                      | Renderer: `svg` (glyph widgets), `emoji` (raw), or `off`                      |

---

## 10. Commands & Keybindings

| Command ID            | Name                        | Category | Default Shortcut |
| --------------------- | --------------------------- | -------- | ---------------- |
| `tasks:create`        | Tasks: Create or edit task  | Tasks    | —                |
| `tasks:toggle`        | Tasks: Toggle done          | Tasks    | `Mod+Enter`      |
| `tasks:cycle-status`  | Tasks: Cycle task status    | Tasks    | —                |
| `tasks:set-priority`  | Tasks: Set priority         | Tasks    | —                |
| `tasks:set-due-date`  | Tasks: Set due date         | Tasks    | —                |
| `tasks:set-scheduled` | Tasks: Set scheduled date   | Tasks    | —                |
| `tasks:board-view`    | Tasks: Open board view      | Tasks    | —                |
| `tasks:postpone`      | Tasks: Postpone to tomorrow | Tasks    | —                |

---

## 15. Non-Goals (Phase 1)

| Feature                                                  | Why Deferred                                                | Phase   |
| -------------------------------------------------------- | ----------------------------------------------------------- | ------- |
| Recurrence expansion on completion                       | Requires `rrule` crate integration + write-back logic       | Phase 2 |
| On-completion actions (keep/delete)                      | Depends on recurrence expansion                             | Phase 2 |
| Custom status collections UI                             | Needs settings UI for status symbol/name/type configuration | Phase 2 |
| Urgency as a query-able field in DQL (non-task queries)  | Task-specific for now                                       | Phase 2 |
| Task dependencies DAG visualization                      | Complex UI, low priority                                    | Phase 3 |
| `filter by function` / `sort by function` (JS execution) | Security concern (ADR-001). Defer to plugin host phase.     | Phase 3 |
| Calendar view of tasks                                   | Separate feature (Calendar dock)                            | Phase 3 |
| Task duration tracking                                   | New feature not in Obsidian Tasks                           | Future  |

---

## 16. Consequences

### Achieved

- Tasks parse at zero marginal cost during the existing ADR-034 scan pass — no extra I/O, no cache invalidation.
- ` ```tasks ``` ` code blocks render native task queries with the same UX as Obsidian Tasks.
- Checkbox toggle is instant (< 5ms) with correct source file write-back.
- Board view provides visual task management without leaving the editor.
- Settings are configurable and persistent via the existing settings system.
- All task data lives in `FileMetadata.tasks` — same data model as tags, links, headings. No separate index to maintain.

### Known Limitations (Phase 1)

- `filter by function` / `sort by function` (JavaScript execution) is not supported — security concern. Defer to plugin host phase.
- Recurrence expansion on completion is not implemented — recurring tasks must be manually updated. Phase 2.
- Custom status collections (import from themes) are not available — Phase 2.
- Task dependencies are stored but not visualized — no DAG view, no blocking indicator in board. Phase 3.
- The `explain` debug instruction is not implemented — Phase 2.
- `limit groups` is not implemented — Phase 2.

### Risks

- **Emoji parsing edge cases:** Some emojis are multi-byte (4 bytes in UTF-8). The Tier 1 ASCII fast-path must handle these correctly. Mitigation: thorough unit tests with diverse emoji.
- **Performance regression in scanner:** Adding task parsing to the hot scan path could slow down indexing for non-task vaults. Mitigation: the `- [` trigger is rare outside list items; benchmark before/after.
- **Date format ambiguity:** Users may write dates in non-ISO formats. Mitigation: strict YYYY-MM-DD parsing, matching Obsidian Tasks behavior.

---

## 17. Icon Rendering — Custom SVG Glyph Set (2026-09-11)

**Status:** 🚧 **Direction agreed, NOT IMPLEMENTED** (discussion recorded in
ADR-040 §2 capability matrix / task-cleanup workstream). Nothing in this
section has shipped: there is no `packages/icons`, no glyph widget
replacement, and the existing emoji/date-chip rendering is **unchanged**. This
section is a _proposal_, not a record of current behavior — it supersedes
nothing yet. The §2 markdown format is likewise unchanged.

### 17.1 Context

The signifier emojis (§2.1) are the **data format**: Obsidian Tasks-compatible
markdown, keyed on exact codepoints by the Rust scanner, round-tripped
losslessly by the serializer. They stay in the file, always.

The _rendered_ view, however, currently shows raw OS-font emoji, which:

- cannot participate in the `--sat-*` theme system — emoji colors are baked
  into the platform font, so they ignore every Basalt theme (volcanic, …);
- looks different on every OS (Apple/Windows/Linux emoji fonts);
- renders with **zero chrome in reading mode and PDF export** —
  `taskListPlugin` (checkbox + chips) is edit-mode-only
  (`packages/editor/src/editor.ts` `input:` array; `readingExtensions()` does
  not include it) — raw `[x] 🔺 📅 2024-01-07` text is all reading mode shows;
- duplicates signifiers — the raw emoji stays visible AND identical
  date/priority chips are appended at end-of-line
  (`buildInlineDecorations` in `packages/editor/src/input/task-list.ts`).

### 17.2 Decision

Keep emoji as the markdown format; replace emoji **rendering** with a custom
Basalt SVG glyph set:

- **`packages/icons`** _(proposed, not built — this package does not exist)_ — a glyph module of ~20 themed icon paths (hand-authored
  or derived from an ISC/Apache-licensed set such as Lucide, which the Obsidian
  ecosystem already uses for this exact purpose). Shapes use
  `fill="currentColor"` so they inherit text color by default.
- **Widget replacement** — each signifier span (`📅`, `🔺`, …) is replaced by a
  glyph widget using the existing `Decoration.replace` mechanism already used
  for the checkbox (`TaskCheckboxWidget`). Added to BOTH edit and reading mode
  (via `readingModeExtras`), closing the reading-mode/PDF-export gap.
- **Theming** — `currentColor` for base tone; the existing priority/date color
  maps (`PRIORITY_COLORS` in `task-list.ts` / `--sat-state-error`,
  `--sat-state-warning`, `--sat-accent-*`) for per-signifier tones (overdue =
  red, priority-high = orange, …). Theme switching re-themes glyphs instantly
  because they read runtime CSS tokens.
- **Source mode** continues to show raw emoji (syntax visibility for editing);
  rendered views show glyphs. Widgets are `aria-hidden`; task meaning is
  carried by the description text (the emoji remain in the doc, so
  screen-reader access to the raw syntax is preserved).
- **Delete the EOL chip duplication** — signifier glyphs replace the source
  span; the append-at-lineEnd chip widgets go away.
- **Optional user setting** `tasks.iconRendering: svg | emoji | off` — a
  renderer-only toggle; the file format never changes.

### 17.3 Research basis

The Obsidian Tasks team solved the same problem with a webfont hack
([obsidian-tasks-group/obsidian-tasks-custom-icons](https://github.com/obsidian-tasks-group/obsidian-tasks-custom-icons)):
woff2 fonts map the emoji codepoints to monochrome glyphs via `@font-face` +
`unicode-range`. That approach caps out: **monochrome only** (one color per
font — no per-signifier priority/date theming), **non-interactive**, **manual
CSS snippet** for users, and font/license asset burden. It is the ceiling of
styling inside a host app you don't control.

Basalt owns its renderer, so real SVG widgets are strictly superior:
per-signifier theming via `--sat-*`, interaction states (hover/focus),
reading-mode + PDF parity, cross-platform consistency, and no font assets. The
`currentColor` + token model means new themes auto-apply to task glyphs.

### 17.4 Surface expansion (opportunity — not committed)

The Obsidian emoji-format reference lists **20** signifiers; Basalt currently
parses **~14**. Unparsed: `📍` location, `📝` note, `🔗` link, `⏰` time, `⏩`
forward. The glyph manifest should cover the full 20 regardless; whether to
parse the extra 5 is an open decision.
