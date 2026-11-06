import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

import {
  cycleStatus,
  parseTaskSignifiers,
  statusFromCheckboxChar,
  statusToCheckboxChar,
  type TaskSignifiers,
} from "./task-signifiers";
import { TASK_CHECKBOX_STYLE } from "../styling/task-checkbox";
import { escapeHtml } from "../block-widgets/utils";

/** Priority badge colors via --sat-* tokens. */
const PRIORITY_COLORS: Record<string, string> = {
  highest: "var(--sat-state-danger)",
  high: "var(--sat-state-warning)",
  medium: "var(--sat-accent-primary)",
  low: "var(--sat-accent-secondary)",
  lowest: "var(--sat-text-tertiary, var(--sat-text-muted))",
};

/** Priority label short forms for the badge. */
const PRIORITY_BADGE_LABEL: Record<string, string> = {
  highest: "\u{1F53A}", // 🔺
  high: "\u{2B06}\u{FE0F}", // ⏫
  medium: "\u{1F53B}", // 🔼
  low: "\u{1F53D}", // 🔽
  lowest: "\u{23EC}", // ⏬
};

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

function formatDateChip(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  const months = [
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
  const month = months[d.getMonth()];
  const day = d.getDate();
  const year = d.getFullYear();
  const thisYear = new Date().getFullYear();
  return year === thisYear ? `${month} ${day}` : `${month} ${day}, ${year}`;
}

/** Check if a date string is in the past. */
function isOverdue(dateStr: string): boolean {
  const d = new Date(dateStr + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d < today;
}

// ---------------------------------------------------------------------------
// Widget
// ---------------------------------------------------------------------------

class TaskCheckboxWidget extends WidgetType {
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
      other.signifiers?.priority === this.signifiers?.priority &&
      other.signifiers?.status === this.signifiers?.status
    );
  }

  updateDOM(dom: HTMLElement): boolean {
    const box = dom.querySelector<HTMLElement>(".cm-task-checkbox");
    const input = dom.querySelector<HTMLInputElement>(
      ".cm-task-checkbox-input",
    );
    if (!box || !input) return false;

    // If priority badge presence changed, let toDOM recreate
    const hasBadge = !!dom.querySelector(".cm-task-priority-badge");
    const needsBadge = !!(
      this.signifiers && this.signifiers.priority !== "none"
    );
    if (hasBadge !== needsBadge) return false;

    const c = this.statusChar;
    box.dataset.status =
      this.signifiers?.status ?? statusFromCheckboxChar(this.statusChar);
    input.checked = c === "x" || c === "X";
    input.indeterminate = c === "/" || c === "?";
    const labels: Record<string, string> = {
      " ": "To-do task",
      "/": "Task in progress",
      "?": "Task on hold",
      x: "Completed task",
      X: "Completed task",
      "-": "Cancelled task",
    };
    input.setAttribute("aria-label", labels[c] ?? "Task checkbox");
    if (c === "/" || c === "?") {
      input.title = c === "/" ? "In progress" : "On hold";
    } else {
      input.removeAttribute("title");
    }

    if (needsBadge) {
      const badge = dom.querySelector<HTMLElement>(".cm-task-priority-badge");
      if (badge && this.signifiers) {
        badge.textContent =
          PRIORITY_BADGE_LABEL[this.signifiers.priority] ??
          this.signifiers.priority;
        const color = PRIORITY_COLORS[this.signifiers.priority];
        if (color) {
          badge.style.color = color;
          badge.style.border = `1px solid ${color}`;
        }
      }
    }
    return true;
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
    box.dataset.status =
      this.signifiers?.status ?? statusFromCheckboxChar(this.statusChar);

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "cm-task-checkbox-input";
    input.checked = c === "x" || c === "X";
    input.indeterminate = c === "/" || c === "?";
    const labels: Record<string, string> = {
      " ": "To-do task",
      "/": "Task in progress",
      "?": "Task on hold",
      x: "Completed task",
      X: "Completed task",
      "-": "Cancelled task",
    };
    input.setAttribute("aria-label", labels[c] ?? "Task checkbox");
    if (c === "/" || c === "?") {
      input.title = c === "/" ? "In progress" : "On hold";
    }

    input.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    input.addEventListener("click", (event) => {
      event.preventDefault();
      const currentStatus =
        this.signifiers?.status ?? statusFromCheckboxChar(this.statusChar);
      // Ctrl/Cmd+click fast-toggles done (Obsidian parity): in_progress
      // and on_hold go straight to done, done/cancelled back to todo.
      const fastToggle = event.ctrlKey || event.metaKey;
      const nextStatus = fastToggle
        ? currentStatus === "done" || currentStatus === "cancelled"
          ? "todo"
          : "done"
        : cycleStatus(currentStatus);
      const newChar = statusToCheckboxChar(nextStatus);
      const replacement = `[${newChar}]`;

      // Resolve live document position through the DOM node so position
      // shifts from preceding edits don't dispatch to stale offsets.
      let from = this.from;
      let to = this.to;
      try {
        const livePos = view.posAtDOM(wrapper);
        if (
          typeof livePos === "number" &&
          livePos >= 0 &&
          livePos + this.marker.length <= view.state.doc.length
        ) {
          const slice = view.state.doc.sliceString(
            livePos,
            livePos + this.marker.length,
          );
          if (slice.startsWith("[") && slice.endsWith("]")) {
            from = livePos;
            to = livePos + this.marker.length;
          }
        }
      } catch {
        // Fallback to static from/to if detached
      }

      view.dispatch({
        changes: { from, to, insert: replacement },
      });
      view.focus();
    });

    box.appendChild(input);
    wrapper.appendChild(box);

    // Priority badge
    if (this.signifiers && this.signifiers.priority !== "none") {
      const badge = document.createElement("span");
      badge.className = "cm-task-priority-badge";
      badge.textContent =
        PRIORITY_BADGE_LABEL[this.signifiers.priority] ??
        this.signifiers.priority;
      const color = PRIORITY_COLORS[this.signifiers.priority];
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
// Inline decorations (date chips + tag chips after the task text)
// ---------------------------------------------------------------------------

function buildInlineDecorations(
  lineEnd: number,
  signifiers: TaskSignifiers,
  builder: RangeSetBuilder<Decoration>,
) {

  // We place inline decorations at the END of the line (after the text)
  // so they don't interfere with the editable content.
  // Format: [date chips] [tag chips]

  const chips: Array<{ text: string; className: string }> = [];

  // Date chips — due, scheduled, start in that order
  for (const [field, label] of [
    ["due", "\u{1F4C5}"],
    ["scheduled", "\u{23F3}"],
    ["start", "\u{1F6EB}"],
  ] as const) {
    const val = signifiers[field as keyof TaskSignifiers];
    if (typeof val === "string" && val) {
      const text = `${label} ${formatDateChip(val)}`;
      const cls =
        field === "due" && isOverdue(val)
          ? "cm-task-date-chip cm-task-date-chip-overdue"
          : "cm-task-date-chip";
      chips.push({ text, className: cls });
    }
  }

  // Tag chips
  for (const tag of signifiers.tags) {
    chips.push({ text: tag, className: "cm-task-tag-chip" });
  }

  if (chips.length === 0) return;

  // Add a space separator + chips as a single decoration at line end
  const spacerText = " ";
  const chipHtml = chips
    .map((c) => `<span class="${c.className}">${escapeHtml(c.text)}</span>`)
    .join("");

  builder.add(
    lineEnd,
    lineEnd,
    Decoration.widget({
      widget: new InlineChipWidget(spacerText + chipHtml),
      side: 1,
    }),
  );
}

/**
 * Inline chip widget (HTML-based, no DOM creation overhead).
 */
class InlineChipWidget extends WidgetType {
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

// ---------------------------------------------------------------------------
// Decoration builder
// ---------------------------------------------------------------------------

function buildTaskDecorations(view: EditorView) {
  const builder = new RangeSetBuilder<Decoration>();

  for (const range of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from: range.from,
      to: range.to,
      enter: (node) => {
        if (node.type.name !== "TaskMarker") return;
        const marker = view.state.doc.sliceString(node.from, node.to);
        const statusChar = marker[1] ?? " ";
        // Done and cancelled render as checked + struck-through (Obsidian parity).
        const checked =
          statusChar === "x" || statusChar === "X" || statusChar === "-";

        const line = view.state.doc.lineAt(node.from);
        const signifiers = parseTaskSignifiers(line.text);

        // Replace checkbox with interactive widget
        if (node.from < node.to) {
          builder.add(
            node.from,
            node.to,
            Decoration.replace({
              widget: new TaskCheckboxWidget(
                node.from,
                node.to,
                marker,
                signifiers,
              ),
            }),
          );
        }

        // Strikethrough on done tasks
        if (checked && node.to < line.to) {
          builder.add(
            node.to,
            line.to,
            Decoration.mark({ class: "cm-task-done" }),
          );
        }

        // Inline chips (dates, tags) at end of line
        if (signifiers) {
          buildInlineDecorations(line.to, signifiers, builder);
        }
      },
    });
  }

  return builder.finish();
}

/**
 * Fast-path check: returns false if doc changes did not touch any task lines,
 * brackets, or existing task decorations. When false, mapping existing
 * decorations through `update.changes` is completely identical to re-scanning.
 */
function mightAffectTasks(
  update: ViewUpdate,
  decorations: DecorationSet,
): boolean {
  let affected = false;
  update.changes.iterChanges(
    (
      fromA: number,
      toA: number,
      fromB: number,
      toB: number,
      inserted: { toString(): string },
    ) => {
      if (affected) return;
      // 1. Did the edit touch an existing task decoration?
      decorations.between(fromA, toA, () => {
        affected = true;
        return false;
      });
      if (affected) return;

      // 2. Did the inserted text contain brackets?
      const insertedText = inserted.toString();
      if (insertedText.includes("[") || insertedText.includes("]")) {
        affected = true;
        return;
      }

      // 3. Did the deleted text contain brackets?
      if (toA > fromA) {
        const deletedText = update.startState.doc.sliceString(fromA, toA);
        if (deletedText.includes("[") || deletedText.includes("]")) {
          affected = true;
          return;
        }
      }

      // 4. Does any line touched by the edit currently contain '['?
      const doc = update.state.doc;
      const startLine = doc.lineAt(fromB);
      const endLine = doc.lineAt(toB);
      let line = startLine;
      while (line.number <= endLine.number) {
        if (line.text.includes("[")) {
          affected = true;
          return;
        }
        if (line.number >= endLine.number || line.to >= doc.length) break;
        line = doc.lineAt(line.to + 1);
      }
    },
  );
  return affected;
}

// ---------------------------------------------------------------------------
// View plugin
// ---------------------------------------------------------------------------

export const taskListPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildTaskDecorations(view);
    }

    update(update: ViewUpdate) {
      if (update.viewportChanged) {
        this.decorations = buildTaskDecorations(update.view);
        return;
      }
      if (update.docChanged) {
        if (mightAffectTasks(update, this.decorations)) {
          this.decorations = buildTaskDecorations(update.view);
        } else {
          this.decorations = this.decorations.map(update.changes);
        }
      }
    }
  },
  {
    decorations: (value) => value.decorations,
  },
);
