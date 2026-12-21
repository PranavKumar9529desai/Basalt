import { EditorView, WidgetType } from "@codemirror/view";

import {
  cycleStatus,
  dateEmoji,
  priorityColor,
  priorityEmoji,
  statusAriaLabel,
  statusFromCheckboxChar,
  statusStyle,
  statusTitle,
  statusToCheckboxChar,
  type TaskSignifiers,
} from "./task-signifiers";
import { statusRowForChar } from "./task-signifier-schema";
import { TASK_CHECKBOX_STYLE } from "../styling/task-checkbox";
import { escapeHtml } from "../lib/escape";

/** Checkbox visuals keyed on the schema status row. */
export function checkboxState(char: string) {
  const name = statusRowForChar(char)?.name;
  return {
    checked: name === "done",
    indeterminate: name === "in_progress" || name === "on_hold",
    struckThrough: name === "done" || name === "cancelled",
  };
}

export const TASK_CHECKBOX_THEME = EditorView.baseTheme({
  ".cm-task-marker": {
    display: "inline-flex",
    alignItems: "center",
    verticalAlign: "middle",
  },
  ".cm-task-marker .cm-task-checkbox": {
    marginRight: "6px",
  },
  // CSS-drawn checkbox box + per-status glyphs (shared with DQL query rows)
  ...TASK_CHECKBOX_STYLE,
  ".cm-task-done": {
    textDecoration: "line-through",
    color: "var(--sat-text-muted)",
  },
  ".cm-task-priority-badge": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    lineHeight: "16px",
    borderRadius: "4px",
    padding: "0 4px",
    marginLeft: "4px",
    marginRight: "4px",
    fontWeight: "500",
    verticalAlign: "middle",
    whiteSpace: "nowrap",
  },
  ".cm-task-date-chip": {
    display: "inline-flex",
    alignItems: "center",
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    lineHeight: "16px",
    borderRadius: "4px",
    padding: "0 4px",
    marginLeft: "2px",
    marginRight: "2px",
    backgroundColor: "var(--sat-surface-2, #1e293b)",
    color: "var(--sat-text-secondary, #94a3b8)",
    verticalAlign: "middle",
    whiteSpace: "nowrap",
  },
  ".cm-task-date-chip-overdue": {
    color: "var(--sat-state-danger, #ef4444)",
  },
  ".cm-task-tag-chip": {
    display: "inline-flex",
    alignItems: "center",
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    lineHeight: "16px",
    borderRadius: "4px",
    padding: "0 4px",
    marginLeft: "2px",
    marginRight: "2px",
    backgroundColor: "var(--sat-surface-2, #1e293b)",
    color: "var(--sat-accent-secondary, #3b82f6)",
    verticalAlign: "middle",
    whiteSpace: "nowrap",
  },
});

// ---------------------------------------------------------------------------
// Format date for display: "Jan 7" or "Jan 7, 2024"
// ---------------------------------------------------------------------------

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatDateChip(dateStr: string, currentYear: number): string {
  const d = new Date(dateStr + "T00:00:00");
  const month = MONTHS[d.getMonth()];
  const day = d.getDate();
  const year = d.getFullYear();
  return year === currentYear ? `${month} ${day}` : `${month} ${day}, ${year}`;
}

/** Check if a date string is before today's midnight. */
function isOverdue(dateStr: string, todayMidnight: number): boolean {
  return new Date(dateStr + "T00:00:00").getTime() < todayMidnight;
}

/**
 * Today's year and midnight timestamp, recomputed only when the clock leaves
 * the cached calendar day. Validation is an interval check on `Date.now()`
 * (allocation-free, one per task line); the `Date`s are built once per day, so
 * this stays correct across midnight and DST and under `vi.useFakeTimers`,
 * which a module-load constant would not be.
 */
let cachedToday: {
  year: number;
  midnightMs: number;
  nextMidnightMs: number;
} | null = null;

function todaySnapshot(): { year: number; midnightMs: number } {
  const now = Date.now();
  if (
    cachedToday &&
    now >= cachedToday.midnightMs &&
    now < cachedToday.nextMidnightMs
  ) {
    return cachedToday;
  }
  const d = new Date(now);
  const year = d.getFullYear();
  const month = d.getMonth();
  const date = d.getDate();
  cachedToday = {
    year,
    midnightMs: new Date(year, month, date).getTime(),
    nextMidnightMs: new Date(year, month, date + 1).getTime(),
  };
  return cachedToday;
}

// ---------------------------------------------------------------------------
// Checkbox interaction controller
// ---------------------------------------------------------------------------

/** Task markers are `[x]` — bracket, one schema status char, bracket. */
const MARKER_LENGTH = 3;

interface MarkerSpan {
  from: number;
  to: number;
  text: string;
}

