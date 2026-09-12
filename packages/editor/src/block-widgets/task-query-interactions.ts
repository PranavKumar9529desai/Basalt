/**
 * Event binding for interactive ```tasks surfaces (live preview). Binds the
 * toolbar controls + row checkboxes + row action menus emitted by
 * task-query-html.ts. Toolbar controls rewrite the block body through an
 * undoable `view.dispatch` (exactly like the retired shadcn toolbar); toggle
 * buttons call the injected handler and mark the row pending until it
 * resolves. One delegated listener set per subtree — the widget re-binds
 * after every innerHTML swap.
 */
import type { EditorView } from "@codemirror/view";
import type { OpenLinkFn } from "./dql-types";
import type { ParsedTaskQuery } from "./task-query-types";
import { DEFAULT_TASK_DISPLAY } from "./task-query-types";
import {
  rewriteTaskQueryBody,
  type TaskQueryBodyEdits,
} from "./task-query-instructions";

/** Callbacks the interactive surface wires up (injected via facets by the app). */
export interface TaskQueryInteractions {
  onToggleTask?: (path: string, line: number) => void | Promise<unknown>;
  onEditTask?: (path: string, line: number) => void;
  onOpenLink?: OpenLinkFn;
}

export function bindTaskQueryInteractions(
  div: HTMLElement,
  view: EditorView,
  from: number,
  to: number,
  /** The parse this render was built from — current until the next dispatch
   *  rebuilds the widget (each toolbar edit re-renders the whole block). */
  parsed: ParsedTaskQuery,
  deps: TaskQueryInteractions,
): () => void {
  /** Recompute the live body span each dispatch: an earlier toolbar edit may
   *  have shifted the doc, so `from`/`to` positions are re-resolved. */
  const apply = (edits: TaskQueryBodyEdits) => {
    const start = view.state.doc.lineAt(from).to + 1;
    const end = view.state.doc.lineAt(to).from;
    if (start > end) return;
    const body = view.state.doc.sliceString(start, end);
    const next = rewriteTaskQueryBody(body, edits);
    if (next === body) return;
    view.dispatch({ changes: { from: start, to: end, insert: next } });
  };

  const onBodyClick = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const menuItem = target.closest<HTMLElement>("[data-tq-menu]");
    if (menuItem) {
      const action = menuItem.dataset.tqMenu;
      const path = menuItem.dataset.path ?? "";
      const line = Number(menuItem.dataset.line ?? "0");
      if (action === "toggle") void deps.onToggleTask?.(path, line);
      else if (action === "edit") deps.onEditTask?.(path, line);
      else if (action === "open") deps.onOpenLink?.(path);
      menuItem.closest("details")?.removeAttribute("open");
      return;
    }

    const toggle = target.closest<HTMLElement>("[data-tq-toggle]");
    if (toggle && !toggle.classList.contains("cm-task-checkbox--pending")) {
      const path = toggle.dataset.path ?? "";
      const line = Number(toggle.dataset.line ?? "0");
      toggle.classList.add("cm-task-checkbox--pending");
      const button = toggle as HTMLButtonElement;
      button.disabled = true;
      const settle = (next: string | null | undefined) => {
        toggle.classList.remove("cm-task-checkbox--pending");
        button.disabled = false;
        // Authoritative status straight from toggle_task IPC — the refresh
        // reconciles any drift when the vault-change event lands.
        if (next) toggle.setAttribute("data-status", next);
      };
      const out = deps.onToggleTask?.(path, line);
      if (out && typeof (out as Promise<unknown>).then === "function") {
        void (out as Promise<string | null | undefined>).then(settle);
      } else {
        settle(undefined);
      }
      return;
    }

    const reverse = target.closest<HTMLElement>("[data-tq='sort-reverse']");
    if (reverse) {
      const pressed = reverse.getAttribute("aria-pressed") === "true";
      reverse.setAttribute("aria-pressed", String(!pressed));
      const field = parsed.query.sorts[0]?.field;
      apply({ sorts: field ? [{ field, reverse: !pressed }] : [] });
      return;
    }

    if (target.closest("[data-tq='limit-clear']")) {
      apply({ limit: null });
      return;
    }

    if (target.closest("[data-tq='display-reset']")) {
      apply({ display: { ...DEFAULT_TASK_DISPLAY } });
    }
  };

  const onBodyChange = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    if (target.matches("[data-tq='sort']")) {
      const field = (target as HTMLSelectElement).value;
      apply({ sorts: field ? [{ field, reverse: false }] : [] });
      return;
    }
    if (target.matches("[data-tq='group']")) {
      const field = (target as HTMLSelectElement).value;
      apply({ group: field || null });
      return;
    }
    const displayBox = target.closest<HTMLElement>("[data-tq-display]");
    if (displayBox) {
      const key = displayBox.dataset.tqDisplay;
      if (!key) return;
      apply({
        display: {
          ...parsed.display,
          [key]: (displayBox as HTMLInputElement).checked,
        },
      });
    }
  };

  const onBodyKeydown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.matches("[data-tq='limit']") && event.key === "Enter") {
      const n = Number((target as HTMLInputElement).value);
      apply({ limit: Number.isFinite(n) && n > 0 ? n : null });
    }
  };

  div.addEventListener("click", onBodyClick);
  div.addEventListener("change", onBodyChange);
  div.addEventListener("keydown", onBodyKeydown);
  return () => {
    div.removeEventListener("click", onBodyClick);
    div.removeEventListener("change", onBodyChange);
    div.removeEventListener("keydown", onBodyKeydown);
  };
}