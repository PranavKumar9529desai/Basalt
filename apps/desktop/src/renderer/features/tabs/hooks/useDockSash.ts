import { useEffect, useRef, useState, type RefObject } from "react";
import {
  clampDockWidth,
  currentFrameWidth,
  DOCK_COLLAPSE_THRESHOLD_PX,
  maxDockWidth,
} from "@workspace/ui/components/dock";
import { createSashInteraction } from "@workspace/ui/lib/sashInteraction";
import { DEFAULT_WIDTH } from "../store/core/docks/baseState";
import {
  resizeFractions,
  type ResizeFractionsResult,
  type ResizePolicy,
} from "../store/core/resizeGeometry";

/**
 * Pointer direction to dock-width delta. Side is a layout role, so RTL flips
 * which physical edge each dock grows toward.
 */
export function dockDeltaSign(
  side: "left" | "right",
  direction: string,
): number {
  return (side === "right") !== (direction === "rtl") ? -1 : 1;
}

export interface UseDockSashOptions {
  side: "left" | "right";
  panelRef: RefObject<HTMLDivElement | null>;
  handleRef: RefObject<HTMLDivElement | null>;
  width: number;
  collapsed: boolean;
  minWidth: number;
  onWidthChange: (width: number) => void;
  onCollapse: (collapsed: boolean) => void;
}

/**
 * Dock adapter for the shared sash. Deltas come from the headless interaction;
 * geometry comes from the store core with a pixel policy. Drag frames only
 * mutate the panel's inline width; the store is written once on release.
 */
export function useDockSash({
  side,
  panelRef,
  handleRef,
  width,
  collapsed,
  minWidth,
  onWidthChange,
  onCollapse,
}: UseDockSashOptions): { isResizing: boolean } {
  const [isResizing, setIsResizing] = useState(false);
  const latest = useRef({ width, onWidthChange, onCollapse });
  latest.current = { width, onWidthChange, onCollapse };

  useEffect(() => {
    const handle = handleRef.current;
    if (!handle || collapsed) return;

    let frameWidth = 0;
    let base = [0.3, 0.7];
    let policy: ResizePolicy = {
      mode: "pixel",
      minSize: minWidth,
      collapsible: true,
    };
    let delta = 0;
    let directionSign = 1;
    let result: ResizeFractionsResult | null = null;
    let previousCursor = "";

    const writeWidth = (next: number) => {
      const panel = panelRef.current;
      if (panel) panel.style.width = `${next}px`;
    };
    const committedWidth = () =>
      clampDockWidth(latest.current.width, currentFrameWidth(), minWidth);
    const apply = (movement: number) => {
      delta += movement * directionSign;
      result = resizeFractions({
        fractions: base,
        sashIndex: 0,
        delta,
        containerSize: frameWidth,
        policy,
      });
      // A narrow frame can leave the non-dock side under the collapse
      // threshold; keep the dock at its frame share rather than filling it.
      const ceiling = policy.maxSize ? policy.maxSize / frameWidth : 1;
      const shown = Math.min(result.display[0], ceiling);
      writeWidth(Math.round(shown * frameWidth));
    };

    const sash = createSashInteraction(handle, {
      orientation: "vertical",
      label: `Resize ${side} dock`,
      onStart: () => {
        const direction =
          document.documentElement.dir ||
          getComputedStyle(document.documentElement).direction;
        directionSign = dockDeltaSign(side, direction);
        frameWidth = currentFrameWidth();
        const startWidth = clampDockWidth(
          latest.current.width,
          frameWidth,
          minWidth,
        );
        base = [startWidth / frameWidth, 1 - startWidth / frameWidth];
        policy = {
          mode: "pixel",
          minSize: minWidth,
          maxSize: maxDockWidth(frameWidth, minWidth),
          collapsible: true,
          collapseThreshold: DOCK_COLLAPSE_THRESHOLD_PX,
        };
        delta = 0;
        result = null;
        previousCursor = document.body.style.cursor;
        document.body.style.cursor = "col-resize";
        setIsResizing(true);
      },
      onChange: (change) => apply(change.dx),
      onEnd: () => {
        setIsResizing(false);
        document.body.style.cursor = previousCursor;
        if (result) {
          if (result.display[0] === 0) latest.current.onCollapse(true);
          else latest.current.onWidthChange(Math.round(result.requested[0] * frameWidth));
        }
        writeWidth(committedWidth());
      },
      onCancel: () => {
        setIsResizing(false);
        document.body.style.cursor = previousCursor;
        writeWidth(committedWidth());
      },
      onReset: () => {
        const frame = currentFrameWidth();
        latest.current.onWidthChange(DEFAULT_WIDTH);
        latest.current.onCollapse(false);
        writeWidth(clampDockWidth(DEFAULT_WIDTH, frame, minWidth));
      },
    });

    return () => {
      document.body.style.cursor = previousCursor;
      sash.dispose();
    };
  }, [side, collapsed, minWidth, panelRef, handleRef]);

  return { isResizing };
}
