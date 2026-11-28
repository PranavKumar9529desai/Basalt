/**
 * Event binding for interactive ```tasks surfaces (live preview). Binds the
 * toolbar controls + row checkboxes + row action menus emitted by
 * task-query-html.ts. Toolbar controls rewrite the block body through an
 * undoable edit on the injected target; toggle buttons call the handler and
 * mark the row pending until it resolves. One delegated listener set per
 * subtree — the widget re-binds after every innerHTML swap.
 */
import {
  statusRowForName,
  statusStyle,
} from "../input/task-signifier-schema";
import type { OpenLinkFn } from "./query-types";
import type { ParsedTaskQuery, TaskDisplayOptions } from "./task-query-types";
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

/**
 * The document seam the toolbar writes through. Only these three operations
 * are needed, so the binder takes them explicitly instead of an EditorView:
 * a caller that has a view passes its doc/dispatch, a block widget passes the
 * kernel's live source and `ui.edit`.
 */
export interface BlockBodyTarget {
  /** Resolve a position's line. For a fenced block, the opening fence line for
   *  the block start and the closing fence line for the block end. */
  lineAt(pos: number): { from: number; to: number };
  sliceString(from: number, to: number): string;
  edit(change: { from: number; to: number; insert: string }): boolean;
}

export function bindTaskQueryInteractions(
  div: HTMLElement,
  target: BlockBodyTarget,
  /** The block's live character span. */
  range: { from: number; to: number },
  /** The parse this render was built from — current until the next dispatch
   *  rebuilds the widget (each toolbar edit re-renders the whole block). */
  parsed: ParsedTaskQuery,
  deps: TaskQueryInteractions,
): () => void {
  /** Recompute the live body span each dispatch: an earlier edit above or inside
   *  the block may have shifted the doc, so `from`/`to` positions are re-resolved. */
  const apply = (edits: TaskQueryBodyEdits) => {
    const start = target.lineAt(range.from).to + 1;
    const end = target.lineAt(range.to).from;
    if (start > end) return;
    const body = target.sliceString(start, end);
    const next = rewriteTaskQueryBody(body, edits);
    if (next === body) return;
    target.edit({ from: start, to: end, insert: next });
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
        // Authoritative status straight from toggle_task IPC — the labels
        // come from the same schema rows the live checkbox widget reads.
        if (next) {
          const row = statusRowForName(next);
          toggle.setAttribute("data-status", statusStyle(next));
          toggle.setAttribute(
            "title",
            row?.title || row?.ariaLabel || "Task checkbox",
          );
          toggle.setAttribute("aria-label", row?.ariaLabel ?? "Task checkbox");
        }
      };
      const out = deps.onToggleTask?.(path, line);
      if (out && typeof (out as Promise<unknown>).then === "function") {
        void (out as Promise<string | null | undefined>).then(settle);
      } else {
        settle(undefined);
      }
      return;
    }

    const sortItem = target.closest<HTMLElement>("[data-tq-sort]");
    if (sortItem) {
      const field = sortItem.dataset.tqSort ?? "";
      // Re-clicking the active field keeps its direction; new fields start
      // ascending; "None" clears.
      const reverse =
        field !== "" && field === parsed.query.sorts[0]?.field
          ? (parsed.query.sorts[0]?.reverse ?? false)
          : false;
      apply({ sorts: field ? [{ field, reverse }] : [] });
      sortItem.closest("details")?.removeAttribute("open");
      return;
    }

    const sortReverse = target.closest<HTMLElement>("[data-tq-sort-reverse]");
    if (sortReverse) {
      const field = parsed.query.sorts[0]?.field;
      if (field) {
        apply({
          sorts: [
            { field, reverse: sortReverse.dataset.tqSortReverse === "1" },
          ],
        });
        sortReverse.closest("details")?.removeAttribute("open");
      }
      return;
    }

    const groupItem = target.closest<HTMLElement>("[data-tq-group]");
    if (groupItem) {
      apply({ group: groupItem.dataset.tqGroup || null });
      groupItem.closest("details")?.removeAttribute("open");
      return;
    }

    const displayItem = target.closest<HTMLElement>("[data-tq-display]");
    if (displayItem) {
      const key = displayItem.dataset.tqDisplay as
        | keyof TaskDisplayOptions
        | undefined;
      if (key) {
        // Toggle in place — popover stays open for multi-select, like shadcn
        // DropdownMenuCheckboxItem. The rewrite is a single undoable dispatch.
        apply({ display: { ...parsed.display, [key]: !parsed.display[key] } });
      }
      return;
    }

    const limitPreset = target.closest<HTMLElement>("[data-tq-limit]");
    if (limitPreset) {
      apply({ limit: Number(limitPreset.dataset.tqLimit) });
      limitPreset.closest("details")?.removeAttribute("open");
      return;
    }

    if (target.closest("[data-tq='limit-clear']")) {
      apply({ limit: null });
      target.closest("details")?.removeAttribute("open");
      return;
    }

    if (target.closest("[data-tq='display-reset']")) {
      apply({ display: { ...DEFAULT_TASK_DISPLAY } });
    }

    const viewItem = target.closest<HTMLElement>("[data-tq-view]");
    if (viewItem) {
      const view = viewItem.dataset.tqView;
      if (view === "list" || view === "table") {
        apply({ view });
        viewItem.closest("details")?.removeAttribute("open");
      }
    }
  };

  const onBodyKeydown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.matches("[data-tq='limit']") && event.key === "Enter") {
      const n = Number((target as HTMLInputElement).value);
      apply({ limit: Number.isFinite(n) && n > 0 ? n : null });
      target.closest("details")?.removeAttribute("open");
    }
  };

  /** Close any open popover when the user clicks elsewhere — shadcn menu
   *  semantics for the DOM popovers (also closes a row menu while opening a
   *  toolbar popover, and vice versa; one open at a time). */
  const onDocClick = (event: MouseEvent) => {
    const node = event.target as Node | null;
    if (!node) return;
    div
      .querySelectorAll<HTMLDetailsElement>("details[open]")
      .forEach((details) => {
        if (!details.contains(node)) details.removeAttribute("open");
      });
  };

  div.addEventListener("click", onBodyClick);
  div.addEventListener("keydown", onBodyKeydown);
  document.addEventListener("click", onDocClick);
  return () => {
    div.removeEventListener("click", onBodyClick);
    div.removeEventListener("keydown", onBodyKeydown);
    document.removeEventListener("click", onDocClick);
  };
}
