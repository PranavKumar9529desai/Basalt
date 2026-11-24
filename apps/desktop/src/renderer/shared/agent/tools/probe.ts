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
import { commandService } from "@workspace/commands";
import type { ThemeId } from "@workspace/theme/manifest";
import { setSetting } from "../../../features/settings";
import { installReactCommitProbe } from "../../perf/reactCommitProbe";
import { beginInvokeCount, endInvokeCount, invokeTimeline } from "./probe-ipc";
import { ROW_SELECTOR, SURFACES, inputFor, listFor, readyFor } from "./probe-surfaces";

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
  /** Present while a pointer drag holds the one shared drag shield. */
  dragShield: boolean;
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
  /** Per-call timeline: command name and wall ms. Bounded to the slowest 40. */
  invokes: { name: string; ms: number }[];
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

/** Bounds; a probe that runs forever would hold the CDP call open. */
const MAX_STEPS = 60;
const MAX_MS = 20_000;
const STEP_FRAMES = 2;

let gaps: number[] = [];
let rafId = 0;
let lastFrame = 0;
let surfaceId = "";
let steps: ProbeStep[] = [];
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
  const list = listFor(surfaceId, surfaceInput);
  // Listbox options and treeitems are the row contracts; `list.children` is the
  // sizing spacer, which would hide every row shift.
  const options = list ? Array.from(list.querySelectorAll<HTMLElement>(ROW_SELECTOR)) : [];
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
    dragShield: document.querySelector("[data-drag-shield]") !== null,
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

async function waitForReady(surface: string, timeoutMs = 3_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    if (readyFor(surface)) return;
    if (performance.now() > deadline) {
      throw new Error(
        `surface "${surface}" was not ready within ${timeoutMs}ms; ` +
          `known surfaces: ${Object.keys(SURFACES).join(", ")}`,
      );
    }
    await nextFrame();
  }
}

export async function ensureOpen(surface: string): Promise<void> {
  if (!SURFACES[surface]) {
    throw new Error(`unknown surface "${surface}"; known: ${Object.keys(SURFACES).join(", ")}`);
  }
  if (readyFor(surface)) return;
  SURFACES[surface].open?.();
  await waitForReady(surface);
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

/** `type:<text>` | `backspace` | `arrow` | `open` | `press` | `theme` | `scroll` | `drag` | `escape` | `idle`. */
export async function action(spec: string, budgetMs: number): Promise<{ steps: number }> {
  const deadline = performance.now() + Math.min(Math.max(budgetMs, 100), MAX_MS);
  const descriptor = SURFACES[surfaceId];
  if (!descriptor) throw new Error("probe action called before begin(surface)");
  const [name, ...rest] = spec.split(":");
  const text = rest.join(":");

  /** Sample one frame around a mutation that is not a keystroke. */
  const frameStep = async (label: string, mutate: () => void): Promise<void> => {
    const started = performance.now();
    mutate();
    await nextFrame();
    const first = snapshot(inputFor(surfaceId));
    const firstFrameMs = performance.now();
    for (let i = 1; i < STEP_FRAMES; i += 1) await nextFrame();
    steps.push(toStep(label, first, snapshot(inputFor(surfaceId)), started, firstFrameMs));
  };

  if (name === "open") {
    const opened = performance.now();
    descriptor.open?.();
    await waitForReady(surfaceId);
    await nextFrame();
    const first = snapshot(inputFor(surfaceId));
    const firstFrameMs = performance.now();
    await nextFrame();
    steps.push(toStep("open", first, snapshot(inputFor(surfaceId)), opened, firstFrameMs));
    return { steps: steps.length };
  }

  // `press:<commandId>` runs an app action that has no input of its own (leaf
  // mount, theme picker, file command). The frame window around it is the probe.
  if (name === "press") {
    if (!commandService.execute(text)) {
      throw new Error(`command "${text}" is not registered`);
    }
    await frameStep(`press:${text}`, () => undefined);
    return { steps: steps.length };
  }

  // `theme:<id>` writes the same setting the theme picker writes, so the
  // cascade, the editor reconfigure and the widget rebuild are the real path.
  if (name === "theme") {
    await frameStep(`theme:${text}`, () => setSetting("theme", text as ThemeId));
    return { steps: steps.length };
  }

  // `drag:<moves>:<dx>` presses a surface anchor and moves it `moves` times,
  // one frame apart — the sash signature (layouts per pointer move).
  if (name === "drag") {
    const anchor = descriptor.anchor?.();
    if (!anchor) throw new Error(`surface "${surfaceId}" has no drag anchor`);
    const moveCount = Math.max(1, Math.min(MAX_STEPS, Math.trunc(Number(rest[0] ?? 20)) || 20));
    const delta = Math.trunc(Number(rest[1] ?? 4)) || 4;
    const rect = anchor.getBoundingClientRect();
    const startX = rect.left + rect.width / 2;
    const startY = rect.top + rect.height / 2;
    // The sash owns the pointer lifecycle; a synthetic MouseEvent cannot drive
    // it. Capture is stubbed because a dispatched event has no active pointer.
    const pointer: PointerEventInit = {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse",
      isPrimary: true, button: 0, buttons: 1, clientX: startX, clientY: startY,
    };
    const setCapture = anchor.setPointerCapture;
    anchor.setPointerCapture = () => {};
    try {
      anchor.dispatchEvent(new PointerEvent("pointerdown", pointer));
      for (let i = 0; i < moveCount; i += 1) {
        await frameStep("drag", () =>
          window.dispatchEvent(new PointerEvent("pointermove", {
            ...pointer, clientX: startX + delta * (i + 1),
          })),
        );
      }
      window.dispatchEvent(new PointerEvent("pointerup", {
        ...pointer, clientX: startX + delta * moveCount,
      }));
    } finally {
      anchor.setPointerCapture = setCapture;
    }
    return { steps: steps.length };
  }

  // `scroll:<px>` moves the surface's list one viewport-ish step per frame so
  // every frame's layout cost is attributable, then samples row identity.
  if (name === "scroll") {
    const total = Math.trunc(Number(rest[0] ?? 600)) || 600;
    const direction = total < 0 ? -1 : 1;
    let moved = 0;
    while (Math.abs(moved) < Math.abs(total) && steps.length < MAX_STEPS) {
      if (performance.now() > deadline) break;
      const list = listFor(surfaceId, inputFor(surfaceId));
      if (!list) throw new Error(`surface "${surfaceId}" has no scroll list`);
      await frameStep("scroll", () => {
        list.scrollTop += direction * 40;
      });
      moved += direction * 40;
    }
    return { steps: steps.length };
  }

  await ensureOpen(surfaceId);
  const input = inputFor(surfaceId);
  if (!input) throw new Error(`surface "${surfaceId}" has no input to type into`);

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
  const ipc = invokeTimeline();
  window.__basaltReactProbe?.setEnabled(false);
  const stats = window.__basaltReactProbe?.stats() ?? null;
  const ids = [...new Set(steps.map((step) => step.inputId).filter((id): id is number => id !== null))];
  return {
    surface: surfaceId,
    gaps,
    invokeCount: ipc.count,
    invokes: ipc.calls,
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
