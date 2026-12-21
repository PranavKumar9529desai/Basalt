/**
 * Task command callbacks (ADR-040 §10 (Commands & Keybindings)).
 *
 * Toggling/cycling edit the CM6 document directly (the tab save flow
 * persists); no IPC needed for these — the source document is the
 * source of truth and the Rust scanner re-parses on the next index.
 *
 * Create/edit open the modal; edit resolves the target line from the
 * cursor and the note path from the context injected by the shell
 * (features never import each other, AGENTS.md §3).
 */
import { syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { findActiveMarkdownEditor } from "@workspace/editor";
import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { parseListLine } from "@workspace/editor/formatting-block";
import {
  DUE_EMOJI,
  parseTaskSignifiers,
  cycleStatus,
  statusFromCheckboxChar,
  statusToCheckboxChar,
} from "@workspace/editor/task-signifiers";

import { useTaskModalStore } from "../store";

import { getTaskContext } from "./taskContext";

/** Local-time ISO date (YYYY-MM-DD) for tomorrow. */
function isoTomorrow(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** A TaskMarker syntax node spanning the checkbox `[x]` text. */
interface TaskMarkerShape {
  from: number;
  to: number;
  text: string;
}

/** The TaskMarker node on the cursor's line, if any. */
function taskMarkerAtCursor(view: EditorView): TaskMarkerShape | null {
  const pos = view.state.selection.main.head;
  const line = view.state.doc.lineAt(pos);
  const tree = syntaxTree(view.state);

  let target: TaskMarkerShape | null = null;
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (node.type.name !== "TaskMarker") return;
      target = {
        from: node.from,
        to: node.to,
        text: view.state.doc.sliceString(node.from, node.to),
      };
      return false;
    },
  });
  return target;
}



/** Dispatch a checkbox character replacement on the cursor's task line. */
function replaceMarkerAtCursor(
  view: EditorView,
  marker: TaskMarkerShape,
  nextStatus: string,
) {
  const replacement = `[${statusToCheckboxChar(nextStatus)}]`;
  view.dispatch({
    changes: { from: marker.from, to: marker.to, insert: replacement },
  });
  view.focus();
}

/** Every line touched by any selection range, once, in document order. */
function selectedLines(
  view: EditorView,
): { from: number; to: number; text: string }[] {
  const seen = new Set<number>();
  const lines: { from: number; to: number; text: string }[] = [];
  for (const range of view.state.selection.ranges) {
    const first = view.state.doc.lineAt(range.from).number;
    const last = view.state.doc.lineAt(range.to).number;
    for (let number = first; number <= last; number++) {
      if (seen.has(number)) continue;
      seen.add(number);
      lines.push(view.state.doc.line(number));
    }
  }
  return lines;
}

/** Checkbox offset and status char on a task line, via the canonical list
 *  model (quote prefix, `+` bullets, `1)` markers and custom statuses). */
function taskCheckboxOnLine(line: { from: number; text: string }): {
  from: number;
  char: string;
} | null {
  const parsed = parseListLine(line.text);
  if (!parsed.isTask) return null;
  return {
    from: line.from + parsed.markerFrom + parsed.markerText.length + 1,
    char: parsed.taskChar ?? " ",
  };
}

/** Toggle every selected task line: done/cancelled become todo, else done. */
function toggleDoneInSelection(): void {
  const view = findActiveMarkdownEditor();
  if (!view) return;
  const changes: { from: number; to: number; insert: string }[] = [];
  for (const line of selectedLines(view)) {
    const checkbox = taskCheckboxOnLine(line);
    if (!checkbox) continue;
    const status = statusFromCheckboxChar(checkbox.char);
    const next = status === "done" || status === "cancelled" ? "todo" : "done";
    changes.push({
      from: checkbox.from,
      to: checkbox.from + 1,
      insert: statusToCheckboxChar(next),
    });
  }
  if (changes.length === 0) return;
  view.dispatch({ changes, userEvent: "input" });
  view.focus();
}

/** Any line touched by the selection carries a task checkbox. */
function hasTaskAtCursor(): boolean {
  const view = findActiveMarkdownEditor();
  if (!view) return false;
  return selectedLines(view).some((line) => parseListLine(line.text).isTask);
}

export function taskCommandDeclarations(): CommandDeclaration[] {
  const openEditAtCursor = () => {
    const view = findActiveMarkdownEditor();
    if (!view) return;
    const marker = taskMarkerAtCursor(view);
    if (!marker) return;
    const path = getTaskContext().getActivePath();
    if (!path) return;
    const line = view.state.doc.lineAt(marker.from).number;
    useTaskModalStore.getState().openEdit({ path, line });
  };

  const cycleStatusAtCursor = () => {
    const view = findActiveMarkdownEditor();
    if (!view) return;
    const marker = taskMarkerAtCursor(view);
    if (!marker) return;
    const status = statusFromCheckboxChar(marker.text[1] ?? " ");
    replaceMarkerAtCursor(view, marker, cycleStatus(status));
  };

  const postpone = () => {
    const view = findActiveMarkdownEditor();
    if (!view) return;
    const marker = taskMarkerAtCursor(view);
    if (!marker) return;
    const line = view.state.doc.lineAt(marker.from);
    const tomorrow = isoTomorrow();
    const due = parseTaskSignifiers(line.text)?.due;
    const insert =
      due !== undefined
        ? line.text.replace(
            `${DUE_EMOJI}${due}`,
            `${DUE_EMOJI}${tomorrow}`,
          )
        : `${line.text} ${DUE_EMOJI}${tomorrow}`;
    view.dispatch({
      changes: { from: line.from, to: line.to, insert },
    });
    view.focus();
  };

  return [
    commandDeclaration("tasks:toggle", {
      available: hasTaskAtCursor,
      action: toggleDoneInSelection,
      defaultKeybinding: "CmdOrCtrl+Enter",
      when: "editorFocused",
    }),
    commandDeclaration("editor:toggle-task", {
      available: hasTaskAtCursor,
      action: toggleDoneInSelection,
    }),
    commandDeclaration("tasks:cycle-status", {
      available: hasTaskAtCursor,
      action: cycleStatusAtCursor,
    }),
    commandDeclaration("tasks:create", {
      available: () => true,
      action: () => {
        useTaskModalStore.getState().openCreate();
      },
    }),
    commandDeclaration("tasks:edit", {
      available: () => true,
      action: openEditAtCursor,
    }),
    commandDeclaration("tasks:set-priority", {
      available: () => true,
      action: openEditAtCursor,
    }),
    commandDeclaration("tasks:set-due-date", {
      available: () => true,
      action: openEditAtCursor,
    }),
    commandDeclaration("tasks:set-scheduled", {
      available: () => true,
      action: openEditAtCursor,
    }),
    commandDeclaration("tasks:postpone", {
      available: hasTaskAtCursor,
      action: postpone,
    }),
  ];
}
