import { useEffect, useRef, type RefObject } from "react";
import type { SashOrientation } from "@workspace/ui/lib/sashInteraction";
import { attachPaneSash } from "../lib/paneSash";

export interface PaneSashProps {
  containerRef: RefObject<HTMLDivElement | null>;
  orientation: SashOrientation;
  sashIndex: number;
  fractions: number[];
  label: string;
  onResize: (fractions: number[]) => void;
}

/** One divider of a split pane, wired to the shared sash interaction. */
export function PaneSash({
  containerRef,
  orientation,
  sashIndex,
  fractions,
  label,
  onResize,
}: PaneSashProps) {
  const handleRef = useRef<HTMLButtonElement>(null);
  const fractionsRef = useRef(fractions);
  const resizeRef = useRef(onResize);
  fractionsRef.current = fractions;
  resizeRef.current = onResize;

  useEffect(() => {
    const handle = handleRef.current;
    const container = containerRef.current;
    if (!handle || !container) return;
    return attachPaneSash({
      handle,
      container,
      orientation,
      sashIndex,
      label,
      getFractions: () => fractionsRef.current,
      commit: (next) => resizeRef.current(next),
    });
  }, [containerRef, orientation, sashIndex, label]);

  const vertical = orientation === "vertical";

  return (
    // eslint-disable-next-line basalt/no-raw-button-in-apps -- SplitPane sash (exempt: per-axis hit area + pointer handlers)
    <button
      ref={handleRef}
      type="button"
      aria-label={label}
      className="group absolute z-10 border-0 bg-transparent p-0"
      style={
        vertical
          ? { top: 0, bottom: 0, right: 0 }
          : { left: 0, right: 0, bottom: 0 }
      }
    >
      {/* The 1px line sits on the shared boundary; hover thickens it with the
          accent token without moving either pane. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bg-[var(--sat-layout-divider,var(--sat-layout-border))] transition-colors group-hover:bg-[var(--sat-accent-primary)]"
        style={
          vertical
            ? { right: 0, top: 0, width: 1, height: "100%" }
            : { bottom: 0, left: 0, height: 1, width: "100%" }
        }
      />
    </button>
  );
}
