import type { FC, HTMLAttributes, Ref } from "react";
import type { SashOrientation } from "../../lib/sashInteraction";
import { cn } from "../../lib/utils";
import "../../styles/sash.css";

export type SashEdge = "start" | "end" | "bottom";

export interface SashProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  orientation: SashOrientation;
  /** Which edge of the workspace item the sash hugs. Defaults to "end" for vertical, "bottom" for horizontal. */
  edge?: SashEdge;
  /** Painted accent state while a sash drag is active. */
  active?: boolean;
  /** Accessible label for screen readers; interaction modules may also set aria-label. */
  label?: string;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Centralized workspace-item sash. Owns the .sat-sash DOM anatomy, logical edge
 * attributes, and sash.css contract for both split panes and side docks.
 */
export const Sash: FC<SashProps> = ({
  orientation,
  edge,
  active = false,
  label,
  className,
  ref,
  ...rest
}) => {
  const resolvedEdge = edge ?? (orientation === "vertical" ? "end" : "bottom");

  return (
    <div
      ref={ref}
      aria-label={label}
      data-sash-orientation={orientation}
      data-sash-edge={resolvedEdge === "bottom" ? undefined : resolvedEdge}
      data-sash-active={active ? "true" : undefined}
      className={cn("sat-sash", className)}
      {...rest}
    >
      <span aria-hidden="true" className="sat-sash-line" />
    </div>
  );
};
