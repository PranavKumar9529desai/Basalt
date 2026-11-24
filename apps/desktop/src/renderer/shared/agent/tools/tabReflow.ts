/**
 * `tab_reflow_probe` — measure a tab strip reflow on the running app.
 *
 * Samples the real pill rectangles once per frame around one structural
 * change, so a survivor sliding (or snapping) is observable without a video
 * or a throwaway CDP script. It delegates the action to the same agent tools
 * that drive the store; the probe only reads the DOM it renders.
 */
import { collectLeaves, useTabsStore } from "../../../features/tabs";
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

function snapshot(strip: HTMLElement): Rects {
  const rects: Rects = {};
  for (const pill of strip.querySelectorAll<HTMLElement>("[data-tab-id]")) {
    const rect = pill.getBoundingClientRect();
    if (rect.width === 0) continue;
    const id = pill.dataset.tabId;
    if (id) rects[id] = { x: Math.round(rect.left), width: Math.round(rect.width) };
  }
  return rects;
}

export async function tabReflowProbe(args: TabReflowProbeArgs): Promise<unknown> {
  const strip =
    (args.paneId
      ? document
          .querySelector(`[data-tab-pane-id="${args.paneId}"]`)
          ?.closest('[role="tablist"]')
          ?.querySelector<HTMLElement>('[data-header-slot="strip"]')
      : null) ??
    document.querySelector<HTMLElement>('[role="tablist"] [data-header-slot="strip"]');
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
  }> = [];
  const started = performance.now();
  let sampling = true;
  let overlayObserved = false;
  const observer = new MutationObserver(() => {
    if (strip.querySelector("[data-reflow-closing]")) overlayObserved = true;
  });
  observer.observe(strip, { childList: true, subtree: true });

  const sample = () => {
    samples.push({
      t: Math.round(performance.now() - started),
      rects: snapshot(strip),
      overlay: Boolean(strip.querySelector("[data-reflow-closing]")),
      animating: Array.from(
        strip.querySelectorAll<HTMLElement>("[data-tab-id]"),
      ).filter((pill) =>
        pill
          .getAnimations()
          .some(
            (animation) =>
              typeof CSSAnimation === "undefined" ||
              !(animation instanceof CSSAnimation),
          ),
      ).length,
    });
    if (sampling) requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);

  let actionResult: unknown;
  if (args.action === "close") {
    if (args.tabId) {
      useTabsStore.getState().closeTab(args.tabId, { force: true });
      actionResult = { tabId: args.tabId, closed: true };
    } else {
      if (!args.path) throw new Error("tab_reflow_probe: close needs a path or tabId");
      actionResult = tabClose({ path: args.path, force: true });
    }
  } else if (args.action === "open") {
    if (!args.path) throw new Error("tab_reflow_probe: open needs a path");
    actionResult = await noteOpen({ path: args.path, mode: "tab" });
  } else {
    const state = useTabsStore.getState();
    const leaves = collectLeaves(state.root);
    const leaf = args.paneId
      ? leaves.find((candidate) => candidate.id === args.paneId)
      : leaves[0];
    const visibleIds = Object.keys(before);
    if (!leaf || visibleIds.length < 2) {
      throw new Error("tab_reflow_probe: reorder needs two visible pane tabs");
    }
    const from = leaf.tabGroup.tabIds.indexOf(visibleIds[0]);
    const to = leaf.tabGroup.tabIds.indexOf(visibleIds[1]);
    if (from < 0 || to < 0) {
      throw new Error("tab_reflow_probe: visible tabs are not in the pane group");
    }
    state.moveTabWithinPane(from, to);
    actionResult = { moved: true, from, to };
  }

  const budget = Math.max(80, Math.min(args.ms ?? 320, 2_000));
  await new Promise<void>((resolve) => setTimeout(resolve, budget));
  sampling = false;
  observer.disconnect();

  const after = snapshot(strip);
  const survivors = Object.keys(before)
    .filter((id) => id in after && before[id].x !== after[id].x)
    .map((id) => {
      const fromX = before[id].x;
      const toX = after[id].x;
      const displacedAt = samples.find((s) => s.rects[id]?.x !== fromX)?.t ?? null;
      const settledAt =
        samples.find(
          (s) => s.t > 0 && s.rects[id]?.x === toX && s.rects[id]?.width === after[id].width,
        )?.t ?? null;
      return { id, fromX, toX, displacedAt, settledAt };
    });

  return {
    ok: true,
    action: args.action,
    actionResult,
    reducedMotion,
    tabCount: Object.keys(before).length,
    frameCount: samples.length,
    overlaysSeen: overlayObserved || samples.some((s) => s.overlay),
    maxAnimatingPills: Math.max(...samples.map((s) => s.animating), 0),
    trace: samples.slice(0, 24).map((s) => ({
      t: s.t,
      overlay: s.overlay,
      animating: s.animating,
      rects: s.rects,
    })),
    survivors,
    before,
    after,
  };
}
