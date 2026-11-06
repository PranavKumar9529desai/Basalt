/**
 * useDockDnd — pointer-based dock tab drag (ADR-043 §3).
 *
 * WebKitGTK kills HTML5 drag events, so this is a hand-rolled pointer
 * state machine on the dock container (same approach as useTabDnD):
 * pointer down on a strip tab starts a candidate drag, crossing a small
 * threshold activates it, the live pointer position resolves to a drop
 * target from measured DOM rects, and one reducer call commits at
 * pointerup. Pure geometry lives in lib/dnd/dockDrag; the portal
 * overlay is rendered by the caller (it owns the registry labels).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { useTabsStore } from "../store";
import type { DockGroupId, DockTabId } from "../types";
import type { ViewSide } from "@workspace/views";
import { DRAG_THRESHOLD_PX } from "../lib/dnd/dragState";
import { resolveDropTarget, type DockDropTarget } from "../lib/dnd/dockDrag";

export const DOCK_EDGE_SIZE_PX = 20;

/**
 * Swallows the click the browser synthesises after a drag's pointerup, so
 * dropping a dock tab never also activates the tab underneath the cursor.
 * Module scope so the same reference can be removed in the effect cleanup.
 */
function swallowClickAfterDrag(ev: MouseEvent): void {
  ev.preventDefault();
  ev.stopPropagation();
}

interface DockDndState {
  /** Drag past the threshold — non-null while actively dragging. */
  active: boolean;
  origin: { tabId: DockTabId; groupId: DockGroupId } | null;
  position: { x: number; y: number } | null;
  target: DockDropTarget | null;
}

const IDLE: DockDndState = {
  active: false,
  origin: null,
  position: null,
  target: null,
};

export interface DockDndApi {
  state: DockDndState;
  /** Caret gap index per group id (absent when that strip has no caret). */
  caretByGroup: Record<string, number | null>;
  /** Edge band highlight: "before" | "after" | null while hovering it. */
  edgeZone: "before" | "after" | null;
  /** Tab id currently being dragged (to dim its origin button). */
  draggingTabId: DockTabId | null;
}

export function useDockDnd(
  side: ViewSide,
  containerRef: RefObject<HTMLElement | null>,
): DockDndApi {
  const [state, setState] = useState<DockDndState>(IDLE);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Store access through getState so listeners never close over stale
  // slices; the reducer actions are stable across renders.
  const commit = useCallback(
    (target: DockDropTarget | null) => {
      const current = stateRef.current;
      if (!current.active || !current.origin || !target) return;
      const { tabId, groupId } = current.origin;
      const store = useTabsStore.getState();
      const dock = store.docks[side];
      if (!dock) return;

      if (target.kind === "reorder" && target.groupId === groupId) {
        const group = dock.groups.find((g) => g.id === groupId);
        if (!group) return;
        const from = group.tabIds.indexOf(tabId);
        if (from === -1) return;
        // Gap index in the ORIGINAL list → insert index in the reduced list.
        const reduced = group.tabIds.filter((id) => id !== tabId);
        const to = Math.max(0, Math.min(target.index, reduced.length));
        if (to !== from) store.dockReorderTabs(side, groupId, from, to);
      } else if (target.kind === "merge") {
        store.dockMergeTab(side, tabId, target.groupId, target.index);
      } else if (target.kind === "split") {
        store.dockSplitGroup(side, tabId, target.position);
      }
    },
    [side],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const dockRect = el.getBoundingClientRect();
      const strips = el.querySelectorAll<HTMLElement>("[data-dock-group-id]");
      const spans = Array.from(strips).map((strip) => {
        const rect = strip.getBoundingClientRect();
        const buttons =
          strip.querySelectorAll<HTMLElement>("[data-dock-tab-id]");
        return {
          groupId: strip.dataset.dockGroupId as DockGroupId,
          top: rect.top,
          bottom: rect.bottom,
          tabs: Array.from(buttons).map((btn) => {
            const r = btn.getBoundingClientRect();
            return {
              id: btn.dataset.dockTabId as DockTabId,
              left: r.left,
              right: r.right,
            };
          }),
        };
      });
      return { dockRect, spans };
    };

    const boundsOf = (dockRect: DOMRect) => ({
      top: dockRect.top,
      bottom: dockRect.bottom,
    });
    const resolve = (x: number, y: number) => {
      const { dockRect, spans } = measure();
      return resolveDropTarget(
        boundsOf(dockRect),
        DOCK_EDGE_SIZE_PX,
        spans,
        stateRef.current.origin?.groupId ?? "",
        x,
        y,
      );
    };

    let pending: {
      tabId: DockTabId;
      groupId: DockGroupId;
      x: number;
      y: number;
    } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const button = (e.target as HTMLElement).closest<HTMLElement>(
        "[data-dock-tab-id]",
      );
      if (!button) return;
      const tabId = button.dataset.dockTabId as DockTabId;
      const strip = button.closest<HTMLElement>("[data-dock-group-id]");
      const groupId = (strip?.dataset.dockGroupId ??
        null) as DockGroupId | null;
      if (!groupId) return;
      pending = { tabId, groupId, x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!pending) return;
      if (!stateRef.current.active) {
        const dx = e.clientX - pending.x;
        const dy = e.clientY - pending.y;
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        setState((s) => ({
          ...s,
          active: true,
          origin: { tabId: pending!.tabId, groupId: pending!.groupId },
        }));
      }
      setState((s) => ({
        ...s,
        position: { x: e.clientX, y: e.clientY },
        target: resolve(e.clientX, e.clientY),
      }));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pending) return;
      const target = resolve(e.clientX, e.clientY);
      if (stateRef.current.active) {
        setState((s) => ({ ...s, target }));
        commit(target);
        // The pointerup that ends a drag also produces a click on the
        // origin button — swallow it so drags never activate tabs.
        window.addEventListener("click", swallowClickAfterDrag, {
          capture: true,
          once: true,
        });
      }
      pending = null;
      setState(IDLE);
    };

    const onPointerCancel = () => {
      pending = null;
      setState(IDLE);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        pending = null;
        setState(IDLE);
      }
    };

    el.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown);
      // `once` clears this on the first click; a drag that ends without one
      // would otherwise leave a capture-phase listener on window.
      window.removeEventListener("click", swallowClickAfterDrag, {
        capture: true,
      });
    };
  }, [containerRef, commit, side]);

  const caretByGroup = useMemo(() => {
    const map: Record<string, number | null> = {};
    if (
      state.active &&
      state.target &&
      (state.target.kind === "reorder" || state.target.kind === "merge")
    ) {
      map[state.target.groupId] = state.target.index;
    }
    return map;
  }, [state]);

  const edgeZone =
    state.active && state.target?.kind === "split"
      ? state.target.position
      : null;

  return {
    state,
    caretByGroup,
    edgeZone,
    draggingTabId: state.active ? (state.origin?.tabId ?? null) : null,
  };
}
