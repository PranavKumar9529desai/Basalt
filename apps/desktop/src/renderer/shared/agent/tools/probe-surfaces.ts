/**
 * Surface discovery for the typing probes: which DOM node a surface's action
 * lands on, and how the surface is opened without a pointer.
 *
 * Kept apart from the sampling/action engine in `probe.ts` so the ARIA
 * contracts stay one readable table: a component that renames its anchor
 * breaks one line here, not the engine.
 */
import { getActiveCommands } from "../../actions/activeServices";
import { Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { openDockView } from "../../actions/workspaceLeaves";
import { requireView } from "./preview";
import { contextMenuOpen } from "./ui";
import { isElementVisible } from "./overlayState";

interface SlashProbeState {
  path: string;
  view: EditorView;
  original: string;
  from: number;
  inserted: string;
  selection: { anchor: number; head: number };
  hadFocus: boolean;
}

let slashProbe: SlashProbeState | null = null;
let contextProbe: { view: EditorView; selection: { anchor: number; head: number }; hadFocus: boolean } | null = null;

function closeWithEscape(target: Element | null): void {
  if (target instanceof HTMLElement) target.focus();
  target?.dispatchEvent(new KeyboardEvent("keydown", {
    key: "Escape",
    code: "Escape",
    bubbles: true,
    cancelable: true,
  }));
}

function openSlashMenu(): void {
  if (slashProbe) throw new Error("insert-menu probe is already active");
  if (document.querySelector(".basalt-insert-menu")) {
    throw new Error("close the existing insert menu before probing it");
  }
  const { path, view } = requireView("frame_probe:insert-menu", undefined);
  const hadFocus = view.hasFocus;
  if (!view.hasFocus) view.focus();
  const doc = view.state.doc;
  const from = doc.length;
  const inserted = from === 0 || doc.sliceString(from - 1) === "\n" ? "/" : "\n/";
  const selection = view.state.selection.main;
  slashProbe = {
    path,
    view,
    original: doc.toString(),
    from,
    inserted,
    selection: { anchor: selection.anchor, head: selection.head },
    hadFocus,
  };
  view.dispatch({
    changes: { from, insert: inserted },
    selection: { anchor: from + inserted.length },
    annotations: Transaction.addToHistory.of(false),
  });
}

function restoreSlashProbe(): void {
  const probe = slashProbe;
  if (!probe) return;
  slashProbe = null;
  const { view, from, inserted, selection, hadFocus } = probe;
  if (view.state.doc.sliceString(from, from + inserted.length) === inserted) {
    view.dispatch({
      changes: { from, to: from + inserted.length },
      selection,
      annotations: Transaction.addToHistory.of(false),
    });
  }
  if (view.state.doc.toString() !== probe.original) {
    throw new Error(`insert-menu probe did not restore the original document for ${probe.path}`);
  }
  if (hadFocus) view.focus();
  else view.contentDOM.blur();
}

function openContextMenu(): void {
  if (contextProbe) throw new Error("context-menu probe is already active");
  if (document.querySelector('[data-slot="context-menu-content"]')) {
    throw new Error("close the existing menu before probing the editor context menu");
  }
  const { view } = requireView("frame_probe:context-menu", undefined);
  const selection = view.state.selection.main;
  contextProbe = {
    view,
    selection: { anchor: selection.anchor, head: selection.head },
    hadFocus: view.hasFocus,
  };
  contextMenuOpen({});
}

function restoreContextProbe(): void {
  const probe = contextProbe;
  if (!probe) return;
  contextProbe = null;
  probe.view.dispatch({ selection: probe.selection });
  if (probe.hadFocus) probe.view.focus();
  else probe.view.contentDOM.blur();
}

function openDockSurface(viewType: string): void {
  const workspace = getAppRuntime()?.workspace;
  if (workspace) openDockView(workspace, "left", viewType);
}

function openTablePicker(): void {
  if (!document.querySelector('[data-slot="context-menu-content"]')) {
    openContextMenu();
  }
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-slot="context-menu-content"] [role^="menuitem"]',
    ),
  );
  const tableRow = rows.find(
    (row) => row.getAttribute("aria-label") === "Table",
  );
  if (!tableRow) throw new Error("table-picker probe could not find the Table menu row");
  tableRow.dispatchEvent(
    new PointerEvent("pointerenter", { bubbles: true, cancelable: true }),
  );
}

function closeTablePicker(): void {
  const menu = document.querySelector<HTMLElement>(
    '[data-slot="context-menu-content"]',
  );
  if (menu) closeWithEscape(menu);
  const grid = document.querySelector<HTMLElement>(
    ".prompt-grid[data-menu-grid]",
  );
  if (grid) closeWithEscape(grid);
}

