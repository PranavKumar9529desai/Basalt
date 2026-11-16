import { type ReactNode, Fragment, useCallback, useEffect, useRef } from "react";

export interface SplitPaneProps {
  orientation: "horizontal" | "vertical";
  children: ReactNode[];
  /** Child sizes as 0–1 fractions; `undefined` → equal distribution. */
  sizes?: (number | undefined)[];
  onResize: (sizes: number[]) => void;
  /** Accessible name for the drag divider. */
  sashLabel?: string;
}

/** Grabbable divider strip; it overlays the child instead of taking layout width. */
const SASH_HIT_PX = 3;
/** Obsidian's minimum pane extent during a drag. */
const MIN_PANE_PX = 200;

/**
 * Controlled split pane (ADR-025 Phase 6). Sizes live in the layout tree and
 * are persisted with the workspace snapshot; dragging a sash normalizes to
 * fractions that sum to 1 and writes them back via `onResize`.
 *
 * The divider is an absolute 3px handle on the child's trailing edge, so
 * sibling panes share one boundary and no pixels are spent on a gutter
 * (Obsidian's `.workspace-leaf-resize-handle`).
 */
export function SplitPane({
  orientation,
  children,
  sizes,
  onResize,
  sashLabel = "Resize pane",
}: SplitPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** Teardown for the in-flight sash drag, if any. A pane can unmount while
   *  the mouse is still down (tab closed, layout replaced); the window
   *  listeners and the pending frame must die with it, not outlive it. */
  const dragSessionRef = useRef<(() => void) | null>(null);

  useEffect(() => () => dragSessionRef.current?.(), []);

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
  const current = Array.from({ length: count }, (_, i) => sizeAt(i));

  const isVertical = orientation === "horizontal"; // "horizontal" = columns = flex-row

  const handleSashMouseDown = useCallback(
    (sashIndex: number, e: React.MouseEvent) => {
      e.preventDefault();
      const container = containerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const axisSize = isVertical ? rect.width : rect.height;
      const startSizes = [...current];
      let pendingSizes = [...startSizes];
      let rafId: number | null = null;

      const onMove = (ev: MouseEvent) => {
        const pos = isVertical ? ev.clientX - rect.left : ev.clientY - rect.top;
        const posFrac = axisSize > 0 ? pos / axisSize : 0;

        // Sash position = cumulative width before the sash + diff. Both sides
        // keep Obsidian's 200px minimum so a pane never collapses mid-drag.
        let prevEnd = 0;
        for (let i = 0; i <= sashIndex; i++) prevEnd += startSizes[i];
        const minFrac =
          axisSize > 0 ? Math.min(0.45, MIN_PANE_PX / axisSize) : 0;
        const lo = prevEnd - startSizes[sashIndex] + minFrac;
        const hi = prevEnd + startSizes[sashIndex + 1] - minFrac;
        const sashPos = Math.max(lo, Math.min(hi, posFrac));

        const diff = sashPos - prevEnd;
        pendingSizes = [...startSizes];
        pendingSizes[sashIndex] += diff;
        pendingSizes[sashIndex + 1] -= diff;

        // Two-phase direct-DOM update (ADR-087):
        // Mutate flex styles directly on the split children via rAF at compositor speed
        if (rafId === null) {
          rafId = requestAnimationFrame(() => {
            rafId = null;
            if (!containerRef.current) return;
            const childElements =
              containerRef.current.querySelectorAll<HTMLElement>(":scope > [data-split-child]");
            const total = pendingSizes.reduce((sum, n) => sum + n, 0);
            childElements.forEach((el, idx) => {
              if (pendingSizes[idx] !== undefined) {
                const pct = (pendingSizes[idx] / total) * 100;
                el.style.flex = `${pct} 1 0%`;
              }
            });
          });
        }
      };

      const endSession = () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        dragSessionRef.current = null;
      };

      const onUp = () => {
        endSession();
        // Commit final normalized sizes once on pointer release (ADR-087)
        onResize(pendingSizes);
      };

      dragSessionRef.current = endSession;
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [isVertical, onResize, current],
  );

  return (
    <div
      ref={containerRef}
      className="flex min-h-0 min-w-0 flex-1"
      style={{ flexDirection: isVertical ? "row" : "column" }}
    >
      {items.map((child, i) => {
        const raw = sizeAt(i);
        const share = (raw / current.reduce((s, n) => s + n, 0)) * 100;
        const hasSash = i < items.length - 1;
        return (
          <Fragment key={`split-${i}`}>
            <div
              data-split-child=""
              className="relative flex min-h-0 min-w-0 overflow-hidden"
              style={{ flex: `${share} 1 0%` }}
            >
              {child}
              {hasSash && (
                // eslint-disable-next-line basalt/no-raw-button-in-apps -- SplitPane sash (exempt: per-axis hit area + pointer handlers)
                <button
                  type="button"
                  aria-label={sashLabel}
                  className="group absolute z-10 border-0 bg-transparent p-0 touch-none"
                  style={
                    isVertical
                      ? {
                          top: 0,
                          bottom: 0,
                          right: 0,
                          width: SASH_HIT_PX,
                          cursor: "col-resize",
                        }
                      : {
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: SASH_HIT_PX,
                          cursor: "row-resize",
                        }
                  }
                  onMouseDown={(e) => handleSashMouseDown(i, e)}
                >
                  {/* 1px divider on the shared boundary; hover thickens it to
                      the accent colour without moving either pane. */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bg-[var(--sat-layout-divider,var(--sat-layout-border))] transition-colors group-hover:bg-[var(--sat-accent-primary)]"
                    style={
                      isVertical
                        ? {
                            right: 0,
                            top: 0,
                            width: 1,
                            height: "100%",
                          }
                        : {
                            bottom: 0,
                            left: 0,
                            height: 1,
                            width: "100%",
                          }
                    }
                  />
                </button>
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
