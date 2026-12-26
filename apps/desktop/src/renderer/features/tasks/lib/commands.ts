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
 *
 * Command metadata lives in the pure `commandMetadata.ts`; this legacy
 * facade keeps the synchronous CM6 actions required by parser tests.
 */
import { syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import {
  findActiveMarkdownEditor,
  hasTaskInSelection,
  toggleTaskCheckbox,
} from "@workspace/editor";
import type { CommandDeclaration } from "@workspace/commands";
import {
  DUE_EMOJI,
  parseTaskSignifiers,
  cycleStatus,
  statusFromCheckboxChar,
  statusToCheckboxChar,
} from "@workspace/editor/task-signifiers";

import { createTaskModalStore, type TaskModalStore } from "../store";

import {
  createTaskCommandDeclarations,
  type TaskCommandActions,
} from "./commandMetadata";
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

/** Toggle every selected task line through the canonical editor command. */
function toggleDoneInSelection(): void {
  const view = findActiveMarkdownEditor();
  if (!view) return;
  toggleTaskCheckbox(view);
}

/** Any line touched by the selection carries a task checkbox outside code
 *  and tables. */
function hasTaskAtCursor(): boolean {
  const view = findActiveMarkdownEditor();
  if (!view) return false;
  return hasTaskInSelection(view.state);
}

export interface TaskCommandDeclarationOptions {
  getModalStore?: () => TaskModalStore;
}

export function taskCommandDeclarations(
  options: TaskCommandDeclarationOptions = {},
): CommandDeclaration[] {
  const fallbackModal = options.getModalStore
    ? null
    : createTaskModalStore();
  const modalStore = (): TaskModalStore =>
    options.getModalStore ? options.getModalStore() : fallbackModal!;
  const openEditAtCursor = () => {
    const view = findActiveMarkdownEditor();
    if (!view) return;
    const marker = taskMarkerAtCursor(view);
    if (!marker) return;
    const path = getTaskContext().getActivePath();
    if (!path) return;
    const line = view.state.doc.lineAt(marker.from).number;
    modalStore().getState().openEdit({ path, line });
  };

  const cycleStatusAtCursor = () => {
    const view = findActiveMarkdownEditor();
    if (!view) return;
    const marker = taskMarkerAtCursor(view);
    if (!marker) return;
    const status = statusFromCheckboxChar(marker.text[1] ?? " ");
    replaceMarkerAtCursor(view, marker, cycleStatus(status));
  };

  const postponeAtCursor = () => {
    const view = findActiveMarkdownEditor();
    if (!view) return;
    const marker = taskMarkerAtCursor(view);
    if (!marker) return;
    const line = view.state.doc.lineAt(marker.from);
    const tomorrow = isoTomorrow();
    const due = parseTaskSignifiers(line.text)?.due;
    const insert =
      due !== undefined
        ? line.text.replace(`${DUE_EMOJI}${due}`, `${DUE_EMOJI}${tomorrow}`)
        : `${line.text} ${DUE_EMOJI}${tomorrow}`;
    view.dispatch({
      changes: { from: line.from, to: line.to, insert },
    });
    view.focus();
  };

  const actions: TaskCommandActions = {
    hasTaskAtCursor,
    toggleDoneInSelection,
    cycleStatusAtCursor,
    openCreate: () => modalStore().getState().openCreate(),
    openEditAtCursor,
    postponeAtCursor,
  };
  return createTaskCommandDeclarations(actions);
}