function cleanupTablePicker(): void {
  if (contextProbe && document.querySelector('[data-slot="context-menu-content"]')) {
    closeWithEscape(document.querySelector('[data-slot="context-menu-content"]'));
  }
  restoreContextProbe();
}

function topDialog(): HTMLElement | null {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [role="alertdialog"]',
    ),
  ).filter(isElementVisible);
  return dialogs[dialogs.length - 1] ?? null;
}

export function rowsForSurface(
  surfaceId: string,
  list: HTMLElement | null,
): HTMLElement[] {
  if (!list) return [];
  if (surfaceId === "context-menu") {
    return Array.from(
      list.querySelectorAll<HTMLElement>(
        ':scope > [role="menuitem"], :scope > [role="menuitemcheckbox"]',
      ),
    );
  }
  const selector =
    surfaceId === "bookmarks"
      ? '[data-bookmark-row="true"]'
      : surfaceId === "recent"
        ? "li[data-recent-path]"
        : surfaceId === "insert-menu"
          ? "[data-insert-index]"
          : surfaceId === "table-picker"
            ? ".prompt-grid-cell"
            : ROW_SELECTOR;
  return Array.from(list.querySelectorAll<HTMLElement>(selector));
}

export function rowKeyForRow(surfaceId: string, row: HTMLElement): string {
  if (surfaceId === "bookmarks") {
    return (
      row.closest<HTMLElement>("[data-bookmark-id]")?.dataset.bookmarkId ??
      row.getAttribute("aria-label") ??
      (row.textContent ?? "").trim().slice(0, 24)
    );
  }
  if (surfaceId === "recent") {
    return row.dataset.recentPath ?? (row.textContent ?? "").trim().slice(0, 24);
  }
  if (surfaceId === "insert-menu") {
    return row.dataset.insertIndex ?? (row.textContent ?? "").trim().slice(0, 24);
  }
  return (
    row.getAttribute("aria-label") ||
    row.getAttribute("data-index") ||
    (row.textContent ?? "").trim().slice(0, 24)
  );
}

export interface SurfaceDescriptor {
  /** Bring the surface up when it is not showing; omit when mounted for the session. */
  open?: () => void;
  /** True when the surface can take its action; defaults to "an input exists". */
  ready?: () => boolean;
  /** The text field a keystroke lands in. */
  input?: () => HTMLInputElement | null;
  /** Scroll container for geometry; defaults to the input's listbox. */
  list?: () => HTMLElement | null;
  /** Element that `drag` grabs (a sash) — the one non-pointer way to address it. */
  anchor?: () => HTMLElement | null;
  /** Menu surfaces support a measured open/close cycle instead of typing. */
  menu?: boolean;
  close?: () => void;
  cleanup?: () => void;
}

/** The file tree's ARIA host; rows are treeitems inside it. */
function fileTree(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[role="tree"][aria-label="File tree"]',
  );
}

/** The scroller around the tree — the tree itself is the full-height spacer. */
function fileTreeScroller(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-scroll-host="file-tree"]');
}

/** Split-pane sashes publish an accessible name; the first one is the drag target. */
function sashes(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('button[aria-label="Resize pane"]'),
  );
}

/**
 * Surface → anchor map. Anchors are ARIA contracts the components already
 * publish (`aria-controls` names the listbox, the dialog role names the
 * modal), not styling hooks, so a restyle cannot silently break a probe.
 *
 * A surface is either typed into (`input`) or acted on through `anchor`:
 * `scroll` needs a `list`, `drag` needs an `anchor`, `press` needs nothing.
 * `app` is the whole window — use it for an action that has no surface of its
 * own (a theme change, a leaf mount, a file command).
 */
