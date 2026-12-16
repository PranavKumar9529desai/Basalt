/**
 * Surface discovery for the typing probes: which DOM node a surface's action
 * lands on, and how the surface is opened without a pointer.
 *
 * Kept apart from the sampling/action engine in `probe.ts` so the ARIA
 * contracts stay one readable table: a component that renames its anchor
 * breaks one line here, not the engine.
 */
import { commandService } from "@workspace/commands";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { openDockView } from "../../actions/workspaceLeaves";

function openDockSurface(viewType: string): void {
  const workspace = getAppRuntime()?.workspace;
  if (workspace) openDockView(workspace, "left", viewType);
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
  palette: {
    open: () => void commandService.execute("command-palette:open"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-controls="command-palette-results"]',
      ),
  },
  switcher: {
    open: () => void commandService.execute("switcher:open"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-controls="quick-switcher-results"]',
      ),
  },
  "canvas-note-picker": {
    open: () => void commandService.execute("canvas:open-note-picker"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-controls="canvas-note-picker-results"]',
      ),
  },
  "canvas-asset-picker": {
    open: () => void commandService.execute("canvas:open-asset-picker"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[aria-controls="canvas-asset-picker-results"]',
      ),
  },
  search: {
    open: () => void commandService.execute("search:open"),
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
    open: () => void commandService.execute("app:open-settings"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        'input[placeholder="Search settings..."]',
      ),
  },
  "inline-title": {
    open: () => void commandService.execute("note:rename"),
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
  app: {
    ready: () => true,
    anchor: () => document.querySelector<HTMLElement>("#root"),
  },
  theme: {
    ready: () => true,
    anchor: () => document.querySelector<HTMLElement>("#root"),
  },
};

/** A surface's rows are listbox options or treeitems — the virtualizer's contract. */
export const ROW_SELECTOR = '[role="option"],[role="treeitem"]';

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
