import type { EditorView } from "@codemirror/view";
import { buildTaskLine } from "@workspace/editor/pure";
import { RECURRENCE_PRESETS, statusFromChar } from "./options";
import type { getTaskLine } from "../../lib/rowActions";

type TaskHydrationLine = Awaited<ReturnType<typeof getTaskLine>>;

export interface PreservedSignifiers {
  created?: string;
  done?: string;
  cancelled?: string;
  id?: string;
  dependsOn?: string[];
  onCompletion?: string;
}

export interface TaskFormState {
  description: string;
  status: string;
  priority: string;
  due: string;
  scheduled: string;
  start: string;
  created: string;
  done: string;
  cancelled: string;
  taskId: string;
  dependsOn: string[];
  onCompletion: string;
  recurrencePreset: string;
  recurrenceCustom: string;
  tags: string[];
  tagInput: string;
  error: string | null;
  isSaving: boolean;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value && value.trim() !== "" ? value.trim() : undefined;
}

export function initialFormState(): TaskFormState {
  return {
    description: "",
    status: "todo",
    priority: "",
    due: "",
    scheduled: "",
    start: "",
    created: "",
    done: "",
    cancelled: "",
    taskId: "",
    dependsOn: [],
    onCompletion: "",
    recurrencePreset: "",
    recurrenceCustom: "",
    tags: [],
    tagInput: "",
    error: null,
    isSaving: false,
  };
}

export function insertTaskLineAtCursor(view: EditorView, lineText: string): void {
  const pos = view.state.selection.main.head;
  const at = view.state.doc.lineAt(pos);
  const prefix = pos === 0 || at.length === 0 ? "" : "\n";
  const text = prefix + lineText;
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
  });
}

/** Validate the current form values before composing a task line. */
export function validateTaskForm(state: TaskFormState): string | null {
  if (state.description.trim() === "") return "Description is required.";
  const recurrence = state.recurrencePreset || state.recurrenceCustom.trim();
  if (recurrence !== "" && !state.due && !state.scheduled && !state.start) {
    return "Recurring tasks need at least one date (due, scheduled, or start).";
  }
  return null;
}

/** Compose the canonical task line from the current form values. */
export function composeTaskLine(
  state: TaskFormState,
  opts: {
    indent?: string;
    withStatus?: boolean;
    preserved?: PreservedSignifiers;
  },
): string {
  const recurrence = state.recurrencePreset || state.recurrenceCustom.trim();
  return buildTaskLine({
    indent: opts.indent,
    status: opts.withStatus ? state.status : "todo",
    description: state.description.trim(),
    priority: nonEmpty(state.priority),
    due: nonEmpty(state.due),
    scheduled: nonEmpty(state.scheduled),
    start: nonEmpty(state.start),
    created: nonEmpty(opts.preserved?.created ?? state.created),
    done: nonEmpty(opts.preserved?.done ?? state.done),
    cancelled: nonEmpty(opts.preserved?.cancelled ?? state.cancelled),
    recurrence: nonEmpty(recurrence),
    id: nonEmpty(opts.preserved?.id ?? state.taskId),
    dependsOn:
      (opts.preserved?.dependsOn ?? state.dependsOn).length > 0
        ? (opts.preserved?.dependsOn ?? state.dependsOn)
        : undefined,
    onCompletion: nonEmpty(
      opts.preserved?.onCompletion ?? state.onCompletion,
    ),
    tags: state.tags.length > 0 ? state.tags : undefined,
  });
}

/** Hydrate form state from a disk task line (edit mode). */
export function applyTaskHydration(
  state: TaskFormState,
  line: TaskHydrationLine,
): void {
  state.description = line.description;
  state.status =
    line.status_char === " " ? "todo" : statusFromChar(line.status_char);
  state.priority = line.signifiers.priority ?? "";
  state.due = line.signifiers.due ?? "";
  state.scheduled = line.signifiers.scheduled ?? "";
  state.start = line.signifiers.start ?? "";
  state.created = line.signifiers.created ?? "";
  state.done = line.signifiers.done ?? "";
  state.cancelled = line.signifiers.cancelled ?? "";
  state.taskId = line.signifiers.id ?? "";
  state.dependsOn = line.signifiers.depends_on ?? [];
  state.onCompletion = line.signifiers.on_completion ?? "";
  const recurrence = line.signifiers.recurrence ?? "";
  const preset = RECURRENCE_PRESETS.some((entry) => entry.value === recurrence)
    ? recurrence
    : "";
  state.recurrencePreset = preset;
  state.recurrenceCustom = preset ? "" : recurrence;
  state.tags = line.signifiers.tags.map((tag: string) =>
    tag.startsWith("#") ? tag.slice(1) : tag,
  );
}
