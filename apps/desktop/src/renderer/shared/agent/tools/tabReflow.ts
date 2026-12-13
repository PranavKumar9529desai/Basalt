/**
 * `tab_reflow_probe` — measure a tab strip reflow on the running app.
 *
 * Samples the real pill rectangles once per frame around one structural
 * change, so a survivor sliding (or snapping) is observable without a video
 * or a throwaway CDP script. It delegates the action to the same agent tools
 * that drive the store; the probe only reads the DOM it renders.
 */
import { collectLeaves, useTabsStore } from "../../../features/tabs";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { tabsOfLeaf } from "../../actions/workspaceLeaves";
import { runningAnimations } from "./probe-reflow";
import { noteOpen, tabClose } from "./workspace";

export interface TabReflowProbeArgs {
  action: "close" | "open" | "reorder";
  path?: string;
  tabId?: string;
  paneId?: string;
  ms?: number;
}

interface PillRect {
  x: number;
  width: number;
}

type Rects = Record<string, PillRect>;

const PILL_SELECTOR = "[data-tab-id], [data-leaf-id]";

function pillId(pill: HTMLElement): string | undefined {
  return pill.dataset.tabId ?? pill.dataset.leafId;
}

function snapshot(strip: HTMLElement): Rects {
  const rects: Rects = {};
  for (const pill of strip.querySelectorAll<HTMLElement>(PILL_SELECTOR)) {
    const rect = pill.getBoundingClientRect();
    if (rect.width === 0) continue;
    const id = pillId(pill);
    if (id)
      rects[id] = { x: Math.round(rect.left), width: Math.round(rect.width) };
  }
  return rects;
}

function resolveStrip(paneId?: string): HTMLElement | null {
  const runtime = getAppRuntime();
  if (runtime && paneId) {
    for (const leaf of runtime.workspace.getAllLeaves()) {
      const pane = tabsOfLeaf(leaf);
      if (pane?.id === paneId) return pane.headerEl;
    }
  }
  if (paneId) {
    const byPane = document
      .querySelector(`[data-tab-pane-id="${paneId}"]`)
      ?.closest('[role="tablist"]');
    if (byPane instanceof HTMLElement) return byPane;
  }
  return (
    document.querySelector<HTMLElement>('.mod-root [role="tablist"]') ??
    document.querySelector<HTMLElement>('[role="tablist"]')
  );
}

