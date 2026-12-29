/**
 * Frontend mirror of the `basalt-kanban` serde model (ADR-042 §2.1).
 *
 * Field names match the Rust structs byte-for-byte (snake_case) because this
 * model crosses IPC verbatim via `bytes.save_kanban({ path }, boardBytes)`. The
 * `LaneEntry` union mirrors the `#[serde(untagged)]` Card|Raw enum: a string
 * entry is a verbatim raw line (blank separator, stray prose) kept in
 * position for lossless round-trips.
 */

export interface KanbanBoard {
  /** Verbatim frontmatter block incl. closing `---` (or null). */
  frontmatter: string | null;
  /** Raw lines between the frontmatter fence and the first lane heading. */
  prelude: string[];
  lanes: Lane[];
  /** The `***` + `## Archive` section, when present. */
  archive: Archive | null;
  /** Verbatim `%% kanban:settings … %%` codeblock, read-only in v1. */
  settings: string | null;
  /** Raw lines after the settings block (rare). */
  trailing_raw: string[];
  /** True when the file ended with a newline. */
  trailing_newline: boolean;
}

export interface Lane {
  /** Verbatim heading line, e.g. `"## To Do (5)\n"`. */
  heading: string;
  /** Parsed display title (`"To Do"`), WIP `(n)` suffix stripped. */
  title: string;
  /** WIP limit parsed from the `(n)` heading suffix. */
  wip_limit: number | null;
  /** True when a `**Complete**` marker follows the heading. */
  should_mark_complete: boolean;
  /** UI collapse state (display-only in v1). */
  collapsed: boolean;
  /** Raw lines between the previous element and this heading. */
  prelude: string[];
  /** Ordered entries: cards interleaved with verbatim raw lines. */
  entries: LaneEntry[];
}

export type LaneEntry = Card | string;

export interface Card {
  /** Verbatim checkbox prefix, e.g. `"- [ ] "` or `"* [x] "`. */
  prefix: string;
  /** Check character: `' '`, `'x'`, `'/'`, `'-'`, … */
  check_char: string;
  /** Verbatim first line (INCLUDES any trailing `^blockid`). */
  title_raw: string;
  /** Display-parsed block id (without the `^`), or null. */
  block_id: string | null;
  /** Display-only classic metadata: `@date`, `@@time`, `#tag`. */
  metadata: CardMetadata;
  /** Continuation lines, each with its trailing `\n`. */
  lines: string[];
}

interface CardMetadata {
  date: string | null;
  time: string | null;
  tags: string[];
}

export interface Archive {
  /** Verbatim `***` marker line (with its `\n`). */
  marker: string;
  /** Raw lines between the marker and the `## Archive` heading. */
  prelude: string[];
  /** Verbatim `## Archive` heading line. */
  heading: string;
  entries: LaneEntry[];
}
