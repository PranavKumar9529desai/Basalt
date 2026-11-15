/**
 * Page-side half of the typing-surface probes (`frame_probe`, `paint_probe`,
 * `react_probe`).
 *
 * The renderer cannot read `Performance.getMetrics` or open a CDP trace, so the
 * split is: this module owns everything that needs the DOM (finding a surface's
 * input, replaying one keystroke, sampling its row/width/identity signature,
 * collecting rAF gaps and IPC calls), and `scripts/agent/probes.ts` owns the
 * protocol numbers. One window, both halves.
 *
 * Installed by the registry, so dev/bench builds only — a release build has no
 * `window.__basaltProbe`.
 */
import { getPlatform } from "@workspace/platform";
import { commandService } from "@workspace/commands";
import { useTabsStore } from "../../../features/tabs";
import { installReactCommitProbe } from "../../perf/reactCommitProbe";

/** One keystroke/step of an action, with the signatures a flash shows up in. */
export interface ProbeStep {
  action: string;
  /** Value length after the step; the text itself stays out of the payload. */
  valueLength: number | null;
  /** ms from the DOM mutation to the frame that painted it. */
  ms: number;
  /** React commits during this step (null when the hook is absent). */
  commits: number | null;
  /** Component mounts during this step (null when the hook is absent). */
  mounts: number | null;
  /** Stable id of the input DOM node; a change means the input was replaced. */
  inputId: number | null;
  /** Scroll container width — a scrollbar appearing shifts this. */
  listClientWidth: number | null;
  listClientHeight: number | null;
  listScrollHeight: number | null;
  listTop: number | null;
  listScrollTop: number | null;
  /** Top edge of the first rows; a height/row shift moves these. */
  rowTops: number[];
  /** Row identity keys, so a reorder is distinguishable from a repaint. */
  rowKeys: string[];
  /** Number of rows currently in the scroll container. */
  rowCount: number | null;
  /** Commits already visible one frame after the mutation (the sync re-render). */
  syncCommits: number | null;
  /** Row tops one frame after the mutation; async work shows up later. */
  syncRowTops: number[];
  syncListClientWidth: number | null;
  syncInputId: number | null;
  /** ms from mutation to the first painted frame. */
  syncMs: number;
}

export interface ProbeRun {
  surface: string;
  /** Frame-to-frame gaps in ms, in order. */
  gaps: number[];
  /** `window.basalt` IPC calls during the window. */
  invokeCount: number;
  steps: ProbeStep[];
  react: {
    commits: number;
    mounts: number;
    truncated: boolean;
    durations: boolean;
    names: { name: string; commits: number; mounts: number; maxActualDuration: number }[];
  } | null;
  /** Distinct input nodes observed; more than one means the input was replaced. */
  inputIds: number[];
}

interface SurfaceDescriptor {
  /** Open the surface if it is not already showing. */
  open: () => void;
  /** The text input a keystroke lands in. */
  input: () => HTMLInputElement | null;
}

interface ProbeHandle {
  begin: (surface: string) => void;
  ensureOpen: (surface: string) => Promise<void>;
  action: (spec: string, budgetMs: number) => Promise<{ steps: number }>;
  finish: () => ProbeRun;
  listSurfaces: () => string[];
  reactStats: () => unknown;
}

declare global {
  interface Window {
    __basaltProbe?: ProbeHandle;
  }
}

/**
 * Surface → input map. Anchors are ARIA contracts the components already
 * publish (`aria-controls` names the listbox, the dialog role names the
 * modal), not styling hooks, so a restyle cannot silently break a probe.
 */