function readMarker(view: EditorView, from: number): MarkerSpan | null {
  if (from < 0 || from + MARKER_LENGTH > view.state.doc.length) return null;
  const text = view.state.doc.sliceString(from, from + MARKER_LENGTH);
  if (text[0] !== "[" || text[2] !== "]" || !statusRowForChar(text[1] ?? "")) {
    return null;
  }
  return { from, to: from + MARKER_LENGTH, text };
}

function resolveLiveMarker(
  view: EditorView,
  wrapper: HTMLElement,
  fallbackFrom: number,
): MarkerSpan | null {
  try {
    const livePos = view.posAtDOM(wrapper);
    if (typeof livePos === "number") {
      const live = readMarker(view, livePos);
      if (live) return live;
    }
  } catch {
    // Fall back to the widget range if the DOM node is detached.
  }
  return readMarker(view, fallbackFrom);
}

/**
 * Per-DOM interaction controller (ADR-0099): CodeMirror reuses a widget's DOM
 * through `updateDOM` for a new widget instance, so event listeners must not
 * close over widget fields. The controller resolves the status from the live
 * document on every click and receives the current fallback range from
 * `updateDOM`.
 */
class TaskCheckboxController {
  private fallbackFrom: number;

  constructor(
    private readonly view: EditorView,
    private readonly wrapper: HTMLElement,
    private readonly input: HTMLInputElement,
    from: number,
  ) {
    this.fallbackFrom = from;
    this.input.addEventListener("mousedown", this.onMouseDown);
    this.input.addEventListener("click", this.onClick);
  }

  updateRange(from: number): void {
    this.fallbackFrom = from;
  }

  dispose(): void {
    this.input.removeEventListener("mousedown", this.onMouseDown);
    this.input.removeEventListener("click", this.onClick);
  }

  private readonly onMouseDown = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly onClick = (event: MouseEvent) => {
    event.preventDefault();
    const marker = resolveLiveMarker(this.view, this.wrapper, this.fallbackFrom);
    if (!marker) return;

    const currentStatus = statusFromCheckboxChar(marker.text[1] ?? " ");
    // Ctrl/Cmd+click fast-toggles done (Obsidian parity): in_progress
    // and on_hold go straight to done, done/cancelled back to todo.
    const fastToggle = event.ctrlKey || event.metaKey;
    const nextStatus = fastToggle
      ? currentStatus === "done" || currentStatus === "cancelled"
        ? "todo"
        : "done"
      : cycleStatus(currentStatus);
    this.view.dispatch({
      changes: {
        from: marker.from,
        to: marker.to,
        insert: `[${statusToCheckboxChar(nextStatus)}]`,
      },
    });
    this.view.focus();
  };
}

const taskCheckboxControllers = new WeakMap<
  HTMLElement,
  TaskCheckboxController
>();

// ---------------------------------------------------------------------------
// Widget
// ---------------------------------------------------------------------------

export class TaskCheckboxWidget extends WidgetType {
  /** The checkbox reveals from the exact marker span on a collapsed caret;
   *  the block cache reads this to skip full rebuilds on unrelated moves. */
  readonly reveal = "caret" as const;
  /** The checkbox status character: ' ', '/', '?', 'x', 'X', '-'. */
  private readonly statusChar: string;

  constructor(
    private readonly from: number,
    private readonly to: number,
    private readonly marker: string,
    private readonly signifiers: TaskSignifiers | null,
  ) {
    super();
    this.statusChar = marker[1] ?? " ";
  }

  eq(other: TaskCheckboxWidget) {
    return (
      other.marker === this.marker &&
      other.from === this.from &&
      other.to === this.to &&
      other.signifiers?.priority === this.signifiers?.priority &&
      other.signifiers?.status === this.signifiers?.status
    );
  }

  updateDOM(dom: HTMLElement): boolean {
    const box = dom.querySelector<HTMLElement>(".cm-task-checkbox");
    const input = dom.querySelector<HTMLInputElement>(
      ".cm-task-checkbox-input",
    );
    const controller = taskCheckboxControllers.get(dom);
    if (!box || !input || !controller) return false;

    // If priority badge presence changed, let toDOM recreate
    const hasBadge = !!dom.querySelector(".cm-task-priority-badge");
    const needsBadge = !!(
      this.signifiers && this.signifiers.priority !== "none"
    );
    if (hasBadge !== needsBadge) return false;

    const c = this.statusChar;
    box.dataset.status = statusStyle(
      this.signifiers?.status ?? statusFromCheckboxChar(c),
    );
    const state = checkboxState(c);
    input.checked = state.checked;
    input.indeterminate = state.indeterminate;
    input.setAttribute("aria-label", statusAriaLabel(c) ?? "Task checkbox");
    const title = statusTitle(c);
    if (title) {
      input.title = title;
    } else {
      input.removeAttribute("title");
    }

    if (needsBadge) {
      const badge = dom.querySelector<HTMLElement>(".cm-task-priority-badge");
      if (badge && this.signifiers) {
        badge.textContent =
          priorityEmoji(this.signifiers.priority) ?? this.signifiers.priority;
        const color = priorityColor(this.signifiers.priority);
        if (color) {
          badge.style.color = color;
          badge.style.border = `1px solid ${color}`;
        }
      }
    }
    controller.updateRange(this.from);
    return true;
  }

