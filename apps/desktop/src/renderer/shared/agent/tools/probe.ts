/**
 * Page-side half of `frame_probe`, `paint_probe` and `react_probe`: DOM input,
 * sampling, rAF gaps and IPC calls; `scripts/agent/probes.ts` owns protocol
 * numbers. Installed by the registry in dev/bench builds only.
 */
import { commandService } from "@workspace/commands";
import type { ThemeId } from "@workspace/theme/manifest";
import { setSetting } from "../../../features/settings";
import { installReactCommitProbe } from "../../perf/reactCommitProbe";
import { beginInvokeCount, endInvokeCount, invokeTimeline } from "./probe-ipc";
import { ROW_SELECTOR, SURFACES, inputFor, listFor, readyFor } from "./probe-surfaces";
import { nextFrame, waitForClosed, waitForReady, waitTick } from "./probe-timing";

import { motionRow, ReflowSampler, runningAnimations } from "./probe-reflow";
import { TabsProbe } from "./probe-tabs";
import type { ProbeRun, ProbeStep } from "./probe-types";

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
let rafSamples = 0;
const reflowSampler = new ReflowSampler();
let rafId = 0;
let lastFrame = 0;
let surfaceId = "";
let steps: ProbeStep[] = [];
const inputIds = new Map<HTMLInputElement, number>();
let nextInputId = 1;
let lastCommits = 0;
let lastMounts = 0;
let probeActive = false;
function identity(element: HTMLInputElement): number {
  const known = inputIds.get(element);
  if (known !== undefined) return known;
  const id = nextInputId++;
  inputIds.set(element, id);
  return id;
}

function nowReact(): { commits: number; mounts: number } | null {
  const probe = window.__basaltReactProbe;
  if (!probe) return null;
  const stats = probe.stats();
  return { commits: stats.commits, mounts: stats.mounts };
}

const tabsProbe = new TabsProbe({
  clearGaps: () => void (gaps.length = 0),
  getGapCount: () => gaps.length,
  getGaps: (start) => gaps.slice(start),
  getReactCommits: () => nowReact()?.commits ?? null,
});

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
  activeAnimations: number;
  rowAnimations: number[];
}

/** One frame's evidence. The two-frame step below compares this twice. */
function snapshot(surfaceInput: HTMLInputElement | null): Snapshot {
  const list = listFor(surfaceId, surfaceInput);
  // Listbox options and treeitems are the row contracts; `list.children` is the
  // sizing spacer, which would hide every row shift.
  const options = list
    ? Array.from(
        list.querySelectorAll<HTMLElement>(
          surfaceId === "context-menu"
            ? ':scope > [role="menuitem"]'
            : ROW_SELECTOR,
        ),
      )
    : [];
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
        row.getAttribute("aria-label") ||
        row.getAttribute("data-index") ||
        (row.textContent ?? "").trim().slice(0, 24),
    ),
    rowCount: list ? options.length : null,
    activeAnimations: options.reduce(
      (total, row) => total + runningAnimations(motionRow(row)),
      0,
    ),
    rowAnimations: rows.map((row) => runningAnimations(motionRow(row))),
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
    activeAnimations: second.activeAnimations,
    rowAnimations: second.rowAnimations,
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

export async function ensureOpen(surface: string): Promise<void> {
  if (!SURFACES[surface]) {
    throw new Error(`unknown surface "${surface}"; known: ${Object.keys(SURFACES).join(", ")}`);
  }
  if (readyFor(surface)) return;
  SURFACES[surface].open?.();
  await waitForReady(surface);
}

export function begin(surface: string): void {
  if (probeActive) throw new Error("another agent probe is already active in this renderer");
  const descriptor = SURFACES[surface];
  if (!descriptor) {
    throw new Error(`unknown surface "${surface}"; known: ${Object.keys(SURFACES).join(", ")}`);
  }
  surfaceId = surface;
  probeActive = true;
  steps = [];
  gaps = [];
  rafSamples = 0;
  tabsProbe.begin(surface);
  reflowSampler.begin();
  lastFrame = 0;
  beginInvokeCount();
  window.__basaltReactProbe?.reset();
  window.__basaltReactProbe?.setEnabled(true);
  lastCommits = nowReact()?.commits ?? 0;
  lastMounts = nowReact()?.mounts ?? 0;
  const tick = (time: number) => {
    rafSamples += 1;
    if (lastFrame > 0) gaps.push(Math.round((time - lastFrame) * 10) / 10);
    lastFrame = time;
    if (surfaceId === "palette" || surfaceId === "switcher") {
      reflowSampler.sample(listFor(surfaceId, inputFor(surfaceId)));
    }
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
    await waitTick();
    const first = snapshot(inputFor(surfaceId));
    const firstFrameMs = performance.now();
    await waitTick();
    steps.push(toStep("open", first, snapshot(inputFor(surfaceId)), opened, firstFrameMs));
    if (descriptor.menu) {
      const closed = performance.now();
      descriptor.close?.();
      await waitForClosed(surfaceId);
      await waitTick();
      const closeFirst = snapshot(inputFor(surfaceId));
      const closeFrameMs = performance.now();
      await waitTick();
      steps.push(
        toStep("close", closeFirst, snapshot(inputFor(surfaceId)), closed, closeFrameMs),
      );
      descriptor.cleanup?.();
    }
    return { steps: steps.length };
  }

  if (surfaceId === "tabs") {
    if (name !== "activate" && name !== "switch") {
      throw new Error("frame_probe tabs action must be activate");
    }
    steps = await tabsProbe.activate();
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

  if (name === "close") {
    if (descriptor.menu) {
      if (readyFor(surfaceId)) {
        const started = performance.now();
        descriptor.close?.();
        await waitForClosed(surfaceId);
        await waitTick();
        const first = snapshot(inputFor(surfaceId));
        const firstFrameMs = performance.now();
        await waitTick();
        steps.push(toStep("close", first, snapshot(inputFor(surfaceId)), started, firstFrameMs));
      }
      descriptor.cleanup?.();
      return { steps: steps.length };
    }
    // Idempotent surface teardown: a closed surface is a no-op rather than a timeout.
    // Two passes: the palette's first Escape clears the query, the second closes it.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const open = inputFor(surfaceId);
      if (!open) break;
      key(open, "Escape");
      await nextFrame();
      await nextFrame();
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
  let cleanupFailure: unknown;
  for (const descriptor of Object.values(SURFACES)) {
    try {
      descriptor.cleanup?.();
    } catch (error) {
      cleanupFailure ??= error;
    }
  }
  cancelAnimationFrame(rafId);
  rafId = 0;
  endInvokeCount();
  const ipc = invokeTimeline();
  window.__basaltReactProbe?.setEnabled(false);
  const stats = window.__basaltReactProbe?.stats() ?? null;
  probeActive = false;
  const tabs = tabsProbe.finish();
  if (cleanupFailure !== undefined) throw cleanupFailure;
  const ids = [...new Set(steps.map((step) => step.inputId).filter((id): id is number => id !== null))];
  return {
    surface: surfaceId,
    gaps,
    rafSamples,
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
    reflowTrace: reflowSampler.finish(),
    tabs,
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
