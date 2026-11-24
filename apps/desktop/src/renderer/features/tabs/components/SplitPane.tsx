import { type ReactNode, Fragment, useCallback, useRef } from "react";
import type { SashOrientation } from "@workspace/ui/lib/sashInteraction";
import { normalizeSplitSizes } from "../lib/layoutTree";
import { PaneSash } from "./PaneSash";

export interface SplitPaneProps {
  orientation: "horizontal" | "vertical";
  children: ReactNode[];
  /** Child sizes as 0–1 fractions; `undefined` → equal distribution. */
  sizes?: (number | undefined)[];
  onResize: (sizes: number[]) => void;
  /** Accessible name for the drag divider. */
  sashLabel?: string;
}

/**
 * Controlled split pane (ADR-043 Phase 6). Sizes live in the layout tree and
 * are persisted with the workspace snapshot. Divider behavior lives in the
 * shared sash interaction; this component only supplies fractions and the
 * single commit on release.
 *
 * The divider is an absolute handle on the child's trailing edge, so sibling
 * panes share one boundary and no pixels are spent on a gutter.
 */
export function SplitPane({
  orientation,
  children,
  sizes,
  onResize,
  sashLabel = "Resize pane",
}: SplitPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const items = Array.isArray(children) ? children : [children];
  const count = items.length;

  // Equal share fallback for children that don't carry a size.
  const sizeAt = useCallback(
    (i: number): number => {
      const explicit = sizes?.[i];
      return typeof explicit === "number" && Number.isFinite(explicit)
        ? explicit
        : 1 / count;
    },
    [sizes, count],
  );
  // Stored fractions keep the requested size; the painted shares go through
  // the same normalizer as the rest of the layout tree so a sub-minimum
  // request cannot snap a child into a sliver.
  const current = Array.from({ length: count }, (_, i) => sizeAt(i));
  const display = normalizeSplitSizes(current);
  const displayTotal = display.reduce((sum, share) => sum + share, 0);

  // "horizontal" splits put children side by side, i.e. a vertical divider.
  const isVertical = orientation === "horizontal";
  const sashOrientation: SashOrientation = isVertical
    ? "vertical"
    : "horizontal";

  return (
    <div
      ref={containerRef}
      className="flex min-h-0 min-w-0 flex-1"
      style={{ flexDirection: isVertical ? "row" : "column" }}
    >
      {items.map((child, i) => {
        const share = (display[i] / displayTotal) * 100;
        return (
          <Fragment key={`split-${i}`}>
            <div
              data-split-child=""
              className="relative flex min-h-0 min-w-0 overflow-hidden"
              style={{ flex: `${share} 1 0%` }}
            >
              {child}
              {i < items.length - 1 && (
                <PaneSash
                  containerRef={containerRef}
                  orientation={sashOrientation}
                  sashIndex={i}
                  fractions={current}
                  label={sashLabel}
                  onResize={onResize}
                />
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
