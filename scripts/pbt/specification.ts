/**
 * Bombadil specification for the running Basalt app.
 *
 *   bombadil browser test-external --remote-debugger http://127.0.0.1:9222 \
 *     --time-limit 60s --output-path scripts/pbt/runs/pbt http://127.0.0.1:1425 \
 *     scripts/pbt/specification.ts
 *
 * Bombadil explores the app and checks the properties below on every state it
 * captures. Two consequences of that from the manual's field notes drive the
 * design:
 *
 *   - The default action generators click and type at random coordinates. On a
 *     real vault that means deleting notes and running shortcuts, so this spec
 *     does NOT reexport them: every action is a named app operation that goes
 *     through the agent tool registry (`window.__basaltAgent`), which is the
 *     same store-delegating surface `scripts/agent` uses. No DOM hunting, no
 *     coordinates, no destructive surprises.
 *   - A property that never fires passes. Each law therefore records reach in
 *     `reach` below, and `probeRan` fails the run when the probe never armed —
 *     a suite that checked nothing must not look green.
 *
 * `extract` must be synchronous, and the registry's `call` is async, so the
 * `probe` action mirrors registry output into `window.__pbt`, which the
 * extractors read synchronously.
 */
// Temporal operators live at the package root; the browser subpath adds the
// DOM-flavoured `extract`/`actions`/`registerCustomAction` signatures.
import { always, eventually, now, type Cell } from "@antithesishq/bombadil";
import {
  actions,
  extract,
  registerCustomAction,
  weighted,
  type ActionTemplate,
} from "@antithesishq/bombadil/browser";
import {
  noConsoleErrors,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";

/** What one probe learned. Every field is optional: a failed probe sets only `error`. */
interface Mirror {
  probes: number;
  error: string | null;
  tabCount: number;
  leafTabTotal: number;
  activeNotePath: string | null;
  /** `editor_state.path`, verbatim — a view tab reports `view://…`. */
  editorPath: string | null;
  /** The same path only when it is a note with a document; null for view tabs. */
  notePath: string | null;
  overlaps: number;
  concealed: number;
  dirty: boolean;
  tabPaths: string[];
  lines: number;
}

interface RegistryResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

interface Registry {
  call: (name: string, args?: Record<string, unknown>) => Promise<RegistryResult>;
}

declare global {
  interface Window {
    __pbt?: Mirror;
  }
}

function registryOf(window: Window): Registry | null {
  const holder = window as unknown as { __basaltAgent?: Registry };
  return holder.__basaltAgent ?? null;
}

function field<T>(value: unknown, key: string): T | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  return (value as Record<string, unknown>)[key] as T | undefined;
}

/** Call a tool and return its data, or throw the renderer's message. */
async function call(registry: Registry, name: string, args: Record<string, unknown> = {}) {
  const result = await registry.call(name, args);
  if (!result.ok) throw new Error(`${name}: ${result.error ?? "unknown failure"}`);
  return result.data;
}

