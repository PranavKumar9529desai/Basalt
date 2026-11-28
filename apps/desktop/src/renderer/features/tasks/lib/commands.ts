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

function toggleDoneAtCursor(): void {
  const view = findActiveMarkdownEditor();
  if (!view) return;
  const marker = taskMarkerAtCursor(view);
  if (!marker) return;
  const status = statusFromCheckboxChar(marker.text[1] ?? " ");
  const next = status === "done" || status === "cancelled" ? "todo" : "done";
  replaceMarkerAtCursor(view, marker, next);
}

function hasTaskAtCursor(): boolean {
  const view = findActiveMarkdownEditor();
  return view !== null && taskMarkerAtCursor(view) !== null;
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
      action: toggleDoneAtCursor,
      defaultKeybinding: "CmdOrCtrl+Enter",
      when: "editorFocused",
    }),
    commandDeclaration("editor:toggle-task", {
      available: hasTaskAtCursor,
      action: toggleDoneAtCursor,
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
