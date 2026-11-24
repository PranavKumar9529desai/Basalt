import type { MouseEvent as ReactMouseEvent, RefObject } from "react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "../../../lib/reducedMotion";
import type { TabData } from "../types";
import {
  computeReflow,
  type RectMap,
  type ReflowPlan,
  type TabRect,
} from "./geometry";
import { reflowDuration, reflowEasing } from "./timing";

export interface UseTabReflowOptions {
  stripRef: RefObject<HTMLElement | null>;
  /** Current tab data, kept fresh for the closing overlay. */
  tabs?: readonly TabData[];
  /** Full ordered model sequence. Its change is the animation trigger. */
  tabIds: readonly string[];
  /** Ordered ids currently laid out. Its change drives a follow-up entry pass. */
  visibleTabIds?: readonly string[];
  /** Lets an activation-driven overflow shift be told apart from a reveal. */
  activeTabId?: string;
  /** Called when a repeat click in the vacated slot lands on the arriving tab. */
  onRepeatClose?: (tabId: string) => void;
}

export interface ClosingTabData {
  id: string;
  tab: TabData;
  rect: TabRect;
}

export interface TabReflowResult {
  registerTab: (id: string, el: HTMLDivElement | null, tab?: TabData) => void;
  closingTabs: ClosingTabData[];
  onStripPointerEnter: () => void;
  onStripPointerLeave: () => void;
  onStripClickCapture: (event: ReactMouseEvent) => void;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

function measure(
  strip: HTMLElement,
  elements: ReadonlyMap<string, HTMLElement>,
  order: readonly string[],
): {
  rects: RectMap;
  edgeX: number;
} {
  const stripRect = strip.getBoundingClientRect();
  const rects = new Map<string, TabRect>();
  for (const id of order) {
    const element = elements.get(id);
    if (!element) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    rects.set(id, {
      id,
      x: rect.left - stripRect.left,
      y: rect.top - stripRect.top,
      width: rect.width,
      height: rect.height,
    });
  }
  return { rects, edgeX: stripRect.width };
}

/**
 * One measured-FLIP pipeline for the three structural changes of a tab strip.
 * Callers pass refs and ids only; the store and feature layers learn nothing.
 */
export function useTabReflow({
  stripRef,
  tabs,
  tabIds,
  visibleTabIds,
  activeTabId,
  onRepeatClose,
}: UseTabReflowOptions): TabReflowResult {
  const reducedMotion = useReducedMotion();
  const elements = useRef(new Map<string, HTMLElement>());
  const tabData = useRef(new Map<string, TabData>());
  const previousRects = useRef<RectMap>(new Map());
  const previousIds = useRef<readonly string[]>([]);
  const previousVisible = useRef<readonly string[]>([]);
  const previousActive = useRef<string | undefined>(undefined);
  const pendingReveal = useRef(false);
  const animations = useRef<Animation[]>([]);
  const overridden = useRef(new Set<HTMLElement>());
  const frozenWidths = useRef(new Map<HTMLElement, number>());
  const exitTimer = useRef<number | null>(null);
  const pointerInside = useRef(false);
  const closingUntil = useRef(0);
  const vacatedSlots = useRef<readonly TabRect[]>([]);
  const repeatClose = useRef(onRepeatClose);
  repeatClose.current = onRepeatClose;

  const [closingTabs, setClosingTabs] = useState<ClosingTabData[]>([]);

  const registerTab = useCallback(
    (id: string, el: HTMLDivElement | null, tab?: TabData) => {
      if (el) {
        elements.current.set(id, el);
        if (tab) tabData.current.set(id, tab);
      } else {
        elements.current.delete(id);
      }
    },
    [],
  );

  const playPlan = useCallback(
    (plan: ReflowPlan, next: RectMap, reduced: boolean, followUp = false) => {
      if (!followUp) {
        for (const animation of animations.current) animation.cancel();
        animations.current = [];
        for (const element of overridden.current) {
          if (frozenWidths.current.has(element)) continue;
          element.style.flex = "";
          element.style.width = "";
        }
        overridden.current.clear();
      }

      if (reduced || typeof Element === "undefined") {
        setClosingTabs([]);
        return;
      }

      const duration = reflowDuration();
      const easing = reflowEasing();

      const track = (element: HTMLElement, animation: Animation) => {
        animations.current.push(animation);
        void animation.finished
          .catch(() => {})
          .then(() => {
            const index = animations.current.indexOf(animation);
            if (index >= 0) animations.current.splice(index, 1);
            if (!frozenWidths.current.has(element)) {
              element.style.flex = "";
              element.style.width = "";
            }
            animation.cancel();
          });
      };

      for (const move of plan.moves) {
        const element = elements.current.get(move.id);
        if (!element || typeof element.animate !== "function") continue;
        const widthChanged =
          Boolean(move.frozen) || Math.abs(move.toWidth - move.fromWidth) >= 0.5;
        if (widthChanged) {
          element.style.flex = "0 0 auto";
          element.style.width = `${move.fromWidth}px`;
          overridden.current.add(element);
          if (move.frozen) frozenWidths.current.set(element, move.fromWidth);
        }
        const frames: Keyframe[] = [
          {
            transform: `translateX(${move.dx}px)`,
            ...(widthChanged ? { width: `${move.fromWidth}px` } : {}),
          },
          {
            transform: "translateX(0px)",
            ...(widthChanged ? { width: `${move.toWidth}px` } : {}),
          },
        ];
        track(
          element,
          element.animate(frames, { duration, easing, fill: "forwards" }),
        );
      }

      for (const entry of plan.entries) {
        const element = elements.current.get(entry.id);
        if (!element || typeof element.animate !== "function") continue;
        const frames: Keyframe[] =
          entry.kind === "edge"
            ? [
                {
                  opacity: 0,
                  transform: `translateX(${entry.fromX - (next.get(entry.id)?.x ?? entry.fromX)}px)`,
                },
                { opacity: 1, transform: "translateX(0px)" },
              ]
            : [
                { opacity: 0, transform: "scale(0.96)" },
                { opacity: 1, transform: "scale(1)" },
              ];
        track(
          element,
          element.animate(frames, { duration, easing, fill: "forwards" }),
        );
      }

      if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
      if (plan.exits.length === 0) {
        if (!followUp) {
          if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
          vacatedSlots.current = [];
          setClosingTabs([]);
        }
        return;
      }

      closingUntil.current = Date.now() + duration;
      vacatedSlots.current = plan.exits.map((exit) => exit.rect);
      const closing = plan.exits.flatMap((exit) => {
        const tab = tabData.current.get(exit.id);
        return tab ? [{ id: exit.id, tab, rect: exit.rect }] : [];
      });
      setClosingTabs(closing);
      exitTimer.current = window.setTimeout(
        () => {
          setClosingTabs([]);
          exitTimer.current = null;
        },
        Math.round(duration * 0.7),
      );
    },
    [],
  );

  const sequenceKey = tabIds.join("\u0000");
  const visibleKey = (visibleTabIds ?? tabIds).join("\u0000");
  const tabIdsRef = useRef(tabIds);
  tabIdsRef.current = tabIds;
  const visibleIdsRef = useRef(visibleTabIds);
  visibleIdsRef.current = visibleTabIds;

  useLayoutEffect(() => {
    if (!tabs) return;
    for (const tab of tabs) tabData.current.set(tab.id, tab);
  }, [tabs]);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;

    if (reducedMotion && animations.current.length > 0) {
      for (const animation of animations.current) animation.cancel();
      animations.current = [];
      setClosingTabs([]);
    }

    const ids = tabIdsRef.current;
    const visIds = visibleIdsRef.current ?? ids;
    const sequenceChanged = !sameIds(previousIds.current, ids);

    let sourceRects = previousRects.current;
    if (sequenceChanged && animations.current.length > 0) {
      sourceRects = measure(strip, elements.current, ids).rects;
      for (const animation of animations.current) animation.cancel();
      animations.current = [];
    }
    const { rects, edgeX } = measure(strip, elements.current, ids);
    const activeChanged = previousActive.current !== activeTabId;
    const visibilityChanged = !sameIds(previousVisible.current, visIds);

    if (activeChanged && !sequenceChanged) pendingReveal.current = false;

    const followUp =
      visibilityChanged && pendingReveal.current && !sequenceChanged;
    if (sequenceChanged || followUp) {
      const plan = computeReflow(sourceRects, rects, {
        currentIds: ids,
        edgeX,
        reducedMotion,
        freezeWidth: pointerInside.current,
      });
      playPlan(
        followUp ? { moves: [], exits: [], entries: plan.entries } : plan,
        rects,
        reducedMotion,
        followUp,
      );
      pendingReveal.current =
        !reducedMotion &&
        (sequenceChanged
          ? plan.exits.length > 0 || ids.some((id) => !rects.has(id))
          : false);
    }

    previousRects.current = rects;
    previousIds.current = [...ids];
    previousVisible.current = [...visIds];
    previousActive.current = activeTabId;
  }, [sequenceKey, visibleKey, activeTabId, reducedMotion, stripRef, playPlan]);

  const settleWidths = useCallback(() => {
    const frozen = [...frozenWidths.current.entries()];
    if (frozen.length === 0) return;
    for (const [element] of frozen) {
      element.style.flex = "";
      element.style.width = "";
    }
    const targets = frozen.map(([element, fromWidth]) => ({
      element,
      fromWidth,
      toWidth: element.getBoundingClientRect().width,
    }));
    frozenWidths.current.clear();

    const duration = reflowDuration();
    const easing = reflowEasing();
    for (const { element, fromWidth, toWidth } of targets) {
      element.style.flex = "0 0 auto";
      element.style.width = `${fromWidth}px`;
      if (typeof element.animate !== "function") {
        element.style.flex = "";
        element.style.width = "";
        continue;
      }
      const animation = element.animate(
        [{ width: `${fromWidth}px` }, { width: `${toWidth}px` }],
        { duration, easing, fill: "forwards" },
      );
      animations.current.push(animation);
      void animation.finished
        .catch(() => {})
        .then(() => {
          const index = animations.current.indexOf(animation);
          if (index >= 0) animations.current.splice(index, 1);
          element.style.flex = "";
          element.style.width = "";
          animation.cancel();
        });
    }
  }, []);

  const onStripPointerEnter = useCallback(() => {
    pointerInside.current = true;
  }, []);

  const onStripPointerLeave = useCallback(() => {
    pointerInside.current = false;
    closingUntil.current = 0;
    settleWidths();
  }, [settleWidths]);

  const onStripClickCapture = useCallback((event: ReactMouseEvent) => {
    const strip = stripRef.current;
    if (!strip || !pointerInside.current || Date.now() >= closingUntil.current) return;
    const localX = event.clientX - strip.getBoundingClientRect().left;
    const inVacatedSlot = vacatedSlots.current.some(
      (rect) => localX >= rect.x && localX <= rect.x + rect.width,
    );
    if (!inVacatedSlot) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest('[aria-label="Close tab"]')) return;
    const id = target.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId;
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    repeatClose.current?.(id);
    closingUntil.current = 0;
  }, [stripRef]);

  useLayoutEffect(
    () => () => {
      for (const animation of animations.current) animation.cancel();
      if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
    },
    [],
  );

  return {
    registerTab,
    closingTabs,
    onStripPointerEnter,
    onStripPointerLeave,
    onStripClickCapture,
  };
}