export async function tabReflowProbe(
  args: TabReflowProbeArgs,
): Promise<unknown> {
  const strip =
    resolveStrip(args.paneId)?.querySelector<HTMLElement>(
      '[data-header-slot="strip"]',
    ) ?? resolveStrip(args.paneId);
  if (!strip) return { ok: false, error: "no pane tab strip is mounted" };

  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const before = snapshot(strip);
  const samples: Array<{
    t: number;
    rects: Rects;
    overlay: boolean;
    animating: number;
    overlayAnimating: number;
  }> = [];
  const started = performance.now();
  let sampling = true;
  let overlayObserved = false;
  const observer = new MutationObserver(() => {
    if (strip.querySelector("[data-reflow-closing]")) overlayObserved = true;
  });
  observer.observe(strip, { childList: true, subtree: true });

  const sample = () => {
    const pills = Array.from(
      strip.querySelectorAll<HTMLElement>(PILL_SELECTOR),
    );
    const overlay = strip.querySelector<HTMLElement>("[data-reflow-closing]");
    samples.push({
      t: Math.round(performance.now() - started),
      rects: snapshot(strip),
      overlay: Boolean(overlay),
      // Pills carry the survivor beat; the closing overlay carries the exit beat.
      animating: pills.filter((pill) => runningAnimations(pill) > 0).length,
      overlayAnimating: overlay ? runningAnimations(overlay) : 0,
    });
    if (sampling) requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);

  let actionResult: unknown;
  if (args.action === "close") {
    if (args.tabId) {
      const runtime = getAppRuntime();
      const leaf = runtime?.workspace.getLeafById(args.tabId) ?? null;
      if (runtime && leaf) runtime.workspace.closeLeaf(leaf);
      else useTabsStore.getState().closeTab(args.tabId, { force: true });
      actionResult = { tabId: args.tabId, closed: true };
    } else {
      if (!args.path)
        throw new Error("tab_reflow_probe: close needs a path or tabId");
      actionResult = tabClose({ path: args.path, force: true });
    }
  } else if (args.action === "open") {
    if (!args.path) throw new Error("tab_reflow_probe: open needs a path");
    actionResult = await noteOpen({ path: args.path, mode: "tab" });
  } else {
    const runtime = getAppRuntime();
    if (runtime) {
      const pane = runtime.workspace
        .getAllLeaves()
        .map((leaf) => tabsOfLeaf(leaf))
        .find(
          (candidate) =>
            candidate && (!args.paneId || candidate.id === args.paneId),
        );
      const visibleIds = Object.keys(before);
      if (!pane || visibleIds.length < 2) {
        throw new Error(
          "tab_reflow_probe: reorder needs two visible pane tabs",
        );
      }
      const fromLeaf = pane.leaves.find((leaf) => leaf.id === visibleIds[0]);
      const toLeaf = pane.leaves.find((leaf) => leaf.id === visibleIds[1]);
      if (!fromLeaf || !toLeaf) {
        throw new Error(
          "tab_reflow_probe: visible tabs are not in the pane group",
        );
      }
      const from = pane.leaves.indexOf(fromLeaf);
      const to = pane.leaves.indexOf(toLeaf);
      runtime.workspace.moveLeaf(fromLeaf, pane, to);
      actionResult = { moved: true, from, to };
    } else {
      const state = useTabsStore.getState();
      const leaves = collectLeaves(state.root);
      const leaf = args.paneId
        ? leaves.find((candidate) => candidate.id === args.paneId)
        : leaves[0];
      const visibleIds = Object.keys(before);
      if (!leaf || visibleIds.length < 2) {
        throw new Error(
          "tab_reflow_probe: reorder needs two visible pane tabs",
        );
      }
      const from = leaf.tabGroup.tabIds.indexOf(visibleIds[0]);
      const to = leaf.tabGroup.tabIds.indexOf(visibleIds[1]);
      if (from < 0 || to < 0) {
        throw new Error(
          "tab_reflow_probe: visible tabs are not in the pane group",
        );
      }
      state.moveTabWithinPane(from, to);
      actionResult = { moved: true, from, to };
    }
  }

  const budget = Math.max(80, Math.min(args.ms ?? 320, 2_000));
  await new Promise<void>((resolve) => setTimeout(resolve, budget));
  sampling = false;
  observer.disconnect();

  const after = snapshot(strip);
  const movedFrom = (
    s: (typeof samples)[number],
    id: string,
    x: number,
  ): boolean => s.rects[id] !== undefined && s.rects[id].x !== x;
  const survivors = Object.keys(before)
    .filter((id) => id in after && before[id].x !== after[id].x)
    .map((id) => {
      const fromX = before[id].x;
      const toX = after[id].x;
      const displacedAt =
        samples.find((s) => movedFrom(s, id, fromX))?.t ?? null;
      const settledAt =
        samples.find(
          (s) =>
            s.t > 0 &&
            s.rects[id]?.x === toX &&
            s.rects[id]?.width === after[id].width,
        )?.t ?? null;
      return {
        id,
        fromX,
        toX,
        displacedAt,
        settledAt,
        // Samples holding the new x; a snap lands once, a beat spreads it.
        samples: samples.filter((s) => movedFrom(s, id, fromX)).length,
      };
    });

  const overlayFramesList = samples.filter((s) => s.overlay);
  const overlayFirst = overlayFramesList[0]?.t ?? null;
  const overlayLast = overlayFramesList.at(-1)?.t ?? null;
  const displacedSamples = samples.filter((s) =>
    Object.keys(before).some((id) => movedFrom(s, id, before[id].x)),
  ).length;
  // A beat moves survivors over many frames; a reduced-motion snap moves them once.
  let changeFrames = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const moved = Object.keys(before).some((id) => {
      const now = samples[i]!.rects[id];
      const prev = samples[i - 1]!.rects[id];
      return now !== undefined && prev !== undefined && now.x !== prev.x;
    });
    if (moved) changeFrames += 1;
  }

  return {
    ok: true,
    action: args.action,
    actionResult,
    reducedMotion,
    tabCount: Object.keys(before).length,
    frameCount: samples.length,
    overlaysSeen: overlayObserved || overlayFramesList.length > 0,
    maxAnimatingPills: Math.max(...samples.map((s) => s.animating), 0),
    // Reviewer evidence: displacement over frames, overlay lifetime and beats.
    displacedSamples,
    changeFrames,
    animatingSamples: samples.filter(
      (s) => s.animating > 0 || s.overlayAnimating > 0,
    ).length,
    maxAnimatingOverlays: Math.max(
      ...samples.map((s) => s.overlayAnimating),
      0,
    ),
    overlayFrames: overlayFramesList.length,
    overlayLifetimeMs:
      overlayFirst !== null && overlayLast !== null
        ? overlayLast - overlayFirst
        : 0,
    trace: samples.slice(0, 24).map((s) => ({
      t: s.t,
      overlay: s.overlay,
      animating: s.animating,
      overlayAnimating: s.overlayAnimating,
      rects: s.rects,
    })),
    survivors,
    before,
    after,
  };
}
