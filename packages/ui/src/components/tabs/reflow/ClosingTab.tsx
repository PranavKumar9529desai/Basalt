import { useLayoutEffect, useRef } from "react";
import { Tab } from "../Tab";
import type { TabData } from "../types";
import { reflowDuration } from "../../../lib/reflowPlayer";
import type { TabRect } from "./geometry";

export interface ClosingTabProps {
  tab: TabData;
  rect: TabRect;
}

/** A departing pill kept for one beat so the gap can close underneath it. */
export function ClosingTab({ tab, rect }: ClosingTabProps) {
  const host = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = host.current;
    if (!element || typeof element.animate !== "function") return;
    const animation = element.animate(
      [{ opacity: 1 }, { opacity: 0, offset: 0.7 }, { opacity: 0 }],
      {
        duration: reflowDuration(),
        easing: "linear",
        fill: "forwards",
      },
    );
    return () => animation.cancel();
  }, []);

  return (
    <div
      ref={host}
      aria-hidden="true"
      data-reflow-closing={tab.id}
      className="pointer-events-none absolute z-30"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
      }}
    >
      <Tab tab={tab} presentational className="h-full w-full" />
    </div>
  );
}