  destroy(dom: HTMLElement): void {
    const controller = taskCheckboxControllers.get(dom);
    if (!controller) return;
    controller.dispose();
    taskCheckboxControllers.delete(dom);
  }

  toDOM(view: EditorView) {
    const wrapper = document.createElement("span");
    wrapper.className = "cm-task-marker";

    // Checkbox box — the CSS-drawn box + status glyph (TASK_CHECKBOX_STYLE);
    // the wrapped input is the invisible, box-covering click + a11y surface.
    // Visual state maps 1:1 to the status character so a click visibly
    // cycles: [ ] (todo) → [/] (in_progress) → [x] (done) → [ ]
    const c = this.statusChar;
    const box = document.createElement("span");
    box.className = "cm-task-checkbox";
    box.dataset.status = statusStyle(
      this.signifiers?.status ?? statusFromCheckboxChar(c),
    );

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "cm-task-checkbox-input";
    const state = checkboxState(c);
    input.checked = state.checked;
    input.indeterminate = state.indeterminate;
    input.setAttribute("aria-label", statusAriaLabel(c) ?? "Task checkbox");
    const title = statusTitle(c);
    if (title) {
      input.title = title;
    }

    taskCheckboxControllers.set(
      wrapper,
      new TaskCheckboxController(view, wrapper, input, this.from),
    );

    box.appendChild(input);
    wrapper.appendChild(box);

    // Priority badge
    if (this.signifiers && this.signifiers.priority !== "none") {
      const badge = document.createElement("span");
      badge.className = "cm-task-priority-badge";
      badge.textContent =
        priorityEmoji(this.signifiers.priority) ?? this.signifiers.priority;
      const color = priorityColor(this.signifiers.priority);
      if (color) {
        badge.style.backgroundColor = color;
        badge.style.color = "#fff";
      }
      wrapper.appendChild(badge);
    }

    return wrapper;
  }

  ignoreEvent() {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Inline chips (date + tag chips after the task text)
// ---------------------------------------------------------------------------

/**
 * Inline chip widget (HTML-based, no DOM creation overhead).
 */
export class InlineChipWidget extends WidgetType {
  /** Chips are trailing presentation with no caret reveal, so caret motion
   *  leaves the block set that carries them untouched. */
  readonly reveal = "never" as const;

  constructor(private readonly html: string) {
    super();
  }

  eq(other: InlineChipWidget) {
    return other.html === this.html;
  }

  updateDOM(dom: HTMLElement): boolean {
    if (dom.innerHTML !== this.html) {
      dom.innerHTML = this.html;
    }
    return true;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-task-inline-chips";
    span.innerHTML = this.html;
    return span;
  }
}

/**
 * The date/tag chip run for a task line, or null when it has none.
 *
 * Chips sit at the END of the line (after the text) so they never interfere
 * with the editable content. One `Date` read serves the whole line: the year
 * for date labels and today's midnight for overdue styling.
 */
export function buildTaskSignifierChips(
  signifiers: TaskSignifiers,
): InlineChipWidget | null {
  const { year, midnightMs } = todaySnapshot();
  const chips: Array<{ text: string; className: string }> = [];

  // Date chips — due, scheduled, start in that order; glyphs from the schema.
  for (const field of ["due", "scheduled", "start"] as const) {
    const label = dateEmoji(field);
    const val = signifiers[field];
    if (typeof val === "string" && val) {
      const text = `${label} ${formatDateChip(val, year)}`;
      const cls =
        field === "due" && isOverdue(val, midnightMs)
          ? "cm-task-date-chip cm-task-date-chip-overdue"
          : "cm-task-date-chip";
      chips.push({ text, className: cls });
    }
  }

  // Tag chips
  for (const tag of signifiers.tags) {
    chips.push({ text: tag, className: "cm-task-tag-chip" });
  }

  if (chips.length === 0) return null;

  const chipHtml = chips
    .map((c) => `<span class="${c.className}">${escapeHtml(c.text)}</span>`)
    .join("");
  // Leading space separates the chips from the task text.
  return new InlineChipWidget(" " + chipHtml);
}