/** Refresh the mirror from the app's own stores. Errors are data, never throws. */
const probeAction = registerCustomAction("probe", async (_document, window) => {
  const registry = registryOf(window);
  const probes = (window.__pbt?.probes ?? 0) + 1;
  if (!registry) {
    window.__pbt = { ...emptyMirror(probes), error: "no agent tool registry in this build" };
    return;
  }
  try {
    let app = await call(registry, "app_state");
    let editor = await call(registry, "editor_state");
    // A just-mounted editor can report 0 lines before its document loads.
    // Re-read once after a short settle so laws judge the mounted state,
    // not the mount instant.
    let settled = false;
    for (let i = 0; i < 8; i += 1) {
      if (
        !(
          typeof field<unknown>(editor, "path") === "string" &&
          field<number>(editor, "lines") === 0
        )
      ) {
        break;
      }
      settled = true;
      await new Promise((resolve) => setTimeout(resolve, 250));
      editor = await call(registry, "editor_state");
    }
    // app_state was read before the settle loop; re-read so workspace and
    // editor fields in one mirror come from the same settled moment.
    if (settled) app = await call(registry, "app_state");
    const tabPaths: string[] = [];
    let leafTabTotal = 0;
    for (const leaf of (field<unknown[]>(app, "leaves") ?? [])) {
      leafTabTotal += field<number>(leaf, "tabCount") ?? 0;
      for (const tab of field<unknown[]>(leaf, "tabs") ?? []) {
        const path = field<string>(tab, "path");
        if (path) tabPaths.push(path);
      }
    }
    // A view tab (`view://graph`) has no document of its own; `preview_state` is
    // right to refuse it. Only notes carry concealment worth inspecting.
    const editorPath = field<string | null>(editor, "path") ?? null;
    const notePath = editorPath !== null && !editorPath.startsWith("view://") ? editorPath : null;
    let overlaps = 0;
    let concealed = 0;
    if (notePath !== null) {
      try {
        const preview = await call(registry, "preview_state", { path: notePath });
        overlaps = (field<unknown[]>(preview, "overlaps") ?? []).length;
        concealed = field<{ total?: number }>(preview, "concealed")?.total ?? 0;
      } catch (error) {
        // A deferred (unmounted) tab has no editor view yet; that transient
        // is not a broken tool. Anything else still poisons the mirror.
        if (!(error instanceof Error) || !error.message.includes("no editor view")) {
          throw error;
        }
      }
    }
    window.__pbt = {
      probes,
      error: null,
      tabCount: field<number>(app, "openTabs") ?? 0,
      leafTabTotal,
      activeNotePath: field<string | null>(field<unknown>(app, "activeNote"), "path") ?? null,
      editorPath,
      notePath,
      overlaps,
      concealed,
      dirty: field<boolean>(editor, "dirty") === true,
      tabPaths,
      lines: field<number>(editor, "lines") ?? 0,
    };
  } catch (error) {
    window.__pbt = {
      ...emptyMirror(probes),
      error: error instanceof Error ? error.message : String(error),
    };
  }
});

function emptyMirror(probes: number): Mirror {
  return {
    probes,
    error: null,
    tabCount: 0,
    leafTabTotal: 0,
    activeNotePath: null,
    editorPath: null,
    notePath: null,
    overlaps: 0,
    concealed: 0,
    dirty: false,
    tabPaths: [],
    lines: 0,
  };
}

/** Activate an already-open tab. Never opens one, so a run cannot litter the workspace. */
const activateTab = registerCustomAction("activateTab", async (_document, window, path: string) => {
  const registry = registryOf(window);
  if (registry) await registry.call("tab_activate", { path });
});

/** Put the caret on a line of the active note. Moves the selection; edits nothing. */
const selectLine = registerCustomAction("selectLine", async (_document, window, line: number) => {
  const registry = registryOf(window);
  const path = window.__pbt?.notePath;
  if (!registry || !path) return;
  await registry.call("editor_select", { path, line: Math.max(1, line) });
});

/** Blur the pane: a blurred editor conceals its source again. */
const blurAction = registerCustomAction("blurEditor", async (_document, window) => {
  const registry = registryOf(window);
  const path = window.__pbt?.notePath;
  if (!registry || !path) return;
  await registry.call("editor_select", { path, line: 1, focus: false });
});

/**
 * The probe writes plain JSON fields, so the mirror is JSON by construction;
 * the cast satisfies `extract`'s `T extends JSON` bound rather than widening a
 * looser type. `Cell<Mirror | null>` is what the laws read.
 */
const mirrorCell = extract((state) =>
  state.lastAction === null
    ? null
    : ((state.window.__pbt ?? null) as unknown as Record<string, unknown>),
);
const mirror = mirrorCell as unknown as Cell<Mirror | null>;

/** Tabs the last probe saw, so navigation only ever targets real paths. */
const openTabs = actions(() =>
  state0()
    .tabPaths.filter(
      (path) => !path.startsWith("view://") && path !== state0().activeNotePath,
    )
    .map((path) => activateTab(path)),
);

/** One caret position per line, capped so the generator stays small. */
const caretLines = actions(() => {
  const current = state0();
  const templates: ActionTemplate[] = [];
  for (let line = 1; line <= Math.min(current.lines, 30); line += 1) {
    templates.push(selectLine(line));
  }
  return templates;
});

const probeOnce = actions(() => [probeAction()]);

const blur = actions(() => [blurAction()]);

/**
 * Open the first vault note when no note tab is open. A fresh workspace has
 * one empty view tab, so gating on zero tabs would never seed. Without this
 * a fresh app runs the whole exploration over an empty workspace, where every
 * law passes because nothing was exercised — the vacuous green the field notes
 * warn about. `search` is the vault index, so the path is a real note.
 */
