import { useEffect, useRef, type RefObject } from "react";
import type { SashOrientation } from "@workspace/ui/lib/sashInteraction";
import "@workspace/ui/styles/sash.css";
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
      className="sat-sash"
      data-sash-orientation={orientation}
      data-sash-edge={vertical ? "end" : undefined}
    >
      <span aria-hidden="true" className="sat-sash-line" />
    </button>
  );
}