export const SURFACES: Record<string, SurfaceDescriptor> = {
  "context-menu": {
    menu: true,
    open: openContextMenu,
    ready: () => document.querySelector('[data-slot="context-menu-content"]') !== null,
    list: () => document.querySelector<HTMLElement>('[data-slot="context-menu-content"]'),
    close: () => closeWithEscape(document.querySelector('[data-slot="context-menu-content"]')),
    cleanup: () => {
      if (contextProbe && document.querySelector('[data-slot="context-menu-content"]')) {
        closeWithEscape(document.querySelector('[data-slot="context-menu-content"]'));
      }
      restoreContextProbe();
    },
  },
  "insert-menu": {
    menu: true,
    open: openSlashMenu,
    ready: () => document.querySelector(".basalt-insert-menu") !== null,
    list: () => document.querySelector<HTMLElement>(".basalt-insert-menu"),
    close: () => closeWithEscape(document.querySelector(".cm-content")),
    cleanup: restoreSlashProbe,
  },
  palette: {
    open: () => void getActiveCommands()?.execute("command-palette:open"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-controls="command-palette-results"]',
      ),
  },
  switcher: {
    open: () => void getActiveCommands()?.execute("switcher:open"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-controls="quick-switcher-results"]',
      ),
  },
  "canvas-note-picker": {
    open: () => void getActiveCommands()?.execute("canvas:open-note-picker"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-controls="canvas-note-picker-results"]',
      ),
  },
  "canvas-asset-picker": {
    open: () => void getActiveCommands()?.execute("canvas:open-asset-picker"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-controls="canvas-asset-picker-results"]',
      ),
  },
  search: {
    open: () => void getActiveCommands()?.execute("search:open"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        '[role="dialog"] input[aria-controls="search-result-list"]',
      ),
  },
  "search-view": {
    open: () => openDockSurface("search"),
    input: () => {
      // The dock view shares its placeholder with the modal, so pick the field
      // that is NOT inside a dialog.
      const fields = document.querySelectorAll<HTMLInputElement>(
        'input[placeholder="Search in vault…"]',
      );
      for (const field of fields) {
        if (!field.closest('[role="dialog"]')) return field;
      }
      return null;
    },
  },
  settings: {
    open: () => void getActiveCommands()?.execute("app:open-settings"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[placeholder="Search settings..."]',
      ),
  },
  "inline-title": {
    open: () => void getActiveCommands()?.execute("note:rename"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Note title"]',
      ),
  },
  "file-tree": {
    open: () => openDockSurface("file-explorer"),
    ready: () => fileTreeScroller() !== null,
    anchor: () => fileTree(),
    list: () => fileTreeScroller(),
  },
  properties: {
    ready: () =>
      document.querySelector('input[aria-label="Property value"]') !== null,
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Property value"]',
      ),
  },
  "tag-autocomplete": {
    ready: () =>
      document.querySelector(
        'input[role="combobox"][aria-label="Add value"]',
      ) !== null,
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[role="combobox"][aria-label="Add value"]',
      ),
  },
  sash: {
    ready: () => sashes().length > 0,
    anchor: () => sashes()[0] ?? null,
  },
  tabs: {
    ready: () => true,
  },
  app: {
    ready: () => true,
    anchor: () => document.querySelector<HTMLElement>("#root"),
  },
  theme: {
    ready: () => true,
    anchor: () => document.querySelector<HTMLElement>("#root"),
  },
  bookmarks: {
    open: () => openDockSurface("bookmarks"),
    ready: () =>
      document.querySelector('[data-bookmark-tree="true"]') !== null ||
      document.querySelector('[data-view-type="bookmarks"]') !== null,
    list: () =>
      document.querySelector<HTMLElement>('[data-bookmark-tree="true"]') ??
      document.querySelector<HTMLElement>('[data-view-type="bookmarks"]'),
  },
  recent: {
    open: () => openDockSurface("recent-files"),
    ready: () =>
      document.querySelector("li[data-recent-path]") !== null ||
      document.querySelector('[data-view-type="recent-files"]') !== null,
    list: () =>
      document
        .querySelector<HTMLElement>("li[data-recent-path]")
        ?.parentElement?.parentElement ??
      document.querySelector<HTMLElement>('[data-view-type="recent-files"]'),
  },
  "table-picker": {
    menu: true,
    open: openTablePicker,
    ready: () =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          ".prompt-grid[data-menu-grid]",
        ),
      ).some(isElementVisible),
    list: () =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          ".prompt-grid[data-menu-grid]",
        ),
      ).find(isElementVisible) ?? null,
    close: closeTablePicker,
    cleanup: cleanupTablePicker,
  },
  dialog: {
    ready: () => topDialog() !== null,
    list: () => topDialog(),
    anchor: () => topDialog(),
  },
};

/** A surface's rows are listbox options, treeitems, or root menu items. */
export const ROW_SELECTOR = '[role="option"],[role="treeitem"],[role="menuitem"]';

export function inputFor(surface: string): HTMLInputElement | null {
  return SURFACES[surface]?.input?.() ?? null;
}

export function listFor(
  surface: string,
  input: HTMLInputElement | null,
): HTMLElement | null {
  const explicit = SURFACES[surface]?.list?.();
  if (explicit) return explicit;
  const controls = input?.getAttribute("aria-controls");
  if (!controls) return null;
  return document.getElementById(controls);
}

export function readyFor(surface: string): boolean {
  const descriptor = SURFACES[surface];
  if (!descriptor) return false;
  if (descriptor.ready) return descriptor.ready();
  return inputFor(surface) !== null;
}
