import { useEffect, useRef, type RefObject } from "react";
import { Sash } from "@workspace/ui/components/sash";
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
  const handleRef = useRef<HTMLDivElement>(null);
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

  return (
    <Sash
      ref={handleRef}
      orientation={orientation}
      edge={orientation === "vertical" ? "end" : "bottom"}
      label={label}
    />
  );
}