const SURFACES: Record<string, SurfaceDescriptor> = {
  palette: {
    open: () => void commandService.execute("command-palette:open"),
    input: () =>
      document.querySelector<HTMLInputElement>('input[aria-controls="command-palette-results"]'),
  },
  switcher: {
    open: () => void commandService.execute("switcher:open"),
    input: () =>
      document.querySelector<HTMLInputElement>('input[aria-controls="quick-switcher-results"]'),
  },
  search: {
    open: () => void commandService.execute("search:open"),
    input: () =>
      document.querySelector<HTMLInputElement>(
        '[role="dialog"] input[aria-controls="search-result-list"]',
      ),
  },
  "search-view": {
    open: () => void useTabsStore.getState().dockOpenView("left", "search", { expand: true }),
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
      document.querySelector<HTMLInputElement>('input[placeholder="Search settings..."]'),
  },
};

/** Bounds; a probe that runs forever would hold the CDP call open. */
const MAX_STEPS = 60;
const MAX_MS = 20_000;
const STEP_FRAMES = 2;

let gaps: number[] = [];
let rafId = 0;
let lastFrame = 0;
let surfaceId = "";
let steps: ProbeStep[] = [];
let invokeCount = 0;
let originalInvoke: ((...args: unknown[]) => unknown) | null = null;
let platform: { invoke: (...args: unknown[]) => unknown } | null = null;
const inputIds = new Map<HTMLInputElement, number>();
let nextInputId = 1;
let lastCommits = 0;
let lastMounts = 0;

function identity(element: HTMLInputElement): number {
  const known = inputIds.get(element);
  if (known !== undefined) return known;
  const id = nextInputId++;
  inputIds.set(element, id);
  return id;
}

function inputFor(surface: string): HTMLInputElement | null {
  return SURFACES[surface]?.input() ?? null;
}

function listFor(input: HTMLInputElement | null): HTMLElement | null {
  const controls = input?.getAttribute("aria-controls");
  if (!controls) return null;
  return document.getElementById(controls);
}

/** `window.basalt` is a frozen contextBridge object; the app's bridge instance is not. */
function beginInvokeCount(): void {
  platform = getPlatform() as unknown as { invoke: (...args: unknown[]) => unknown };
  originalInvoke = platform.invoke;
  invokeCount = 0;
  platform.invoke = function counted(this: unknown, ...args: unknown[]) {
    invokeCount += 1;
    return originalInvoke?.apply(this, args);
  };
}

function endInvokeCount(): void {
  if (platform && originalInvoke) platform.invoke = originalInvoke;
  platform = null;
  originalInvoke = null;
}

function nextFrame(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => resolve());
  return promise;
}

function nowReact(): { commits: number; mounts: number } | null {
  const probe = window.__basaltReactProbe;
  if (!probe) return null;
  const stats = probe.stats();
  return { commits: stats.commits, mounts: stats.mounts };
}

interface Snapshot {
  commits: number | null;
  mounts: number | null;
  valueLength: number | null;
  inputId: number | null;
  listClientWidth: number | null;
  listClientHeight: number | null;
  listScrollHeight: number | null;
  listTop: number | null;
  listScrollTop: number | null;
  rowTops: number[];
  rowKeys: string[];
  rowCount: number | null;
}

/** One frame's evidence. The two-frame step below compares this twice. */
function snapshot(surfaceInput: HTMLInputElement | null): Snapshot {
  const list = listFor(surfaceInput);
  // `[role="option"]` is the virtualized list's row contract; `list.children`
  // is the sizing spacer, which would hide every row shift.
  const options = list ? Array.from(list.querySelectorAll<HTMLElement>('[role="option"]')) : [];
  const rows = options.slice(0, 3);
  const react = nowReact();
  return {
    commits: react ? react.commits : null,
    mounts: react ? react.mounts : null,
    valueLength: surfaceInput ? surfaceInput.value.length : null,
    inputId: surfaceInput ? identity(surfaceInput) : null,
    listClientWidth: list ? list.clientWidth : null,
    listClientHeight: list ? list.clientHeight : null,
    listScrollHeight: list ? list.scrollHeight : null,
    listTop: list ? Math.round(list.getBoundingClientRect().top * 10) / 10 : null,
    listScrollTop: list ? Math.round(list.scrollTop * 10) / 10 : null,
    rowTops: rows.map((row) => Math.round(row.getBoundingClientRect().top)),
    rowKeys: rows.map(
      (row) =>
        row.id ||
        row.getAttribute("data-index") ||
        (row.textContent ?? "").trim().slice(0, 24),
    ),
    rowCount: list ? options.length : null,
  };
}

