/**
 * The one task signifier vocabulary (ADR-0040): every checkbox status,
 * priority, date marker, accessibility label and status attribute is declared
 * exactly once here. The parser, the grammar and the live task list derive
 * their tables from these rows, so a status cannot parse in one surface and
 * render blank in another. Code points mirror the native `basalt-types` model.
 */

export interface TaskStatusRow {
  name: string;
  /** Canonical checkbox character first, then accepted aliases (`X`). */
  chars: readonly string[];
  ariaLabel: string;
  title: string;
  /** Value written to `data-status`; the one stable styling hook. */
  style: string;
  /** Position in the default cycle, or null for statuses outside it. */
  cycleOrder: number | null;
}

export interface TaskPriorityRow {
  name: string;
  emoji: string;
  aliases: readonly string[];
  color: string;
}

export interface TaskDateRow {
  field: "due" | "scheduled" | "start" | "created" | "doneDate" | "cancelled";
  emoji: string;
}

export const TASK_SIGNIFIER_SCHEMA = {
  statuses: [
    {
      name: "todo",
      chars: [" "],
      ariaLabel: "To-do task",
      title: "",
      style: "todo",
      cycleOrder: 0,
    },
    {
      name: "in_progress",
      chars: ["/"],
      ariaLabel: "Task in progress",
      title: "In progress",
      style: "in_progress",
      cycleOrder: 1,
    },
    {
      name: "on_hold",
      chars: ["?"],
      ariaLabel: "Task on hold",
      title: "On hold",
      style: "on_hold",
      cycleOrder: null,
    },
    {
      name: "done",
      chars: ["x", "X"],
      ariaLabel: "Completed task",
      title: "",
      style: "done",
      cycleOrder: 2,
    },
    {
      name: "cancelled",
      chars: ["-"],
      ariaLabel: "Cancelled task",
      title: "",
      style: "cancelled",
      cycleOrder: null,
    },
  ],
  priorities: [
    {
      name: "highest",
      emoji: "\u{1F53A}",
      aliases: [],
      color: "var(--sat-state-danger)",
    },
    {
      name: "high",
      emoji: "\u{23EB}",
      aliases: ["\u{23EB}\u{FE0F}"],
      color: "var(--sat-state-warning)",
    },
    {
      name: "medium",
      emoji: "\u{1F53C}",
      aliases: [],
      color: "var(--sat-accent-primary)",
    },
    {
      name: "low",
      emoji: "\u{1F53D}",
      aliases: [],
      color: "var(--sat-accent-secondary)",
    },
    {
      name: "lowest",
      emoji: "\u{23EC}",
      aliases: ["\u{23EC}\u{FE0F}"],
      color: "var(--sat-text-tertiary, var(--sat-text-muted))",
    },
  ],
  dates: [
    { field: "due", emoji: "\u{1F4C5}" },
    { field: "scheduled", emoji: "\u{23F3}" },
    { field: "start", emoji: "\u{1F6EB}" },
    { field: "created", emoji: "\u{2795}" },
    { field: "doneDate", emoji: "\u{2705}" },
    { field: "cancelled", emoji: "\u{274C}" },
  ],
  recurrence: "\u{1F501}",
  id: "\u{1F194}",
  dependsOn: "\u{26D4}",
  onCompletion: "\u{1F3C1}",
} as const satisfies {
  statuses: readonly TaskStatusRow[];
  priorities: readonly TaskPriorityRow[];
  dates: readonly TaskDateRow[];
  recurrence: string;
  id: string;
  dependsOn: string;
  onCompletion: string;
};

const statusRows: readonly TaskStatusRow[] = TASK_SIGNIFIER_SCHEMA.statuses;
const priorityRows: readonly TaskPriorityRow[] = TASK_SIGNIFIER_SCHEMA.priorities;
const dateRows: readonly TaskDateRow[] = TASK_SIGNIFIER_SCHEMA.dates;

export const TASK_STATUS_CYCLE: readonly string[] = statusRows
  .filter((row) => row.cycleOrder !== null)
  .sort((a, b) => (a.cycleOrder ?? 0) - (b.cycleOrder ?? 0))
  .map((row) => row.name);

/** Status cycle written by both the grammar and the checkbox widget. */
export const TASK_CHECKBOX_TOKEN = buildCheckboxPattern();
/** Grammar-level marker: the token followed by the required space/tab. */
export const TASK_MARKER_PATTERN = new RegExp(`^${TASK_CHECKBOX_TOKEN.source}[ \t]`);

function buildCheckboxPattern(): RegExp {
  // `-` and `^` are special inside a character class; escaping them keeps the
  // pattern valid as statuses are added.
  const chars = statusRows
    .flatMap((row) => row.chars)
    .map((c) => (/[\\\]^-]/.test(c) ? `\\${c}` : c))
    .join("");
  return new RegExp(`\\[[${chars}]\\]`);
}

export function statusRowForChar(char: string): TaskStatusRow | undefined {
  return statusRows.find((row) => row.chars.includes(char));
}

export function statusRowForName(name: string): TaskStatusRow | undefined {
  return statusRows.find((row) => row.name === name);
}

export function statusToCheckboxChar(status: string): string {
  return statusRowForName(status)?.chars[0] ?? " ";
}

export function statusFromCheckboxChar(char: string): string {
  return statusRowForChar(char)?.name ?? "todo";
}

export function cycleStatus(current: string): string {
  const idx = TASK_STATUS_CYCLE.indexOf(current);
  if (idx === -1) return TASK_STATUS_CYCLE[0];
  return TASK_STATUS_CYCLE[(idx + 1) % TASK_STATUS_CYCLE.length];
}

export function statusAriaLabel(char: string): string | undefined {
  return statusRowForChar(char)?.ariaLabel;
}

export function statusTitle(char: string): string {
  return statusRowForChar(char)?.title ?? "";
}

export function statusStyle(name: string): string {
  return statusRowForName(name)?.style ?? "todo";
}

export function priorityRowForName(name: string): TaskPriorityRow | undefined {
  return priorityRows.find((row) => row.name === name);
}

export function priorityNameForEmoji(emoji: string): string | undefined {
  return priorityRows.find(
    (row) => row.emoji === emoji || row.aliases.includes(emoji),
  )?.name;
}

export function priorityEmoji(name: string): string | null {
  return priorityRowForName(name)?.emoji ?? null;
}

export function priorityColor(name: string): string | undefined {
  return priorityRowForName(name)?.color;
}

export function dateFieldForEmoji(emoji: string): TaskDateRow["field"] | undefined {
  return dateRows.find((row) => row.emoji === emoji)?.field;
}

export function dateEmoji(field: TaskDateRow["field"]): string {
  return dateRows.find((row) => row.field === field)!.emoji;
}

export const DUE_EMOJI = dateEmoji("due");
export const RECURRENCE_EMOJI = TASK_SIGNIFIER_SCHEMA.recurrence;
export const TASK_ID_EMOJI = TASK_SIGNIFIER_SCHEMA.id;
export const DEPENDS_ON_EMOJI = TASK_SIGNIFIER_SCHEMA.dependsOn;
export const ON_COMPLETION_EMOJI = TASK_SIGNIFIER_SCHEMA.onCompletion;

export function isSignifierEmoji(char: string): boolean {
  return (
    priorityNameForEmoji(char) !== undefined ||
    dateFieldForEmoji(char) !== undefined ||
    char === RECURRENCE_EMOJI ||
    char === TASK_ID_EMOJI ||
    char === DEPENDS_ON_EMOJI ||
    char === ON_COMPLETION_EMOJI
  );
}