const seedNote = registerCustomAction("seedNote", async (_document, window) => {
  const registry = registryOf(window);
  if (!registry) return;
  const found = await registry.call("search", { query: "a", limit: 20 });
  if (!found.ok) throw new Error(`seedNote search: ${found.error ?? "failed"}`);
  const items = (field<unknown[]>(found.data, "items") ?? []) as unknown[];
  const path = items
    .map((item) => field<string>(item, "path"))
    .find((candidate): candidate is string => typeof candidate === "string" && candidate.endsWith(".md"));
  if (path) {
    // The mirror this generator read may be stale (no probe has run since
    // the last seed), so re-check live before opening a duplicate tab.
    let alreadyOpen = false;
    try {
      const app = await call(registry, "app_state");
      alreadyOpen = ((field<unknown[]>(app, "leaves") ?? []).some((leaf) =>
        ((field<unknown[]>(leaf, "tabs") ?? []).some(
          (tab) => field<string>(tab, "path") === path,
        )),
      ));
    } catch {
      alreadyOpen = false;
    }
    let alreadyActive = false;
    try {
      const editorNow = await call(registry, "editor_state");
      alreadyActive =
        field<string>(editorNow, "path") === path &&
        (field<number>(editorNow, "lines") ?? 0) > 0;
    } catch {
      alreadyActive = false;
    }
    // Already the active loaded editor: re-activating would remount it
    // and blank every capture taken right after this action.
    if (alreadyActive) return;
    if (!alreadyOpen) {
      const opened = await registry.call("note_open", { path });
      if (!opened.ok) throw new Error(`seedNote note_open: ${opened.error ?? "failed"}`);
    }
    // note_open can leave a deferred tab; activating mounts its editor so
    // preview_state has a view to inspect on the next probe. Mounting is
    // async: wait until the editor reports the loaded document.
    const activated = await registry.call("tab_activate", { path });
    if (!activated.ok) {
      throw new Error(`seedNote tab_activate: ${activated.error ?? "failed"}`);
    }
    for (let i = 0; i < 16; i += 1) {
      const state = await call(registry, "editor_state").catch(() => null);
      if (
        state &&
        field<string>(state, "path") === path &&
        (field<number>(state, "lines") ?? 0) > 0
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
});

const seed = actions(() =>
  state0().probes > 0 && !state0().tabPaths.some((path) => !path.startsWith("view://"))
    ? [seedNote()]
    : [],
);

/**
 * Weights, not a schedule: the probe dominates so most captured states carry
 * fresh data, and every other action is an app operation the registry validates.
 */
export const explore = weighted([
  [100, probeOnce],
  [100, seed],
  [20, openTabs],
  [20, caretLines],
  [5, blur],
]);

/** Latest mirror, or an empty one so a law is always total. */
function state0(): Mirror {
  return mirror.current ?? emptyMirror(0);
}

export { noConsoleErrors, noUncaughtExceptions, noUnhandledPromiseRejections };

// ---- Properties -----------------------------------------------------------

/**
 * Reach. A law whose trigger never fired passes, so the one thing that must
 * always be true is that the probe ran at least once in this run.
 */
export const probeRan = eventually(() => state0().probes > 0);

/**
 * Reach, part 2: the workspace must hold a tab and the run must land in a note
 * editor. An empty workspace makes every other law trivially true.
 */
export const reachedTabs = eventually(() => state0().tabCount > 0);

export const reachedNoteEditor = eventually(() => state0().notePath !== null);

/** A registry call that failed is a broken tool, and every agent verification depends on it. */
export const probeHealthy = always(() => state0().error === null);

/** Two replace decorations over one range render a broken line; it is never valid. */
export const noOverlappingReplaces = always(() => state0().overlaps === 0);

/** The tab count the workspace reports and the per-pane counts must agree. */
export const tabCountsAgree = always(
  () => state0().probes === 0 || state0().tabCount === state0().leafTabTotal,
);

/** "Active note" is one fact: the editor and the workspace cannot disagree about it. */
export const activeNoteAgrees = always(
  () => state0().probes === 0 || state0().activeNotePath === state0().editorPath,
);

/** A note with an editor has lines; an empty doc is a broken load, not a valid state. */
export const openNoteHasContent = always(() => state0().notePath === null || state0().lines > 0);

/** Keep the temporal operators honest: an invariant that must hold from now on. */
export const afterFirstProbeStable = now(() => state0().probes === 0).implies(probeRan);