function toStep(
  action: string,
  first: Snapshot,
  second: Snapshot,
  startedMs: number,
  firstFrameMs: number,
): ProbeStep {
  const commits = second.commits === null ? null : second.commits - lastCommits;
  const mounts = second.mounts === null ? null : second.mounts - lastMounts;
  const syncCommits = first.commits === null ? null : first.commits - lastCommits;
  if (second.commits !== null) lastCommits = second.commits;
  if (second.mounts !== null) lastMounts = second.mounts;
  return {
    action,
    valueLength: second.valueLength,
    ms: Math.round((performance.now() - startedMs) * 10) / 10,
    commits,
    mounts,
    inputId: second.inputId,
    listClientWidth: second.listClientWidth,
    listClientHeight: second.listClientHeight,
    listScrollHeight: second.listScrollHeight,
    listTop: second.listTop,
    listScrollTop: second.listScrollTop,
    rowTops: second.rowTops,
    rowKeys: second.rowKeys,
    rowCount: second.rowCount,
    syncCommits,
    syncRowTops: first.rowTops,
    syncListClientWidth: first.listClientWidth,
    syncInputId: first.inputId,
    syncMs: Math.round((firstFrameMs - startedMs) * 10) / 10,
  };
}

function setValue(input: HTMLInputElement, value: string): void {
  // React tracks the previous value on the DOM node; the native setter keeps
  // that tracker honest so `onChange` fires exactly like a real keystroke.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function key(target: Element, name: string): void {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
  );
}

async function waitForInput(surface: string, timeoutMs = 3_000): Promise<HTMLInputElement> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const input = inputFor(surface);
    if (input) return input;
    if (performance.now() > deadline) {
      throw new Error(
        `surface "${surface}" did not show its input within ${timeoutMs}ms; ` +
          `known surfaces: ${Object.keys(SURFACES).join(", ")}`,
      );
    }
    await nextFrame();
  }
}

export async function ensureOpen(surface: string): Promise<void> {
  const descriptor = SURFACES[surface];
  if (!descriptor) {
    throw new Error(`unknown surface "${surface}"; known: ${Object.keys(SURFACES).join(", ")}`);
  }
  if (descriptor.input()) return;
  descriptor.open();
  await waitForInput(surface);
}

export function begin(surface: string): void {
  const descriptor = SURFACES[surface];
  if (!descriptor) {
    throw new Error(`unknown surface "${surface}"; known: ${Object.keys(SURFACES).join(", ")}`);
  }
  surfaceId = surface;
  steps = [];
  gaps = [];
  lastFrame = 0;
  beginInvokeCount();
  window.__basaltReactProbe?.reset();
  window.__basaltReactProbe?.setEnabled(true);
  lastCommits = nowReact()?.commits ?? 0;
  lastMounts = nowReact()?.mounts ?? 0;
  const tick = (time: number) => {
    if (lastFrame > 0) gaps.push(Math.round((time - lastFrame) * 10) / 10);
    lastFrame = time;
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

/** `type:<text>` | `backspace` | `arrow` | `open` | `escape` | `idle`. */
export async function action(spec: string, budgetMs: number): Promise<{ steps: number }> {
  const deadline = performance.now() + Math.min(Math.max(budgetMs, 100), MAX_MS);
  const descriptor = SURFACES[surfaceId];
  if (!descriptor) throw new Error("probe action called before begin(surface)");
  const [name, ...rest] = spec.split(":");
  const text = rest.join(":");

  if (name === "open") {
    const opened = performance.now();
    descriptor.open();
    const shown = await waitForInput(surfaceId);
    await nextFrame();
    const first = snapshot(shown);
    const firstFrameMs = performance.now();
    await nextFrame();
    steps.push(toStep("open", first, snapshot(inputFor(surfaceId)), opened, firstFrameMs));
    return { steps: steps.length };
  }

  const input = await waitForInput(surfaceId);

  const step = async (label: string, mutate: (target: HTMLInputElement) => void): Promise<void> => {
    if (steps.length >= MAX_STEPS || performance.now() > deadline) return;
    const started = performance.now();
    const target = inputFor(surfaceId) ?? input;
    mutate(target);
    await nextFrame();
    const first = snapshot(inputFor(surfaceId));
    const firstFrameMs = performance.now();
    for (let i = 1; i < STEP_FRAMES; i += 1) await nextFrame();
    steps.push(toStep(label, first, snapshot(inputFor(surfaceId)), started, firstFrameMs));
  };

  if (name === "idle") {
    while (performance.now() < deadline) await nextFrame();
    return { steps: steps.length };
  }

  if (name === "close") {
    // Idempotent surface teardown: a probe sweep starts each surface closed,
    // and a closed surface is a no-op rather than a 3s timeout.
    // Two passes: the palette's first Escape clears the query, the second
    // closes it; dialogs close on the first.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const open = inputFor(surfaceId);
      if (!open) break;
      key(open, "Escape");
      await nextFrame();
      await nextFrame();
    }
    return { steps: steps.length };
  }

  if (name === "escape") {
    await step("escape", (target) => key(target, "Escape"));
    return { steps: steps.length };
  }

  if (name === "enter") {
    await step("enter", (target) => key(target, "Enter"));
    return { steps: steps.length };
  }

  if (name === "arrow") {
    const down = rest[0] !== "up";
    await step(down ? "arrow-down" : "arrow-up", (target) =>
      key(target, down ? "ArrowDown" : "ArrowUp"),
    );
    return { steps: steps.length };
  }

  if (name === "backspace") {
    const count = Math.max(1, Math.trunc(Number(rest[0] ?? 1)) || 1);
    for (let i = 0; i < count; i += 1) {
      if (performance.now() > deadline) break;
      await step("backspace", (target) => {
        key(target, "Backspace");
        setValue(target, target.value.slice(0, -1));
      });
    }
    return { steps: steps.length };
  }

  // Default and `type:<text>`: one DOM mutation per character, the way typing
  // reaches a controlled input. A bare `type` types a word so the window has
  // steps to attribute.
  const chars = [...(text || "hello")];
  for (const char of chars) {
    if (performance.now() > deadline) break;
    await step(`type:${char}`, (target) => {
      key(target, char);
      setValue(target, target.value + char);
    });
  }
  return { steps: steps.length };
}

export function finish(): ProbeRun {
  cancelAnimationFrame(rafId);
  rafId = 0;
  endInvokeCount();
  window.__basaltReactProbe?.setEnabled(false);
  const stats = window.__basaltReactProbe?.stats() ?? null;
  const ids = [...new Set(steps.map((step) => step.inputId).filter((id): id is number => id !== null))];
  return {
    surface: surfaceId,
    gaps,
    invokeCount,
    steps,
    react: stats
      ? {
          commits: stats.commits,
          mounts: stats.mounts,
          truncated: stats.truncated,
          durations: stats.durations,
          names: stats.names.slice(0, 25),
        }
      : null,
    inputIds: ids,
  };
}

/** Read the raw React rollup without a window (react_probe diagnostics). */
export function reactStats(): unknown {
  return window.__basaltReactProbe?.stats() ?? null;
}

export function install(): void {
  if (window.__basaltProbe) return;
  // Attach the fibre walk to the tap the page booted with.
  installReactCommitProbe();
  window.__basaltProbe = {
    begin,
    ensureOpen,
    action,
    finish,
    listSurfaces: () => Object.keys(SURFACES),
    reactStats,
  };
  // HMR would otherwise keep a dead closure alive behind a live-looking handle.
  import.meta.hot?.dispose(() => {
    delete window.__basaltProbe;
  });
}
